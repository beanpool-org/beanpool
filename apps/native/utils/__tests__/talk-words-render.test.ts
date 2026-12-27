// @vitest-environment jsdom
/**
 * Talk in the member's language (words slice S3, sweep B2): app/(tabs)/chats.tsx rendered for real inside the real
 * LanguageProvider, with what only Talk draws or opens drawn for real too: the conversation list and its trade rows,
 * the sort and filter drawer, the Groups pane (its rows, its empty and error states, the Create a Group form), the
 * People pane (friends and who added you, the community list, invites, a guest's registration), and the New message
 * picker. React Native's host components are plain tags carrying their accessibility props, placeholders and the few
 * layout props the 320 dp checks read; the node is the net-spy stand-in for utils/db, answering a small community.
 *
 * In the pseudo-locale (`xx`: every sentence accented, padded ~35 % and bracketed) any text, screen-reader label, hint,
 * placeholder or alert with letters outside a bracket bypassed t(). What members wrote is shown as written: names,
 * listing titles, group names, messages. The 320 dp × 1.3 checks model widths as tab-bar-words-render.test.ts does (a
 * generous 0.62 em a letter).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { phoneCatalog } from './phone-catalog';
// The shipped pictures' requires (utils/bundled-avatars.ts, through MemberAvatar and the picture sheet) load as a number.
vi.hoisted(() => {
    const Loader = (process as any).getBuiltinModule('node:module');
    Loader._extensions['.jpg'] = (m: { exports: unknown }) => { m.exports = 1; };
});
import Module from 'node:module';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { act, createElement, Fragment, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const alerts = vi.hoisted(() => ({ said: [] as string[] }));

vi.mock('react-native', () => {
    const roles: Record<string, string> = { header: 'heading', button: 'button', link: 'link', radio: 'radio', alert: 'alert', progressbar: 'progressbar' };
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(4).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, accessibilityLabel, accessibilityHint, accessibilityRole, testID, placeholder, numberOfLines, adjustsFontSizeToFit, minimumFontScale, horizontal, onLayout, value, onChangeText, disabled } = props;
        useEffect(() => { onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 288, height: 40 } } }); }, []);
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress && !disabled) attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {}, nativeEvent: {} }); };
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (disabled) attrs.disabled = true;
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityHint) attrs['data-hint'] = accessibilityHint;
        if (accessibilityRole && roles[accessibilityRole]) attrs.role = roles[accessibilityRole];
        if (placeholder) attrs.placeholder = placeholder;
        if (numberOfLines) attrs['data-lines'] = String(numberOfLines);
        if (adjustsFontSizeToFit) attrs['data-shrinks'] = 'true';
        if (minimumFontScale !== undefined) attrs['data-min-scale'] = String(minimumFontScale);
        if (horizontal) attrs['data-horizontal'] = 'true';
        const s = flat(props.style);
        if (s.flexWrap) attrs['data-wrap'] = s.flexWrap;
        if (typeof s.fontSize === 'number') attrs['data-font'] = String(s.fontSize);
        // What Yoga lays a row out from: read by the sub-nav's 320 dp check.
        const layout: Record<string, unknown> = {};
        for (const k of ['flex', 'flexGrow', 'flexShrink', 'flexBasis', 'alignSelf', 'padding', 'paddingHorizontal', 'marginHorizontal', 'borderWidth']) if (s[k] !== undefined) layout[k] = s[k];
        if (Object.keys(layout).length) attrs['data-layout'] = JSON.stringify(layout);
        return createElement(tag, attrs, children);
    };
    const listener = () => ({ remove() {} });
    const FlatList = ({ data, renderItem, keyExtractor, ListHeaderComponent, ListFooterComponent, ListEmptyComponent }: Record<string, any>) => createElement('div', null,
        ListHeaderComponent,
        (data ?? []).length
            ? data.map((item: any, index: number) => createElement(Fragment, { key: keyExtractor ? keyExtractor(item, index) : index }, renderItem({ item, index })))
            : ListEmptyComponent,
        ListFooterComponent);
    class Value { constructor(public v = 0) {} setValue() {} setOffset() {} stopAnimation() {} interpolate() { return this; } addListener() { return ''; } removeListener() {} removeAllListeners() {} }
    const animation = () => ({ start(cb?: () => void) { cb?.(); }, stop() {} });
    return {
        Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
        Image: el('img'),
        Dimensions: { get: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }) },
        FlatList,
        Animated: {
            FlatList, View: el('div'), ScrollView: el('div'), Value, event: () => () => {}, timing: animation, spring: animation, decay: animation,
            loop: () => ({ start() {}, stop() {} }), sequence: () => ({ start() {}, stop() {} }),
            diffClamp: () => new Value(), add: () => new Value(), multiply: () => new Value(), subtract: () => new Value(), modulo: () => new Value(),
        },
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), TextInput: el('input'),
        TouchableOpacity: el('button'), SafeAreaView: el('div'), RefreshControl: () => null, ActivityIndicator: () => createElement('span', { 'data-spinner': 'true' }),
        Modal: ({ visible, children }: { visible: boolean; children?: unknown }) => (visible ? createElement('div', { 'data-modal': 'true' }, children as any) : null),
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {}, absoluteFillObject: {}, flatten: (s: unknown) => flat(s) },
        Alert: { alert: (title: string, body?: string, buttons?: Array<{ text?: string }>) => { alerts.said.push(title); if (body) alerts.said.push(body); for (const b of buttons ?? []) if (b.text) alerts.said.push(b.text); } },
        Share: { share: async () => ({}) },
        Linking: { openURL: async () => {}, openSettings: async () => {} },
        DeviceEventEmitter: { addListener: listener, emit() {} },
        AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
        // Android's Back: an open Settings or Chat page listens for it (utils/use-in-screen-back.ts).
        BackHandler: { addEventListener: () => ({ remove() {} }) },
        AccessibilityInfo: { announceForAccessibility: () => {}, isScreenReaderEnabled: async () => false, isReduceMotionEnabled: async () => false, addEventListener: () => ({ remove() {} }) },
        Easing: { out: (f: unknown) => f, cubic: () => 0, ease: () => 0, inOut: (f: unknown) => f },
        Keyboard: { addListener: listener, dismiss() {} },
        LayoutAnimation: { configureNext() {}, create: () => ({}), Presets: { easeInEaseOut: {} } },
        I18nManager: { getConstants: () => ({ localeIdentifier: 'en_US' }), allowRTL: () => {}, forceRTL: () => {} },
        NativeModules: {},
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
const params = vi.hoisted(() => ({ now: {} as Record<string, string> }));
vi.mock('expo-router', async () => {
    const { useEffect: effect } = await import('react');
    return {
        router: { push() {}, navigate() {}, replace() {}, back() {}, setParams() {}, canGoBack: () => true },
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
vi.mock('expo-image', () => ({ Image: () => createElement('img') }));
// Group info's picture sheet (components/AvatarPickerSheet) opens the system picker only when asked.
vi.mock('expo-image-picker', () => ({ requestCameraPermissionsAsync: vi.fn(), launchCameraAsync: vi.fn(), launchImageLibraryAsync: vi.fn() }));
vi.mock('expo-haptics', () => ({ impactAsync: async () => {}, notificationAsync: async () => {}, selectionAsync: async () => {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {}, WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1, WHEN_UNLOCKED: 2, AFTER_FIRST_UNLOCK: 3 }));
vi.mock('expo-clipboard', () => ({ setStringAsync: async () => true }));
vi.mock('react-native-qrcode-svg', () => ({ default: () => createElement('div', { 'data-qr': 'true' }) }));
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children?: unknown }) => createElement('div', null, children as any),
}));
vi.mock('react-native-keyboard-controller', () => {
    const pass = ({ children }: { children?: unknown }) => createElement('div', null, children as any);
    return { KeyboardAvoidingView: pass, KeyboardAwareScrollView: pass, KeyboardController: { dismiss: async () => {} }, useKeyboardState: () => false };
});
vi.mock('expo-crypto', async () => {
    const { randomBytes } = await import('node:crypto');
    return { getRandomBytes: (len: number) => new Uint8Array(randomBytes(len)), randomUUID: () => 'a-uuid' };
});
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));
vi.mock('expo-local-authentication', () => ({ SecurityLevel: { NONE: 0 }, hasHardwareAsync: async () => false, isEnrolledAsync: async () => false, authenticateAsync: async () => ({ success: false }) }));
vi.mock('../../services/pillar-sync', () => ({ requestSync: async () => {}, isPillarSyncActive: () => false, syncLandedOnThisCopy: async () => false, PILLAR_SYNC_ENDED: 'pillar_sync_ended' }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return {
        useTheme: () => ({ theme: 'light', colors: lightColors }),
        useStyles: (make: (t: { theme: string; colors: unknown; patternEnabled: boolean }) => unknown) => make({ theme: 'light', colors: lightColors, patternEnabled: false }),
    };
});
const ME = { publicKey: 'me-key', privateKey: 'me-priv', callsign: 'Ana' };
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: ME }) }));
// A member's picture: drawn from what they chose, never words.
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => createElement('span', { 'data-avatar': 'true' }) }));
/** What a community this phone asked to join answers its signed status read with (utils/knock.ts); by its origin. */
const knockReads = vi.hoisted(() => ({ answers: new Map<string, () => Promise<Response>>() }));
vi.mock('../node-post', () => ({
    signedGet: (origin: string) => knockReads.answers.get(origin)?.() ?? new Promise(() => {}), signedPost: () => new Promise(() => {}),
    anchorUrl: async () => store.map.get('beanpool_anchor_url') ?? null,
}));
// Nobody blocked, in every list Message asks first (utils/message-anyone.ts blockedForMessage, #3354 review).
vi.mock('../blocklist', () => ({
    getBlockedUsers: async () => [], BLOCKLIST_UPDATED_EVENT: 'blocklist_updated',
    readBlockLists: async () => ({ onPhone: new Set<string>(), once: new Set<string>(), seenThere: new Set<string>() }),
}));
vi.mock('../crypto', () => ({ buildSignedHeaders: async () => ({}) }));
vi.mock('../member-statements', () => ({ makeOfflineTicket: () => new Promise(() => {}) }));
const membership = vi.hoisted(() => ({ isMember: true }));
vi.mock('../membership-probe', () => ({ fetchMembership: async () => ({ ok: true, json: async () => ({ isMember: membership.isMember }) }) }));
vi.mock('../node-admin', () => ({
    askNodeRole: async () => null, persistNodeRole: async () => {}, readPersistedNodeRole: async () => undefined, rememberNodeRole: () => {},
}));
const knocks = vi.hoisted(() => ({ list: [] as any[], unreachable: false }));
vi.mock('../knock-inbox', async (importOriginal) => {
    const real = await importOriginal<Record<string, any>>();
    return {
        ...real,
        fetchJoinRequests: async () => (knocks.unreachable
            ? { ok: false, kind: 'error', message: real.KNOCK_UNREACHABLE_TEXT }
            : { ok: true, knocks: knocks.list, total: knocks.list.length }),
    };
});
const globalDoor = vi.hoisted(() => ({ entry: 'checking' as string, here: false }));
vi.mock('../global-join-existing', () => ({ isGlobalCommunity: () => globalDoor.here }));
vi.mock('../use-global-entry', () => ({ useGlobalEntry: () => globalDoor.entry }));
const net = vi.hoisted(() => ({ calls: [] as string[], answer: null as null | ((name: string, args: unknown[]) => Promise<unknown> | undefined) }));
vi.mock('../db', async () => ({
    ...(await import('./net-spy-db')).dbStandIn(net.calls, (name, args) => net.answer?.(name, args)),
    // A pure check, answered as db.ts answers it (no promise): no error a row here throws is its in-place refusal (a private
    // class there). New message asks it in its catch (#3354 review, noted: that refusal says "Please try again.").
    isNoCopyInPlace: () => false,
}));
const openNoticeCalls = vi.hoisted(() => ({ calls: [] as Array<{ url: string; id: string | null; route: unknown }> }));
vi.mock('../push-notice-switch', async (importOriginal) => {
    const orig = await importOriginal<Record<string, unknown>>();
    return {
        ...orig,
        openNoticeIn: vi.fn(async (url: string, id: string | null, route: unknown) => {
            openNoticeCalls.calls.push({ url, id, route });
            return 'switched';
        }),
    };
});

import { pseudoLocalise, setLanguage, tn, type UiLang } from '@beanpool/core';
import { DrawnInLanguage, LanguageProvider } from '../../components/LanguageProvider';
import { LanguageRow } from '../../components/LanguagePicker';
import { yourGroupsStore } from '../../components/useYourGroups';
import { joinRequestMeta, wantsToJoinTitle, WANTS_TO_JOIN_HELP } from '../knock-inbox';
import { KNOCK_MESSAGES } from '../knock';
import { MyJoinRequests } from '../../components/MyJoinRequests';
import { unbreakable } from '../unbreakable';
// People asks where the member is to end a Show credit visit (utils/people-visit.ts; its own test and people-show-credit-visit-render.test.ts): nothing here leaves the tab.
vi.mock('../people-visit', () => ({ usePeopleVisitEnds: () => 0 }));
import ChatsScreen from '../../app/(tabs)/chats';
import NewMessageScreen from '../../app/new-message';
import { makeCommunityRecord, resetCommunityIndexForTests, setCommunityIndex } from '../community-index';

const NODE = 'https://mullum.example';
const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();

/**
 * The conversation list as utils/db getConversations gives it: the English its lower layers write is in it, marked
 * `lastMessageFromApp`; a member's words are not, even word for word a sentence BeanPool writes (Una's).
 */
/** A member's DM that is word for word one of the sentences chat-line-words.ts translates. */
const MEMBER_WRITES_A_TABLE_SENTENCE = 'Keep them locked';
const CONVERSATIONS = [
    { id: 'c-kofi', type: 'dm', peer: 'Kofi', peerPubkey: 'kofi-key', keyChanged: true, lastMessage: 'Started conversation', lastMessageFromApp: true, rawTimestamp: iso(now - 60_000), unread: 2 },
    { id: 'c-mia', type: 'dm', peer: 'Mia', peerPubkey: 'mia-key', postId: 'p-ladder', postTitle: 'Borrow a long ladder', postStatus: 'pending', lastMessage: 'see you at the hall', lastMessageFromApp: false, rawTimestamp: iso(now - 3 * DAY), unread: 0 },
    { id: 'c-zoe', type: 'dm', peer: 'Zoe', peerPubkey: 'zoe-key', postId: 'p-maths', postTitle: 'Maths tutoring', postStatus: 'completed', lastMessage: 'thanks!', lastMessageFromApp: false, rawTimestamp: iso(now - 20 * DAY), unread: 0 },
    { id: 'c-ivo', type: 'dm', peer: 'Ivo', peerPubkey: 'ivo-key', postId: 'p-eggs', postTitle: 'Duck eggs', postStatus: 'active', lastMessage: '5 Beans held in trust.', lastMessageFromApp: true, rawTimestamp: iso(now - 2 * DAY), unread: 0 },
    { id: 'c-ola', type: 'dm', peer: 'Ola', peerPubkey: 'ola-key', lastMessage: 'Notice: 🔒 Encrypted message', lastMessageFromApp: true, rawTimestamp: null, unread: 0 },
    { id: 'c-una', type: 'dm', peer: 'Una', peerPubkey: 'una-key', lastMessage: MEMBER_WRITES_A_TABLE_SENTENCE, lastMessageFromApp: false, rawTimestamp: iso(now - 4 * DAY), unread: 0 },
];
/** Two deals waiting on the member: a release in Mia's chat and a review in Zoe's. */
const DEALS = [
    { txId: 'tx-1', conversationId: 'c-mia', action: 'release', postTitle: 'Borrow a long ladder', peerPubkey: 'mia-key', peerCallsign: 'Mia', credits: 5 },
    { txId: 'tx-2', conversationId: 'c-zoe', action: 'review', postTitle: null, peerPubkey: 'zoe-key', peerCallsign: 'Zoe', credits: 0 },
];
const mute = { conversationId: 'g-bakery', mutedUntil: null, always: true };
/** "Your groups": a new group of the member's, an enterprise they lead (muted, unread), a project they help, an event. */
const YOUR_GROUPS = [
    { kind: 'group', id: 'g1', conversationId: 'g1', name: 'Garden club', role: 'convenor', category: 'social', readOnly: false, lastMessage: null, unreadCount: 0, mute: null, lastActivityAt: iso(now), badge: null, avatarUrl: null },
    { kind: 'enterprise', id: 'g-bakery', conversationId: 'g-bakery', name: 'Bakery', role: 'lead', lifecycle: 'ongoing', readOnly: false, unreadCount: 3, mute, lastActivityAt: iso(now), badge: null, avatarUrl: null,
        lastMessage: { id: 'm1', authorPubkey: 'kofi-key', authorCallsign: 'Kofi', type: 'text', systemType: null, text: 'bread at six', timestamp: iso(now - 2 * DAY) } },
    { kind: 'enterprise', id: 'g-roof', conversationId: 'g-roof', name: 'Hall roof', role: 'keeper', lifecycle: 'bounded', readOnly: false, unreadCount: 1, mute: null, lastActivityAt: iso(now), badge: null, avatarUrl: null,
        lastMessage: { id: 'm2', authorPubkey: ME.publicKey, authorCallsign: 'Ana', type: 'text', systemType: null, text: 'tiles ordered', timestamp: iso(now - 30 * DAY) } },
    { kind: 'event', id: 'e1', conversationId: 'e1', name: 'Repair café', role: 'going', readOnly: false, unreadCount: 0, mute: null, lastActivityAt: iso(now), badge: null, avatarUrl: null, lastMessage: null },
];
const FRIENDS = [
    { publicKey: 'kofi-key', callsign: 'Kofi', addedAt: iso(now - 10 * DAY) },
    { publicKey: 'mia-key', callsign: 'Mia', addedAt: null },
];
const MEMBERS = [
    { public_key: 'kofi-key', callsign: 'Kofi', joined_at: iso(now - 3 * 60 * 60_000) },
    { public_key: 'mia-key', callsign: 'Mia', joined_at: iso(now - 3 * DAY) },
    { public_key: 'zoe-key', callsign: 'Zoe', joined_at: iso(now - 15 * DAY) },
    { public_key: 'ola-key', callsign: 'Ola', joined_at: iso(now - 200 * DAY) },
];
const ADDED_YOU = [{ publicKey: 'rosa-key', callsign: 'Rosa', avatarUrl: null }];
const INVITES = [{ code: 'ab12-cd34', createdBy: ME.publicKey, createdAt: iso(now - DAY), intendedFor: 'Rosa' }];
const KNOCKS = [{ id: 'k1', pubkey: 'ivo-key', callsign: 'Ivo', message: 'I grow tomatoes', avatar: null, fromNode: 'castlemaine.example', createdAt: iso(now - 2 * DAY) }];
/** The communities this phone asked to join (utils/knock.ts's memory), each answering its own way. */
const ASKED: Array<{ url: string; name: string; answer: 'unreachable' | { status: number; body: Record<string, unknown> } }> = [
    { url: 'https://hills.example', name: 'Hills Commons', answer: { status: 200, body: { status: 'pending' } } },
    { url: 'https://river.example', name: 'River Town', answer: { status: 200, body: { status: 'approved', invite: 'RIVR2345' } } },
    { url: 'https://coast.example', name: 'Coast Swap', answer: { status: 200, body: { status: 'none' } } },
    { url: 'https://far.example', name: 'Far Valley', answer: 'unreachable' },
    { url: 'https://odd.example', name: 'Odd Grove', answer: { status: 200, body: { nonsense: true } } },
    { url: 'https://shut.example', name: 'Shut Gate', answer: { status: 404, body: { error: 'We take no requests here' } } },
];
const CLOSED_WORDS = 'We take no requests here';
/** The node's answer to a new conversation from a member whose account is paused (403 `paused`, removal by vote S1). */
const PAUSED_OPEN_WORDS = 'Your account here is paused for now, so you can’t start a new conversation. You can still answer the ones you’re in.';

/** Everything members and the community wrote: shown as written, in every language. */
const OTHERS = [
    ...CONVERSATIONS.flatMap((c: any) => [c.peer, c.postTitle]), 'see you at the hall', 'thanks!', MEMBER_WRITES_A_TABLE_SENTENCE,
    ...DEALS.flatMap((d: any) => [d.postTitle, d.peerCallsign]),
    ...YOUR_GROUPS.flatMap((g: any) => [g.name, g.lastMessage?.text, g.lastMessage?.authorCallsign]),
    ...FRIENDS.map((f) => f.callsign), ...MEMBERS.map((m) => m.callsign), ...ADDED_YOU.map((a) => a.callsign),
    ...INVITES.flatMap((i) => [i.code, i.intendedFor]), ...KNOCKS.flatMap((k) => [k.callsign, k.message, k.fromNode]),
    ...ASKED.map((a) => a.name), CLOSED_WORDS, PAUSED_OPEN_WORDS,
    NODE, ME.callsign,
].filter((s): s is string => typeof s === 'string' && /\p{L}/u.test(s)).sort((a, b) => b.length - a.length);

type Answers = Record<string, unknown>;
function community(over: Answers = {}): (name: string, args: unknown[]) => Promise<unknown> | undefined {
    const answers: Answers = {
        getConversations: CONVERSATIONS, getActionableDeals: DEALS, syncMessages: undefined, getFriendsLocal: FRIENDS,
        // Message's look at the held communities closes their copies as it ends (held-chats.ts heldChatsWith, #3354 review).
        closeHeldCopies: undefined,
        fetchYourGroups: { items: YOUR_GROUPS, totalUnread: 4 }, fetchAddedYou: { addedYou: ADDED_YOU, more: 2 },
        getRecentChatMembers: [{ publicKey: 'kofi-key', callsign: 'Kofi', avatar_url: null }],
        getDb: { getAllAsync: async (sql: string) => (/FROM members/.test(sql) ? MEMBERS : []), getFirstAsync: async () => null, runAsync: async () => ({}) },
        ...over,
    };
    return (name) => {
        if (!(name in answers)) return undefined;
        const a = answers[name];
        return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
    };
}
function rememberProfile(profile: 'local' | 'global', features: Record<string, unknown>) {
    store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile, features, checkedAt: new Date().toISOString() } }));
}
const LOCAL = { beans: true, escrow: true, invites: true, knocks: true, showcase: false };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    net.calls.length = 0;
    net.answer = community();
    params.now = {};
    alerts.said.length = 0;
    knocks.list = [];
    knocks.unreachable = false;
    membership.isMember = true;
    globalDoor.entry = 'checking';
    globalDoor.here = false;
    store.map.clear();
    knockReads.answers.clear();
    store.map.set('beanpool_anchor_url', NODE);
    store.map.set(`bp_offline_invites_${ME.publicKey}`, JSON.stringify(INVITES));
    rememberProfile('local', LOCAL);
    yourGroupsStore.reset();
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 404 })) as typeof fetch;
});
afterEach(() => { act(() => root.unmount()); host.remove(); setLanguage('en'); });

const settle = async (n = 8) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function renderIn(lang: UiLang, screen: unknown = createElement(ChatsScreen)) {
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: lang }, screen as any) as any); });
    await settle();
}
const click = async (el: Element | null, what: string) => {
    expect(el, what).not.toBeNull();
    await act(async () => { (el as HTMLElement).click(); });
    await settle(4);
};
const byLabel = (label: string) => host.querySelector(`[aria-label="${label}"]`);
const buttonWithText = (text: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === text) ?? null;
/** One of Talk's three panes, by the name on its switch (its spoken name also carries an unread count). */
const pane = (label: string) => click(Array.from(host.querySelectorAll('[role="radio"]')).find((b) => b.querySelector('span')?.textContent === pseudoLocalise(label) || b.querySelector('span')?.textContent === label) ?? null, label);

/** Text with letters outside a pseudo-locale bracket, once what others wrote is taken out. */
function outsideBrackets(text: string | null | undefined): boolean {
    if (!text) return false;
    let rest = text;
    // Innermost first: a translated sentence can hold another as a value ("[[Ƒööđ~], 3 ūñŕéāđ~~]").
    for (let was = ''; was !== rest;) { was = rest; rest = rest.replace(/\[[^[\]]*\]/g, ''); }
    for (const o of OTHERS) rest = rest.split(o).join('');
    return /\p{L}/u.test(rest);
}
/** Every drawn text, label, hint, placeholder and alert that bypassed t(). */
function bypassing(): string[] {
    const out = new Set<string>();
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const whole = n.parentElement?.textContent ?? n.nodeValue;
        if (outsideBrackets(whole)) out.add(`text: ${JSON.stringify(whole)}`);
    }
    for (const [attr, kind] of [['aria-label', 'label'], ['data-hint', 'hint'], ['placeholder', 'placeholder']] as const) {
        for (const e of Array.from(host.querySelectorAll(`[${attr}]`))) {
            const v = e.getAttribute(attr);
            if (outsideBrackets(v)) out.add(`${kind}: ${JSON.stringify(v)}`);
        }
    }
    for (const said of alerts.said) if (outsideBrackets(said)) out.add(`alert: ${JSON.stringify(said)}`);
    return [...out];
}
/** How many drawn texts came through t() (bracketed), so a check on an empty screen can't pass by itself. */
const bracketed = () => Array.from(host.querySelectorAll('span')).filter((s) => /^\[.*\]$/su.test(s.textContent ?? '')).length;

describe('Talk in the pseudo-locale: every word on it came through t() (words S3c)', () => {
    it('Messages: the switch, the search row, the trade rows waiting on the member, each conversation\'s pill, preview and time', async () => {
        await renderIn('xx');
        expect(host.textContent).toContain('Borrow a long ladder');
        expect(host.textContent).toContain('Duck eggs');
        expect(host.querySelector('[data-testid="page-title-talk"]')).not.toBeNull();
        // The lower layers' English (db.ts previews, a trade's line) reads in the member's language too.
        expect(host.textContent).toContain(pseudoLocalise('Started conversation'));
        expect(host.textContent).toContain(pseudoLocalise('{n} Beans held in trust.').replace('{n}', '5'));
        expect(host.textContent).toContain(pseudoLocalise('Notice: {text}').replace('{text}', pseudoLocalise('🔒 Encrypted message')));
        // A member's words are shown as they wrote them, even word for word a sentence BeanPool writes (#2179 review).
        expect(host.textContent).toContain(MEMBER_WRITES_A_TABLE_SENTENCE);
        expect(host.textContent).not.toContain(pseudoLocalise(MEMBER_WRITES_A_TABLE_SENTENCE));
        expect(bracketed()).toBeGreaterThan(15);
        expect(bypassing()).toEqual([]);
    });

    it('the sort and filter drawer, with Beans on', async () => {
        await renderIn('xx');
        await click(byLabel(pseudoLocalise('Filter and sort')), 'Filter and sort');
        expect(host.textContent).toContain(pseudoLocalise('Beans: High'));
        expect(host.textContent).toContain(pseudoLocalise('👫 Friends Only'));
        expect(bypassing()).toEqual([]);
    });

    it('no conversations yet', async () => {
        net.answer = community({ getConversations: [], getActionableDeals: [] });
        await renderIn('xx');
        expect(host.textContent).toContain(pseudoLocalise('No conversations yet.'));
        expect(bypassing()).toEqual([]);
    });

    it('Groups: every row\'s kind, the member\'s part, unread and muted in its spoken name; the buttons; the Create a Group form', async () => {
        await renderIn('xx');
        await pane('Groups');
        expect(host.textContent).toContain('Garden club');
        expect(host.textContent).toContain(pseudoLocalise('New group · invite people to get started'));
        const bakery = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('Bakery'))!;
        expect(bakery.getAttribute('aria-label')).toBe(pseudoLocalise('{head}, {n} unread, muted. {preview}')
            .replace('{head}', pseudoLocalise('{name}, enterprise, lead keeper').replace('{name}', 'Bakery'))
            .replace('{n}', '3')
            .replace('{preview}', pseudoLocalise('{name}: {text}').replace('{name}', 'Kofi').replace('{text}', 'bread at six')));
        expect(bypassing(), 'rows').toEqual([]);
        await click(byLabel(pseudoLocalise('New group')), 'New group');
        expect(host.textContent).toContain(pseudoLocalise('Create a Group'));
        expect(host.textContent).toContain(pseudoLocalise('Social Circle'));
        expect(host.textContent).toContain(pseudoLocalise('Request to Join'));
        expect(bypassing(), 'the form').toEqual([]);
    });

    it('Groups with none yet, and Groups the node could not answer', async () => {
        net.answer = community({ fetchYourGroups: { items: [], totalUnread: 0 } });
        await renderIn('xx');
        await pane('Groups');
        expect(host.textContent).toContain(pseudoLocalise('No groups yet'));
        expect(bypassing(), 'empty').toEqual([]);

        act(() => root.unmount());
        root = createRoot(host);
        yourGroupsStore.reset();
        net.answer = community({ fetchYourGroups: new Error('') });
        await renderIn('xx');
        await pane('Groups');
        expect(host.textContent).toContain(pseudoLocalise('Could not load your groups.'));
        expect(host.textContent).toContain(pseudoLocalise('Try again'));
        expect(bypassing(), 'error').toEqual([]);
    });

    it('People: friends and who added you, the community list with its sorts, invites with a request to join', async () => {
        knocks.list = KNOCKS;
        await renderIn('xx');
        await pane('People');
        await click(buttonWithText(unbreakable(pseudoLocalise('👫 Friends'))), 'Friends');
        expect(host.textContent).toContain('Rosa');
        expect(host.textContent).toContain(pseudoLocalise('Added recently'));
        expect(bypassing(), 'friends').toEqual([]);
        await click(buttonWithText(unbreakable(pseudoLocalise('🏘️ Community'))), 'Community');
        expect(host.textContent).toContain('Zoe');
        expect(host.textContent).toContain(pseudoLocalise('Joined today'));
        expect(bypassing(), 'community').toEqual([]);
        await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.startsWith(unbreakable(pseudoLocalise('🎟️ Invites ({n})')).slice(0, 6))) ?? null, 'Invites');
        expect(host.textContent).toContain('I grow tomatoes');
        expect(host.textContent).toContain(pseudoLocalise('📤 Invite Someone'));
        expect(bypassing(), 'invites').toEqual([]);
    });

    it('People\'s requests to join: in English exactly as knock-inbox writes them (it stays off the words layer); a community out of reach, in the member\'s language', async () => {
        knocks.list = KNOCKS;
        await renderIn('en');
        await pane('People');
        await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.startsWith(unbreakable('🎟️ Invites'))) ?? null, 'Invites');
        expect(host.textContent).toContain(`🚪 ${wantsToJoinTitle(1)}`);
        expect(host.textContent).toContain(WANTS_TO_JOIN_HELP);
        expect(host.textContent).toContain(joinRequestMeta(KNOCKS[0]));

        act(() => root.unmount());
        root = createRoot(host);
        knocks.unreachable = true;
        await renderIn('xx');
        await pane('People');
        await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.startsWith(unbreakable(pseudoLocalise('🎟️ Invites')).slice(0, 6))) ?? null, 'Invites');
        expect(host.textContent).toContain(pseudoLocalise("Couldn't reach your community. Check your connection and try again."));
        expect(bypassing()).toEqual([]);
    });

    it('the worldwide community\'s People, the communities this phone asked to join: the phone\'s notes in the member\'s language in every state; a community\'s own refusal as it sent it', async () => {
        store.map.set('beanpool_knocks', JSON.stringify({ pubkey: ME.publicKey, knocks: ASKED.map((a, i) => ({ url: a.url, name: a.name, key: null, sentAt: iso(now - i * DAY) })) }));
        for (const a of ASKED) {
            knockReads.answers.set(a.url, async () => {
                if (a.answer === 'unreachable') throw new Error('offline');
                return new Response(JSON.stringify(a.answer.body), { status: a.answer.status });
            });
        }
        const notes = [KNOCK_MESSAGES.waiting, KNOCK_MESSAGES.invited, KNOCK_MESSAGES.none, KNOCK_MESSAGES.unreachable, KNOCK_MESSAGES.unreadable];

        await renderIn('en', createElement(MyJoinRequests, { identity: ME as any }));
        for (const a of ASKED) expect(host.textContent).toContain(a.name);
        for (const note of notes) expect(host.textContent, note).toContain(note);
        expect(host.textContent).toContain(CLOSED_WORDS);

        act(() => root.unmount());
        root = createRoot(host);
        await renderIn('xx', createElement(MyJoinRequests, { identity: ME as any }));
        for (const note of notes) {
            expect(host.textContent, note).toContain(pseudoLocalise(note));
            expect(host.textContent, note).not.toContain(note);
        }
        expect(host.textContent).toContain(CLOSED_WORDS);
        expect(bypassing()).toEqual([]);
    });

    it('People as a guest: registration and the troubleshooting card; at the global community, its door', async () => {
        membership.isMember = false;
        await renderIn('xx');
        await pane('People');
        await click(buttonWithText(unbreakable(pseudoLocalise('🎟️ Register'))), 'Register');
        expect(host.textContent).toContain(pseudoLocalise('⚠️ Guest Connection Mode'));
        expect(host.textContent).toContain(pseudoLocalise('🛠️ Connection Troubleshooting'));
        expect(bypassing(), 'a guest').toEqual([]);

        act(() => root.unmount());
        root = createRoot(host);
        rememberProfile('global', { invites: false, wordsDoor: true, knocks: false, membersOnDemand: true });
        globalDoor.here = true;
        globalDoor.entry = 'join';
        await renderIn('xx');
        await pane('People');
        await click(buttonWithText(unbreakable(pseudoLocalise('🎟️ Register'))), 'Register');
        expect(host.textContent).toContain(pseudoLocalise('🌍 Join with 12 words or a sign-in'));
        expect(bypassing(), 'the global door').toEqual([]);
    });

    it('the New message picker', async () => {
        await renderIn('xx', createElement(NewMessageScreen));
        expect(host.textContent).toContain('Kofi');
        expect(host.textContent).toContain(pseudoLocalise('💬 Recently Chatted'));
        expect(bypassing()).toEqual([]);
    });

    // The refusal rows below start a chat with Zoe in a community with no chat yet (`getConversations: []`): with her DM here
    // (c-zoe), Message's rule 1 opens it (utils/message-anyone.ts, S5 part 2; #3354 review: a real phone never found it).
    it('the New message picker, someone with a chat here already: it opens, nothing is started and nothing is said', async () => {
        await renderIn('xx', createElement(NewMessageScreen));
        await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('Zoe')) ?? null, "Zoe's row");
        expect(net.calls).toContain('db.getConversations');
        expect(net.calls).not.toContain('db.createConversationApi');
        expect(alerts.said).toEqual([]);
        expect(bypassing()).toEqual([]);
    });

    // #3354 review, round 4: on a guest's look New message refused a person in its own "Recently Chatted", where main opened the
    // chat. The chat the visitor already has there opens; with none, none is started (its server would refuse it) and it says so.
    it.each([
        { name: 'a chat there already: it opens, nothing is started and nothing is said', chats: {}, said: [] as string[] },
        { name: 'no chat there: none is started, and it says to connect to your community', chats: { getConversations: [] }, said: [pseudoLocalise('Error'), pseudoLocalise('Connect to your community to start a chat.')] },
    ])("the New message picker on a guest's look, $name", async ({ chats, said }) => {
        net.answer = community(chats);
        store.map.set('beanpool_guest_nodes', JSON.stringify([NODE]));
        await renderIn('xx', createElement(NewMessageScreen));
        await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('Zoe')) ?? null, "Zoe's row");
        expect(net.calls).toContain('db.getConversations');
        expect(net.calls).not.toContain('db.createConversationApi');
        expect(alerts.said).toEqual(said);
        expect(bypassing()).toEqual([]);
    });

    it("the New message picker, a conversation the node won't open (a paused account): its words, never nothing", async () => {
        net.answer = community({ getConversations: [], createConversationApi: new Error(PAUSED_OPEN_WORDS) });
        await renderIn('xx', createElement(NewMessageScreen));
        await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('Zoe')) ?? null, "Zoe's row");
        expect(net.calls).toContain('db.createConversationApi');
        expect(alerts.said).toEqual([pseudoLocalise('Error'), PAUSED_OPEN_WORDS]);
        expect(bypassing()).toEqual([]);
    });

    // S5 part 2 hardening: a member's own switch leaves the record's `using` behind (utils/community-homes.ts). Mutation: the result
    // named by that address (usingOf) -> it is in doubt, nothing starts, and it says to try again.
    it('the New message picker, its community reached at another address than its record\'s `using`: the chat starts', async () => {
        setCommunityIndex([{ ...makeCommunityRecord(NODE), using: 'https://left.example' }]);
        try {
            net.answer = community({ getConversations: [] });
            await renderIn('xx', createElement(NewMessageScreen));
            await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('Zoe')) ?? null, "Zoe's row");
            expect(net.calls).toContain('db.createConversationApi');
            expect(alerts.said).not.toContain(pseudoLocalise('Please try again.'));
        } finally {
            resetCommunityIndexForTests();
        }
    });

    it('the New message picker, offline: the phone says to connect, in the member\'s language', async () => {
        net.answer = community({ getConversations: [], createConversationApi: new Error('You are off-grid. Please connect to a node first.') });
        await renderIn('xx', createElement(NewMessageScreen));
        await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('Zoe')) ?? null, "Zoe's row");
        expect(alerts.said).toEqual([pseudoLocalise('Error'), pseudoLocalise('Connect to your community to start a chat.')]);
        expect(bypassing()).toEqual([]);
    });

    it("the New message picker, a refusal without the node's words: the phone's own sentence, in the member's language", async () => {
        net.answer = community({ getConversations: [], createConversationApi: new Error('Failed to create conversation thread.') });
        await renderIn('xx', createElement(NewMessageScreen));
        await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('Zoe')) ?? null, "Zoe's row");
        expect(net.calls).toContain('db.createConversationApi');
        expect(alerts.said).toEqual([pseudoLocalise('Error'), pseudoLocalise('Failed to create conversation thread.')]);
        expect(bypassing()).toEqual([]);
    });

    it('in English nothing is bracketed, and the words are as they were', async () => {
        await renderIn('en');
        expect(bracketed()).toBe(0);
        expect(host.textContent).toContain('Action Required');
        expect(host.textContent).toContain('Release Beans (1)');
        expect(host.textContent).toContain('HELD IN TRUST');
        expect(host.textContent).toContain('5 Beans held in trust.');
        expect(host.textContent).toContain('Started conversation');
        expect(byLabel('Search chats, posts, partners')).not.toBeNull();
        await pane('Groups');
        // A muted chat adds nothing to the switch's total (WhatsApp's rule): Hall roof's one.
        expect(byLabel('Groups, 1 unread')).not.toBeNull();
        expect(byLabel('Bakery, enterprise, lead keeper, 3 unread, muted. Kofi: bread at six')).not.toBeNull();
        expect(byLabel('Hall roof, project, collaborator, 1 unread. You: tiles ordered')).not.toBeNull();
        expect(byLabel('Garden club, group, convenor. New group · invite people to get started')).not.toBeNull();
    });
});

// ── 320 dp with text at 1.3×: longer languages never push words past an edge (checked with the pseudo-locale) ─────────
const FLOOR = 320;
const SCALE = 1.3;
const glyphEm = (c: string) => (/\p{M}/u.test(c) || /[\uFE0F\u200B\u200C\u200D]/.test(c) ? 0 : /\p{Extended_Pictographic}/u.test(c) ? 1.25 : 0.62);
const widthOf = (text: string, px: number) => Array.from(text).reduce((w, c) => w + glyphEm(c) * px, 0);

const layoutOf = (el: Element): Record<string, number | string> => JSON.parse(el.getAttribute('data-layout') ?? '{}');
/**
 * How far each pill's text must shrink (1 = drawn full size) to stay on one line, with the row laid out as Yoga does it:
 * a pill's size before sharing is its flex-basis (its text when it has none) plus padding and border; free space goes by
 * flex-grow, a shortfall comes off by flex-shrink × that size. `labelDp` is each label's one-line width at full size.
 */
function scalesInRow(row: Element, pills: Element[], labelDp: number[]): number[] {
    const inner = FLOOR - 2 * Number(layoutOf(row).padding ?? 0);
    const items = pills.map((pill, i) => {
        const l = layoutOf(pill);
        // React Native: flex: n is flexGrow n, flexShrink 1 and flexBasis 0; a pill with none of them neither grows nor shrinks.
        const frame = 2 * Number(l.paddingHorizontal ?? 0) + 2 * Number(l.borderWidth ?? 0);
        const content = l.flexBasis !== undefined ? Number(l.flexBasis) : l.flex ? 0 : labelDp[i];
        return { grow: Number(l.flexGrow ?? l.flex ?? 0), shrink: Number(l.flexShrink ?? (l.flex ? 1 : 0)), frame, base: content + frame, margin: 2 * Number(l.marginHorizontal ?? 0) };
    });
    const free = inner - items.reduce((n, it) => n + it.base + it.margin, 0);
    const growth = items.reduce((n, it) => n + it.grow, 0);
    const weight = items.reduce((n, it) => n + it.shrink * it.base, 0);
    return items.map((it, i) => {
        const share = free >= 0 ? (growth ? (free * it.grow) / growth : 0) : weight ? (free * it.shrink * it.base) / weight : 0;
        return Math.min(1, Math.max(0, it.base + share - it.frame) / labelDp[i]);
    });
}

describe('Talk at 320 dp with 1.3× text, in the pseudo-locale', () => {
    it('the Messages / Groups / People switch: each name one line in its third, shrinking to fit', async () => {
        await renderIn('xx');
        const tabs = Array.from(host.querySelectorAll('[role="radio"]'));
        expect(tabs.length).toBe(3);
        // 16 dp gutters, 3 dp padding and gaps, 4 dp padding in each tab.
        const third = (FLOOR - 32 - 6 - 6) / 3 - 8;
        for (const tab of tabs) {
            const label = tab.querySelector('span[data-shrinks]')!;
            expect(label.getAttribute('data-lines')).toBe('1');
            const min = Number(label.getAttribute('data-min-scale'));
            // Plus one tilde at the smallest size: the pseudo pad rounds up to whole tildes (slice T4, 4 Nov 2026), so the
            // 8-letter "Messages" carries 4 at 40 % where 35 % gave 3 (88.0 against 84 dp at the smallest size, over by 4 dp;
            // a tilde is 6.3 dp there). A real language is held to the floor exactly in the next describe's tests.
            expect(widthOf(label.textContent!, 13 * SCALE) * min, label.textContent!).toBeLessThanOrEqual(third + widthOf('~', 13 * SCALE) * min);
        }
    });

    it('People\'s sub-nav names stay on one line and shrink together to fit the row; its sorts wrap rather than run past the edge', async () => {
        rememberProfile('local', { ...LOCAL, membersOnDemand: false });
        await renderIn('xx');
        await pane('People');
        const row = buttonWithText(unbreakable(pseudoLocalise('🏘️ Community')))!.parentElement!;
        const pills = Array.from(row.children);
        expect(pills.length).toBe(3);
        const labels = pills.map((p) => p.querySelector(':scope > span[data-shrinks]')!);
        // One line, and the whole name inside its pill. On one line a word cannot break, so the longest-word check below only
        // fails when the name is cut by more than its own length; the real rule is that the pill leaves the name at least its
        // smallest shrink (`scales[i] \u2265 min-scale`), or RN ellipsizes it. The pseudo-locale is a stress case, longer than
        // any real language, and misses that floor by a hair (at the old 35 % pad: 0.5947 against 0.6 for the Community name,
        // 0.5976 for the others; at the 40 % / 30 % pad of slice T4, 4 Nov 2026, which rounds up to one more tilde on some
        // names: 0.5747 for the first name); the real languages are held to the floor exactly in the next describe. So allow
        // PSEUDO_SLACK: a change that cuts more than that fails here.
        const PSEUDO_SLACK = 0.03;
        const dp = labels.map((l) => widthOf(l.textContent!, 11 * SCALE));
        const scales = scalesInRow(row, pills, dp);
        labels.forEach((label, i) => {
            expect(label.getAttribute('data-lines')).toBe('1');
            const longest = label.textContent!.split(/[\s\u200B]+/).reduce((a, b) => (widthOf(b, 1) > widthOf(a, 1) ? b : a), '');
            expect(widthOf(longest, 11 * SCALE) * Number(label.getAttribute('data-min-scale')), longest).toBeLessThanOrEqual(scales[i] * dp[i]);
            expect(scales[i], `name ${i + 1}`).toBeGreaterThanOrEqual(Number(label.getAttribute('data-min-scale')) - PSEUDO_SLACK);
        });
        await click(buttonWithText(unbreakable(pseudoLocalise('🏘️ Community'))), 'Community');
        const sorts = buttonWithText(pseudoLocalise('Newest'))?.parentElement ?? Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes(pseudoLocalise('Newest')))!.parentElement!;
        expect(sorts.getAttribute('data-wrap')).toBe('wrap');
    });

    it('the drawer\'s chips wrap; the Groups pane\'s two buttons wrap and their words shrink', async () => {
        await renderIn('xx');
        await click(byLabel(pseudoLocalise('Filter and sort')), 'Filter and sort');
        const chip = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === pseudoLocalise('Beans: High'))!;
        expect(chip.parentElement!.getAttribute('data-wrap')).toBe('wrap');
        await pane('Groups');
        const newGroup = byLabel(pseudoLocalise('New group'))!;
        expect(newGroup.querySelector('span[data-shrinks]')!.getAttribute('data-lines')).toBe('1');
    });
});

/**
 * People's three sub-tabs at 320 dp with text at 1.3×, in all 25 languages (Marty, 28 Oct, Android 1.2.83: the middle tab read
 * as a lone 🏘️, its word gone). Widths are each label measured as Android draws it (people-pill-widths.json, from
 * scripts/words/measure-people-pills.mjs); the row is the real screen's styles, laid out as Yoga does. English's
 * "🏘️ Community" is 6.69 em: ~96 dp, more than the ~94 dp an equal third of the row gave it, so it wrapped.
 */
describe('People\'s sub-nav at 320 dp with 1.3× text, in every language', () => {
    const FONT = 11 * SCALE;
    // The smallest a label may be drawn: 0.8 of its 11 sp, as the tab strip allows (8.8 dp, still readable).
    const READABLE = (0.8 * 11) / FONT;
    const measured: { widths: Record<string, Record<string, number>> } = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'people-pill-widths.json'), 'utf8'));
    const NATIVE_WORDS = path.resolve(__dirname, '../../words');
    const COUNT = '🎟️ Invites ({n})';

    /**
     * The row as drawn with each of its three tabs selected in turn: the sub-nav, its tabs, and the layout each carries.
     * React keeps the three tabs mounted, so each click rewrites the same nodes: the row is copied at the moment of the click,
     * or all three entries would carry the layout of the last selection (review 4408169606).
     */
    async function drawnRows() {
        rememberProfile('local', { ...LOCAL, membersOnDemand: false });
        await renderIn('en');
        await pane('People');
        const rows: Array<{ row: Element; pills: Element[]; texts: string[]; lines: string[]; minScale: number[]; stretched: boolean[] }> = [];
        for (const name of ['👫 Friends', '🏘️ Community', '🎟️ Invites']) {
            await click(buttonWithText(unbreakable(name)), name);
            const live = buttonWithText(unbreakable(name))!.parentElement!;
            const labels = Array.from(live.children).map((p) => p.querySelector(':scope > span[data-shrinks]')!);
            const row = live.cloneNode(true) as Element;
            const pills = Array.from(row.children);
            rows.push({
                row, pills,
                texts: labels.map((l) => l.textContent!),
                lines: labels.map((l) => l.getAttribute('data-lines')!),
                minScale: labels.map((l) => Number(l.getAttribute('data-min-scale'))),
                stretched: labels.map((l) => layoutOf(l).alignSelf === 'stretch'),
            });
        }
        // The selected tab carries the 1 dp border (+ 2 dp of frame). Read after the last click, each copy must still show its own.
        rows.forEach(({ pills }, selected) => {
            expect(pills.map((p) => layoutOf(p).borderWidth !== undefined), `bordered tab with tab ${selected + 1} selected`).toEqual([0, 1, 2].map((i) => i === selected));
        });
        return rows;
    }
    const emOf =(lang: string, label: string) => {
        const em = measured.widths[lang]?.[label];
        if (em === undefined) throw new Error(`${lang}: no measured width for "${label}"; run scripts/words/measure-people-pills.mjs`);
        return em;
    };

    it('English: all three names whole, on one line, at full size, whichever tab is selected', async () => {
        for (const { row, pills, texts, lines, stretched } of await drawnRows()) {
            // Drawn with no-break spaces (utils/unbreakable.ts): the same words, with no place to break them.
            expect(texts).toEqual(['👫\u00A0Friends', '🏘️\u00A0Community', '🎟️\u00A0Invites']);
            // Each name's box is its pill's width, not only its own words' measured width (the spare room absorbs a fraction of
            // a dp between Android's measuring and drawing).
            expect(stretched).toEqual([true, true, true]);
            // The third tab also reads "🎟️ Invites ({n})" with requests waiting, and "🎟️ Register" for a guest: the widest of them.
            const invites = Math.max(...['🎟️ Invites', COUNT, '🎟️ Register'].map((l) => emOf('en', l)));
            const dp = [emOf('en', '👫 Friends'), emOf('en', '🏘️ Community'), invites].map((em) => em * FONT);
            // Each name has the width it needs, so none wraps (the emoji alone on a line) or shrinks.
            expect(scalesInRow(row, pills, dp)).toEqual([1, 1, 1]);
            expect(lines).toEqual(['1', '1', '1']);
        }
    });

    /**
     * Marty, 28 Nov 2026 (Android 1.4.8; the second time after 28 Oct): the unselected middle tab read "🏘️" alone. One
     * Text with numberOfLines={1} drew "🏘️ Community", Android broke the line at the ordinary space after the emoji, and the
     * word on the second line was cut. Every name the sub-nav draws carries no ordinary space, so there is no place to break it.
     */
    it('every name it draws is one unbreakable string: no ordinary space between the emoji and its words (Friends, Community, Invites, Invites with a count, Register)', async () => {
        // The row found by the Friends pill whichever space it draws, so a plain space fails the assertions below, not the lookup.
        const friends = () => Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.replace(/\u00A0/g, ' ') === '👫 Friends') ?? null;
        const drawn = () => Array.from(friends()!.parentElement!.children).map((p) => p.querySelector(':scope > span[data-shrinks]')!.textContent!);
        const names: string[] = [];
        rememberProfile('local', { ...LOCAL, membersOnDemand: false });
        await renderIn('en');
        await pane('People');
        names.push(...drawn());
        expect(names).toEqual(['👫\u00A0Friends', '🏘️\u00A0Community', '🎟️\u00A0Invites']);

        act(() => root.unmount());
        root = createRoot(host);
        knocks.list = KNOCKS;
        await renderIn('en');
        await pane('People');
        const withCount = drawn();
        expect(withCount[2]).toBe(unbreakable(tn(KNOCKS.length, '🎟️ Invites ({n})', '🎟️ Invites ({n})')));
        names.push(...withCount);

        act(() => root.unmount());
        root = createRoot(host);
        knocks.list = [];
        membership.isMember = false;
        await renderIn('en');
        await pane('People');
        const asGuest = drawn();
        expect(asGuest[2]).toBe('🎟️\u00A0Register');
        names.push(...asGuest);

        for (const name of names) {
            expect(name, JSON.stringify(name)).not.toMatch(/ /);
            // The emoji and its first word are joined by a no-break space, as one unit.
            expect(name, JSON.stringify(name)).toMatch(/^\p{Extended_Pictographic}\uFE0F?\u00A0\S/u);
        }
    });

    it('every language: each name on one line, shrunk no further than it stays readable, whichever tab is selected', async () => {
        const rows = await drawnRows();
        const languages = ['en', ...fs.readdirSync(NATIVE_WORDS).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort()];
        expect(languages.length).toBe(25);
        expect(Object.keys(measured.widths).sort()).toEqual([...languages].sort());
        for (const lang of languages) {
            const catalog: Record<string, string | Record<string, string>> = lang === 'en' ? {} : (phoneCatalog(lang) as Record<string, string | Record<string, string>>);
            const word = (english: string) => (lang === 'en' ? english : (catalog[english] as string));
            const counts: string[] = lang === 'en' ? [COUNT] : Array.from(new Set(Object.values(catalog[`${COUNT}|${COUNT}`] as Record<string, string>)));
            const em = [
                emOf(lang, word('👫 Friends')),
                emOf(lang, word('🏘️ Community')),
                Math.max(...[word('🎟️ Invites'), word('🎟️ Register'), ...counts].map((l) => emOf(lang, l))),
            ];
            for (const { row, pills, minScale } of rows) {
                const scales = scalesInRow(row, pills, em.map((e) => e * FONT));
                scales.forEach((scale, i) => {
                    expect(scale, `${lang}, name ${i + 1}`).toBeGreaterThanOrEqual(Math.max(minScale[i], READABLE));
                });
            }
        }
    });
});

describe('Talk follows a language picked in Settings', () => {
    const fr = phoneCatalog('fr') as Record<string, string>;
    const MENU = { menuBtn: {}, menuIconWrap: {}, menuIcon: {}, menuText: {}, menuSub: {}, menuChevron: {} };

    it('a pick redraws it in the new language: a changed key\'s tag and its spoken words, with nothing by hand', async () => {
        await act(async () => {
            root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'] },
                createElement(DrawnInLanguage, null, createElement(LanguageRow as any, { styles: MENU }), createElement(ChatsScreen))) as any);
        });
        await settle();
        expect(host.textContent).toContain('key changed');
        expect(byLabel('The key behind this chat changed')).not.toBeNull();
        await click(host.querySelector('[data-testid="settings-language"]'), 'Settings → Language');
        await click(host.querySelector('[data-testid="language-fr"]'), 'Français');
        expect(fr['key changed']).toBeTruthy();
        expect(fr['The key behind this chat changed']).toBeTruthy();
        expect(host.textContent).toContain(fr['key changed']);
        expect(byLabel(fr['The key behind this chat changed'])).not.toBeNull();
        expect(byLabel('The key behind this chat changed')).toBeNull();
        expect(host.textContent).toContain('Kofi');
    });
});

// PR #2540 review 4395541801: the push tap ("Someone new wants to message you") opens Requests without looking, and Talk drew
// the Requests pane whenever that filter was on, while its All and Requests pills draw only with a list kept for this
// community. With none (a community not synced yet, after Sign Out or Replace, or requests off on the node), the member
// had the empty Requests card, no pills and no chats, until a sync kept a list. The web guards this (MessagesPage.tsx).
describe('Talk opened on Requests (review 4395541801)', () => {
    const NO_REQUESTS = "No requests. A first message from someone you haven't added or talked to arrives here.";
    const ROSA_ASKS = { count: 1, conversations: [{ id: 'req-rosa', peerCallsign: 'Rosa', participants: [ME.publicKey, 'rosa-key'], request: { state: 'pending', from: 'rosa-key', at: iso(now - 60_000) } }] };

    // Marty, 19 Nov 2026: the row shows how many wait, in a pill (it replaced his 1 Nov "no count and no badge until one
    // is accepted" for this row alone; components/MessageRequestsRow.tsx, requests-row-render.test.ts for the dot).
    it('the row at the top of Chat says Message requests with how many wait, and it opens the requests', async () => {
        net.answer = community({ getMessageRequests: ROSA_ASKS });
        await renderIn('en');

        const row = host.querySelector('[data-testid="message-requests-row"]');
        expect(row?.getAttribute('role')).toBe('button');
        expect(row?.textContent).toBe('Message requests1');
        expect(row?.querySelector('[data-testid="message-requests-count"]')?.textContent).toBe('1');
        await click(row, 'the Message requests row');
        expect(host.textContent).toContain('1 person wants to message you');
    });

    it('no list kept for this community: the chats are drawn, not an empty Requests with no way back', async () => {
        params.now = { filter: 'requests' };
        net.answer = community({ getMessageRequests: null });
        await renderIn('en');

        expect(host.textContent).not.toContain(NO_REQUESTS);
        expect(host.textContent).toContain(MEMBER_WRITES_A_TABLE_SENTENCE);
    });

    it('while the kept list is still being read, the chats are drawn', async () => {
        params.now = { filter: 'requests' };
        await renderIn('en');

        expect(net.calls).toContain('db.getMessageRequests');
        expect(host.textContent).not.toContain(NO_REQUESTS);
        expect(host.textContent).toContain(MEMBER_WRITES_A_TABLE_SENTENCE);
    });

    it('control: with a list kept, the tap opens Requests on its card, with a way back to the chats', async () => {
        params.now = { filter: 'requests' };
        net.answer = community({ getMessageRequests: ROSA_ASKS });
        await renderIn('en');

        expect(host.textContent).toContain('1 person wants to message you');
        expect(host.textContent).not.toContain(MEMBER_WRITES_A_TABLE_SENTENCE);
        await click(buttonWithText('‹ Back to chats'), 'Back to chats');
        expect(host.textContent).toContain(MEMBER_WRITES_A_TABLE_SENTENCE);
    });

    // Review of #3508, F2, on the phone: the header's unread icon, tapped there, left the requests showing.
    it('the unread icon tapped while the requests show goes to the chats', async () => {
        params.now = { filter: 'requests' };
        net.answer = community({ getMessageRequests: ROSA_ASKS });
        await renderIn('en');
        expect(host.textContent).toContain('1 person wants to message you');
        params.now = { view: 'messages', filter: 'unread' };
        await renderIn('en');
        expect(host.textContent).not.toContain('1 person wants to message you');
        // The unread chats: Kofi's has two.
        expect(host.textContent).toContain('Kofi');
    });
});

// Review of #3508, F1, on the phone: the screen's search reads the titles of what the two people hold in trust.
describe('Talk\'s search by listing title', () => {
    it('finds the chat whose deal is on that listing, though the chat names none', async () => {
        net.answer = community({
            getConversations: CONVERSATIONS.map((c) => ({ ...c, postId: null, postTitle: null, dealTitles: c.id === 'c-ivo' ? ['Box of lemons'] : [] })),
            getActionableDeals: [],
        });
        await renderIn('en');
        const box = byLabel('Search chats, posts, partners') as HTMLInputElement;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'LEMON');
            box.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await settle(4);
        expect(host.textContent).toContain('Ivo');
        for (const other of ['Kofi', 'Mia', 'Zoe', 'Ola', 'Una']) expect(host.textContent, other).not.toContain(other);
    });
});

// ── Deals S7: the chip counts the deals whose step is the member's, as the web's does (#2607 deciding pass, Decision 2) ──
describe("Talk's per-person chip counts the deals that need the member (core's dealsNeedingMe)", () => {
    const deal = (txId: string, conversationId: string, action: string) => ({ txId, conversationId, action, postTitle: `Deal ${txId}`, peerPubkey: 'x', peerCallsign: 'X', credits: 5 });
    /** The row of one conversation: the chat's button holding its person's name. */
    const rowOf = (name: string) => Array.from(host.querySelectorAll('button')).find((b) => b.getAttribute('role') !== 'radio' && b.textContent?.includes(name)) ?? null;

    it('Beans to release say so; a request to answer makes it Action Required; a review alone is told apart; a deal waiting on the other side adds nothing', async () => {
        net.answer = community({
            getActionableDeals: [
                // Kofi: one release.
                deal('t1', 'c-kofi', 'release'),
                // Mia: two releases and a request to answer, and a review beside them (not counted).
                deal('t2', 'c-mia', 'release'), deal('t3', 'c-mia', 'release'), deal('t4', 'c-mia', 'answer'), deal('t5', 'c-mia', 'review'),
                // Zoe: a review only.
                deal('t6', 'c-zoe', 'review'),
            ],
        });
        await renderIn('en');
        const kofi = rowOf('Kofi')!.textContent!;
        const mia = rowOf('Mia')!.textContent!;
        const zoe = rowOf('Zoe')!.textContent!;
        expect(kofi).toContain('Release Beans (1)');
        expect(mia).toContain('Action Required (3)');
        expect(mia).not.toContain('Review Needed');
        expect(zoe).toContain('Review Needed (1)');
        // Ivo has none: his preview, not a chip.
        expect(rowOf('Ivo')!.textContent).not.toMatch(/Release Beans|Action Required|Review Needed/);
    });

    it('a request to answer is a card in the Action Required section, in core\'s words', async () => {
        net.answer = community({ getActionableDeals: [deal('t4', 'c-mia', 'answer')] });
        await renderIn('en');
        expect(host.textContent).toContain('Waiting on you: answer');
        expect(host.textContent).not.toContain('Fulfill Order');
    });
});

// ── S1.4 Cross-community messages waiting (design R6) ──
describe('Cross-community unread notices at top of Chat (design R6)', () => {
    beforeEach(() => {
        openNoticeCalls.calls = [];
        store.map.delete('beanpool_notice_counts');
        store.map.delete('beanpool_saved_nodes');
        store.map.set('beanpool_anchor_url', 'https://mullum.example');
    });

    it('renders singular notice and opens the community on tap', async () => {
        store.map.set('beanpool_notice_counts', JSON.stringify({
            'https://castlemaine.example': { n: 1, seen: {} },
        }));
        store.map.set('beanpool_saved_nodes', JSON.stringify([
            { url: 'https://castlemaine.example', name: 'Castlemaine' },
        ]));
        await renderIn('en');

        const row = buttonWithText('1 new message in Castlemaine · Switch');
        expect(row).not.toBeNull();
        expect(row?.textContent).toBe('1 new message in Castlemaine · Switch');
        await click(row, 'Castlemaine notice row');
        expect(openNoticeCalls.calls.length).toBe(1);
        expect(openNoticeCalls.calls[0].url).toBe('https://castlemaine.example');
    });

    it('renders plural notice when multiple messages wait', async () => {
        store.map.set('beanpool_notice_counts', JSON.stringify({
            'https://castlemaine.example': { n: 3, seen: {} },
        }));
        store.map.set('beanpool_saved_nodes', JSON.stringify([
            { url: 'https://castlemaine.example', name: 'Castlemaine' },
        ]));
        await renderIn('en');

        const row = buttonWithText('3 new messages in Castlemaine · Switch');
        expect(row).not.toBeNull();
        expect(row?.textContent).toBe('3 new messages in Castlemaine · Switch');
    });

    it('notice row is disabled and does not re-enter when a switch is in flight', async () => {
        store.map.set('beanpool_notice_counts', JSON.stringify({
            'https://castlemaine.example': { n: 1, seen: {} },
        }));
        store.map.set('beanpool_saved_nodes', JSON.stringify([
            { url: 'https://castlemaine.example', name: 'Castlemaine' },
        ]));

        let resolveSwitch: () => void;
        const pendingSwitch = new Promise<void>((r) => { resolveSwitch = r; });
        const { openNoticeIn } = await import('../push-notice-switch');
        vi.mocked(openNoticeIn).mockImplementationOnce(async (url: string, id: string | null, route: any) => {
            openNoticeCalls.calls.push({ url, id, route });
            await pendingSwitch;
            return 'switched';
        });

        await renderIn('en');

        const row = buttonWithText('1 new message in Castlemaine · Switch') as HTMLButtonElement;
        expect(row).not.toBeNull();
        expect(row.disabled).toBe(false);

        // First click triggers switch
        await act(async () => {
            row.click();
        });
        expect(openNoticeCalls.calls.length).toBe(1);
        expect(row.disabled).toBe(true);

        // Second click while in flight does not call openNoticeIn again
        await act(async () => {
            row.click();
        });
        expect(openNoticeCalls.calls.length).toBe(1);

        // Switch completes
        await act(async () => {
            resolveSwitch!();
        });
        await settle();
        expect(row.disabled).toBe(false);
    });

    // PR #2772 review, finding 6: a tap that moved nothing says so, and one that moved something says nothing.
    for (const result of ['held', 'failed'] as const) {
        it(`a tap that came back ${result} says so under the rows, in words`, async () => {
            store.map.set('beanpool_notice_counts', JSON.stringify({ 'https://castlemaine.example': { n: 1, seen: {} } }));
            store.map.set('beanpool_saved_nodes', JSON.stringify([{ url: 'https://castlemaine.example', name: 'Castlemaine' }]));
            const { openNoticeIn } = await import('../push-notice-switch');
            vi.mocked(openNoticeIn).mockImplementationOnce(async () => result);
            await renderIn('en');
            expect(host.querySelector('[data-testid="other-community-note"]')).toBeNull();
            await click(buttonWithText('1 new message in Castlemaine · Switch'), 'Castlemaine notice row');
            await settle();
            expect(host.querySelector('[data-testid="other-community-note"]')?.textContent).toBe('Something went wrong. Try again in a moment.');
            // And the row is there to press again.
            expect((buttonWithText('1 new message in Castlemaine · Switch') as HTMLButtonElement).disabled).toBe(false);
        });
    }

    it('a tap that switched says nothing', async () => {
        store.map.set('beanpool_notice_counts', JSON.stringify({ 'https://castlemaine.example': { n: 1, seen: {} } }));
        store.map.set('beanpool_saved_nodes', JSON.stringify([{ url: 'https://castlemaine.example', name: 'Castlemaine' }]));
        await renderIn('en');
        await click(buttonWithText('1 new message in Castlemaine · Switch'), 'Castlemaine notice row');
        await settle();
        expect(host.querySelector('[data-testid="other-community-note"]')).toBeNull();
    });

    it('a community with alerts off has no row, even with a number still written for it', async () => {
        store.map.set('beanpool_notice_counts', JSON.stringify({ 'https://castlemaine.example': { n: 4, seen: {} } }));
        store.map.set('beanpool_saved_nodes', JSON.stringify([{ url: 'https://castlemaine.example', name: 'Castlemaine' }]));
        store.map.set('beanpool_push_alerts_off', JSON.stringify(['https://castlemaine.example']));
        await renderIn('en');
        expect(buttonWithText('4 new messages in Castlemaine · Switch')).toBeNull();
        store.map.delete('beanpool_push_alerts_off');
    });
});
