// @vitest-environment jsdom
/**
 * The Chat tab's new top (slice T0; scratch/fable-design/DESIGN-forums-messaging-joint-fable.md §2.1, Marty's answers to
 * questions 1 and 3): app/(tabs)/chats.tsx rendered for real, on a phone 320 dp wide and 569 dp tall with text at 1.3x.
 *
 * - Where the community's forum is on (`features.forum`), the Chats · Forum switch takes the big "Chat" title's place, and
 *   under Chats nothing moves: Messages · Groups · People, the search row, the conversations.
 * - The Forum side is the forum's own pane (slice F3 filled it): no chat list, no search, no Messages · Groups · People.
 * - Where the owners switched it off, or the server is from before the forum, there is no switch: the title "Chat", as before.
 * - **No height added** (the design's own claim, "T0's render test at 320 x 569 x 1.3 is the proof"): the switch's row is no
 *   taller than the title's row it replaces, read from the styles the screen really draws with, small screen or not.
 * - Both names fit their half of the row in every language, shrinking no further than the switch allows.
 * - The pull on the chat list and on Groups (slice P1, S10): each reads what its pane shows, its spinner turning until then.
 *
 * React Native's host components are plain tags carrying their accessibility props and the few layout props the checks read
 * (copied from talk-words-render.test.ts, with the tab roles and each row's height parts added).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
/** The platform the screen is drawn for: Android unless a test says iOS. */
const platform = vi.hoisted(() => ({ os: 'android' as 'android' | 'ios' }));
/** The phone the screen is drawn for: 320 × 569 dp with 1.3x text unless a test says otherwise. */
const device = vi.hoisted(() => ({ width: 320, fontScale: 1.3 }));
/** Android's Back listeners, oldest first (utils/use-in-screen-back.ts adds one while a page inside the screen shows). */
const androidBack = vi.hoisted(() => ({ listeners: [] as Array<() => boolean> }));

vi.mock('react-native', () => {
    const roles: Record<string, string> = { header: 'heading', button: 'button', link: 'link', radio: 'radio', alert: 'alert', progressbar: 'progressbar', tab: 'tab', tablist: 'tablist' };
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(4).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, accessibilityLabel, accessibilityHint, accessibilityRole, accessibilityState, testID, placeholder, numberOfLines, ellipsizeMode, adjustsFontSizeToFit, minimumFontScale, maxFontSizeMultiplier, horizontal, onLayout, value, onChangeText, disabled } = props;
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
        if (ellipsizeMode) attrs['data-ellipsize'] = ellipsizeMode;
        if (adjustsFontSizeToFit) attrs['data-shrinks'] = 'true';
        if (minimumFontScale !== undefined) attrs['data-min-scale'] = String(minimumFontScale);
        if (maxFontSizeMultiplier !== undefined) attrs['data-max-scale'] = String(maxFontSizeMultiplier);
        if (accessibilityState?.selected !== undefined) attrs['aria-selected'] = String(!!accessibilityState.selected);
        if (horizontal) attrs['data-horizontal'] = 'true';
        const s = flat(props.style);
        if (s.flexWrap) attrs['data-wrap'] = s.flexWrap;
        if (typeof s.fontSize === 'number') attrs['data-font'] = String(s.fontSize);
        // What Yoga lays a row out from: read by the sub-nav's 320 dp check.
        const layout: Record<string, unknown> = {};
        for (const k of ['flex', 'flexGrow', 'flexShrink', 'flexBasis', 'padding', 'paddingHorizontal', 'marginHorizontal', 'borderWidth']) if (s[k] !== undefined) layout[k] = s[k];
        if (Object.keys(layout).length) attrs['data-layout'] = JSON.stringify(layout);
        // What a row's height is made of: read by the frame's no-added-height check.
        const box: Record<string, unknown> = {};
        for (const k of ['minHeight', 'height', 'marginTop', 'marginBottom', 'paddingTop', 'paddingBottom', 'paddingVertical', 'lineHeight', 'position']) if (s[k] !== undefined) box[k] = s[k];
        if (Object.keys(box).length) attrs['data-box'] = JSON.stringify(box);
        return createElement(tag, attrs, children);
    };
    const listener = () => ({ remove() {} });
    const FlatList = ({ data, renderItem, keyExtractor, ListHeaderComponent, ListFooterComponent, ListEmptyComponent, refreshControl }: Record<string, any>) => createElement('div', null,
        refreshControl,
        ListHeaderComponent,
        (data ?? []).length
            ? data.map((item: any, index: number) => createElement(Fragment, { key: keyExtractor ? keyExtractor(item, index) : index }, renderItem({ item, index })))
            : ListEmptyComponent,
        ListFooterComponent);
    class Value { constructor(public v = 0) {} setValue() {} setOffset() {} stopAnimation() {} interpolate() { return this; } addListener() { return ''; } removeListener() {} removeAllListeners() {} }
    const animation = () => ({ start(cb?: () => void) { cb?.(); }, stop() {} });
    return {
        Platform: { get OS() { return platform.os; }, select: (o: Record<string, unknown>) => o[platform.os] ?? o.default },
        Image: el('img'),
        Dimensions: { get: () => ({ width: device.width, height: 569, scale: 1.5, fontScale: device.fontScale }) },
        FlatList,
        Animated: {
            FlatList, View: el('div'), ScrollView: ({ refreshControl, children, ...rest }: Record<string, any>) => createElement(el('div'), rest, refreshControl, children), Value, event: () => () => {}, timing: animation, spring: animation, decay: animation,
            loop: () => ({ start() {}, stop() {} }), sequence: () => ({ start() {}, stop() {} }),
            diffClamp: () => new Value(), add: () => new Value(), multiply: () => new Value(), subtract: () => new Value(), modulo: () => new Value(),
        },
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), TextInput: el('input'),
        TouchableOpacity: el('button'), SafeAreaView: el('div'), 
        // The pull: pressed as the member's finger would, whether its spinner turns, and how far down it is drawn.
        RefreshControl: ({ refreshing, onRefresh, progressViewOffset }: Record<string, any>) => createElement('i', { 'data-testid': 'pull', 'data-refreshing': String(refreshing), 'data-offset': String(progressViewOffset ?? 0), onClick: () => onRefresh() }),
         ActivityIndicator: () => createElement('span', { 'data-spinner': 'true' }),
        Modal: ({ visible, children }: { visible: boolean; children?: unknown }) => (visible ? createElement('div', { 'data-modal': 'true' }, children as any) : null),
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {}, absoluteFillObject: {}, flatten: (s: unknown) => flat(s) },
        Alert: { alert: (title: string, body?: string, buttons?: Array<{ text?: string }>) => { alerts.said.push(title); if (body) alerts.said.push(body); for (const b of buttons ?? []) if (b.text) alerts.said.push(b.text); } },
        Share: { share: async () => ({}) },
        Linking: { openURL: async () => {}, openSettings: async () => {} },
        DeviceEventEmitter: { addListener: listener, emit() {} },
        AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
        // Android's Back: an open Settings or Chat page listens for it (utils/use-in-screen-back.ts). Kept, so a test can
        // press it as React Native does: the newest listener first.
        BackHandler: {
            addEventListener: (_: string, fn: () => boolean) => {
                androidBack.listeners.push(fn);
                return { remove() { androidBack.listeners = androidBack.listeners.filter((l) => l !== fn); } };
            },
        },
        AccessibilityInfo: { announceForAccessibility: () => {}, isScreenReaderEnabled: async () => false, isReduceMotionEnabled: async () => false, addEventListener: () => ({ remove() {} }) },
        Easing: { out: (f: unknown) => f, cubic: () => 0, ease: () => 0, inOut: (f: unknown) => f },
        Keyboard: { addListener: listener, dismiss() {} },
        LayoutAnimation: { configureNext() {}, create: () => ({}), Presets: { easeInEaseOut: {} } },
        I18nManager: { getConstants: () => ({ localeIdentifier: 'en_US' }), allowRTL: () => {}, forceRTL: () => {} },
        NativeModules: {},
        useWindowDimensions: () => ({ width: device.width, height: 569, scale: 1.5, fontScale: device.fontScale }),
    };
});
/** The Chat route's params, as expo-router keeps them for a mounted tab: a push or setParams changes them in place, and every
 *  screen reading them (Talk, and People inside it) draws again. */
const params = vi.hoisted(() => ({ now: {} as Record<string, string>, heard: new Set<() => void>() }));
const setRouteParams = vi.hoisted(() => (next: Record<string, string>) => { params.now = next; for (const draw of [...params.heard]) draw(); });
/** Who listens for the tab bar's own tap (components/PageTitle useTabRetapScrollTop): the tap test fires it as the bar does. */
const tabPress = vi.hoisted(() => ({ heard: new Set<() => void>() }));
/** Every router.push this file's screens made: a held direct chat opens in place by one (slice S2). */
const pushes = vi.hoisted(() => ({ calls: [] as unknown[] }));
vi.mock('expo-router', async () => {
    const { useEffect: effect, useSyncExternalStore } = await import('react');
    const listen = (draw: () => void) => { params.heard.add(draw); return () => { params.heard.delete(draw); }; };
    return {
        router: {
            push(to: unknown) { pushes.calls.push(to); }, navigate() {}, replace() {}, back() {}, canGoBack: () => true,
            setParams: (p: Record<string, string>) => setRouteParams({ ...params.now, ...p }),
        },
        useFocusEffect: (cb: () => void | (() => void)) => effect(() => cb(), [cb]),
        useNavigation: () => ({
            addListener: (event: string, cb: () => void) => {
                if (event !== 'tabPress') return () => {};
                tabPress.heard.add(cb);
                return () => { tabPress.heard.delete(cb); };
            },
            isFocused: () => true,
        }),
        useLocalSearchParams: () => useSyncExternalStore(listen, () => params.now),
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
// Message requests' pane, drawn as it is, with what Chat hands it kept for a row to read (#3309 review N4 C3).
const pane = vi.hoisted(() => ({ last: null as null | Record<string, any> }));
vi.mock('../../components/MessageRequestsPane', async (orig) => {
    const real = await orig<typeof import('../../components/MessageRequestsPane')>();
    return { ...real, MessageRequestsPane: (props: Record<string, any>) => { pane.last = props; return createElement(real.MessageRequestsPane as any, props); } };
});
/** What a community this phone asked to join answers its signed status read with (utils/knock.ts); by its origin. */
const knockReads = vi.hoisted(() => ({ answers: new Map<string, () => Promise<Response>>() }));
vi.mock('../node-post', () => ({
    signedGet: (origin: string) => knockReads.answers.get(origin)?.() ?? new Promise(() => {}), signedPost: () => new Promise(() => {}),
    anchorUrl: async () => store.map.get('beanpool_anchor_url') ?? null,
}));
/** The keys this account blocked, as Talk's lists read them: none unless a test says so. */
const blocks = vi.hoisted(() => ({ talk: [] as string[] }));
vi.mock('../blocklist', () => ({
    getBlockedUsers: async () => blocks.talk, BLOCKLIST_UPDATED_EVENT: 'blocklist_updated',
    // The held across list's block filter (held-chats.ts heldOutsideChatsShown, slice S4).
    isUserBlocked: async (key: string) => blocks.talk.includes(key),
    blockUser: async (key: string) => { outside.blocked.push(key); return true; },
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
vi.mock('../db', async () => (await import('./net-spy-db')).dbStandIn(net.calls, (name, args) => net.answer?.(name, args)));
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

import { CHAT_SIDES, PUSH_NOTICE_KINDS, pseudoLocalise, setLanguage, t, type PushNoticeKind, type UiLang } from '@beanpool/core';
import { followTap, noticeRoute, UNREAD_NOTICE_TYPE, type NoticeRoute } from '../push-notice-check';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LanguageProvider } from '../../components/LanguageProvider';
import { yourGroupsStore } from '../../components/useYourGroups';
// People asks where the member is to end a Show credit visit (utils/people-visit.ts; its own test and people-show-credit-visit-render.test.ts): nothing here leaves the tab.
vi.mock('../people-visit', () => ({ usePeopleVisitEnds: () => 0 }));
/**
 * Chats with people in other communities, kept on this phone (utils/outside-chat-store.ts): none unless a test puts some. The
 * tab lists them through the real outside-mail.ts chatsShown; `blocked`, the keys this account blocked.
 */
const outside = vi.hoisted(() => ({
    chats: [] as any[], blocked: [] as string[], chat: null as any, lines: [] as any[], changes: [] as any[], sent: [] as any[],
    reported: [] as Array<{ lineId: string; reason: string }>, decided: [] as string[],
}));
vi.mock('../outside-chat-live', () => ({
    OUTSIDE_CHATS_UPDATED: 'outside_chats_updated',
    OUTSIDE_SEND_MS: 10_000,
    outsideErrorWords: (e: unknown) => String((e as Error)?.message ?? e),
    syncOutsideMailNow: async () => null,
    // The other communities' across mail (slice S4): nothing held here.
    syncHeldMailNow: async () => 0,
    // Block from an across chat (#3310 r3 F1): where it goes is outside-chat-in-place-render.test.ts's.
    blockFromAcross: async (_where: unknown, key: string) => { outside.blocked.push(key); },
    outsideContext: async () => ({
        identity: { publicKey: 'me-key' },
        store: {
            chats: async () => outside.chats, chat: async () => outside.chat, lines: async () => outside.lines, changes: async () => outside.changes,
            decide: async (_me: string, _id: string, state: string) => { outside.decided.push(state); },
        },
        isBlocked: async (key: string) => outside.blocked.includes(key),
    }),
}));
// A change to a line (X6) as the outside chat screen sends it: recorded here; the round itself is outside-mail.test.ts's.
vi.mock('../outside-mail', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../outside-mail')>()),
    sendOutsideChange: async (_ctx: unknown, chatId: string, c: unknown) => { outside.sent.push({ chatId, ...(c as object) }); },
    // A report of their line (X5) as the screen makes it: recorded here; what it sends is outside-mail.test.ts's.
    reportOutsideLine: async (_ctx: unknown, lineId: string, reason: string) => { outside.reported.push({ lineId, reason }); },
}));
import ChatsScreen from '../../app/(tabs)/chats';
import { HELD_QUIET_REFRESH_MS } from '../held-chats';
import OutsideChatScreen from '../../app/outside-chat/[id]';

const NODE = 'https://riverside.example';
const now = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const CONVERSATIONS = [
    { id: 'c-kofi', type: 'dm', peer: 'Kofi', peerPubkey: 'kofi-key', lastMessage: 'see you at the hall', lastMessageFromApp: false, rawTimestamp: iso(now - 60_000), unread: 1 },
];

type Answers = Record<string, unknown>;
function community(over: Answers = {}): (name: string, args: unknown[]) => Promise<unknown> | undefined {
    const answers: Answers = {
        getConversations: CONVERSATIONS, getActionableDeals: [], syncMessages: undefined, getFriendsLocal: [],
        fetchYourGroups: { items: [], totalUnread: 0 }, fetchAddedYou: { addedYou: [], more: 0 }, getRecentChatMembers: [],
        getDb: { getAllAsync: async () => [], getFirstAsync: async () => null, runAsync: async () => ({}) },
        ...over,
    };
    return (name) => {
        if (!(name in answers)) return undefined;
        const a = answers[name];
        return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
    };
}
function rememberProfile(features: Record<string, unknown>) {
    store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile: 'local', features, checkedAt: new Date().toISOString() } }));
}
const LOCAL = { beans: true, escrow: true, invites: true, knocks: true, showcase: false };
/** A local community as a 1.4.x server says it: its forum on, members only (Marty's answer to question 3, 14 Nov 2026). */
const WITH_FORUM = { ...LOCAL, forum: true };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    Object.assign(device, { width: 320, fontScale: 1.3 });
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
    yourGroupsStore.reset();
    outside.chats = [];
    outside.blocked = [];
    outside.chat = null;
    outside.lines = [];
    outside.changes = [];
    outside.sent = [];
    outside.reported = [];
    outside.decided = [];
    blocks.talk = [];
    openNoticeCalls.calls.length = 0;
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 404 })) as typeof fetch;
});
afterEach(() => { act(() => root.unmount()); host.remove(); setLanguage('en'); });

const settle = async (n = 8) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function renderIn(lang: UiLang) {
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: lang }, createElement(ChatsScreen)) as any); });
    await settle();
}
/** A new screen, as opening the tab again would draw it (the profile is read when the screen comes into focus). */
async function reopenIn(lang: UiLang) {
    act(() => root.unmount());
    root = createRoot(host);
    await renderIn(lang);
}
/** A way in from elsewhere pushing the Chat tab with these params while the tab stays mounted (a notice, Home's "All N
 *  groups", the needs-you rows). */
const pushChat = async (next: Record<string, string>) => {
    await act(async () => { setRouteParams({ ...next }); });
    await settle(4);
};
/** A notice's route pushed onto the mounted tab: its query becomes the tab's params, as expo-router's jump to a tab (JUMP_TO)
 *  replaces them, so a route with no query leaves the tab with none. */
const pushRoute = async (route: NoticeRoute) => {
    const [where, query = ''] = route.split('?');
    expect(where, route).toBe('/(tabs)/chats');
    await pushChat(Object.fromEntries(new URLSearchParams(query)));
};
/** The tab bar's own tap on the Chat tab while it shows: tabPress, then the same route with its params as they are (the bar's
 *  CommonActions.navigate(route)), so nothing in them changes. */
const tapTab = async () => {
    await act(async () => { for (const heard of [...tabPress.heard]) heard(); setRouteParams(params.now); });
    await settle(4);
};
const click = async (el: Element | null, what: string) => {
    expect(el, what).not.toBeNull();
    await act(async () => { (el as HTMLElement).click(); });
    await settle(4);
};

const tablist = () => host.querySelector('[role="tablist"]');
const tabs = () => Array.from(host.querySelectorAll('[role="tab"]'));
const side = (name: string) => tabs().find((tb) => tb.getAttribute('aria-label') === name) ?? null;
const selected = (els: Element[]) => els.map((el) => el.getAttribute('aria-selected'));
const radios = () => Array.from(host.querySelectorAll('[role="radio"]'));
const radio = (name: string) => radios().find((r) => r.querySelector('span')?.textContent === name) ?? null;
/** The big title "Chat" (components/PageTitle), however many other headings a pane draws. */
const chatTitle = () => Array.from(host.querySelectorAll('[role="heading"]')).find((h) => h.textContent === 'Chat') ?? null;
const forumPane = () => host.querySelector('[data-testid="forum-pane"]');
/** The search box, by its label: its placeholder is the one that fits its width (walk-s6: "Search" at 320 dp × 1.3). */
const search = () => host.querySelector('input[aria-label="Search chats, posts, partners"]');

describe('the pull on Chat (slice P1, S10): its spinner turns until what the pane shows has been read', () => {
    const spinner = () => host.querySelector('[data-testid="pull"]');
    const spins = () => spinner()?.getAttribute('data-refreshing') === 'true';
    const pull = async () => { await act(async () => { (spinner() as HTMLElement).click(); }); await settle(4); };
    const called = (name: string) => net.calls.filter((c) => c === `db.${name}`).length;
    /** The node client as `community` answers, but `name` waits for the test to end it. */
    const holding = (name: string) => {
        let end!: (v: unknown) => void;
        const wait = new Promise<unknown>((r) => { end = r; });
        const base = net.answer!;
        net.answer = (call, args) => (call === name ? wait : base(call, args));
        return async (v: unknown) => { await act(async () => { end(v); }); await settle(4); };
    };

    beforeEach(() => { rememberProfile(LOCAL); });

    it('the chat list: asks the node for the chats again, and turns until they are read and drawn', async () => {
        await renderIn('en');
        expect(host.textContent).toContain('Kofi');
        expect(spins(), 'no spinner before a pull').toBe(false);
        const before = called('syncMessages');
        const end = holding('syncMessages');
        await pull();
        expect(called('syncMessages')).toBe(before + 1);
        expect(spins()).toBe(true);
        // A second pull while it runs asks nothing more.
        await pull();
        expect(called('syncMessages')).toBe(before + 1);
        const base = net.answer!;
        net.answer = (name, args) => (name === 'getConversations' ? Promise.resolve([{ ...CONVERSATIONS[0], id: 'c-mia', peer: 'Mia', peerPubkey: 'mia-key' }]) : base(name, args));
        await end(true);
        expect(spins()).toBe(false);
        expect(host.textContent, 'the new chat is drawn').toContain('Mia');
    });

    it('the chat list: a read that never got through ends the spinner and keeps the chats there were', async () => {
        await renderIn('en');
        const end = holding('syncMessages');
        await pull();
        await end(false);
        expect(spins()).toBe(false);
        expect(host.textContent).toContain('Kofi');
    });

    it('the chat list with no chats yet pulls too', async () => {
        net.answer = community({ getConversations: [] });
        await renderIn('en');
        expect(host.textContent).toContain('No conversations yet.');
        const before = called('syncMessages');
        await pull();
        expect(called('syncMessages')).toBe(before + 1);
        expect(spins()).toBe(false);
    });

    // It was fixed to off: a pull that read the list showed nothing (S10).
    for (const [how, ended] of [['answers', { items: [], totalUnread: 0 }], ['fails', Promise.reject(new Error('Could not reach the node.'))]] as Array<[string, unknown]>) {
        if (ended instanceof Promise) ended.catch(() => {});
        it(`Groups: turns until the groups' read ${how}`, async () => {
            await renderIn('en');
            await click(radio('Groups'), 'Groups');
            expect(spins()).toBe(false);
            const before = called('fetchYourGroups');
            const end = holding('fetchYourGroups');
            await pull();
            expect(called('fetchYourGroups')).toBe(before + 1);
            expect(spins()).toBe(true);
            await end(ended);
            expect(spins()).toBe(false);
        });
    }

    it('Groups: Try again after a list that couldn\'t be read is the same pull', async () => {
        net.answer = community({ fetchYourGroups: new Error('Could not reach the node.') });
        await renderIn('en');
        await click(radio('Groups'), 'Groups');
        const again = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Try again') ?? null;
        const end = holding('fetchYourGroups');
        await click(again, 'Try again');
        expect(spins()).toBe(true);
        await end({ items: [], totalUnread: 0 });
        expect(spins()).toBe(false);
        expect(host.textContent).not.toContain('Could not reach the node.');
    });
});

describe('the Chat tab where the forum is on: Chats · Forum in the title\'s place', () => {
    it('opens on Chats: the switch, then Messages · Groups · People, the search row and the conversations, and no title', async () => {
        rememberProfile(WITH_FORUM);
        await renderIn('en');
        expect(tablist()?.getAttribute('aria-label')).toBe('Chat');
        expect(tabs().map((tb) => tb.textContent)).toEqual(['Chats', 'Forum']);
        expect(selected(tabs())).toEqual(['true', 'false']);
        expect(chatTitle()).toBeNull();
        // Under Chats nothing moves.
        expect(radios().map((r) => r.querySelector('span')?.textContent)).toEqual(['Messages', 'Groups', 'People']);
        expect(search()).not.toBeNull();
        // At 320 dp × 1.3 the long words would be cut ("Search ch" on the walk): the short one, whole.
        expect(search()!.getAttribute('placeholder')).toBe('Search');
        expect(host.textContent).toContain('Kofi');
        expect(forumPane()).toBeNull();
        // Above Messages · Groups · People, where the title was; the smoke flow's selector stays on the tab's top.
        expect(tablist()!.compareDocumentPosition(radios()[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(host.querySelector('[data-testid="page-title-talk"]')).toBe(tablist());
    });

    it('Forum: the forum\'s pane under the switch, with no chat list, search or Messages · Groups · People; Chats brings them back', async () => {
        rememberProfile(WITH_FORUM);
        await renderIn('en');
        await click(side('Forum'), 'Forum');
        expect(selected(tabs())).toEqual(['false', 'true']);
        expect(forumPane()).not.toBeNull();
        // Slice F3 filled it: the forum's own list (its sections and its topics), none of the chat's parts.
        expect(forumPane()!.querySelector('[data-testid="forum-section-pick"]')).not.toBeNull();
        expect(forumPane()!.querySelector('[data-testid="forum-topics"]')).not.toBeNull();
        expect(radios()).toEqual([]);
        expect(search()).toBeNull();
        expect(host.textContent).not.toContain('Kofi');
        expect(chatTitle()).toBeNull();
        await click(side('Chats'), 'Chats');
        expect(selected(tabs())).toEqual(['true', 'false']);
        expect(radios().length).toBe(3);
        expect(search()).not.toBeNull();
        expect(host.textContent).toContain('Kofi');
        expect(forumPane()).toBeNull();
    });

    it('Groups and People keep the switch on top, in the title\'s place', async () => {
        rememberProfile(WITH_FORUM);
        await renderIn('en');
        for (const name of ['Groups', 'People']) {
            await click(radio(name), name);
            expect(radio(name)?.getAttribute('aria-selected'), name).toBe('true');
            expect(tabs().map((tb) => tb.textContent), name).toEqual(['Chats', 'Forum']);
            expect(selected(tabs()), name).toEqual(['true', 'false']);
            expect(chatTitle(), name).toBeNull();
            expect(tablist()!.compareDocumentPosition(radios()[0]) & Node.DOCUMENT_POSITION_FOLLOWING, name).toBeTruthy();
        }
    });

    it('a way into Chat that names a pane (a notice, the header\'s icons) lands on Chats from the Forum side', async () => {
        rememberProfile(WITH_FORUM);
        await renderIn('en');
        await click(side('Forum'), 'Forum');
        params.now = { view: 'groups' };
        await renderIn('en');
        expect(selected(tabs())).toEqual(['true', 'false']);
        expect(forumPane()).toBeNull();
        expect(radio('Groups')?.getAttribute('aria-selected')).toBe('true');

        await click(side('Forum'), 'Forum');
        params.now = { filter: 'unread' };
        await renderIn('en');
        expect(selected(tabs())).toEqual(['true', 'false']);
        expect(forumPane()).toBeNull();
    });

    it('the same pane pushed again after a Forum tap lands on Chats again: the view is taken once read (Home\'s "All N groups" twice)', async () => {
        rememberProfile(WITH_FORUM);
        await renderIn('en');
        const names: Record<string, string> = { groups: 'Groups', people: 'People', messages: 'Messages' };
        const left: string[] = [];
        // Each pushed twice, a Forum tap before each push: the second push carries exactly what the first did.
        for (const [i, view] of ['groups', 'groups', 'people', 'people', 'messages', 'messages'].entries()) {
            await click(side('Forum'), 'Forum');
            expect(forumPane(), `${view} #${i}: on the Forum before the push`).not.toBeNull();
            await pushChat({ view });
            expect(selected(tabs()), `${view} #${i}`).toEqual(['true', 'false']);
            expect(forumPane(), `${view} #${i}`).toBeNull();
            expect(radio(names[view])?.getAttribute('aria-selected'), `${view} #${i}`).toBe('true');
            left.push(params.now.view);
        }
        // Taken each time: the next push of the same view is a change again.
        expect(left).toEqual(['', '', '', '', '', '']);
    });

    it('the phone\'s own "messages waiting" notice, tapped after a Forum tap, lands on Chats, on Messages, each time (review of #3146)', async () => {
        rememberProfile(WITH_FORUM);
        await renderIn('en');
        await click(radio('Groups'), 'Groups');
        const went: NoticeRoute[] = [];
        for (const i of [1, 2]) {
            await click(side('Forum'), 'Forum');
            expect(forumPane(), `tap ${i}: on the Forum before it`).not.toBeNull();
            // The notice the app posts itself when messages wait at a community it keeps (utils/other-communities-unread.ts),
            // here the one in use, so no switch: followTap hands its route to the router, as services/push-notifications.ts does.
            await followTap({ identifier: `n${i}`, remote: false, title: 'BeanPool', body: 'x', data: { type: UNREAD_NOTICE_TYPE, url: NODE } }, {
                storage: AsyncStorage, account: ME,
                openIn: async () => { throw new Error('the community in use needs no switch'); },
            }, (route) => { went.push(route); });
            expect(went, `tap ${i}`).toHaveLength(i);
            await pushRoute(went[i - 1]);
            expect(selected(tabs()), `tap ${i}`).toEqual(['true', 'false']);
            expect(forumPane(), `tap ${i}`).toBeNull();
            expect(radio('Messages')?.getAttribute('aria-selected'), `tap ${i}`).toBe('true');
            expect(host.textContent, `tap ${i}`).toContain('Kofi');
        }
    });

    it('a Chat tab notice whose details never came (every kind for the Chat tab), tapped or opened from the bell from the other side, lands at its chat\'s pane, or on the Forum for the forum\'s (review of #3146, slice F5)', async () => {
        rememberProfile(WITH_FORUM);
        await renderIn('en');
        // A person's message is listed under Messages; group, enterprise and event chats under Groups; the forum's notices are
        // the Forum side's.
        const pane: Record<string, 'Messages' | 'Groups' | 'Forum'> = {
            'chat.message': 'Messages', 'chat.group': 'Groups', 'chat.mention': 'Groups', 'group.lead': 'Groups',
            'forum.reply': 'Forum', 'forum.mention': 'Forum', 'forum.first-look': 'Forum', 'forum.first-look-answer': 'Forum', 'forum.learn-ask': 'Forum',
        };
        const chatKinds = (Object.keys(PUSH_NOTICE_KINDS) as PushNoticeKind[]).filter((k) => PUSH_NOTICE_KINDS[k].tab === 'chats');
        expect(chatKinds.sort()).toEqual(Object.keys(pane).sort());
        // Each from the other side (and, for Chats, the other pane) first, so the landing is the route's doing.
        for (const kind of [...chatKinds, ...chatKinds]) {
            if (pane[kind] === 'Forum') {
                if (forumPane()) await click(side('Chats'), 'Chats');
                await click(radio('Groups'), 'Groups');
                expect(forumPane(), `${kind}: on Chats before it`).toBeNull();
            } else {
                await click(radio(pane[kind] === 'Groups' ? 'Messages' : 'Groups'), 'the other pane');
                await click(side('Forum'), 'Forum');
                expect(forumPane(), `${kind}: on the Forum before it`).not.toBeNull();
            }
            // What followTap lands on when the community's answer timed out, and the bell's Open (components/NeedsYouIcons.tsx).
            await pushRoute(noticeRoute(kind, null));
            if (pane[kind] === 'Forum') {
                expect(selected(tabs()), kind).toEqual(['false', 'true']);
                expect(forumPane(), kind).not.toBeNull();
                // The Chats side kept its pane: back on Chats, Groups as the member left it.
                await click(side('Chats'), 'Chats');
                expect(radio('Groups')?.getAttribute('aria-selected'), kind).toBe('true');
            } else {
                expect(selected(tabs()), kind).toEqual(['true', 'false']);
                expect(forumPane(), kind).toBeNull();
                expect(radio(pane[kind])?.getAttribute('aria-selected'), kind).toBe('true');
            }
        }
    });

    it('the same Forum pushed again after a Chats tap lands on the Forum again: the view is taken once read (slice F5)', async () => {
        rememberProfile(WITH_FORUM);
        await renderIn('en');
        const left: string[] = [];
        for (const i of [1, 2, 3]) {
            if (forumPane()) await click(side('Chats'), 'Chats');
            expect(forumPane(), `#${i}: on Chats before the push`).toBeNull();
            await pushChat({ view: 'forum' });
            expect(selected(tabs()), `#${i}`).toEqual(['false', 'true']);
            expect(forumPane(), `#${i}`).not.toBeNull();
            left.push(params.now.view);
        }
        expect(left).toEqual(['', '', '']);
    });

    it('the tab\'s own tap keeps the side the member chose: Forum stays Forum, before and after a way in took the view', async () => {
        rememberProfile(WITH_FORUM);
        await renderIn('en');
        await click(side('Forum'), 'Forum');
        await tapTab();
        expect(tabPress.heard.size, 'the screen listens for the tab bar\'s tap').toBeGreaterThan(0);
        expect(selected(tabs())).toEqual(['false', 'true']);
        expect(forumPane()).not.toBeNull();
        // A way in that named Messages, then the member's own Forum tap, then the tab's tap again: still Forum.
        await pushChat({ view: 'messages' });
        expect(selected(tabs())).toEqual(['true', 'false']);
        await click(side('Forum'), 'Forum');
        await tapTab();
        expect(selected(tabs())).toEqual(['false', 'true']);
        expect(forumPane()).not.toBeNull();
    });

    it('People\'s own views in the param (friends, community, invites) are left for People to read', async () => {
        rememberProfile(WITH_FORUM);
        await renderIn('en');
        await click(radio('People'), 'People');
        await pushChat({ view: 'invites' });
        expect(params.now.view).toBe('invites');
        expect(radio('People')?.getAttribute('aria-selected')).toBe('true');
    });

    it('in the pseudo-locale: the two names and the switch\'s spoken name came through t()', async () => {
        rememberProfile(WITH_FORUM);
        await renderIn('xx');
        const names = CHAT_SIDES.map((s) => t(s.label));
        expect(names).toEqual([pseudoLocalise('Chats'), pseudoLocalise('Forum')]);
        expect(tabs().map((tb) => tb.textContent)).toEqual(names);
        expect(tabs().map((tb) => tb.getAttribute('aria-label'))).toEqual(names);
        expect(tablist()?.getAttribute('aria-label')).toBe(pseudoLocalise('Chat'));
    });
});

/**
 * The Chat tab's own tap while it shows goes back to the chat list (WhatsApp's; Marty, 16 Nov: "clicking on chat in menu should
 * take you back to the main chat menu - not just need the tiny back arrow"). On the phone a chat, an outside chat, an event chat
 * and a forum topic are screens of their own over the tabs (app/chat, app/outside-chat, app/forum: the tab bar is out of sight
 * there, their back arrow is the way out), so what the tap can find open is inside the tab: Message requests. The side and the
 * pane the member picked stay, as the web's Chat in the menu keeps its side and its filter chip.
 *
 *   where the tab is            x  the Chat tab tapped  ->  shows
 */
describe('the Chat tab tapped while it shows: the chat list', () => {
    const ROSA_ASKS = { count: 1, conversations: [{ id: 'req-rosa', peerCallsign: 'Rosa', participants: [ME.publicKey, 'rosa-key'], request: { state: 'pending', from: 'rosa-key', at: iso(now - 60_000) } }] };
    const requestsPane = () => host.querySelector('[data-testid="message-requests"]');
    const requestsRow = () => host.querySelector('[data-testid="message-requests-row"]');
    const onTheChatList = (where: string) => {
        expect(requestsPane(), where).toBeNull();
        expect(search(), where).not.toBeNull();
        expect(host.textContent, where).toContain('Kofi');
        expect(radio('Messages')?.getAttribute('aria-selected'), where).toBe('true');
    };
    const PLACES: Array<{ where: string; go: () => Promise<void>; then: (where: string) => void }> = [
        { where: 'the chat list', go: async () => {}, then: onTheChatList },
        {
            where: 'Message requests',
            go: async () => {
                await click(requestsRow(), 'the Message requests row');
                expect(requestsPane(), 'requests open').not.toBeNull();
            },
            then: (where) => { onTheChatList(where); expect(requestsRow(), where).not.toBeNull(); },
        },
        {
            where: 'Groups', go: () => click(radio('Groups'), 'Groups'),
            then: (where) => { expect(radio('Groups')?.getAttribute('aria-selected'), where).toBe('true'); expect(selected(tabs()), where).toEqual(['true', 'false']); },
        },
        {
            where: 'the Forum', go: () => click(side('Forum'), 'Forum'),
            then: (where) => { expect(selected(tabs()), where).toEqual(['false', 'true']); expect(forumPane(), where).not.toBeNull(); },
        },
    ];
    for (const place of PLACES) {
        it(`from ${place.where}`, async () => {
            rememberProfile(WITH_FORUM);
            net.answer = community({ getMessageRequests: ROSA_ASKS });
            await renderIn('en');
            await place.go();
            await tapTab();
            place.then(place.where);
            // A second tap changes nothing more.
            await tapTab();
            place.then(`${place.where}, tapped again`);
        });
    }

    it('where the forum is off too: Message requests closes to the chat list', async () => {
        rememberProfile(LOCAL);
        net.answer = community({ getMessageRequests: ROSA_ASKS });
        await renderIn('en');
        await click(requestsRow(), 'the Message requests row');
        expect(requestsPane()).not.toBeNull();
        await tapTab();
        onTheChatList('forum off');
    });

    it('a way in that names Requests still opens them (the header\'s icon), after a tap', async () => {
        rememberProfile(WITH_FORUM);
        net.answer = community({ getMessageRequests: ROSA_ASKS });
        await renderIn('en');
        await tapTab();
        await pushChat({ filter: 'requests' });
        expect(requestsPane()).not.toBeNull();
    });
});

/**
 * Android's Back in Chat (sweep 23 Dec, A2; #3455 review): Message requests has a "Back to chats" row, so Back goes there, not
 * out of the app. Only while it is on screen: Groups, People and the Forum side are drawn in its place by the two switches
 * above it, and Back from them is the tabs' (the screen keeps none). Picking Messages or Chats again shows the requests as the
 * member left them, as before.
 *
 *   Message requests  x  then              ->  Back           ->  then back to the requests' pane or side
 */
describe("Android's Back in Chat", () => {
    const ROSA_ASKS = { count: 1, conversations: [{ id: 'req-rosa', peerCallsign: 'Rosa', participants: [ME.publicKey, 'rosa-key'], request: { state: 'pending', from: 'rosa-key', at: iso(now - 60_000) } }] };
    const requestsPane = () => host.querySelector('[data-testid="message-requests"]');
    const requestsRow = () => host.querySelector('[data-testid="message-requests-row"]');
    /** Back as React Native asks: the newest listener first; the first to say true keeps it, else the tabs' (the navigator). */
    const pressBack = async (): Promise<string> => {
        let kept = false;
        await act(async () => { kept = [...androidBack.listeners].reverse().some((l) => l()); });
        await settle(4);
        return kept ? 'kept by Chat' : 'the tabs';
    };
    const openRequests = async () => {
        rememberProfile(WITH_FORUM);
        net.answer = community({ getMessageRequests: ROSA_ASKS });
        await renderIn('en');
        await click(requestsRow(), 'the Message requests row');
        expect(requestsPane(), 'requests open').not.toBeNull();
    };
    beforeEach(() => { androidBack.listeners = []; });

    it('Message requests → Back is the chats; the chats → Back is the tabs', async () => {
        await openRequests();
        expect(await pressBack()).toBe('kept by Chat');
        expect(requestsPane()).toBeNull();
        expect(requestsRow()).not.toBeNull();
        expect(host.textContent).toContain('Kofi');
        expect(await pressBack()).toBe('the tabs');
    });

    it('the chats, before any page is opened → Back is the tabs', async () => {
        rememberProfile(WITH_FORUM);
        net.answer = community({ getMessageRequests: ROSA_ASKS });
        await renderIn('en');
        expect(await pressBack()).toBe('the tabs');
        expect(androidBack.listeners).toEqual([]);
    });

    const AWAY: Array<{ to: string; go: () => Promise<void>; shows: () => void; back: () => Promise<void> }> = [
        {
            to: 'Groups', go: () => click(radio('Groups'), 'Groups'),
            shows: () => expect(radio('Groups')?.getAttribute('aria-selected')).toBe('true'),
            back: () => click(radio('Messages'), 'Messages'),
        },
        {
            to: 'People', go: () => click(radio('People'), 'People'),
            shows: () => expect(radio('People')?.getAttribute('aria-selected')).toBe('true'),
            back: () => click(radio('Messages'), 'Messages'),
        },
        {
            to: 'the Forum', go: () => click(side('Forum'), 'Forum'),
            shows: () => { expect(selected(tabs())).toEqual(['false', 'true']); expect(forumPane()).not.toBeNull(); },
            back: () => click(side('Chats'), 'Chats'),
        },
    ];
    for (const away of AWAY) {
        it(`Message requests → ${away.to} → Back is the tabs, at the first press; the requests wait as left`, async () => {
            await openRequests();
            await away.go();
            expect(requestsPane(), `${away.to} in its place`).toBeNull();
            away.shows();
            // Nothing in Chat listens: the first press goes back (it used to only close the hidden requests, and did nothing visible).
            expect(androidBack.listeners, `${away.to}: no Back kept`).toEqual([]);
            expect(await pressBack()).toBe('the tabs');
            away.shows();
            // Back on Messages: the requests as the member left them, and their Back with them.
            await away.back();
            expect(requestsPane(), 'requests again').not.toBeNull();
            expect(await pressBack()).toBe('kept by Chat');
            expect(requestsPane()).toBeNull();
        });
    }
});

describe('the Chat tab where the forum is off: the title "Chat", as before', () => {
    const cases: Array<[string, Record<string, unknown>]> = [
        ['switched off by its owners', { ...LOCAL, forum: false }],
        ['a server from before the forum, which says nothing', LOCAL],
    ];
    for (const [what, features] of cases) {
        it(what, async () => {
            rememberProfile(features);
            await renderIn('en');
            expect(tablist()).toBeNull();
            expect(tabs()).toEqual([]);
            const title = host.querySelector('[data-testid="page-title-talk"]');
            expect(title?.getAttribute('role')).toBe('heading');
            expect(title?.textContent).toBe('Chat');
            expect(radios().length).toBe(3);
            expect(search()).not.toBeNull();
            expect(host.textContent).toContain('Kofi');
            expect(forumPane()).toBeNull();
        });
    }

    it('a forum notice pushed here (the forum switched off since it was sent) shows Chats, as before (slice F5)', async () => {
        rememberProfile({ ...LOCAL, forum: false });
        await renderIn('en');
        await click(radio('Groups'), 'Groups');
        await pushRoute(noticeRoute('forum.reply', null));
        expect(tablist()).toBeNull();
        expect(forumPane()).toBeNull();
        expect(chatTitle()).not.toBeNull();
        expect(radio('Groups')?.getAttribute('aria-selected')).toBe('true');
        expect(params.now.view).toBe('');
    });
});

// ── 320 dp × 569 dp with text at 1.3×, as the design asks (§2.1: "T0's render test at 320 × 569 × 1.3 is the proof") ──────
const FLOOR = 320;
const glyphEm = (c: string) => (/\p{M}/u.test(c) || /[\uFE0F\u200B\u200C\u200D]/.test(c) ? 0 : /\p{Extended_Pictographic}/u.test(c) ? 1.25 : 0.62);
const widthOf = (text: string, px: number) => Array.from(text).reduce((w, c) => w + glyphEm(c) * px, 0);
const boxOf = (el: Element): Record<string, number | string> => JSON.parse(el.getAttribute('data-box') ?? '{}');
const layoutOf = (el: Element): Record<string, number | string> => JSON.parse(el.getAttribute('data-layout') ?? '{}');
const num = (v: number | string | undefined) => Number(v ?? 0);
/** A text's line at this text size: its line height scales with the text, up to its own cap (React Native's rule). */
const lineOf = (text: Element, scale: number) => num(boxOf(text).lineHeight) * Math.min(scale, Number(text.getAttribute('data-max-scale') ?? Infinity));

/** The big title's row: its padding above and below and its one line. */
function titleRow(scale: number): number {
    const title = host.querySelector('[data-testid="page-title-talk"]')!;
    const row = boxOf(title.parentElement!);
    return num(row.paddingTop) + lineOf(title, scale) + num(row.paddingBottom);
}
/** The switch's row: its margins and its tallest tab (a tab is its touch row, or its words and padding when taller). */
function switchRow(scale: number): number {
    const bar = tablist()!;
    const tallest = Math.max(...tabs().map((tab) => {
        const label = tab.querySelector('span[data-shrinks]')!;
        const b = boxOf(tab);
        // The underline is drawn inside the touch row, so it adds nothing.
        for (const child of Array.from(tab.children)) if (child !== label) expect(boxOf(child).position).toBe('absolute');
        return Math.max(num(b.minHeight), 2 * num(b.paddingVertical) + lineOf(label, scale));
    }));
    return num(boxOf(bar).marginTop) + tallest + num(boxOf(bar).marginBottom);
}

describe('the Chat tab at 320 dp × 569 dp with text at 1.3×', () => {
    // Small (utils/small-screen.ts: width / text size under 360) the title sits closer to what is under it (44 dp) and does
    // not grow; from there up it is 48 dp, 58.8 dp with text at 1.3x. The switch follows it at every size.
    it.each([
        { width: 320, fontScale: 1.3, title: 44, switch: 44 },
        { width: 320, fontScale: 1, title: 44, switch: 44 },
        { width: 360, fontScale: 1.3, title: 44, switch: 44 },
        { width: 412, fontScale: 1.3, title: 44, switch: 44 },
        { width: 360, fontScale: 1, title: 48, switch: 48 },
        { width: 412, fontScale: 1, title: 48, switch: 48 },
        { width: 480, fontScale: 1.3, title: 58.8, switch: 48 },
    ])('no height added at $width dp, text $fontScale×: the switch\'s row is no taller than the title\'s row it replaces', async (at) => {
        Object.assign(device, { width: at.width, fontScale: at.fontScale });
        rememberProfile(LOCAL);
        await renderIn('en');
        const title = titleRow(at.fontScale);
        expect(title).toBeCloseTo(at.title, 5);
        const under = { radios: radios().length, search: !!search() };

        rememberProfile(WITH_FORUM);
        await reopenIn('en');
        const sw = switchRow(at.fontScale);
        expect(sw).toBeLessThanOrEqual(title);
        expect(sw).toBeCloseTo(at.switch, 5);
        // And the rows under it are the rows that were under the title: nothing added between the top and the list.
        expect({ radios: radios().length, search: !!search() }).toEqual(under);
    });

    it('both names fit their half of the row in every language, shrinking no further than the switch allows', async () => {
        rememberProfile(WITH_FORUM);
        await renderIn('en');
        const bar = tablist()!;
        const tab = tabs()[0];
        const label = tab.querySelector('span[data-shrinks]')!;
        expect(label.getAttribute('data-lines')).toBe('1');
        const minScale = Number(label.getAttribute('data-min-scale'));
        const px = Number(label.getAttribute('data-font')) * Math.min(1.3, Number(label.getAttribute('data-max-scale') ?? Infinity));
        // Half of the row inside the page's gutters, less the tab's own padding each side.
        const half = (FLOOR - 2 * num(layoutOf(bar).marginHorizontal)) / 2 - 2 * num(layoutOf(tab).paddingHorizontal);
        expect(half).toBe(128);
        const catalogs = path.resolve(__dirname, '../../../../packages/beanpool-core/words');
        const languages = fs.readdirSync(catalogs).filter((f) => /^[a-z]{2,3}(-[A-Za-z]+)?\.json$/.test(f)).map((f) => f.replace(/\.json$/, '')).sort();
        expect(languages.length).toBe(24);
        const sources = ['Chats', 'Forum'];
        const worst: Array<[string, string, number]> = [];
        for (const lang of ['en', ...languages]) {
            const catalog: Record<string, unknown> = lang === 'en' ? {} : JSON.parse(fs.readFileSync(path.join(catalogs, `${lang}.json`), 'utf8'));
            for (const source of sources) {
                const text = lang === 'en' ? source : catalog[`${source}\u0004chat tab side`];
                expect(typeof text === 'string' && text.length > 0, `${lang}: ${source} has a translation`).toBe(true);
                const scale = Math.min(1, half / widthOf(text as string, px));
                worst.push([lang, text as string, scale]);
                expect(scale, `${lang}: "${text}" at 1.3× shrinks to ${scale.toFixed(2)}`).toBeGreaterThanOrEqual(minScale);
            }
        }
        // English draws whole, at full size.
        expect(worst.filter(([lang]) => lang === 'en').map(([, , s]) => s)).toEqual([1, 1]);
    });

    // A name with a space wraps there, onto two lines, before it shrinks (DESIGN-looks-colour-roles §5.2, which Marty
    // approved on 27 Dec 2026). One word stays on one line, so Android never cuts it in two. Vietnamese has a space in
    // three of the five names.
    it('a name with a space (Vietnamese: "Diễn đàn", "Tin nhắn", "Mọi người") may wrap at it, on both switches; one word keeps one line', async () => {
        rememberProfile(WITH_FORUM);
        await renderIn('vi');
        const labels = [...tabs(), ...radios()].map((el) => el.querySelector('span[data-shrinks]')!);
        const names = labels.map((l) => l.textContent!);
        expect(names).toEqual([...CHAT_SIDES.map((entry) => t(entry.label)), t('Messages', undefined, 'talk pane'), t('Groups', undefined, 'talk pane'), t('People', undefined, 'talk pane')]);
        expect(names.filter((n) => n.includes(' ')).length, JSON.stringify(names)).toBeGreaterThanOrEqual(3);
        for (const label of labels) {
            expect(label.getAttribute('data-lines'), label.textContent!).toBe(label.textContent!.includes(' ') ? '2' : '1');
            expect(label.getAttribute('data-min-scale'), label.textContent!).toBe('0.85');
        }
    });
});

describe("Chat's own held wiring (slices S1 and S2, #3302 review F6): the rows, the block filter, the tap, the close as Chat is left", () => {
    const HILL = 'https://hilltop.example';
    /** What another community's copy holds, as db.ts getHeldConversations reads it: Kai, and Rowan, re-keyed and blocked under the old key. */
    const HELD = [
        { id: 'h-kai', type: 'dm', postId: null, postTitle: null, postPhoto: null, peer: 'Kai', peerAvatar: null, peerUpdatedAt: null, peerPubkey: 'kai-key', peerKeys: ['kai-key'], rawTimestamp: iso(now - 120_000), createdAt: null },
        { id: 'h-rowan', type: 'dm', postId: null, postTitle: null, postPhoto: null, peer: 'Rowan', peerAvatar: null, peerUpdatedAt: null, peerPubkey: 'rowan-new', peerKeys: ['rowan-new', 'rowan-old'], rawTimestamp: iso(now - 180_000), createdAt: null },
    ];
    const heldRows = () => Array.from(host.querySelectorAll('[data-testid="held-chat-row"]'));
    const closes = () => net.calls.filter((c) => c === 'db.closeHeldCopies').length;
    beforeEach(() => {
        store.map.set('beanpool_saved_nodes', JSON.stringify([{ url: NODE }, { url: HILL, alias: 'Hilltop' }]));
        rememberProfile(LOCAL);
        net.answer = community({ getHeldConversations: HELD, closeHeldCopies: undefined });
    });

    it("lists the other community's chats under its name, and none with someone blocked under any key that chat names them by", async () => {
        blocks.talk = ['rowan-old'];
        await renderIn('en');
        expect(net.calls).toContain('db.getHeldConversations');
        expect(heldRows().map((r) => r.textContent)).toEqual([expect.stringContaining('Kai')]);
        // A direct chat opens in place (S2): the community's name alone, no switch said.
        expect(heldRows()[0].querySelector('[data-testid="held-chat-community"]')?.textContent).toBe('Hilltop');
        expect(host.textContent).not.toContain('Rowan');
    });

    it('with no block, both are listed', async () => {
        await renderIn('en');
        expect(heldRows().length).toBe(2);
    });

    // #3309 review N4 C3: Chat hands Message requests the places whose S0 card still shows (placesThatMoveElsewhere), never
    // every place waiting: a place whose requests are read in place has its group and no card beside it that moves the phone.
    it('Message requests: a place read in place has its group there and no card that moves the phone there; one not read keeps it', async () => {
        const BROOK = 'https://brookside.example';
        store.map.set('beanpool_saved_nodes', JSON.stringify([{ url: NODE }, { url: HILL, alias: 'Hilltop' }, { url: BROOK, alias: 'Brookside' }]));
        store.map.set('beanpool_notice_counts', JSON.stringify({ [HILL]: { n: 0, seen: {}, requests: 1 }, [BROOK]: { n: 0, seen: {}, requests: 2 } }));
        const asked: string[] = [];
        const answers = community({ getHeldConversations: HELD, closeHeldCopies: undefined });
        net.answer = (name, args) => {
            if (name !== 'requestsInPlace') return answers(name, args);
            asked.push(String(args[1]));
            // Hilltop is read in place; Brookside can't be (no copy on the phone): null, its S0 card stays.
            return Promise.resolve(args[1] === HILL
                ? { count: 1, conversations: [{ id: 'r-hill', type: 'dm', participants: ['kofi-key', ME.publicKey], peer: 'Kofi', peerPubkey: 'kofi-key', request: { from: 'kofi-key', state: 'pending', at: iso(now) } }] }
                : null);
        };
        pane.last = null;
        await renderIn('en');
        await click(host.querySelector('[data-testid="message-requests-row"]'), 'Message requests');
        await settle(24);
        expect(asked.sort()).toEqual([HILL, BROOK].sort());
        // What Chat handed the pane last (set by the pane's stand-in as it drew).
        const handed = pane.last as Record<string, any> | null;
        expect(handed?.inPlace?.map((g: any) => g.place.address)).toEqual([HILL]);
        expect(handed?.elsewhere?.map((p: any) => p.address)).toEqual([BROOK]);
    });

    it("S2b: once the rows show, each takes its own count and its newest line's preview from its own community's copy", async () => {
        net.answer = community({
            getHeldConversations: HELD, closeHeldCopies: undefined,
            getHeldLatest: [{ id: 'h-kai', type: 'dm', newest: HELD[0].rawTimestamp, unread: 2 }, { id: 'h-rowan', type: 'dm', newest: HELD[1].rawTimestamp, unread: 0 }],
            getHeldPreviews: { 'h-kai': { lastMessage: 'the second of them', lastMessageFromApp: false }, 'h-rowan': null },
        });
        await renderIn('en');
        expect(net.calls).toContain('db.getHeldLatest');
        expect(net.calls).toContain('db.getHeldPreviews');
        const kai = heldRows().find((r) => r.textContent?.includes('Kai'))!;
        expect(kai.querySelector('[data-testid="held-chat-preview"]')?.textContent).toBe('the second of them');
        expect(kai.querySelector('[data-testid="held-chat-unread"]')?.textContent).toBe('2');
        // The pins couldn't place Rowan's line: no preview, and nothing unread.
        const rowan = heldRows().find((r) => r.textContent?.includes('Rowan'))!;
        expect(rowan.querySelector('[data-testid="held-chat-preview"]')).toBeNull();
        expect(rowan.querySelector('[data-testid="held-chat-unread"]')).toBeNull();
    });

    // Merge of S2b (#3312) into S4 (#3310): the held rows with their counts and previews, and the across chats kept in the
    // same files, are two reads side by side. Each S2b test above leaves the across read unanswered (the stand-in never
    // settles it) and still sees its counts, previews and refresh; this leaves S2b's count read unanswered and still sees
    // the across row. Mutation: chain the across read after the fill (or the fill after it) in one loader -> red here or there.
    it('S4 beside S2b: an across chat kept in that file is listed while its count read is still out, and none blocked', async () => {
        const across = (id: string, peerKey: string, peerName: string) => ({
            id, me: 'me-key', peerKey, peerHome: 'faraway.example', peerName, state: 'open', restored: false,
            createdAt: now - 60_000, updatedAt: now - 60_000, lastText: 'Is the ladder free on Saturday?', lastAt: now - 60_000,
        });
        blocks.talk = ['pia-blocked'];
        net.answer = community({
            getHeldConversations: HELD, closeHeldCopies: undefined,
            getHeldOutsideChats: [across('oc-ines', 'ines-key', 'Ines'), across('oc-pia', 'pia-blocked', 'Pia')],
        });
        await renderIn('en');
        expect(net.calls).toContain('db.getHeldLatest');
        const rows = Array.from(host.querySelectorAll('[data-testid="outside-chat-row"]'));
        expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining('Ines')]);
        expect(host.textContent).not.toContain('Pia');
        // S2b's count read never answered: the held rows show, with no count.
        expect(heldRows().length).toBe(2);
        expect(host.querySelector('[data-testid="held-chat-unread"]')).toBeNull();
    });

    it('S2b (#3312 review F1): a community with its alerts off refreshes as Chat opens and on the beat while it stays in view, and not once Chat is left', async () => {
        store.map.set('beanpool_push_alerts_off', JSON.stringify([HILL]));
        net.answer = community({ getHeldConversations: HELD, closeHeldCopies: undefined, getHeldLatest: [], getHeldPreviews: {}, refreshHeldDms: { brought: 0, answered: true } });
        const every = vi.spyOn(globalThis, 'setInterval');
        const stop = vi.spyOn(globalThis, 'clearInterval');
        const clock = vi.spyOn(Date, 'now');
        try {
            const refreshes = () => net.calls.filter((c) => c === 'db.refreshHeldDms').length;
            await renderIn('en');
            // As Chat opens: one refresh of that community (it has no number to rise).
            expect(refreshes()).toBe(1);
            const at = every.mock.calls.findIndex((c) => c[1] === HELD_QUIET_REFRESH_MS);
            expect(at).toBeGreaterThanOrEqual(0);
            const beat = every.mock.calls[at][0] as () => void;
            // A beat before its time asks nothing; once it is due, one more refresh.
            await act(async () => { beat(); });
            await settle();
            expect(refreshes()).toBe(1);
            const later = Date.now() + HELD_QUIET_REFRESH_MS;
            clock.mockImplementation(() => later);
            await act(async () => { beat(); });
            await settle();
            expect(refreshes()).toBe(2);
            // Chat left: the beat stops, and one that still fires asks nothing.
            act(() => root.unmount());
            expect(stop.mock.calls.map((c) => c[0])).toContain(every.mock.results[at].value);
            clock.mockImplementation(() => later + 2 * HELD_QUIET_REFRESH_MS);
            beat();
            await new Promise((r) => setTimeout(r, 0));
            expect(refreshes()).toBe(2);
            root = createRoot(host);
        } finally {
            every.mockRestore();
            stop.mockRestore();
            clock.mockRestore();
        }
    });

    it("a tap on a direct chat opens it in place (S2): that chat by its own id, in that community by its address, and no switch", async () => {
        await renderIn('en');
        pushes.calls.length = 0;
        openNoticeCalls.calls.length = 0;
        await click(heldRows()[0], 'Kai, held');
        expect(pushes.calls).toEqual([{ pathname: '/chat/[id]', params: { id: 'h-kai', community: HILL, communityName: 'Hilltop' } }]);
        expect(openNoticeCalls.calls).toEqual([]);
    });

    it("a tap on any other held chat moves the phone to that row's community through the one switch, and lands in that chat by its own id (S1)", async () => {
        net.answer = community({ getHeldConversations: [{ ...HELD[0], id: 'h-other', type: 'marketplace' }], closeHeldCopies: undefined });
        await renderIn('en');
        pushes.calls.length = 0;
        openNoticeCalls.calls.length = 0;
        expect(heldRows()[0].querySelector('[data-testid="held-chat-community"]')?.textContent).toBe('Hilltop · Switch');
        await click(heldRows()[0], 'Kai, held');
        expect(openNoticeCalls.calls.map((c) => [c.url, c.id])).toEqual([[HILL, null]]);
        expect(await (openNoticeCalls.calls[0].route as () => Promise<string>)()).toBe('/chat/h-other');
        expect(pushes.calls).toEqual([]);
    });

    it('every held handle closes as Chat is left', async () => {
        await renderIn('en');
        const before = closes();
        act(() => root.unmount());
        await new Promise((r) => setTimeout(r, 0));
        expect(closes()).toBeGreaterThan(before);
        root = createRoot(host);
    });
});

describe('a chat with someone in another community, in the Chats list at 320 dp with text at 1.3× (PR #3168 review)', () => {
    /** The sender chooses their name (up to 60 characters, new with every line); the community is the envelope's, checked. */
    const outsideChat = (peerName: string | null, peerHome: string) => ({
        id: 'oc-1', peerKey: 'f'.repeat(64), peerHome, peerName, state: 'open', restored: false,
        updatedAt: now - 30_000, lastText: 'Are the bikes still there?', lastAt: now - 30_000,
    });
    const row = () => host.querySelector('[data-testid="outside-chat-row"]');
    const communityLine = () => row()?.querySelector('[data-testid="outside-chat-community"]') ?? null;
    /** The row's avatar (50 dp) and the gap after it (16 dp), and the line's globe (14 dp) and its gap (4 dp): fixed sizes
     *  the stand-in doesn't carry. */
    const AVATAR = 50 + 16;
    const GLOBE = 14 + 4;

    it('the community has a line of its own, under the name, never cut: whatever name the sender gives, and however long the address', async () => {
        const home = 'riverside-commons-cooperative.example.org';
        for (const name of ['Ana Ríos', 'Hilltop Market · hilltop.example', 'Someone with a very long name they chose themselves, 60 chars']) {
            outside.chats = [outsideChat(name, home)];
            rememberProfile(LOCAL);
            await reopenIn('en');
            expect(row(), name).not.toBeNull();
            const line = communityLine();
            expect(line, name).not.toBeNull();
            // Exactly the community, on its own: not sharing the name's one line, where an ellipsis would take it.
            expect(line!.textContent, name).toBe(home);
            const nameLine = Array.from(row()!.querySelectorAll('span[data-lines="1"]')).find((s) => s.textContent === name);
            expect(nameLine, `${name}: the name on its own line`).toBeTruthy();
            expect(nameLine!.contains(line!)).toBe(false);
            expect(line!.contains(nameLine!)).toBe(false);
            // It fits the lines it may take: the row's width at 320 dp, less its margins, padding, border, avatar and globe.
            const r = layoutOf(row()!);
            const width = FLOOR - 2 * num(r.marginHorizontal) - 2 * num(r.paddingHorizontal) - 2 * num(r.borderWidth) - AVATAR - GLOBE;
            expect(width).toBe(178);
            expect(row()!.querySelector('[data-icon="earth"]')).not.toBeNull();
            // No line limit for a platform to cut at (Android cuts a limited line at its tail): it fits its 3 lines whole.
            expect(line!.getAttribute('data-lines'), 'no line limit').toBeNull();
            const px = Number(line!.getAttribute('data-font')) * 1.3;
            expect(Math.ceil(widthOf(home, px) / width), `${home} at ${px}px needs`).toBeLessThanOrEqual(3);
        }
    });

    for (const os of ['android', 'ios'] as const) {
        it(`${os}: a home too long for 3 lines is cut at its head in whole labels before it is drawn, so the real domain shows (PR #3168 round-3 note)`, async () => {
            // A host this long is the community operator's choice, never the sender's. Android draws no head ellipsis past a
            // line limit (TextLayoutManager.kt: START is ignored with maxLines > 1), so the cut is made before the text is drawn,
            // the same on both platforms, and the line has no limit and no ellipsis mode for a platform to apply.
            const home = 'hilltop-market-and-tool-library-cooperative.of-the-north-coast.riverside.example.org';
            platform.os = os;
            try {
                outside.chats = [outsideChat('Ana Ríos', home)];
                rememberProfile(LOCAL);
                await reopenIn('en');
                const line = communityLine()!;
                const px = Number(line.getAttribute('data-font')) * 1.3;
                expect(Math.ceil(widthOf(home, px) / 178), 'the whole home needs more than 3 lines').toBeGreaterThan(3);
                expect(line.textContent).toBe('…of-the-north-coast.riverside.example.org');
                expect(home.endsWith(`.${line.textContent!.slice(1)}`), 'whole labels, the end intact').toBe(true);
                expect(Math.ceil(widthOf(line.textContent!, px) / 178), 'what shows fits 3 lines').toBeLessThanOrEqual(3);
                expect(line.getAttribute('data-lines')).toBeNull();
                expect(line.getAttribute('data-ellipsize')).toBeNull();
                // A screen reader hears the whole home.
                expect(line.getAttribute('aria-label')).toBe(home);
            } finally {
                platform.os = 'android';
            }
        });
    }

    it('no name given: "Someone in another community", the community still under it', async () => {
        outside.chats = [outsideChat(null, 'coast.example')];
        rememberProfile(LOCAL);
        await renderIn('en');
        expect(row()!.textContent).toContain('Someone in another community');
        expect(communityLine()!.textContent).toBe('coast.example');
    });

    it('someone the account blocked: neither their open chat nor their request is listed (PR #3188 review)', async () => {
        const request = { ...outsideChat('Quill Varga', 'hilltop.example'), id: 'oc-2', peerKey: 'e'.repeat(64), state: 'request' };
        const requestsRow = () => host.querySelector('[data-testid="message-requests-row"]');
        outside.chats = [outsideChat('Ana Ríos', 'coast.example'), request];
        rememberProfile(LOCAL);
        await renderIn('en');
        expect(row(), 'their chat, while not blocked').not.toBeNull();
        expect(requestsRow(), 'the requests row, while not blocked').not.toBeNull();
        outside.blocked = ['f'.repeat(64), 'e'.repeat(64)];
        try {
            await reopenIn('en');
            expect(row()).toBeNull();
            expect(requestsRow()).toBeNull();
            expect(host.textContent).not.toContain('Ana Ríos');
        } finally {
            outside.blocked = [];
        }
    });
});

/**
 * A chat with someone in another community (app/outside-chat/[id].tsx), its changes to lines (X6), on a phone 320 dp wide with
 * text at 1.3x: an edit reads "edited", a deleted line "This message was deleted", reactions under the line; a tap on a line
 * offers the chat's seven reactions and, on a line of mine only, Edit message and Delete message; Edit fills the box and its
 * button reads Save; Delete asks first. Report message (X6 round 3): on every line of theirs not deleted, in every state of the
 * chat, a request's included; the table of chat states x lines says what a tap offers (core outsideLineActions, the web's too).
 */
describe('an outside chat: changes to lines (X6)', () => {
    const CHAT = 'aaaaaaaa-0000-4000-8000-000000000001';
    const THEIRS = 'bbbbbbbb-0000-4000-8000-000000000001', GONE = 'bbbbbbbb-0000-4000-8000-000000000002', MINE = 'bbbbbbbb-0000-4000-8000-000000000003';
    beforeEach(() => {
        params.now = { id: CHAT };
        outside.chat = { id: CHAT, peerKey: 'sol-key', peerHome: 'riverside.example', peerName: 'Sol', state: 'open', restored: false, updatedAt: now, lastText: null, lastAt: null };
        outside.lines = [
            { id: THEIRS, chatId: CHAT, author: 'sol-key', text: 'Bikes at 3', replyTo: null, at: now - 3_000, state: null, note: null },
            { id: GONE, chatId: CHAT, author: 'sol-key', text: 'Oops', replyTo: null, at: now - 2_000, state: null, note: null },
            { id: MINE, chatId: CHAT, author: 'me-key', text: 'See you there', replyTo: null, at: now - 1_000, state: 'delivered', note: null },
        ];
        outside.changes = [
            { kind: 'dm-edit', itemId: 'cccccccc-0000-4000-8000-000000000001', lineId: THEIRS, author: 'sol-key', at: now, text: 'Bikes at 4' },
            { kind: 'dm-delete', itemId: 'cccccccc-0000-4000-8000-000000000002', lineId: GONE, author: 'sol-key', at: now },
            { kind: 'dm-reaction', itemId: 'cccccccc-0000-4000-8000-000000000003', lineId: THEIRS, author: 'me-key', at: now, emoji: '👍' },
            { kind: 'dm-reaction', itemId: 'cccccccc-0000-4000-8000-000000000004', lineId: THEIRS, author: 'sol-key', at: now, emoji: '👍' },
        ];
    });
    const draw = async () => {
        await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: 'en' }, createElement(OutsideChatScreen)) as any); });
        await settle();
    };
    const byTest = (id: string) => Array.from(host.querySelectorAll(`[data-testid="${id}"]`)) as HTMLElement[];
    const click = async (el: Element | null | undefined) => { await act(async () => { (el as HTMLElement).click(); }); await settle(24); };

    it('reads its changes: edited, deleted, and reactions', async () => {
        await draw();
        expect(host.textContent).toContain('Bikes at 4');
        expect(host.textContent).not.toContain('Bikes at 3');
        expect(byTest('outside-line-edited').map((e) => e.textContent)).toEqual(['edited']);
        expect(byTest('outside-line-deleted').map((e) => e.textContent)).toEqual(['This message was deleted']);
        expect(host.textContent).not.toContain('Oops');
        expect(byTest('outside-line-reactions').map((e) => e.textContent)).toEqual(['👍2']);
    });

    it('a tap on their line: the seven reactions and Report message, no Edit or Delete; a reaction tapped is sent, mine again takes it back', async () => {
        await draw();
        await click(byTest('outside-line-theirs')[0]);
        const reacts = Array.from(host.querySelectorAll('[aria-label^="React with"]')) as HTMLElement[];
        expect(reacts.map((b) => b.textContent)).toEqual(['👍', '❤️', '😂', '😮', '😢', '🙏', '😁']);
        expect(byTest('outside-line-report')).toHaveLength(1);
        expect(byTest('outside-line-edit')).toHaveLength(0);
        expect(byTest('outside-line-delete')).toHaveLength(0);
        expect(reacts[0].getAttribute('aria-selected')).toBe('true');
        await click(reacts[2]);
        expect(outside.sent).toEqual([{ chatId: CHAT, kind: 'dm-reaction', lineId: THEIRS, emoji: '😂' }]);
        await click(byTest('outside-line-theirs')[0]);
        await click(host.querySelectorAll('[aria-label^="React with"]')[0]);   // 👍 (jsdom's selectors miss an emoji inside an attribute value)
        expect(outside.sent.at(-1)).toEqual({ chatId: CHAT, kind: 'dm-reaction', lineId: THEIRS, emoji: '' });
    });

    it('a deleted line offers nothing to tap', async () => {
        await draw();
        await click(byTest('outside-line-theirs')[1]);
        expect(byTest('outside-line-actions')).toHaveLength(0);
    });

    it('a deleted line of mine shows no tick (nothing is left to deliver), and a screen reader hears what it shows', async () => {
        outside.changes = [...outside.changes, { kind: 'dm-delete', itemId: 'cccccccc-0000-4000-8000-000000000005', lineId: MINE, author: 'me-key', at: now }];
        await draw();
        expect(byTest('outside-line-deleted').map((e) => e.textContent)).toEqual(['This message was deleted', 'This message was deleted']);
        expect(byTest('outside-line-state')).toHaveLength(0);
        expect(byTest('outside-line-mine')[0].getAttribute('aria-label')).toBe('This message was deleted');
        expect(byTest('outside-line-theirs')[0].getAttribute('aria-label')).toBe('Bikes at 4. edited');
    });

    it('a tap on my line: Edit message fills the box and its button reads Save, and saving sends the edit; Delete message asks first', async () => {
        await draw();
        const typing = byTest('outside-chat-input')[0] as HTMLInputElement;
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        await act(async () => { setValue.call(typing, 'half a thought'); typing.dispatchEvent(new Event('input', { bubbles: true })); });
        await settle();
        await click(byTest('outside-line-mine')[0]);
        expect(byTest('outside-line-report')).toHaveLength(0);
        await click(byTest('outside-line-edit')[0]);
        const box = byTest('outside-chat-input')[0] as HTMLInputElement;
        expect(box.value).toBe('See you there');
        expect(byTest('outside-chat-send')[0].getAttribute('aria-label')).toBe('Save');
        expect(byTest('outside-chat-editing')).toHaveLength(1);
        await act(async () => {
            const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
            set.call(box, 'See you at 4');
            box.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await settle();
        await click(byTest('outside-chat-send')[0]);
        expect(outside.sent).toEqual([{ chatId: CHAT, kind: 'dm-edit', lineId: MINE, text: 'See you at 4' }]);
        expect(byTest('outside-chat-send')[0].getAttribute('aria-label')).toBe('Send');
        // What was typed before the edit is back in the box, never lost.
        expect((byTest('outside-chat-input')[0] as HTMLInputElement).value).toBe('half a thought');
        await click(byTest('outside-line-mine')[0]);
        await click(byTest('outside-line-delete')[0]);
        expect(alerts.said).toEqual(expect.arrayContaining(['Delete for everyone?', 'It will read "This message was deleted" for both of you.', 'Cancel', 'Delete']));
        expect(outside.sent).toHaveLength(1);
    });

    it('Block asks first, and says what the moderators see of a block', async () => {
        await draw();
        await click(host.querySelector('[aria-label="Block Sol"]'));
        expect(alerts.said.join(' ')).toContain('Your moderators see how many members have blocked Sol, not who.');
        expect(outside.blocked).toEqual([]);
    });

    it('a request: tapping its line offers Report message and no reactions; the report goes, and blocks its sender (design §3.5)', async () => {
        outside.chat = { ...outside.chat, state: 'request' };
        outside.lines = [outside.lines[0]];
        outside.changes = [];
        await draw();
        await click(byTest('outside-line-theirs')[0]);
        expect(byTest('outside-line-report')).toHaveLength(1);
        expect(host.querySelectorAll('[aria-label^="React with"]')).toHaveLength(0);
        await click(byTest('outside-line-report')[0]);
        const sheet = host.querySelector('[data-modal="true"]') as HTMLElement;
        expect(sheet.textContent).toContain('Reporting a request blocks its sender too.');
        expect(sheet.textContent).toContain('Your moderators see how many members have blocked Sol, not who.');
        await click(Array.from(sheet.querySelectorAll('button')).find((b) => b.textContent === 'Spam or scam'));
        await click(sheet.querySelector('[aria-label="Submit report"]'));
        expect(outside.reported).toEqual([{ lineId: THEIRS, reason: 'Spam or scam' }]);
        expect(outside.blocked).toEqual(['sol-key']);
        expect(outside.decided).toEqual(['declined']);
        expect(alerts.said).toContain('Reported');
    });

    /**
     * The rule, as the screen draws it (core outsideLineActions): every line of theirs not deleted can be reported, in every state
     * of the chat; only what changes the chat (reactions, Edit, Delete) needs it open. "blocked" is a chat as Block leaves it:
     * declined, its sender on this account's blocklist.
     */
    describe('what a tap on a line offers, in every state of the chat', () => {
        const states = { request: 'request', open: 'open', declined: 'declined', blocked: 'declined' } as const;
        const lines = {
            theirs: { id: THEIRS, author: 'sol-key', changes: [] as any[] },
            mine: { id: MINE, author: 'me-key', changes: [] as any[] },
            'theirs, deleted': { id: GONE, author: 'sol-key', changes: [{ kind: 'dm-delete', itemId: 'cccccccc-0000-4000-8000-000000000009', lineId: GONE, author: 'sol-key', at: now }] },
            'mine, deleted': { id: MINE, author: 'me-key', changes: [{ kind: 'dm-delete', itemId: 'cccccccc-0000-4000-8000-00000000000a', lineId: MINE, author: 'me-key', at: now }] },
        };
        const offers = (react: boolean, edit: boolean, remove: boolean, report: boolean) => ({ react, edit, remove, report });
        const nothing = offers(false, false, false, false);
        const table: Record<keyof typeof states, Record<keyof typeof lines, ReturnType<typeof offers>>> = {
            request: { theirs: offers(false, false, false, true), mine: nothing, 'theirs, deleted': nothing, 'mine, deleted': nothing },
            open: { theirs: offers(true, false, false, true), mine: offers(true, true, true, false), 'theirs, deleted': nothing, 'mine, deleted': nothing },
            declined: { theirs: offers(false, false, false, true), mine: nothing, 'theirs, deleted': nothing, 'mine, deleted': nothing },
            blocked: { theirs: offers(false, false, false, true), mine: nothing, 'theirs, deleted': nothing, 'mine, deleted': nothing },
        };
        for (const s of Object.keys(states) as Array<keyof typeof states>) {
            for (const l of Object.keys(lines) as Array<keyof typeof lines>) {
                it(`${s} chat, ${l} line`, async () => {
                    const line = lines[l];
                    outside.chat = { ...outside.chat, state: states[s] };
                    outside.blocked = s === 'blocked' ? ['sol-key'] : [];
                    outside.lines = [{ id: line.id, chatId: CHAT, author: line.author, text: 'Bikes at 3', replyTo: null, at: now - 1_000, state: line.author === 'me-key' ? 'delivered' : null, note: null }];
                    outside.changes = line.changes;
                    await draw();
                    await click(byTest(line.author === 'me-key' ? 'outside-line-mine' : 'outside-line-theirs')[0]);
                    expect({
                        react: host.querySelectorAll('[aria-label^="React with"]').length === 7,
                        edit: byTest('outside-line-edit').length === 1,
                        remove: byTest('outside-line-delete').length === 1,
                        report: byTest('outside-line-report').length === 1,
                    }).toEqual(table[s][l]);
                    if (Object.values(table[s][l]).every((x) => !x)) expect(byTest('outside-line-actions')).toHaveLength(0);
                    expect(host.querySelectorAll('[aria-label^="React with"]').length % 7).toBe(0);
                });
            }
        }
    });
});
