// @vitest-environment jsdom
/**
 * Home (app/(tabs)/index.tsx, slice H2) rendered for real at the floor's window (320 x 569 dp, text at 1.3x): react-dom
 * in jsdom, React Native's host components as plain tags carrying their accessibility props, the real home-cards,
 * home-store and node-post signing, and a stubbed community answering GET /api/home as apps/server routes/home.ts does
 * (ETag, 304) and POST /api/members/preferences. Every request is recorded.
 *
 * Nothing here draws a frame (vitest.config.ts): what is checked is the screen's tree, its words and labels, and the
 * requests it makes. The emulator check at the floor is separate (scratch/home-phone, the PR's screenshots).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, forwardRef, useEffect, useImperativeHandle, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createHash, randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const back = vi.hoisted(() => ({ press: null as null | (() => boolean), add: vi.fn(() => ({ remove: vi.fn() })) }));
/** The layout and scroll handlers a drawn view was given, by its testID, and the list's scrollTo calls: nothing here draws a frame. */
const hooks = vi.hoisted(() => ({
    handlers: new Map<string, { onLayout?: (e: unknown) => void; onScroll?: (e: unknown) => void }>(),
    scrollTo: vi.fn(),
    /** Every PanResponder Home made (one per card wrapper, the drag's), as configured: a test finds the lifted card's by its capture. */
    pans: [] as Array<Record<string, (...a: any[]) => any>>,
}));
vi.mock('react-native', () => {
    const roles: Record<string, string> = { header: 'heading', button: 'button', link: 'link', summary: 'region' };
    const el = (tag: string) => (props: Record<string, any>) => {
        const { children, onPress, accessibilityLabel, accessibilityRole, testID, numberOfLines, accessibilityState, disabled, value, onValueChange, onChangeText, accessible } = props;
        const attrs: Record<string, unknown> = {};
        if (onPress && !disabled) attrs.onClick = () => onPress();
        // A long press, with where the finger is (a drag reads it): the double click's own place, on the page.
        if (props.onLongPress) attrs.onDoubleClick = (e: MouseEvent) => props.onLongPress({ nativeEvent: { pageX: e?.clientX ?? 0, pageY: e?.clientY ?? 0, locationX: 0, locationY: 0 } });
        if (onValueChange) attrs.onClick = () => onValueChange(!value);
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityRole && roles[accessibilityRole]) attrs.role = roles[accessibilityRole];
        if (testID) attrs['data-testid'] = testID;
        if (numberOfLines) attrs['data-lines'] = numberOfLines;
        if (accessibilityState?.selected !== undefined) attrs['aria-selected'] = String(accessibilityState.selected);
        if (accessibilityState?.disabled || disabled) attrs['aria-disabled'] = 'true';
        if (value !== undefined && onValueChange) attrs['aria-checked'] = String(!!value);
        if (accessible) attrs['data-accessible'] = 'true';
        if (props.accessibilityElementsHidden) attrs['aria-hidden'] = 'true';
        // What Arrange's quiet is made of: no touch reaches the view, and TalkBack skips what is under it (Android's flag; iOS's is aria-hidden above).
        if (props.pointerEvents) attrs['data-pointer-events'] = props.pointerEvents;
        if (props.importantForAccessibility) attrs['data-ifa'] = props.importantForAccessibility;
        // The list's own scrolling, off while a card is carried (the drag).
        if (props.scrollEnabled === false) attrs['data-scroll'] = 'off';
        // Android's pull-to-refresh wraps the list and takes a downward drag from the top unless it is off too (#2895 review).
        if (props.refreshControl) attrs['data-refresh'] = props.refreshControl.props.enabled === false ? 'off' : 'on';
        // The finger leaving the screen, which every view under it hears (a hold let go without moving).
        if (props.onTouchEnd) attrs.onTouchEnd = () => props.onTouchEnd();
        if (testID && (props.onLayout || props.onScroll)) hooks.handlers.set(testID, { onLayout: props.onLayout, onScroll: props.onScroll });
        if (testID === 'card-settings-sheet' || /^card-band-|^add-card-.*-dot$|^home-quiet-/.test(testID ?? '')) attrs['data-style'] = JSON.stringify(Object.assign({}, ...[props.style].flat(3).filter(Boolean)));
        return createElement(tag, attrs, typeof children === 'function' ? children({ pressed: false }) : children);
    };
    class Value { constructor(public v: number) {} setValue(v: number) { this.v = v; } interpolate() { return 0; } }
    const pressable = el('button');
    const plainPressable = el('div');
    return {
        Platform: { OS: 'android' },
        View: el('div'), Text: el('span'), Pressable: (p: Record<string, any>) => createElement(p.accessible === false ? plainPressable : pressable, p), Switch: el('button'), TextInput: el('input'),
        ScrollView: forwardRef((props: Record<string, any>, ref) => { useImperativeHandle(ref, () => ({ scrollTo: hooks.scrollTo })); return el('div')(props); }),
        ActivityIndicator: () => createElement('span', null, '…'),
        RefreshControl: () => null,
        Modal: ({ visible, children }: { visible: boolean; children?: ReactNode }) => (visible ? createElement('div', { 'data-modal': 'true' }, children) : null),
        Animated: { View: el('div'), Value, timing: () => ({ start: (cb?: () => void) => cb?.() }) },
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {} },
        BackHandler: { addEventListener: back.add },
        LayoutAnimation: { configureNext: vi.fn(), create: vi.fn() },
        AccessibilityInfo: {
            isReduceMotionEnabled: vi.fn(async () => true), announceForAccessibility: vi.fn(), sendAccessibilityEvent: vi.fn(),
            // TalkBack, off unless a test turns it on (the drag never lifts a card while it is on).
            isScreenReaderEnabled: vi.fn(async () => false), addEventListener: vi.fn(() => ({ remove: vi.fn() })),
        },
        AppState: { currentState: 'active', addEventListener: vi.fn(() => ({ remove: vi.fn() })) },
        DeviceEventEmitter: { addListener: vi.fn(() => ({ remove: vi.fn() })), emit: vi.fn() },
        Alert: { alert: vi.fn() },
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
        PanResponder: { create: (config: Record<string, (...a: any[]) => any>) => { hooks.pans.push(config); return { panHandlers: {} }; } },
    };
});
const nav = vi.hoisted(() => ({
    focus: null as null | (() => void | (() => void)),
    /** What the screen's focus effect handed back when it ran on landing: Home losing focus (a tab left). */
    blur: null as null | (() => void),
    params: {} as Record<string, string>,
    router: { push: vi.fn(), navigate: vi.fn(), replace: vi.fn(), setParams: vi.fn() },
    /**
     * Every focus effect mounted now, with what it handed back when it last ran: `nav.focus` is only the last one registered,
     * so a whole new landing (every effect left, then run again, as the navigator does) goes through these.
     */
    all: new Set<{ cb: () => void | (() => void); leave: null | (() => void) }>(),
}));
vi.mock('expo-router', () => ({
    router: nav.router,
    useLocalSearchParams: () => nav.params,
    useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
    useFocusEffect: (cb: () => void | (() => void)) => {
        useEffect(() => {
            nav.focus = cb;
            const leave = cb();
            nav.blur = typeof leave === 'function' ? leave : null;
            const entry = { cb, leave: nav.blur };
            nav.all.add(entry);
            return () => { nav.all.delete(entry); entry.leave?.(); };
        }, [cb]);
    },
}));
vi.mock('expo-crypto', () => ({ getRandomBytes: vi.fn((len: number) => new Uint8Array(randomBytes(len))) }));
vi.mock('expo-image', () => ({ Image: () => createElement('img') }));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: ({ name }: { name: string }) => createElement('i', { 'data-icon': name }) }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }) }));
// The keyboard as the root provider reports it (components/useModalKeyboardLift.ts reads it): down unless a test raises it.
const keyboard = vi.hoisted(() => ({ height: 0, isVisible: false }));
vi.mock('react-native-keyboard-controller', () => ({ useKeyboardState: (pick: (s: typeof keyboard) => unknown) => pick(keyboard) }));
vi.mock('expo-secure-store', () => ({
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6, getItemAsync: vi.fn(async () => null), setItemAsync: vi.fn(async () => undefined), deleteItemAsync: vi.fn(async () => undefined),
}));
const mem = vi.hoisted(() => ({ store: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => mem.store.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => { mem.store.set(k, v); }),
        removeItem: vi.fn(async (k: string) => { mem.store.delete(k); }),
        getAllKeys: vi.fn(async () => [...mem.store.keys()]),
        multiRemove: vi.fn(async (keys: string[]) => { keys.forEach(k => mem.store.delete(k)); }),
    },
}));
vi.mock('../pulse-token-store', () => ({ forgetAllPulseTokens: vi.fn(async () => undefined) }));
/**
 * The phone's own answer about notifications (utils/notification-permission.ts readOsNotificationPermission reads it). null:
 * none to give, as on a runner without them (the read fails: nothing to turn on), which every case but the interests note's has.
 */
const phoneSays = vi.hoisted(() => ({ now: null as null | { status: string; canAskAgain: boolean }, asked: 0 }));
vi.mock('expo-notifications', () => {
    const getPermissionsAsync = async () => { if (!phoneSays.now) throw new Error('no notifications here'); return phoneSays.now; };
    // The phone's own pop-up, only ever after a tap on one of our asks: it says yes here.
    const requestPermissionsAsync = async () => { phoneSays.asked++; phoneSays.now = { status: 'granted', canAskAgain: true }; return phoneSays.now; };
    return { default: { getPermissionsAsync, requestPermissionsAsync }, getPermissionsAsync, requestPermissionsAsync };
});
vi.mock('../../services/push-notifications', () => ({ registerForPushNotifications: vi.fn(async () => null) }));
const who = vi.hoisted(() => ({ identity: null as any }));
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: who.identity }) }));
const scheme = vi.hoisted(() => ({ dark: false }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors, darkColors } = await import('../../constants/colors');
    const theme = () => ({ colors: scheme.dark ? darkColors : lightColors, theme: scheme.dark ? 'dark' : 'light' });
    // useStyles: the Learn card's rows (components/learn/KnowledgeRowCard) make their styles through it (slice K7).
    return { useTheme: theme, useStyles: (make: (t: ReturnType<typeof theme>) => unknown) => make(theme()) };
});
vi.mock('../../components/PageTitle', () => ({
    PageTitle: ({ title }: { title: string }) => createElement('h1', null, title),
    useTabRetapScrollTop: () => {},
}));
/** The way-back card's stand-in: `due` makes it up, drawn as a card (a test's own `onUp(true)` does the same without drawing it). */
const safety = vi.hoisted(() => ({ props: null as any, due: false, beans: false, hold: null as Promise<void> | null }));
// A found old phone's card (key-replaced.ts): drawn only once the node said this key was replaced; its own tests are
// group-history-after-rekey.test.ts and e2e/locked-history-320.mjs.
vi.mock('../../components/KeyMovedCard', () => ({ KeyMovedCard: () => null }));
vi.mock('../../components/OneWayBackCard', () => ({
    // Up only when a test says so (`due`, or props.onUp(true)), or with `beans` once the answer Home hands it has Beans (core's
    // first-Beans return); in Arrange it draws the band Home hands it, as the real card does. As the real card, it says it
    // settled on Home's landing (`settleFor`) once its read on that landing's answer has ended (`hold`: held till the test
    // lets it go), after `onUp` (its own tests: one-way-back-card.test.ts, "the card's word to Home").
    OneWayBackCard: (props: any) => {
        safety.props = props;
        const due = safety.due || (safety.beans && (props.toLose?.balance_c ?? 0) > 0);
        useEffect(() => { props.onUp?.(due); }, [due]);
        useEffect(() => {
            if (props.settleFor == null) return;
            let live = true;
            const landing = props.settleFor;
            void (safety.hold ?? Promise.resolve()).then(() => { if (live) props.onSettled?.(landing); });
            return () => { live = false; };
        }, [props.settleFor, due]);
        return due ? createElement('div', { 'data-testid': 'one-way-back' }, props.band ?? null) : (props.band ?? null);
    },
}));
vi.mock('../../components/NewPollModal', () => ({ NewPollModal: () => null }));
vi.mock('../../components/NewEventModal', () => ({ NewEventModal: () => null }));
// The header's own landing for a Needs you line runs as it is, through to the router, so every line on Home is pressed
// to the screen it opens; only the header's component is never drawn here (nor the phone lock its admin work asks for).
vi.mock('expo-local-authentication', () => ({}));
vi.mock('../../components/NeedsYouIcons', async (importOriginal) => {
    const real = await importOriginal<typeof import('../../components/NeedsYouIcons')>();
    return { goToNeedsTarget: vi.fn(real.goToNeedsTarget) };
});
const manage = vi.hoisted(() => ({ start: vi.fn() }));
vi.mock('../../components/useManageNode', () => ({ useManageNode: () => ({ start: manage.start, dialog: null }) }));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: ({ callsign }: { callsign: string }) => createElement('span', { 'data-avatar': callsign }) }));
// Counts its own mounts: a card's inside that React unmounts and mounts again shows here (Arrange must not do that to a body).
const examplesLife = vi.hoisted(() => ({ mounts: 0, unmounts: 0 }));
vi.mock('../../components/ExampleListings', () => ({
    ExampleListings: () => {
        useEffect(() => { examplesLife.mounts += 1; return () => { examplesLife.unmounts += 1; }; }, []);
        return createElement('div', { 'data-testid': 'example-listings' }, 'Examples of what people post');
    },
}));
/** Welcome's "Say hello ›" (DESIGN-home-default-fable.md §2.3): each DM it starts, by its participants. */
const dmStarts = vi.hoisted(() => [] as string[][]);
vi.mock('../db', () => ({
    refreshOwnProfileFromNode: async () => false,
    getMarketplaceTransactions: vi.fn(async () => []), getUnreadByConversation: vi.fn(async () => []),
    createConversationApi: vi.fn(async (_type: string, participants: string[]) => { dmStarts.push(participants); return { id: 'dm-with-inviter' }; }),
    // What Home's notifications card reads from the phone itself (slice N3): the member's own posts, the lines of theirs that wait.
    getMyPosts: vi.fn(async () => []), getMyLinesWaiting: vi.fn(async () => []),
}));
// The sheet of starter drafts (slice O2): the community's price guide it reads as it opens, and the composer door a row calls.
// Their own tests: tools-template.test.ts (the door), starter-offers.test.ts (the guide read).
const starterWorld = vi.hoisted(() => ({ guide: null as unknown, opened: [] as unknown[], opens: true, hold: Promise.resolve() as Promise<void> }));
vi.mock('../starter-offers', () => ({ readPricingGuide: vi.fn(async () => starterWorld.guide) }));
vi.mock('../../tools/doors', () => ({ openStarterOffer: vi.fn(async (opening: unknown) => { starterWorld.opened.push(opening); await starterWorld.hold; return starterWorld.opens; }) }));
vi.mock('../pulse', () => ({ resolvePulseThumbnailUrl: (u: string | null, i: { id: string }) => (u ? `${u}/api/pulse/items/${i.id}/thumbnail` : null) }));
// The phone's place (H4: the global node's "near you"): allowed or not, and the last one known. Home must never ask.
const loc = vi.hoisted(() => ({ status: 'denied', last: null as null | { coords: { latitude: number; longitude: number } }, asked: 0 }));
vi.mock('expo-location', () => ({
    getForegroundPermissionsAsync: vi.fn(async () => ({ status: loc.status })),
    getLastKnownPositionAsync: vi.fn(async () => loc.last),
    requestForegroundPermissionsAsync: vi.fn(async () => { loc.asked += 1; return { status: 'denied' }; }),
    getCurrentPositionAsync: vi.fn(async () => { loc.asked += 1; return null; }),
}));

import HomeScreen from '../../app/(tabs)/index';
import { goToNeedsTarget } from '../../components/NeedsYouIcons';
import * as db from '../db';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { draftIdentity, wipeIdentityScopedStorage } from '../identity';
import { rememberKnock } from '../knock';
import { announceAccountOnPhone } from '../account-on-phone';
import { resetHomeStoreForTests } from '../home-store';
import * as tourStore from '../tour-store';
import { DEFAULT_PRICING_CATALOG, HOME_DEFAULT_LIST, HOME_STARTER_SET, START_CARD_WORDS, searchFromMarket } from '@beanpool/core';
import { lightColors } from '../../constants/colors';
import { QUIET_OPACITY } from '../../components/home/quiet';
import { HOME_CARD_PADDING_DP } from '../../components/home/HomeParts';
import { EDGE_DP } from '../arrange-drag';
import { KNOCKS_STORE_KEY, NOTIFICATION_PERMISSION_STORE_KEY, homeAnswerStoreKey, homeHintStoreKey, homeLayoutPhoneOnlySentStoreKey, homeLayoutPhoneOnlyStoreKey, homeLayoutStoreKey, homeTipsStoreKey, homeWelcomePartStoreKey } from '../storage-keys';
import { HOME_TIPS, localDay, skyToday, translateV1 } from '@beanpool/core';
import { INTEREST_IDS, setLanguage, type UiLang } from '@beanpool/core';
import { formatDate } from '@beanpool/core';
import { LanguageProvider } from '../../components/LanguageProvider';
import { AccessibilityInfo, Alert, AppState, DeviceEventEmitter } from 'react-native';
import { HOME_SAFETY_POLL_MS, SKY_NO_PLACE_LINE, decideOnNode, mergeNeeds, type HomeAnswer } from '../home-cards';
import { decisionsOn, hiddenTabsFor } from '../node-profile';
import { commonsSectionFor } from '../commons-sections';
import { marketFilterFromLink } from '../market-filters';
import { boundSignatureValid } from './server-signature-check';
import { paramsRead, resolves, tabOf } from './route-resolve';
import { getBundledGuide } from '../guide';

const NODE = 'https://mullum.beanpool.org';
const iso = (ms: number) => new Date(ms).toISOString();
const H = 3600_000;
/** A member who ended the tour (Skip): a Home never saved is the starter set (DESIGN-getting-started-fable.md §1). The newcomer's own Home: tour-render.test.ts. */
const TOUR_ENDED = { v: 1 as const, state: 'skipped' as const, at: '2026-10-01T00:00:00.000Z' };

/**
 * A member who has every card of version 1 on their list (as one who edited with an older app and hid nothing), so each
 * card's own rules are seen; a newcomer's Home (`layout: null`, CARD-FRAME §3) is its own case below.
 */
const everyV1Card = (now: number) => ({ ...translateV1({ order: [], hidden: [] }), updatedAt: iso(now - 72 * H) });

function localMember(): HomeAnswer {
    const now = Date.now();
    return {
        generatedAt: iso(now), profile: 'local',
        // Every switch on, Learn's too (slice K7): the first read, made before any answer, asks the same cards as the next.
        features: { beans: true, escrow: true, invites: true, exampleListings: false, decisions: true, knowledge: true },
        me: { joinedAt: iso(now - 3 * 24 * H), isKeeper: false, probation: null, interests: [], area: null, firstOffer: false, standing: 'member', tour: TOUR_ENDED },
        layout: everyV1Card(now),
        cards: {
            steps: { joinedAt: iso(now - 3 * 24 * H), firstOffer: false, firstPost: false, photo: false, interests: false, invited: false, area: false, knocked: null },
            events: { items: [
                { id: 'e1', title: 'Seed swap', startsAt: iso(now + 24 * H), endsAt: null, place: 'Town Hall', rsvp: null },
                { id: 'e2', title: 'Repair café', startsAt: iso(now + 5 * 24 * H), endsAt: null, place: null, rsvp: 'going' },
            ], radiusKm: null },
            market: { items: [
                { id: 'p1', type: 'offer', title: 'Sourdough', category: 'goods', price_c: 1200, photoUrl: '/api/photos/p1.jpg' },
                { id: 'p2', type: 'need', title: 'Help moving a couch', category: 'labour', photoUrl: null },
                { id: 'p3', type: 'offer', title: 'Garlic', category: 'food', price_c: 800, photoUrl: null },
            ], total14d: 3, more: false },
            joined: { count7d: 5, radiusKm: null, names: [{ callsign: 'Ana', avatarUrl: null }, { callsign: 'Kofi', avatarUrl: null }] },
            pulse: { items: [{ id: 'q1', title: 'How our LETS started', thumbnailUrl: '/x', platform: 'youtube', callsign: 'River Folk Studio', category: 'education', url: null }] },
            beans: { balance_c: 0, room_c: 0, tier: 'Newcomer', activated: false, frozen: false },
            community: { name: 'Mullumbimby', members: 81, tradesThisMonth: 23 },
        },
    };
}

const node = {
    answer: localMember(), status: 200, down: false, hang: false, refuse: 0, requests: [] as { url: string; method: string; headers: Record<string, string>; body: string; status: number }[],
    /** While set, GET /api/home is answered (as it was when it arrived) only once this settles. */
    homeGate: null as Promise<void> | null,
    /** The reader's role, as GET /api/node-admin/me says it (routes/node-admin.ts). */
    role: null as string | null,
    /** While set, a save of the interests is kept in the member's row, and Home's answer says what the row holds. */
    keepsRow: false,
    /** What a community this phone knocked on says of the knock (GET /api/join/knock/status, routes/knocks.ts). */
    knockStatus: 'pending' as string,
    /**
     * While set, a saved Home layout is kept on the account and the Decide card is rebuilt from the setting stored for it, as
     * the node's decideCard does (routes/home-answer.ts): the `show` it holds, or undefined for none.
     */
    decideFor: null as null | ((show: unknown) => HomeAnswer['cards']['decide']),
};
const etagOf = (pk: string, a: HomeAnswer) => {
    const { generatedAt: _g, ...rest } = a;
    return `W/"home-${createHash('sha256').update(`${pk}\n${JSON.stringify(rest)}`).digest('hex').slice(0, 24)}"`;
};

let root: Root | null = null;
let host: HTMLElement | null = null;

beforeEach(async () => {
    mem.store.clear();
    phoneSays.now = null;
    phoneSays.asked = 0;
    safety.due = false;
    safety.beans = false;
    safety.hold = null;
    resetHomeStoreForTests();
    nav.params = {};
    hooks.handlers.clear();
    hooks.scrollTo.mockClear();
    hooks.pans.length = 0;
    Object.values(nav.router).forEach(f => f.mockClear());
    keyboard.height = 0;
    keyboard.isVisible = false;
    node.answer = localMember();
    node.status = 200;
    node.down = false;
    node.hang = false;
    node.refuse = 0;
    node.requests = [];
    node.homeGate = null;
    node.role = null;
    node.keepsRow = false;
    node.knockStatus = 'pending';
    node.decideFor = null;
    loc.status = 'denied';
    loc.last = null;
    loc.asked = 0;
    manage.start.mockClear();
    vi.mocked(goToNeedsTarget).mockClear();
    vi.mocked(db.getMarketplaceTransactions).mockImplementation(async () => []);
    vi.mocked(db.getUnreadByConversation).mockImplementation(async () => []);
    who.identity = await draftIdentity();
    mem.store.set('beanpool_anchor_url', NODE);
    // The phone already holds the member's list (it landed here before): a landing is one read.
    mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(node.answer.layout));
    globalThis.fetch = vi.fn(async (input: any, init: any = {}) => {
        const url = String(input);
        const headers = { ...(init.headers ?? {}) } as Record<string, string>;
        const req = { url, method: init.method ?? 'GET', headers, body: typeof init.body === 'string' ? init.body : '' };
        const u = new URL(url);
        const record = (status: number) => node.requests.push({ ...req, status });
        if (node.hang) return new Promise<Response>(() => {});
        if (node.down) { record(0); throw new TypeError('Network request failed'); }
        if (!boundSignatureValid(req, who.identity.publicKey)) { record(401); return new Response('{}', { status: 401 }); }
        if (u.pathname === '/api/home') {
            if (node.status !== 200) { record(node.status); return new Response('{"code":"members_only"}', { status: node.status }); }
            const tag = etagOf(who.identity.publicKey, node.answer);
            const body = JSON.stringify(node.answer);
            if (node.homeGate) await node.homeGate;
            if (headers['If-None-Match'] === tag) { record(304); return new Response(null, { status: 304 }); }
            record(200);
            return new Response(body, { status: 200, headers: { ETag: tag } });
        }
        if (u.pathname === '/api/global/watches' && req.method === 'POST') {
            const { lat, lng } = JSON.parse(req.body);
            record(200);
            return new Response(JSON.stringify({ watch: { id: 'w1', lat, lng, radiusKm: 10, createdAt: new Date().toISOString() } }), { status: 200 });
        }
        if (u.pathname === '/api/join/knock/status') {
            record(200);
            return new Response(JSON.stringify({ status: node.knockStatus }), { status: 200 });
        }
        if (u.pathname === '/api/join/knock/cancel' && req.method === 'POST') {
            record(200);
            return new Response('{}', { status: 200 });
        }
        if (u.pathname === '/api/node-admin/me') {
            record(200);
            return new Response(JSON.stringify({ role: node.role, communityName: 'Mullumbimby' }), { status: 200 });
        }
        if (u.pathname === '/api/members/preferences') {
            if (node.refuse) { record(node.refuse); return new Response('{"error":"Only a member of this community keeps a Home here."}', { status: node.refuse }); }
            const body = JSON.parse(req.body);
            if (node.keepsRow && node.answer.me && 'interests' in body.preferences) {
                node.answer = { ...node.answer, me: { ...node.answer.me, interests: body.preferences.interests } };
            }
            if (node.decideFor && body.preferences['home.layout']) {
                const layout = body.preferences['home.layout'];
                const decide = node.decideFor(layout.cards.find((c: { type: string }) => c.type === 'decide')?.settings?.show);
                const { decide: _old, ...rest } = node.answer.cards;
                node.answer = { ...node.answer, layout, cards: { ...rest, ...(decide ? { decide } : {}) } };
            }
            record(200);
            return new Response(JSON.stringify({ success: true, ...body.preferences }), { status: 200 });
        }
        record(404);
        return new Response('{}', { status: 404 });
    }) as any;
});

afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    root = null;
    host = null;
});

async function settle(rounds = 10) {
    for (let i = 0; i < rounds; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); });
}

async function render() {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(createElement(HomeScreen) as unknown as Parameters<Root['render']>[0]); });
    await settle();
}

const cards = () => Array.from(document.querySelectorAll('[data-testid^="home-card-"]'))
    .map(e => e.getAttribute('data-testid')!.replace('home-card-', ''))
    .filter(id => !id.endsWith('-menu'));
/** A chip past the eighth is behind More (slice SM7): open it first, as a member would. */
async function openMore(id: string) {
    if (document.querySelector(`[data-testid="home-interest-${id}"]`)) return;
    await act(async () => { (document.querySelector('[data-testid="home-interest-more"]') as HTMLElement).click(); });
}
const byLabel = (label: string) => document.querySelector(`[aria-label="${label.replace(/"/g, '\\"')}"]`) as HTMLElement | null;
const homeReads = () => node.requests.filter(r => new URL(r.url).pathname === '/api/home');
/**
 * A newcomer's Home past the tour as this file's local member draws it: the default list less Welcome, in its order
 * (DESIGN-home-default-fable.md §2.2), each card drawn only where the fixture gives it something to say. The Pulse after
 * Coming up since DESIGN-pulse-home-fable.md §3.5 (P0): the fixture has a neighbour's link this week.
 */
const NEWCOMER_DRAWN = ['steps', 'market', 'interests', 'events', 'pulse', 'beans', 'joined', 'tips', 'community'];
/** The default list less Welcome, less Coming up; and less the Market too (the edits the standby tests make). */
const STARTER_LESS_EVENTS = HOME_STARTER_SET.filter(id => id !== 'events');
const STARTER_LESS_BOTH = HOME_STARTER_SET.filter(id => id !== 'events' && id !== 'market');
const marketOrder = () => Array.from(document.querySelectorAll('[data-testid^="home-market-p"]')).map(e => e.getAttribute('data-testid')!.replace('home-market-', ''));
// What the phone sent since a point, the cards a layout save named, the phone-only mark (index.tsx `phoneOver`), a Remove
// through a card's "…" menu, and whether Arrange says the cards aren't on the account yet (review of #1699, confirmation).
const trace = (from = 0) => node.requests.slice(from).map(r => `${r.method} ${new URL(r.url).pathname} ${r.status}`);
const sentIds = (r: { body: string }) => (JSON.parse(r.body).preferences['home.layout'].cards as { id: string }[]).map(c => c.id);
const markKey = () => homeLayoutPhoneOnlyStoreKey(who.identity.publicKey, NODE);
async function removeVia(id: string) {
    await act(async () => { (document.querySelector(`[data-testid="home-card-${id}-menu"]`) as HTMLElement).click(); });
    await act(async () => { (document.querySelector('[data-testid="home-menu-remove"]') as HTMLElement).click(); });
    await settle();
}
async function notOnAccountShown() {
    await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
    const shown = !!document.querySelector('[data-testid="home-arrange-not-on-account"]');
    await act(async () => { (document.querySelector('[data-testid="home-arrange-done"]') as HTMLElement).click(); });
    return shown;
}

describe('a new local member\'s first landing (§3.2 (b) day one)', () => {
    it('one request for the whole screen, and the cards in the design\'s order', async () => {
        await render();
        expect(node.requests.map(r => `${r.method} ${new URL(r.url).pathname}`)).toEqual(['GET /api/home']);
        expect(cards()).toEqual(['steps', 'tips', 'interests', 'events', 'market', 'joined', 'pulse', 'beans', 'community']);
    });

    it('each card\'s caption is a heading, and each "…" says which card it is for; Needs you and the community card have none', async () => {
        await render();
        const headings = Array.from(document.querySelectorAll('h1, [role="heading"]')).map(h => h.textContent);
        expect(headings).toEqual(expect.arrayContaining(['Home', 'First steps', 'What are you into?', 'Coming up', 'New in the Market', 'Who joined', 'The Pulse', 'Your Beans', 'Mullumbimby']));
        for (const name of ['First steps', 'What are you into?', 'Coming up', 'New in the Market', 'Who joined', 'The Pulse', 'Your Beans']) {
            expect(byLabel(`Card options for ${name}`), name).not.toBeNull();
        }
        expect(byLabel('Card options for Mullumbimby')).toBeNull();
    });

    it('each line is one target with its whole text for the screen reader, and lines are bounded', async () => {
        await render();
        expect(byLabel('Offer: Sourdough. 12 Beans. Goods. Opens the listing.')).not.toBeNull();
        expect(byLabel('Need: Help moving a couch. Labour. Opens the listing.')).not.toBeNull();
        expect(Array.from(document.querySelectorAll('[aria-label*="Repair café"]')).map(e => e.getAttribute('aria-label'))[0])
            .toMatch(/Repair café\. You're marked going\. Opens the event\./);
        expect(byLabel('0 Beans · nothing to repay. Your credit opens with a first trade. Opens your Ledger.')).not.toBeNull();
        expect(byLabel('Post your first Offer, not done yet')).not.toBeNull();
        // Row text never runs on: every line has a line limit.
        const rows = Array.from(document.querySelectorAll('[data-testid^="home-market-p"] span[data-lines]'));
        expect(rows.length).toBeGreaterThan(0);
        expect(document.querySelector('[data-testid^="home-market-p"] [data-testid="category-tile"]')).not.toBeNull();
        // The Beans card says Beans, never Ʀ; nothing is worded as an unlock.
        expect(document.body.textContent).not.toMatch(/Ʀ|unlock/i);
    });

    it('"See all", "All events", "Arrange" go where they say; a step opens its screen', async () => {
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-events-calendar"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith('/calendar');
        await act(async () => { (document.querySelector('[data-testid="home-events-all"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/market', params: { filter: 'events' } });
        await act(async () => { (document.querySelector('[data-testid="home-market-all"]') as HTMLElement).click(); });
        expect(nav.router.navigate).toHaveBeenCalledWith('/(tabs)/market');
        await act(async () => { (document.querySelector('[data-testid="home-step-post-offer"]') as HTMLElement).click(); });
        // "Post an Offer" opens the sheet of drafts (slice O2); the composer opens from a row, and "Something else" is the blank one.
        expect(document.querySelector('[data-testid="starter-offers-sheet"]')).not.toBeNull();
        expect(nav.router.push).not.toHaveBeenCalledWith({ pathname: '/new-listing', params: { newPost: 'offer' } });
        await act(async () => { (document.querySelector('[data-testid="starter-offer-other"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/new-listing', params: { newPost: 'offer' } });
        expect(document.querySelector('[data-testid="starter-offers-sheet"]')).toBeNull();
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        expect(document.querySelector('[data-testid="home-arrange-done"]')).not.toBeNull();
    });
});

describe('Asked near you, and the First steps line for a Need (cold-start N2)', () => {
    const NEEDS = () => {
        const now = Date.now();
        return [
            { id: 'n1', title: 'Borrow a trailer Saturday', category: 'tools', price_c: 2000, createdAt: iso(now - 2 * H), photoUrl: null },
            { id: 'n2', title: 'Someone to dig a bed', category: 'labour', price_c: 4000, createdAt: iso(now - 26 * H), photoUrl: null },
            { id: 'n3', title: 'Lift to Lismore Thursday', category: 'transport', price_c: 0, createdAt: iso(now - 3 * 24 * H), photoUrl: null },
        ];
    };
    /** A local member whose list holds the card after the Market, with the Needs the node sent and First steps as it stands. */
    function withAsked(over: { items?: Array<ReturnType<typeof NEEDS>[number] & { priceType?: string; by?: string }> | null; firstNeed?: boolean; firstOffer?: boolean; stars?: string[] } = {}): HomeAnswer {
        const a = localMember();
        const list = a.layout!.cards;
        const at = list.findIndex(c => c.type === 'market');
        return {
            ...a,
            me: { ...a.me!, firstOffer: over.firstOffer ?? true, interests: over.stars ?? [] },
            layout: { ...a.layout!, cards: [...list.slice(0, at + 1), { id: 'asked', type: 'asked' }, ...list.slice(at + 1)] },
            cards: {
                ...a.cards,
                steps: { ...a.cards.steps!, firstOffer: over.firstOffer ?? true, ...(over.firstNeed === undefined ? {} : { firstNeed: over.firstNeed }) },
                ...(over.items === null ? {} : { asked: { items: over.items ?? NEEDS() } }),
            },
        };
    }
    const rowIds = () => Array.from(document.querySelectorAll('[data-testid^="home-asked-n"]')).map(e => e.getAttribute('data-testid')!.replace('home-asked-', ''));

    it('the card comes after the Market with a row for each Need: its title, "20 Beans · 2h ago", and the sentence a screen reader hears for any Need', async () => {
        node.answer = withAsked();
        await render();
        expect(cards().indexOf('asked')).toBe(cards().indexOf('market') + 1);
        expect(rowIds()).toEqual(['n1', 'n2', 'n3']);
        const row = document.querySelector('[data-testid="home-asked-n1"]') as HTMLElement;
        expect(row.textContent).toContain('Borrow a trailer Saturday');
        expect(row.textContent).toContain('20 Beans · 2h ago');
        expect(row.getAttribute('aria-label')).toMatch(/^Need: Borrow a trailer Saturday\. 20 Beans · 2h ago\. [^.]+\. Opens the listing\.$/);
        // A Need that asks nothing says Free, and how long ago.
        expect(document.querySelector('[data-testid="home-asked-n3"]')!.textContent).toContain('Free · 3d ago');
        // The caption is the card's name, and the card says nothing of a unit or an unlock.
        expect(document.querySelector('[data-testid="home-card-asked"]')!.textContent).toContain('Asked near you');
        expect(document.querySelector('[data-testid="home-card-asked"]')!.textContent).not.toMatch(/Ʀ|unlock|resilience|survival/i);
    });

    it('a Need priced by the hour or the month says so, on the row and in the sentence a screen reader hears; a fixed price and Free are as before', async () => {
        const [fixed, , free] = NEEDS();
        node.answer = withAsked({ items: [
            { ...fixed, id: 'n1', price_c: 2000, priceType: 'hourly' },
            { ...fixed, id: 'n2', title: 'Someone to mind the shop', price_c: 30000, priceType: 'monthly' },
            { ...fixed, id: 'n3', title: 'Lift to Lismore Thursday', price_c: 2500, priceType: 'fixed' },
            { ...free, id: 'n4', priceType: 'hourly' },
        ] });
        await render();
        const row = (id: string) => document.querySelector(`[data-testid="home-asked-${id}"]`) as HTMLElement;
        expect(row('n1').textContent).toContain('20 Beans /Hr · 2h ago');
        expect(row('n1').getAttribute('aria-label')).toMatch(/^Need: Borrow a trailer Saturday\. 20 Beans \/Hr · 2h ago\. [^.]+\. Opens the listing\.$/);
        expect(row('n2').textContent).toContain('300 Beans /Mo · ');
        expect(row('n2').getAttribute('aria-label')).toContain('300 Beans /Mo · ');
        // A fixed price is a total, and Free never carries a unit.
        expect(row('n3').textContent).toContain('25 Beans · ');
        expect(row('n3').textContent).not.toContain('/');
        expect(row('n4').textContent).toContain('Free · 3d ago');
        expect(row('n4').textContent).not.toContain('/');
        expect(row('n4').getAttribute('aria-label')).not.toContain('/');
    });

    it('a tap anywhere on a row opens the Need; See all Needs opens the Market on its Needs pill', async () => {
        node.answer = withAsked();
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-asked-n2"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/post/[id]', params: { id: 'n2' } });
        await act(async () => { (document.querySelector('[data-testid="home-asked-all"]') as HTMLElement).click(); });
        expect(nav.router.navigate).toHaveBeenCalledWith({ pathname: '/(tabs)/market', params: { filter: 'needs' } });
    });

    it('a row says who asked, and a Need asked more than 30 days ago is not listed; a card of only such Needs is not drawn (SM7)', async () => {
        const [first, second] = NEEDS();
        const aged = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
        node.answer = withAsked({ items: [
            { ...first, id: 'n1', by: 'Vic' },
            { ...second, id: 'n2', by: 'Uma', createdAt: aged(29) },
            { ...second, id: 'n3', createdAt: aged(31) },
        ] });
        await render();
        expect(rowIds()).toEqual(['n1', 'n2']);
        const row = document.querySelector('[data-testid="home-asked-n1"]') as HTMLElement;
        expect(row.textContent).toContain('Vic · 20 Beans · 2h ago');
        expect(row.getAttribute('aria-label')).toContain('Vic · 20 Beans · 2h ago');
        await act(async () => { root!.unmount(); });
        host!.remove();
        node.answer = withAsked({ items: [{ ...first, createdAt: aged(31) }] });
        await render();
        expect(cards()).not.toContain('asked');
    });

    it('the member\'s stars first, the node\'s order inside each part', async () => {
        node.answer = withAsked({ stars: ['labour', 'transport'] });
        await render();
        expect(rowIds()).toEqual(['n2', 'n3', 'n1']);
    });

    it('no Need to show: no card, no empty box (the node sends none, or an empty list)', async () => {
        node.answer = withAsked({ items: null });
        await render();
        expect(cards()).not.toContain('asked');
        expect(document.body.textContent).not.toContain('Asked near you');
    });

    it('First steps: "Ask for one thing you\'d pay a neighbour for" opens the composer on a Need, after the interests line and before the invite', async () => {
        node.answer = withAsked({ firstNeed: false });
        await render();
        const order = Array.from(document.querySelectorAll('[data-testid^="home-step-"]')).map(e => e.getAttribute('data-testid'));
        expect(order.filter(id => ['home-step-interests', 'home-step-need', 'home-step-invite'].includes(id!))).toEqual(['home-step-interests', 'home-step-need', 'home-step-invite']);
        expect(byLabel("Ask for one thing you'd pay a neighbour for, not done yet")).not.toBeNull();
        await act(async () => { (document.querySelector('[data-testid="home-step-need"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/new-listing', params: { newPost: 'need' } });
    });

    // DESIGN-home-default-fable.md §2.4 (slice D2): only what is left is drawn; the count says what is done. The done line
    // used to stay as a ticked row that opened nothing.
    it('First steps: once a Need is posted the line is ticked (S5\'s tick list) and the count says it; before the first Offer, or from a node that sent no fact, there is no line', async () => {
        node.answer = withAsked({ firstNeed: true });
        await render();
        // Ticked, and no longer a button: it opens nothing.
        expect(byLabel("Ask for one thing you'd pay a neighbour for, done")!.getAttribute('role')).not.toBe('button');
        expect(byLabel("Ask for one thing you'd pay a neighbour for, not done yet")).toBeNull();
        expect(document.querySelector('[data-testid="home-steps-count"]')!.textContent).toMatch(/^\d+ of \d+ done$/);
        await act(async () => { root!.unmount(); });
        host!.remove();
        node.answer = withAsked({ firstOffer: false, firstNeed: false });
        await render();
        expect(document.querySelector('[data-testid="home-step-need"]')).toBeNull();
        await act(async () => { root!.unmount(); });
        host!.remove();
        node.answer = withAsked({ firstNeed: undefined });
        await render();
        expect(document.querySelector('[data-testid="home-step-need"]')).toBeNull();
    });
});

describe('tailoring: the "…" menu, Arrange, interests', () => {
    it('Remove: the card goes at once, the instance leaves the list on the phone and the account, and it is said (CARD-FRAME §1.3)', async () => {
        await render();
        await act(async () => { byLabel('Card options for Coming up')!.click(); });
        expect(document.querySelector('[data-modal]')?.textContent).toContain('Remove');
        expect(document.querySelector('[data-modal]')?.textContent).not.toContain('Hide');
        expect(document.querySelector('[data-modal]')?.textContent).not.toContain('Settings');
        // One way to move a card, on the card: the "…" has Arrange and no moves.
        expect(document.querySelector('[data-testid="home-menu-arrange"]')).not.toBeNull();
        expect(byLabel('Move Coming up up')).toBeNull();
        expect(byLabel('Move Coming up down')).toBeNull();
        await act(async () => { byLabel('Remove Coming up from Home')!.click(); });
        await settle();
        expect(cards()).not.toContain('events');
        const phone = JSON.parse(mem.store.get(homeLayoutStoreKey(who.identity.publicKey, NODE))!);
        expect(phone.v).toBe(2);
        expect(phone.cards.map((c: { id: string }) => c.id)).not.toContain('events');
        const post = node.requests.find(r => r.method === 'POST')!;
        expect(JSON.parse(post.body).preferences['home.layout'].cards.map((c: { id: string }) => c.id)).not.toContain('events');
        expect(boundSignatureValid(post, who.identity.publicKey)).toBe(true);
        expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Coming up removed. Add a card brings it back.');
        // A remove reads nothing.
        expect(homeReads()).toHaveLength(1);
    });

    it('Add a card: a card on the list that draws nothing now says so under "On Home" (W1 of the 23 Dec 2026 sweep); one drawn says nothing more', async () => {
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
        const onHome = Array.from(document.querySelectorAll('[data-testid$="-on-home"]')).map(e => e.getAttribute('data-testid')!.replace(/^add-card-|-on-home$/g, ''));
        const drawnNow = cards();
        const statusOf = (type: string) => document.querySelector(`[data-testid="add-card-${type}-status"]`)?.textContent ?? null;
        const waiting = onHome.filter(type => !drawnNow.includes(type) && type !== 'tips');
        const shown = onHome.filter(type => drawnNow.includes(type) && type !== 'tips');
        // Both kinds are on this Home, so neither half of the rule passes by having nothing to check.
        expect(waiting.length).toBeGreaterThan(0);
        expect(shown.length).toBeGreaterThan(0);
        for (const type of waiting) expect([type, statusOf(type)]).toEqual([type, type === 'sky' ? 'Nothing to show now: no place is known.' : 'Nothing to show now']);
        for (const type of shown) expect([type, statusOf(type)]).toEqual([type, null]);
    });

    it('Add a card: only this node\'s types, "On Home" for one already there; Add puts it first, says so, and reads Home only after the save is answered', async () => {
        await render();
        await act(async () => { byLabel('Card options for The Pulse')!.click(); });
        await act(async () => { byLabel('Remove The Pulse from Home')!.click(); });
        await settle();
        expect(cards()).not.toContain('pulse');
        await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
        expect(document.querySelector('[data-testid="add-card-sheet"]')).not.toBeNull();
        expect(document.querySelector('[data-testid="add-card-beans-on-home"]')).not.toBeNull();
        expect(document.querySelector('[data-testid="add-card-find"]')).toBeNull();
        expect(byLabel('Your Beans is already on Home')).not.toBeNull();
        const before = node.requests.length;
        await act(async () => { byLabel('Add The Pulse to Home')!.click(); });
        await settle();
        expect(document.querySelector('[data-testid="add-card-sheet"]')).toBeNull();
        expect(cards()[0]).toBe('pulse');
        expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('The Pulse added to Home');
        const after = node.requests.slice(before).map(r => `${r.method} ${new URL(r.url).pathname}`);
        // The save first, and the read only once it is answered (§2.4), with the card in it. (This test node doesn't keep
        // layouts, so its next answer is older than the phone's and the phone sends its list again after: not counted.)
        expect(after.slice(0, 2)).toEqual(['POST /api/members/preferences', 'GET /api/home']);
        expect(JSON.parse(node.requests[before].body).preferences['home.layout'].cards[0]).toEqual({ id: 'pulse', type: 'pulse' });
        expect(homeReads().at(-1)!.url).toContain('pulse');
    });

    it('a search saved from the Market with a category comes to Home in that category\'s colour (S2)', async () => {
        const settings = searchFromMarket({ q: 'seedlings', category: 'garden', kind: 'offer' })!;
        const lime = lightColors.card.lime;
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify({
            v: 2, cards: [{ id: 'search-k7mq', type: 'search', settings }, { id: 'search-m4p9', type: 'search', settings: { q: 'eggs', kind: 'any' } }],
            dismissed: {}, updatedAt: new Date().toISOString(),
        }));
        await render();
        const band = (id: string) => JSON.parse(document.querySelector(`[data-testid="card-band-${id}"]`)!.getAttribute('data-style')!);
        expect(band('search-k7mq').backgroundColor).toBe(lime.tint);
        // No category: the Market's orange, as before.
        expect(band('search-m4p9').backgroundColor).toBe(lightColors.card.orange.tint);
    });

    it('the picker shows each card\'s hue as a dot before its name: decoration, no label, hidden from a screen reader (S2)', async () => {
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
        const dot = (type: string) => document.querySelector(`[data-testid="add-card-${type}-dot"]`) as HTMLElement;
        expect(JSON.parse(dot('events').getAttribute('data-style')!)).toMatchObject({ width: 10, height: 10, backgroundColor: lightColors.card.violet.ink });
        expect(JSON.parse(dot('search').getAttribute('data-style')!).backgroundColor).toBe(lightColors.card.orange.ink);
        expect(JSON.parse(dot('groups').getAttribute('data-style')!).backgroundColor).toBe(lightColors.card.rose.ink);
        for (const d of Array.from(document.querySelectorAll('[data-testid^="add-card-"][data-testid$="-dot"]'))) {
            expect(d.getAttribute('aria-hidden')).toBe('true');
            expect(d.hasAttribute('aria-label')).toBe(false);
            expect(d.textContent).toBe('');
        }
    });

    it('a saved search: Add opens its settings sheet, Add to Home puts it first with its words, and it says it fills in from the node', async () => {
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
        await act(async () => { byLabel('Add A saved search to Home')!.click(); });
        await settle(2);
        expect(document.querySelector('[data-testid="card-settings-sheet"]')).not.toBeNull();
        const input = document.querySelector('[data-testid="card-settings-words"]') as HTMLElement;
        expect(input).not.toBeNull();
    });

    it('the settings sheet asks Offers or Needs or both, a category and a distance; Add to Home sends them (CARD-FRAME §4, §5.2 item 20)', async () => {
        node.answer = { ...localMember(), me: { ...localMember().me!, area: { lat: -28.55, lng: 153.5 } } };
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
        await act(async () => { byLabel('Add A saved search to Home')!.click(); });
        await settle(2);
        const chosen = (id: string) => Array.from(document.querySelectorAll(`[data-testid="card-settings-${id}"] [aria-selected="true"]`), e => e.textContent);
        const labels = (id: string) => Array.from(document.querySelectorAll(`[data-testid="card-settings-${id}"] button`), e => e.textContent);
        expect(labels('kind')).toEqual(['Both', 'Offers', 'Needs']);
        expect(chosen('kind')).toEqual(['Both']);
        expect(labels('km')).toEqual(['Any distance', '1 km', '2 km', '5 km', '10 km', '25 km']);
        expect(labels('category')[0]).toBe('Any category');
        expect(labels('category')).toHaveLength(18);
        const input = document.querySelector('[data-testid="card-settings-words"]') as HTMLInputElement;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'eggs');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => { (document.querySelector('[data-testid="card-settings-kind-need"]') as HTMLElement).click(); });
        await act(async () => { (document.querySelector('[data-testid="card-settings-category-food"]') as HTMLElement).click(); });
        await act(async () => { (document.querySelector('[data-testid="card-settings-km-5"]') as HTMLElement).click(); });
        expect(chosen('kind')).toEqual(['Needs']);
        expect(chosen('km')).toEqual(['5 km']);
        const before = node.requests.length;
        await act(async () => { (document.querySelector('[data-testid="card-settings-done"]') as HTMLElement).click(); });
        await settle();
        const post = node.requests.slice(before).find(r => r.method === 'POST')!;
        expect(JSON.parse(post.body).preferences['home.layout'].cards[0]).toMatchObject({ type: 'search', settings: { q: 'eggs', kind: 'need', category: 'food', km: 5 } });
    });

    it('with no point to measure from (no area, a local community) the sheet offers no distance', async () => {
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
        await act(async () => { byLabel('Add A saved search to Home')!.click(); });
        await settle(2);
        expect(document.querySelector('[data-testid="card-settings-kind"]')).not.toBeNull();
        expect(document.querySelector('[data-testid="card-settings-km"]')).toBeNull();
    });

    it('the settings sheet stands above the keyboard: lifted by its height and fitted above it, as Create a Group is (review of #1699, finding 3)', async () => {
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
        await act(async () => { byLabel('Add A saved search to Home')!.click(); });
        await settle(2);
        const style = () => JSON.parse(document.querySelector('[data-testid="card-settings-sheet"]')!.getAttribute('data-style')!);
        expect(style()).toMatchObject({ marginBottom: 0, maxHeight: 569 * 0.9 });
        // The keyboard comes up (283 dp of 569, measured on the emulator at the floor) as the member types.
        keyboard.height = 283;
        keyboard.isVisible = true;
        const input = document.querySelector('[data-testid="card-settings-words"]') as HTMLInputElement;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'eggs');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        // Insets top 24 + 8: the sheet sits on the keyboard and fits between it and the status bar.
        expect(style()).toMatchObject({ marginBottom: 283, maxHeight: 569 - 283 - 32 });
    });

    it('a tap on an interest reorders the Market card in place, before the save lands, and saves to both copies', async () => {
        await render();
        expect(marketOrder()).toEqual(['p1', 'p2', 'p3']);
        node.hang = true; // the save never answers: the reorder must not wait on it
        await act(async () => { (document.querySelector('[data-testid="home-interest-food"]') as HTMLElement).click(); });
        await settle(3);
        expect(marketOrder()).toEqual(['p3', 'p1', 'p2']);
        expect(JSON.parse(mem.store.get('bp_fav_categories')!)).toEqual(['food']);
        // The card stays while Home is in front, so "a few" can be picked: the second star reorders again.
        expect((document.querySelector('[data-testid="home-interest-food"]') as HTMLElement).getAttribute('aria-selected')).toBe('true');
        await openMore('labour');
        await act(async () => { (document.querySelector('[data-testid="home-interest-labour"]') as HTMLElement).click(); });
        await settle(3);
        expect(marketOrder()).toEqual(['p2', 'p3', 'p1']);
        expect(JSON.parse(mem.store.get('bp_fav_categories')!)).toEqual(['food', 'labour']);
    });

    // #3408 slice I4: the chips are what the community keeps (`features.interestIds`, I2), and a theme star orders by tags.
    it("a community that keeps all 22 draws all 22 in the picker's order; a Music star brings the guitar lesson filed under Education to the top", async () => {
        const chips = () => Array.from(document.querySelectorAll('[data-testid^="home-interest-"]')).map(e => e.getAttribute('data-testid')!.replace('home-interest-', ''));
        const base = localMember();
        const guitar = { id: 'p3', type: 'offer' as const, title: 'Guitar lessons', category: 'education', photoUrl: null, tags: ['arts.music.guitar'] };
        node.answer = {
            ...base, features: { ...base.features, interestIds: [...INTEREST_IDS] } as HomeAnswer['features'],
            cards: { ...base.cards, market: { ...base.cards.market!, items: [base.cards.market!.items[0], base.cards.market!.items[1], guitar] } },
        };
        await render();
        expect(chips()).toEqual([...INTEREST_IDS.slice(0, 8), 'more']);
        await act(async () => { (document.querySelector('[data-testid="home-interest-more"]') as HTMLElement).click(); });
        expect(chips()).toEqual([...INTEREST_IDS]);
        expect(marketOrder()).toEqual(['p1', 'p2', 'p3']);
        node.hang = true;
        await act(async () => { (document.querySelector('[data-testid="home-interest-music"]') as HTMLElement).click(); });
        await settle(3);
        expect(marketOrder()).toEqual(['p3', 'p1', 'p2']);
        expect(JSON.parse(mem.store.get('bp_fav_categories')!)).toEqual(['music']);
        // Sport is no star of the guitar's: the order the node sent (nothing starred on the card).
        await act(async () => { (document.querySelector('[data-testid="home-interest-music"]') as HTMLElement).click(); });
        await act(async () => { (document.querySelector('[data-testid="home-interest-sport"]') as HTMLElement).click(); });
        await settle(3);
        expect(marketOrder()).toEqual(['p1', 'p2', 'p3']);
    });

    it("a community from before it (1.4.7, no interestIds) draws the Market's 17, Mindset among them, and no theme a star of which it would drop", async () => {
        const chips = () => Array.from(document.querySelectorAll('[data-testid^="home-interest-"]')).map(e => e.getAttribute('data-testid')!.replace('home-interest-', ''));
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-interest-more"]') as HTMLElement).click(); });
        expect(chips()).toHaveLength(17);
        expect(chips()).toContain('mindset');
        for (const theme of ['music', 'sport', 'fun', 'clothing', 'culture']) expect(chips()).not.toContain(theme);
    });

    it("What are you into? says we'll tell you when a neighbour asks only where the community says askedPush (cold start N3) and the phone allows notifications (N2b)", async () => {
        const note = () => document.querySelector('[data-testid="home-interests-note"]')?.textContent;
        node.answer = { ...localMember(), features: { ...localMember().features, askedPush: true } as HomeAnswer['features'] };
        phoneSays.now = { status: 'granted', canAskAgain: true };
        await render();
        expect(note()).toBe("Tap a few. What you star comes first here and in the Market, and we'll tell you when a neighbour asks for it.");
    });

    // Slice N2b's true line: the note never promises a push this phone can't show.
    for (const [state, says] of [
        ['never asked', { status: 'undetermined', canAskAgain: true }],
        ["the phone said no (Android's first)", { status: 'denied', canAskAgain: true }],
        ["the phone said no (an iPhone's Don't Allow)", { status: 'denied', canAskAgain: false }],
        ['nothing to turn on here', null],
    ] as const) {
        it(`where the community says askedPush but this phone doesn't allow notifications (${state}): the note promises no push`, async () => {
            const note = () => document.querySelector('[data-testid="home-interests-note"]')?.textContent;
            node.answer = { ...localMember(), features: { ...localMember().features, askedPush: true } as HomeAnswer['features'] };
            phoneSays.now = says;
            await render();
            expect(note()).toBe('Star what you like to see it first.');
        });
    }

    it('a community that says nothing of it (global, Beans off, a node from before N3): the note promises no push', async () => {
        const note = () => document.querySelector('[data-testid="home-interests-note"]')?.textContent;
        await render();
        expect(note()).toBe('Star what you like to see it first.');
    });
});

// Slice N2b (DESIGN-notify-and-backup-asks-fable-amend2.md §12.3): a star on What are you into?, where the community tells members
// when a neighbour asks, is the moment for "Hear when a neighbour asks for one of these." [Tell me] under the chips. Whether it
// shows is core's rule through this phone's record (the real utils/notification-permission.ts) and the phone's own answer.
describe('What are you into?: the named line at a star (slice N2b)', () => {
    afterEach(() => { scheme.dark = false; });
    const RECORD_KEY = NOTIFICATION_PERMISSION_STORE_KEY;
    const LINE = 'Hear when a neighbour asks for one of these.';
    const tapChip = async (id: string) => {
        await openMore(id);
        await act(async () => { (document.querySelector(`[data-testid="home-interest-${id}"]`) as HTMLElement).click(); });
        await settle(6);
    };
    const lineEl = () => document.querySelector('[data-testid="notify-line"]');
    /**
     * Nothing of the member's live (no event they answered; no posts or waiting lines on this phone): Home's card while something
     * is live (slice N3) is not theirs either, so it takes no day at the landing. Going to an event, it would take it, and one
     * soft ask a day would leave the star no line that day (the slot's rules: "Home's card while something is live" below).
     */
    const nothingLive = (a: HomeAnswer): HomeAnswer => ({
        ...a, cards: { ...a.cards, events: a.cards.events && { ...a.cards.events, items: a.cards.events.items.map(e => ({ ...e, rsvp: null })) } },
    });
    const asksPush = () => { node.answer = nothingLive({ ...localMember(), features: { ...localMember().features, askedPush: true } as HomeAnswer['features'] }); };
    /**
     * A member who met the join's screen on this phone a month ago and said Later: the phone never asked, and Home's once card
     * is not theirs (slice N1h), so the landing takes no day. With an empty record the once card would take it, and one soft
     * ask a day leaves the star no line that day (notify-once-card.test.ts pins that).
     */
    const joinedHere = () => ({ state: 'unanswered', updatedAt: 0, joinAt: Date.now() - 30 * 86_400_000, laterAt: Date.now() - 30 * 86_400_000 });

    for (const dark of [false, true]) {
        it(`${dark ? 'dark' : 'light'}: never asked, a star brings the line under the chips; Tell me brings the phone's pop-up, says so, and the note promises the push`, async () => {
            scheme.dark = dark;
            asksPush();
            phoneSays.now = { status: 'undetermined', canAskAgain: true };
            mem.store.set(RECORD_KEY, JSON.stringify(joinedHere()));
            await render();
            expect(lineEl()).toBeNull();
            await tapChip('labour');
            expect(lineEl()?.textContent).toContain(LINE);
            // Under the chips: after the last one.
            const chips = Array.from(document.querySelectorAll('[data-testid^="home-interest-"]'));
            expect(!!(chips[chips.length - 1].compareDocumentPosition(lineEl()!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
            expect(phoneSays.asked).toBe(0);
            expect(JSON.parse(mem.store.get(RECORD_KEY)!)).toMatchObject({ askKind: 'line', lines: ['star'] });
            await act(async () => { (document.querySelector('[data-testid="notify-line-tell-me"]') as HTMLElement).click(); });
            await settle(6);
            expect(phoneSays.asked).toBe(1);
            expect(document.querySelector('[data-testid="notify-line-done"]')?.textContent).toContain("You'll hear when a neighbour asks for one of these.");
            expect(document.querySelector('[data-testid="home-interests-note"]')?.textContent).toBe("Tap a few. What you star comes first here and in the Market, and we'll tell you when a neighbour asks for it.");
        });
    }

    for (const [state, says, record] of [
        ["the phone said no (an iPhone's Don't Allow)", { status: 'denied', canAskAgain: false }, null],
        ["the phone said no (Android 13+'s first)", { status: 'denied', canAskAgain: true }, { state: 'unanswered', updatedAt: 0, phoneNoAt: Date.now() - 86_400_000 }],
        ['allowed already (or Android 8 to 12)', { status: 'granted', canAskAgain: true }, null],
        ["the day already taken (Home's once card today)", { status: 'undetermined', canAskAgain: true }, { state: 'unanswered', updatedAt: 0, askDay: localDay(new Date()), askKind: 'once', onceAt: Date.now() - 60_000 }],
        ['the star line shown before', { status: 'undetermined', canAskAgain: true }, { state: 'unanswered', updatedAt: 0, askDay: '2026-01-01', askKind: 'line', lines: ['star'] }],
    ] as const) {
        it(`${state}: a star brings no line, and the phone is not asked`, async () => {
            asksPush();
            phoneSays.now = says;
            if (record) mem.store.set(RECORD_KEY, JSON.stringify(record));
            await render();
            await tapChip('labour');
            expect(lineEl()).toBeNull();
            expect(phoneSays.asked).toBe(0);
        });
    }

    it('a community that sends no such push (global, Beans off): no line, and the rule is not asked', async () => {
        node.answer = nothingLive(localMember());
        phoneSays.now = { status: 'undetermined', canAskAgain: true };
        const kept = JSON.stringify(joinedHere());
        mem.store.set(RECORD_KEY, kept);
        await render();
        await tapChip('labour');
        expect(lineEl()).toBeNull();
        // Nothing written: the record is as it was before the landing and the star.
        expect(mem.store.get(RECORD_KEY)).toBe(kept);
    });

    it('taking a star off is no moment: no line, though the rule would allow one by then', async () => {
        asksPush();
        phoneSays.now = { status: 'undetermined', canAskAgain: true };
        // The star goes on while the day is taken (no line), then the day is free again, then the star comes off.
        const taken = { state: 'unanswered', updatedAt: 0, askDay: localDay(new Date()), askKind: 'once', onceAt: Date.now() - 60_000 };
        mem.store.set(RECORD_KEY, JSON.stringify(taken));
        await render();
        await tapChip('labour');
        expect(lineEl()).toBeNull();
        expect(document.querySelector('[data-testid="home-interest-labour"]')?.textContent).toContain('★');
        mem.store.set(RECORD_KEY, JSON.stringify({ state: 'unanswered', updatedAt: 0 }));
        await tapChip('labour');
        expect(document.querySelector('[data-testid="home-interest-labour"]')?.textContent).not.toContain('★');
        expect(lineEl()).toBeNull();
        expect(JSON.parse(mem.store.get(RECORD_KEY)!)).toEqual({ state: 'unanswered', updatedAt: 0 });
    });
});

// Slice N1h (DESIGN-notify-and-backup-asks-fable-amend2.md §7): a member already in (1.4.7's "Not now" on this phone) meets the
// join's ask once, as a card at the top of Home, through the real utils/notification-permission.ts and core's rule.
describe("Home's once card (slice N1h)", () => {
    afterEach(() => { scheme.dark = false; });
    const RECORD_KEY = NOTIFICATION_PERMISSION_STORE_KEY;
    const DECLINED_147 = { state: 'declined', updatedAt: Date.now() - 20 * 86_400_000 };
    const onceCard = () => document.querySelector('[data-testid="home-notify-once"]');
    const press = async (id: string) => {
        await act(async () => { (document.querySelector(`[data-testid="${id}"]`) as HTMLElement).click(); });
        await settle(6);
    };
    const hearLine = () => document.body.textContent!.includes('Hear when someone answers you');

    for (const dark of [false, true]) {
        it(`${dark ? 'dark' : 'light'}: the card at the top with the join's words; First steps' line and the way-back card wait; Later puts it away, not a no`, async () => {
            scheme.dark = dark;
            phoneSays.now = { status: 'undetermined', canAskAgain: true };
            mem.store.set(RECORD_KEY, JSON.stringify(DECLINED_147));
            safety.props = null;
            await render();
            expect(onceCard()).not.toBeNull();
            expect(document.querySelector('[data-testid="notify-once-title"]')?.textContent).toBe(`Hear from ${localMember().cards.community!.name}`);
            expect(document.querySelector('[data-testid="notify-once-arrives"]')?.textContent).toBe("When a neighbour writes, someone answers you, or an event you're going to changes. Never ads.");
            // Above every card.
            const first = document.querySelector('[data-testid^="home-card-"]')!;
            expect(!!(onceCard()!.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
            // Never with the way-back card, and First steps' own line waits while it is up.
            expect(safety.props).toBeNull();
            expect(hearLine()).toBe(false);
            expect(JSON.parse(mem.store.get(RECORD_KEY)!)).toMatchObject({ askKind: 'once', onceAt: expect.any(Number) });
            await press('notify-once-later');
            expect(onceCard()).toBeNull();
            expect(phoneSays.asked).toBe(0);
            const kept = JSON.parse(mem.store.get(RECORD_KEY)!);
            expect(kept).toMatchObject({ onceClosedAt: expect.any(Number), laterAt: expect.any(Number) });
            expect(kept.phoneNoAt).toBeUndefined();
            // Not a no: First steps' line is back; the way-back card takes the next landing, not this one.
            expect(hearLine()).toBe(true);
            expect(safety.props).toBeNull();
        });
    }

    it('Turn on notifications brings the phone\'s own pop-up (only that tap), and its yes takes the card away', async () => {
        phoneSays.now = { status: 'undetermined', canAskAgain: true };
        mem.store.set(RECORD_KEY, JSON.stringify(DECLINED_147));
        await render();
        expect(phoneSays.asked).toBe(0);
        await press('notify-once-turn-on');
        await settle(6);
        expect(phoneSays.asked).toBe(1);
        expect(onceCard()).toBeNull();
        expect(JSON.parse(mem.store.get(RECORD_KEY)!)).toMatchObject({ state: 'granted' });
    });

    for (const [state, says, record] of [
        ["the phone said no (an iPhone's Don't Allow)", { status: 'denied', canAskAgain: false }, DECLINED_147],
        ['allowed already (or Android 8 to 12)', { status: 'granted', canAskAgain: true }, DECLINED_147],
        ["the join's screen was shown on this phone", { status: 'undetermined', canAskAgain: true }, { state: 'unanswered', updatedAt: 0, joinAt: Date.now() - 86_400_000, laterAt: Date.now() - 86_400_000 }],
        ['put away with Later before', { status: 'undetermined', canAskAgain: true }, { ...DECLINED_147, onceAt: Date.now() - 2 * 86_400_000, onceClosedAt: Date.now() - 2 * 86_400_000, laterAt: Date.now() - 2 * 86_400_000 }],
        ['8 days untouched: folded into First steps', { status: 'undetermined', canAskAgain: true }, { ...DECLINED_147, onceAt: Date.now() - 8 * 86_400_000 }],
    ] as const) {
        it(`${state}: no card, and the way-back card is not held`, async () => {
            phoneSays.now = says;
            mem.store.set(RECORD_KEY, JSON.stringify(record));
            safety.props = null;
            await render();
            expect(onceCard()).toBeNull();
            expect(safety.props).not.toBeNull();
            expect(phoneSays.asked).toBe(0);
        });
    }
});

// Slice N3, deciding review of #3348: Home's card while something of the member's is live (home-notify-live), in the once
// card's slot (index.tsx `homeMay`). Decided only once the once card is decided and neither up nor held on this landing, this
// landing's own answer of Home is in (never the one kept from before), and the way-back card has settled on that answer and is
// not up; one card at a time, and never one drawn for a moment and then gone. Each row says whether it is drawn and whether
// the day's one soft ask went to it (the record's askKind 'home' today). The fixture's member is going to the Repair café.
describe("Home's card while something is live (slice N3): the slot's rules, row by row", () => {
    const RECORD_KEY = NOTIFICATION_PERMISSION_STORE_KEY;
    const DAY = 86_400_000;
    /** The join's screen met long ago: no once card, so core's rule for the Home card is what is read. */
    const JOINED = { state: 'unanswered', updatedAt: 0, joinAt: Date.now() - 60 * DAY };
    /** 1.4.7's "Not now" on this phone: the once card comes, and on each landing for 7 days. */
    const DECLINED_147 = { state: 'declined', updatedAt: Date.now() - 20 * DAY };
    const homeCard = () => document.querySelector('[data-testid="home-notify-live"]');
    const onceCard = () => document.querySelector('[data-testid="home-notify-once"]');
    const dayTaken = () => {
        const r = JSON.parse(mem.store.get(RECORD_KEY) ?? '{}');
        return r.askKind === 'home' && r.askDay === localDay(new Date());
    };
    /** Home in front again: every focus effect left, then run again (a whole new landing, the once card's too). */
    const landAgain = async () => {
        await act(async () => {
            const effects = [...nav.all];
            for (const e of effects) e.leave?.();
            for (const e of effects) { const leave = e.cb(); e.leave = typeof leave === 'function' ? leave : null; }
        });
        await settle();
    };
    /** The app back in front while Home stays (no navigation, so the once card's landing goes on): each AppState listener since `from`. */
    const appBack = async (from: number) => {
        const calls = vi.mocked(AppState.addEventListener).mock.calls.slice(from) as unknown as [string, (s: string) => void][];
        await act(async () => { for (const [event, listener] of calls) if (event === 'change') listener('active'); });
        await settle();
    };

    /**
     * - way-back card: `up` (due on its own days), `down` (not due: up only if the first Beans arrive), `undecided` (its read
     *   never ends), `unlisted` (not on this Home: no card to wait for).
     * - once card: `up` (its first landing), `held` (up on this landing, then its record moves on and the app comes back: the
     *   same landing), `decided` (the join's screen met: no once card).
     * - answer: `fresh` (the node answers at once), `firstBeans` (the answer kept from before has no Beans and is drawn first;
     *   the node's answer, held, brings the first Beans).
     * - superseded: the member lands again while the way-back card's read is out, and the replaced read's word comes late.
     */
    type WayBack = 'up' | 'down' | 'undecided' | 'unlisted';
    type Once = 'up' | 'held' | 'decided';
    type Answer = 'fresh' | 'firstBeans';
    const rows: [WayBack, Once, Answer, boolean][] = [];
    for (const w of ['up', 'down', 'undecided', 'unlisted'] as const) {
        for (const o of ['up', 'held', 'decided'] as const) {
            for (const a of ['fresh', 'firstBeans'] as const) for (const s of [false, true]) rows.push([w, o, a, s]);
        }
    }
    /** What the row ends with: drawn (and the day its) only where the slot is free and the once card lets it. */
    function expected(w: WayBack, o: Once, a: Answer, superseded: boolean): boolean {
        const wayBackUp = w === 'up' || (w === 'down' && a === 'firstBeans');
        const slotFree = !wayBackUp && w !== 'undecided';
        // A held once card waits for the next landing: the superseded rows land again, where the record no longer has it.
        const onceLets = o === 'decided' || (o === 'held' && superseded);
        return slotFree && onceLets;
    }

    for (const [w, o, a, superseded] of rows) {
        const drawn = expected(w, o, a, superseded);
        it(`way-back ${w}, once card ${o}, answer ${a}${superseded ? ', a replaced read' : ''}: ${drawn ? 'drawn, the day its' : 'not drawn, the day free'}`, async () => {
            phoneSays.now = { status: 'undetermined', canAskAgain: true };
            mem.store.set(RECORD_KEY, JSON.stringify(o === 'decided' ? JOINED : DECLINED_147));
            safety.props = null;
            safety.due = w === 'up';
            safety.beans = a === 'firstBeans';
            let wayBackGo = () => {};
            if (w === 'undecided' || superseded) safety.hold = new Promise<void>((r) => { if (w !== 'undecided') wayBackGo = r; });
            if (w === 'unlisted') {
                const layout = { ...node.answer.layout!, cards: node.answer.layout!.cards.filter(c => c.type !== 'safety') };
                node.answer = { ...node.answer, layout };
                mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(layout));
            }
            let answerGo = () => {};
            if (a === 'firstBeans') {
                mem.store.set(homeAnswerStoreKey(who.identity.publicKey, NODE), JSON.stringify({
                    url: NODE, publicKey: who.identity.publicKey, asked: 'needs,safety,steps,deals,enterprise,events,market,decide,groups,joined,pulse,beans,notices,community',
                    etag: 'W/"home-x"', answer: node.answer, at: Date.now() - 60_000,
                }));
                node.answer = { ...node.answer, cards: { ...node.answer.cards, beans: { ...node.answer.cards.beans!, balance_c: 4000 } } };
                node.homeGate = new Promise<void>((r) => { answerGo = r; });
            }
            const listeners = vi.mocked(AppState.addEventListener).mock.calls.length;
            await render();
            if (a === 'firstBeans') {
                // The kept answer is drawn; the landing's own is out: nothing is decided on the kept one.
                expect(cards()).toContain('community');
                expect(homeCard()).toBeNull();
                expect(dayTaken()).toBe(false);
                await act(async () => { answerGo(); });
                await settle();
            }
            if (w === 'unlisted') expect(safety.props).toBeNull();
            if (o === 'held') {
                // Up on this landing; its record moves on (no once card by core's rule now) and the app comes back while Home
                // stays in front: still the once card's landing, which it holds through.
                expect(onceCard()).not.toBeNull();
                mem.store.set(RECORD_KEY, JSON.stringify(JOINED));
                await appBack(listeners);
                expect(onceCard()).toBeNull();
                expect(homeCard()).toBeNull();
                expect(dayTaken()).toBe(false);
            }
            if (superseded) {
                await landAgain();
                if (w !== 'unlisted') {
                    // The read the new landing replaced says it settled, late, for the landing before: it decides nothing.
                    const now = safety.props?.settleFor;
                    if (typeof now === 'number') await act(async () => { safety.props.onSettled(now - 1); });
                    await settle(4);
                    expect(homeCard()).toBeNull();
                    expect(dayTaken()).toBe(false);
                }
                await act(async () => { wayBackGo(); });
                await settle();
            }
            expect(!!homeCard()).toBe(drawn);
            expect(dayTaken()).toBe(drawn);
            if (drawn) expect(document.querySelector('[data-testid="notify-home-fact"]')?.textContent).toBe("You're going to Repair café.");
            expect(phoneSays.asked).toBe(0);
        });
    }

    it('× puts it away (30 days, counted), never a Later; Turn on is the phone\'s own pop-up, only at that tap', async () => {
        phoneSays.now = { status: 'undetermined', canAskAgain: true };
        mem.store.set(RECORD_KEY, JSON.stringify(JOINED));
        await render();
        expect(homeCard()).not.toBeNull();
        await act(async () => { (document.querySelector('[data-testid="notify-home-away"]') as HTMLElement).click(); });
        await settle(6);
        expect(homeCard()).toBeNull();
        const kept = JSON.parse(mem.store.get(RECORD_KEY)!);
        expect(kept).toMatchObject({ homeAways: 1, homeAwayAt: expect.any(Number) });
        expect(kept.laterAt).toBeUndefined();
        // Not back on the next landing.
        await landAgain();
        expect(homeCard()).toBeNull();

        act(() => root?.unmount());
        host?.remove();
        mem.store.set(RECORD_KEY, JSON.stringify(JOINED));
        await render();
        expect(phoneSays.asked).toBe(0);
        await act(async () => { (document.querySelector('[data-testid="notify-home-turn-on"]') as HTMLElement).click(); });
        await settle(6);
        expect(phoneSays.asked).toBe(1);
        expect(JSON.parse(mem.store.get(RECORD_KEY)!)).toMatchObject({ state: 'granted' });
        expect(homeCard()).toBeNull();
    });

    // Fix round 3 (deciding review of #3348 at 4b9716b3, inline at index.tsx `homeMay`): the app back while Home is in front (a
    // pull-down of the phone's own panels, a system prompt) reads Home again, and the card went for the whole read (up to 15 s)
    // and came back, the cards under it jumping up and back. A card already drawn now stays, the same view in the same place,
    // while a re-read of the same account is out; it goes only on a definite answer. A card not drawn yet still waits for the
    // landing to settle (the first finding's rule: never drawn for a moment and then gone). Nothing here draws a frame, so
    // "no jump" is the DOM's own record: the card's view never leaves the tree, and the views above Home's list (what sets the
    // cards' y) stay the same.
    describe('a card already drawn, then a re-read while Home is in front: kept in its place, gone only on a definite answer', () => {
        /** Each time the card's view came into the tree or left it, since the call. */
        function watchCard() {
            const seen: string[] = [];
            const isCard = (n: Node) => n instanceof Element && (n.matches('[data-testid="home-notify-live"]') || !!n.querySelector('[data-testid="home-notify-live"]'));
            const take = (rs: MutationRecord[]) => rs.forEach((r) => {
                r.addedNodes.forEach((n) => { if (isCard(n)) seen.push('in'); });
                r.removedNodes.forEach((n) => { if (isCard(n)) seen.push('out'); });
            });
            const obs = new MutationObserver(take);
            obs.observe(document.body, { childList: true, subtree: true });
            return { seen: () => { take(obs.takeRecords()); return [...seen]; }, stop: () => obs.disconnect() };
        }
        /** The views above Home's list, in order: what the cards' y is made of. */
        const above = () => {
            const out: string[] = [];
            for (let e = document.querySelector('[data-testid="home-list"]')?.previousElementSibling; e; e = e.previousElementSibling) out.unshift(e.getAttribute('data-testid') ?? e.tagName);
            return out;
        };
        const record = () => mem.store.get(RECORD_KEY);
        /** The card drawn on a first landing that settled (the way-back card listed, not due), the day its. */
        async function drawnOnLanding(o: { beans?: boolean } = {}) {
            phoneSays.now = { status: 'undetermined', canAskAgain: true };
            mem.store.set(RECORD_KEY, JSON.stringify(JOINED));
            safety.beans = !!o.beans;
            const listeners = vi.mocked(AppState.addEventListener).mock.calls.length;
            await render();
            const card = homeCard();
            expect(card).not.toBeNull();
            expect(dayTaken()).toBe(true);
            return { card, listeners, places: above(), kept: record() };
        }
        /** The landing the way-back card was last told is settled (Home's `settleFor`): a newer one once its own answer is in. */
        const settledOn = () => (typeof safety.props?.settleFor === 'number' ? safety.props.settleFor : 0);
        /**
         * Home's next read held at the node: the release, which waits (bounded) until a newer landing than the one before has its
         * answer in, then lets the decision run. A held once card takes the way-back card off Home: nothing to wait for then.
         */
        const holdRead = () => {
            let go = () => {};
            node.homeGate = new Promise<void>((r) => { go = r; });
            const was = settledOn();
            return async () => {
                await act(async () => { go(); });
                for (let i = 0; i < 200 && settledOn() <= was && !onceCard(); i++) await settle(1);
                await settle();
            };
        };
        /** While the read is out: the very card still drawn where it was, nothing above the list changed. */
        const stillInPlace = (s: { card: Element | null; places: string[] }, watch: { seen: () => string[] }) => {
            expect(homeCard()).toBe(s.card);
            expect(above()).toEqual(s.places);
            expect(watch.seen()).toEqual([]);
        };

        it('the app back, nothing changed: drawn through the read and after it, the same card, the day not spent again', async () => {
            const s = await drawnOnLanding();
            const reads = homeReads().length;
            const release = holdRead();
            const watch = watchCard();
            await appBack(s.listeners);
            stillInPlace(s, watch);
            await release();
            expect(homeReads().length).toBe(reads + 1);
            stillInPlace(s, watch);
            expect(record()).toBe(s.kept);
            watch.stop();
        });

        it('Home landed on again (a tab and back), nothing changed: the same, kept through its read', async () => {
            const s = await drawnOnLanding();
            const release = holdRead();
            const watch = watchCard();
            await landAgain();
            stillInPlace(s, watch);
            await release();
            stillInPlace(s, watch);
            expect(record()).toBe(s.kept);
            watch.stop();
        });

        it('the read brings the first Beans and the way-back card comes up: drawn through the read, then gone as that card comes', async () => {
            const s = await drawnOnLanding({ beans: true });
            expect(document.querySelector('[data-testid="one-way-back"]')).toBeNull();
            node.answer = { ...node.answer, cards: { ...node.answer.cards, beans: { ...node.answer.cards.beans!, balance_c: 4000 } } };
            const release = holdRead();
            const watch = watchCard();
            await appBack(s.listeners);
            stillInPlace(s, watch);
            await release();
            expect(document.querySelector('[data-testid="one-way-back"]')).not.toBeNull();
            expect(homeCard()).toBeNull();
            expect(watch.seen()).toEqual(['out']);
            watch.stop();
        });

        it('nothing live in the fresh read (no longer going): drawn through the read, gone only once it is in', async () => {
            const s = await drawnOnLanding();
            const items = node.answer.cards.events!.items.map(e => ({ ...e, rsvp: null }));
            node.answer = { ...node.answer, cards: { ...node.answer.cards, events: { ...node.answer.cards.events!, items } } };
            const release = holdRead();
            const watch = watchCard();
            await appBack(s.listeners);
            stillInPlace(s, watch);
            await release();
            expect(homeCard()).toBeNull();
            expect(watch.seen()).toEqual(['out']);
            watch.stop();
        });

        it('the once card comes up at a return while the read is out (another day: its record lets it again): it takes the slot then', async () => {
            const s = await drawnOnLanding();
            const release = holdRead();
            const watch = watchCard();
            await appBack(s.listeners);
            stillInPlace(s, watch);
            mem.store.set(RECORD_KEY, JSON.stringify(DECLINED_147));
            await appBack(s.listeners);
            expect(onceCard()).not.toBeNull();
            expect(homeCard()).toBeNull();
            await release();
            expect(onceCard()).not.toBeNull();
            expect(homeCard()).toBeNull();
            expect(watch.seen()).toEqual(['out']);
            watch.stop();
        });

        it("the phone's answer changes while the read is out (back from its settings with notifications on): gone then, not after the read", async () => {
            const s = await drawnOnLanding();
            const release = holdRead();
            const watch = watchCard();
            await appBack(s.listeners);
            stillInPlace(s, watch);
            phoneSays.now = { status: 'granted', canAskAgain: true };
            await appBack(s.listeners);
            expect(homeCard()).toBeNull();
            await release();
            expect(homeCard()).toBeNull();
            expect(watch.seen()).toEqual(['out']);
            watch.stop();
        });

        it("once gone, it stays gone while the read is out even if the phone's answer goes back: then decided afresh", async () => {
            const s = await drawnOnLanding();
            const release = holdRead();
            const watch = watchCard();
            phoneSays.now = { status: 'granted', canAskAgain: true };
            await appBack(s.listeners);
            expect(homeCard()).toBeNull();
            // Turned off again in the phone's settings, and back, the read still out: withdrawn is withdrawn, never drawn undecided.
            phoneSays.now = { status: 'undetermined', canAskAgain: true };
            await appBack(s.listeners);
            expect(homeCard()).toBeNull();
            expect(watch.seen()).toEqual(['out']);
            await release();
            // The landing settled: decided again, a new card (the day was its already: nothing written again).
            expect(homeCard()).not.toBeNull();
            expect(homeCard()).not.toBe(s.card);
            expect(record()).toBe(s.kept);
            watch.stop();
        });

        it('another account on the phone while the read is out (its Home kept here): gone with the account, decided afresh on its own landing', async () => {
            const s = await drawnOnLanding();
            const release = holdRead();
            const watch = watchCard();
            await appBack(s.listeners);
            stillInPlace(s, watch);
            const other = await draftIdentity();
            mem.store.set(homeLayoutStoreKey(other.publicKey, NODE), JSON.stringify(node.answer.layout));
            mem.store.set(homeAnswerStoreKey(other.publicKey, NODE), JSON.stringify({
                url: NODE, publicKey: other.publicKey, asked: 'needs,safety,steps,deals,enterprise,events,market,decide,groups,joined,pulse,beans,notices,community',
                etag: 'W/"home-x"', answer: node.answer, at: Date.now() - 60_000,
            }));
            who.identity = other;
            await act(async () => { root!.render(createElement(HomeScreen) as unknown as Parameters<Root['render']>[0]); });
            await settle();
            // Its Home drawn from the phone's copy, its own read out: no card on the kept answer.
            expect(cards()).toContain('community');
            expect(homeCard()).toBeNull();
            expect(watch.seen()).toEqual(['out']);
            await release();
            // Its own landing settled: the card is decided for it, a new one.
            expect(homeCard()).not.toBeNull();
            expect(homeCard()).not.toBe(s.card);
            watch.stop();
        });

        it('the same account switches to another community while the read is out: the first community\'s card never shows on its Home', async () => {
            // Round 3's review (index.tsx homeCardLive, at 9fbee4a5): the kept card was matched by account only, so the first
            // community's "You're going to …" stayed on the second community's Home until its read ended.
            const s = await drawnOnLanding();
            const release = holdRead();
            const watch = watchCard();
            const OTHER = 'https://riverside.example.org';
            const items = node.answer.cards.events!.items.map(e => ({ ...e, rsvp: null }));
            const otherAnswer = { ...node.answer, cards: { ...node.answer.cards, events: { ...node.answer.cards.events!, items } } };
            mem.store.set(homeLayoutStoreKey(who.identity.publicKey, OTHER), JSON.stringify(node.answer.layout));
            mem.store.set(homeAnswerStoreKey(who.identity.publicKey, OTHER), JSON.stringify({
                url: OTHER, publicKey: who.identity.publicKey, asked: 'needs,safety,steps,deals,enterprise,events,market,decide,groups,joined,pulse,beans,notices,community',
                etag: 'W/"home-o"', answer: otherAnswer, at: Date.now() - 60_000,
            }));
            mem.store.set('beanpool_anchor_url', OTHER);
            await landAgain();
            // The second community's Home drawn from the phone's copy, its read held: the first one's card is gone already.
            expect(cards()).toContain('community');
            expect(homeCard()).toBeNull();
            expect(watch.seen()).toEqual(['out']);
            await release();
            expect(homeCard()).not.toBe(s.card);
            watch.stop();
        });

        // The first finding's rule through a re-read: a card not drawn yet is decided only on the fresh, settled landing.
        for (const beans of [false, true]) {
            it(`a card not drawn yet, then the app back with the phone now able to ask and the read held${beans ? ', the read bringing the first Beans' : ''}: not drawn while it is out; then ${beans ? 'the way-back card, never this one' : 'drawn'}`, async () => {
                phoneSays.now = null;
                mem.store.set(RECORD_KEY, JSON.stringify(JOINED));
                safety.beans = beans;
                const listeners = vi.mocked(AppState.addEventListener).mock.calls.length;
                await render();
                expect(homeCard()).toBeNull();
                if (beans) node.answer = { ...node.answer, cards: { ...node.answer.cards, beans: { ...node.answer.cards.beans!, balance_c: 4000 } } };
                const release = holdRead();
                const watch = watchCard();
                phoneSays.now = { status: 'undetermined', canAskAgain: true };
                await appBack(listeners);
                expect(homeCard()).toBeNull();
                expect(dayTaken()).toBe(false);
                await release();
                expect(!!homeCard()).toBe(!beans);
                expect(dayTaken()).toBe(!beans);
                expect(watch.seen()).toEqual(beans ? [] : ['in']);
                if (beans) expect(document.querySelector('[data-testid="one-way-back"]')).not.toBeNull();
                watch.stop();
            });
        }
    });
});

describe('the cached answer, the 304, and states that never block', () => {
    it('the last answer is drawn before the network answers (a node that never answers)', async () => {
        const a = localMember();
        mem.store.set(homeAnswerStoreKey(who.identity.publicKey, NODE), JSON.stringify({
            url: NODE, publicKey: who.identity.publicKey, asked: 'needs,safety,steps,deals,enterprise,events,market,decide,groups,joined,pulse,beans,notices,community',
            etag: 'W/"home-x"', answer: a, at: Date.now() - 60_000,
        }));
        node.hang = true;
        await render();
        expect(cards()).toEqual(['steps', 'tips', 'interests', 'events', 'market', 'joined', 'pulse', 'beans', 'community']);
    });

    it('returning to Home revalidates with the kept tag: a 304, no body, the same cards', async () => {
        await render();
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(homeReads().map(r => r.status)).toEqual([200, 304]);
        expect(homeReads()[1].headers['If-None-Match']).toMatch(/^W\/"home-/);
        expect(cards()).toEqual(['steps', 'tips', 'interests', 'events', 'market', 'joined', 'pulse', 'beans', 'community']);
    });

    it('no answer and none kept: a plain sentence and Try again, the Market one tap away (never a gate)', async () => {
        node.down = true;
        await render();
        expect(document.body.textContent).toContain("Couldn't reach your community yet. Home fills in when it answers.");
        expect(document.querySelector('[data-testid="home-retry"]')).not.toBeNull();
        expect(byLabel('Open the Market')).not.toBeNull();
        node.down = false;
        await act(async () => { (document.querySelector('[data-testid="home-retry"]') as HTMLElement).click(); });
        await settle();
        expect(cards()).toContain('community');
    });

    it('the account loads after the screen did: Home reads it then, without waiting for another focus', async () => {
        const account = who.identity;
        who.identity = null;
        await render();
        expect(node.requests).toHaveLength(0);
        expect(document.body.textContent).toContain('Getting your Home…');
        who.identity = account;
        await act(async () => { root!.render(createElement(HomeScreen) as unknown as Parameters<Root['render']>[0]); });
        await settle();
        expect(homeReads()).toHaveLength(1);
        expect(cards()).toContain('community');
    });

    it('a key that is no member here: a plain sentence, nothing else asked', async () => {
        node.status = 403;
        await render();
        expect(document.body.textContent).toContain("Home shows once you're a member of this community.");
        expect(node.requests).toHaveLength(1);
    });

    it('a kept answer and the node unreachable: what we had, said plainly', async () => {
        await render();
        node.down = true;
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(document.querySelector('[data-testid="home-offline-note"]')?.textContent).toBe("Couldn't reach your community; showing what we had.");
        expect(cards()).toContain('market');
    });

    it('a 404 from /api/home: an update message instead of unreachable, with Market and Chat links', async () => {
        node.status = 404;
        await render();
        expect(document.body.textContent).toContain("This community's server needs an update before Home works. Market and Chat still work.");
        expect(document.body.textContent).not.toContain("Couldn't reach your community");
        expect(document.querySelector('[data-testid="home-retry"]')).toBeNull();
        expect(byLabel('Open the Market')).not.toBeNull();
        expect(byLabel('Open Chat')).not.toBeNull();
        await act(async () => { byLabel('Open the Market')!.click(); });
        expect(nav.router.navigate).toHaveBeenCalledWith('/(tabs)/market');
        await act(async () => { byLabel('Open Chat')!.click(); });
        expect(nav.router.navigate).toHaveBeenCalledWith('/(tabs)/chats');
    });

    it('a kept answer and the node answers 404: the update message replaces it, not couldn\'t reach', async () => {
        await render();
        expect(cards()).toContain('market');
        node.status = 404;
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(document.body.textContent).toContain("This community's server needs an update before Home works. Market and Chat still work.");
        expect(document.querySelector('[data-testid="home-offline-note"]')).toBeNull();
        expect(cards()).toHaveLength(0);
        expect(byLabel('Open the Market')).not.toBeNull();
        expect(byLabel('Open Chat')).not.toBeNull();
    });
});

describe('links into Home, and the "one way back" card', () => {
    it('the map\'s `/` deals link is passed on to the Market (map.tsx is left as it is)', async () => {
        nav.params = { tab: 'deals', dealsTab: 'active' };
        await render();
        expect(nav.router.navigate).toHaveBeenCalledWith({ pathname: '/(tabs)/market', params: { tab: 'deals', dealsTab: 'active' } });
        expect(nav.router.setParams).toHaveBeenCalledWith({ tab: '', dealsTab: '' });
    });

    it('the card gets the community\'s word from Home\'s own answer, and the account\'s dismissal', async () => {
        // The account's copy as a node before the frame answers it (version 1), and none on the phone.
        node.answer = { ...localMember(), cards: { ...localMember().cards, safety: { words: true, signInLinked: false } }, layout: { v: 1, order: [], hidden: [], dismissed: { safety: '2026-10-01T00:00:00.000Z' }, updatedAt: '2026-10-01T00:00:00.000Z' } as never };
        mem.store.delete(homeLayoutStoreKey(who.identity.publicKey, NODE));
        await render();
        expect(safety.props.homeWord).toEqual({ url: NODE, standing: { words: true, joinedAt: Date.parse(node.answer.me!.joinedAt!) } });
        expect(safety.props.accountDismissedAt).toBe('2026-10-01T00:00:00.000Z');
        // No copy of the member's list on this phone, and the account's names nothing: unknown, so the newcomer's list is
        // drawn and its one read is enough (review of #1699, finding 2: an empty version-1 list is not "every card").
        expect(node.requests.map(r => new URL(r.url).pathname)).toEqual(['/api/home']);
        expect(cards()).toEqual(NEWCOMER_DRAWN);
    });

    it('"+ ADD POST" opens the one New Post screen on its chooser, as the Market\'s does', async () => {
        await render();
        await act(async () => { byLabel('Add a post')!.click(); });
        expect(nav.router.push.mock.calls).toEqual([[{ pathname: '/new-listing', params: { newPost: 'true' } }]]);
    });
});

// ── Every line's link, on each kind of node (PR #1483 review 4165383429) ──────────────────────────────────────────────

/** A local community's switches (config/node-profile.ts): its door takes invites, never 12 words. */
const LOCAL_FEATURES = { beans: true, escrow: true, enterprises: true, invites: true, exampleListings: false, decisions: true, wordsDoor: false };
/** The global node's switches: no Beans, escrow, enterprises, invites or formal Decisions; its open door takes 12 words. */
const GLOBAL_FEATURES = { beans: false, escrow: false, enterprises: false, invites: false, exampleListings: true, decisions: false, wordsDoor: true };

/**
 * Every card with something to say, as a node of this profile sends it. The global answer also carries the money cards,
 * a Decision and a vote waiting in Needs you, which the global node never sends, so the phone's own rules are what keep
 * them off its Home. Variant 2 takes each line's other branch (one deal or several, a Decision and no poll, the Offer not
 * yet posted).
 */
function everyCard(profile: 'local' | 'global', variant: 1 | 2): HomeAnswer {
    const now = Date.now();
    const local = profile === 'local';
    const needs: NonNullable<HomeAnswer['cards']['needs']>['items'] = variant === 1
        ? [
            { kind: 'admin', count: 2, accent: false, label: '2 reports to review', target: { to: 'admin', section: 'reports' as never } },
            ...(local ? [
                { kind: 'deal' as const, count: 1, accent: true, label: 'A deal is waiting for you: Sourdough', target: { to: 'deal' as const, postId: 'p1', txId: 't1' } },
            ] : []),
            { kind: 'vote' as const, count: 1, accent: true, label: 'Vote closes in 5 hours: Compost bay', target: { to: 'decide' as const }, closesAt: iso(now + 5 * H) },
            { kind: 'message', count: 1, accent: false, label: 'Unread message from Ana', target: { to: 'chat', conversationId: 'dm1' } },
            { kind: 'group', count: 1, accent: false, label: 'New in Garden Group', target: { to: 'chat', conversationId: 'g1', thread: 'group' } },
        ]
        : [
            ...(local ? [{ kind: 'deal' as const, count: 2, accent: true, label: '2 deals waiting for you', target: { to: 'my-deals' as const } }] : []),
            { kind: 'message', count: 2, accent: false, label: 'Unread messages from 2 people', target: { to: 'unread-messages' } },
            { kind: 'group', count: 3, accent: false, label: 'New in 3 groups', target: { to: 'your-groups' } },
        ];
    return {
        generatedAt: iso(now), profile,
        features: local ? LOCAL_FEATURES : GLOBAL_FEATURES,
        me: { joinedAt: iso(now - 3 * 24 * H), isKeeper: true, probation: null, interests: ['food'], area: null, firstOffer: variant === 1, standing: 'member', tour: TOUR_ENDED },
        layout: everyV1Card(now),
        cards: {
            needs: { items: needs },
            // Sent to both: a local community draws none (only the global node has the directory).
            find: findBody(),
            steps: { joinedAt: iso(now - 3 * 24 * H), firstOffer: variant === 1, firstPost: variant === 1, photo: false, interests: false, invited: false, area: false, knocked: null },
            deals: { open: 2, waiting: 1, waitingOnMe: variant === 1 ? { txId: 't1', postId: 'p1', title: 'Sourdough' } : null },
            // A request waiting opens its keepers' console, where it is approved (S7); none waiting, the enterprise's page.
            enterprise: { id: 'ent1', name: 'Tool Library', requests: variant === 1 ? 1 : 0, others: 0 },
            events: { items: [{ id: 'e1', title: 'Seed swap', startsAt: iso(now + 24 * H), endsAt: null, place: 'Town Hall', rsvp: null }], radiusKm: local ? null : 50 },
            market: { items: [{ id: 'p1', type: 'offer', title: 'Sourdough', category: 'food', price_c: 1200, photoUrl: null }], total14d: 1, more: false, ...(local ? {} : { examples: true as const }) },
            decide: variant === 1
                ? { open: local ? 1 : 0, soonestClosesAt: local ? iso(now + 30 * H) : null, polls: 2, pollsMore: false }
                : { open: 1, soonestClosesAt: iso(now + 30 * H), polls: 0, pollsMore: false },
            groups: { items: [
                { id: 'g1', kind: 'group', name: 'Garden Group', unread: 4, muted: false },
                { id: 'ent1', kind: 'enterprise', name: 'Tool Library', unread: 0, muted: false },
                { id: 'ev1', kind: 'event', name: 'Seed swap', unread: 1, muted: false },
            ], total: 5 },
            joined: local ? { count7d: 3, radiusKm: null, names: [{ callsign: 'Ana', avatarUrl: null }] } : { count7d: 14, radiusKm: 50 },
            pulse: { items: [{ id: 'q1', title: 'How our LETS started', thumbnailUrl: null, platform: 'youtube', callsign: 'River Folk Studio', category: 'education', url: null }] },
            beans: { balance_c: -3500, room_c: 16500, tier: 'Resident', activated: true, frozen: false },
            notices: { unseen: 1, first: { id: 'n1', title: 'Market day moved', line: 'Saturday, not Sunday.' } },
            community: local ? { name: 'Mullumbimby', members: 81, tradesThisMonth: 23 } : { name: 'BeanPool', members: 2310, communities: 38 },
        },
    };
}

/** Find your community's body as the global node sends it (routes/global-directory.ts landingCardFor): a community 12 km away. */
function findBody(over: Partial<NonNullable<HomeAnswer['cards']['find']>> = {}): NonNullable<HomeAnswer['cards']['find']> {
    return {
        point: 'request',
        communities: [{ key: 'byron', name: 'Byron Shire BeanPool', url: 'https://byron.example.org', lat: -28.6, lng: 153.6, radiusKm: 20, memberCount: 40, contactEmail: null, contactPhone: null, distanceKm: 12 }],
        communityCount: 38, nearbyPosts: { radiusKm: 25, count: 9, more: false }, watches: [], knock: null, directoryFetchedAt: iso(Date.now() - H),
        ...over,
    };
}

type Link = { card: string; control: string; href: { pathname: string; params?: Record<string, string> } };

/**
 * Press every control on Home, top to bottom, and note where each one went: a screen (`router.push`/`navigate`, Needs
 * you through the header's own landing), or nowhere (it acts in place: "…", Arrange, Tune, a chip, a notice, the
 * admin work).
 */
async function pressEverything(): Promise<{ links: Link[]; inPlace: string[] }> {
    // Arrange › folds the page it is pressed on: it has its own tests, and every other line must stay to be pressed.
    const controls = Array.from(document.querySelectorAll('[data-testid="home-scroll"] button:not([data-testid="home-arrange-open"])')).map(b => ({
        card: (b.closest('[data-testid^="home-card-"]')?.getAttribute('data-testid') ?? '').replace('home-card-', ''),
        key: b.getAttribute('data-testid') ?? b.getAttribute('aria-label') ?? '',
    }));
    const links: Link[] = [];
    const inPlace: string[] = [];
    for (const c of controls) {
        const el = Array.from(document.querySelectorAll('[data-testid="home-scroll"] button'))
            .find(b => (b.getAttribute('data-testid') ?? b.getAttribute('aria-label')) === c.key) as HTMLElement | undefined;
        if (!el) continue;
        Object.values(nav.router).forEach(f => f.mockClear());
        await act(async () => { el.click(); });
        await settle(2);
        const went = [nav.router.push, nav.router.navigate, nav.router.replace].flatMap(f => f.mock.calls.map(([to]) => (typeof to === 'string' ? { pathname: to } : to)));
        if (went.length) went.forEach(href => links.push({ card: c.card, control: c.key, href }));
        else inPlace.push(c.key);
        await act(async () => { byLabel('Cancel')?.click(); });
    }
    return { links, inPlace };
}

async function linksOn(profile: 'local' | 'global', variant: 1 | 2) {
    node.answer = everyCard(profile, variant);
    // Each line's own target, whatever the phone's database says: the node's lines are the ones drawn.
    vi.mocked(db.getMarketplaceTransactions).mockRejectedValue(new Error('no database here'));
    vi.mocked(db.getUnreadByConversation).mockRejectedValue(new Error('no database here'));
    mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
    await render();
    return { answer: node.answer, ...(await pressEverything()) };
}

const fmt = (l: Link) => `${l.control} → ${l.href.pathname}${l.href.params && Object.keys(l.href.params).length ? ` ${Object.entries(l.href.params).map(([k, v]) => `${k}=${v}`).join('&')}` : ''}`;

/** What each line leads to, on each kind of node: the table the review asked for, every row pressed on the real screen. */
const TABLE: Record<'local' | 'global', Record<1 | 2, string[]>> = {
    local: {
        1: [
            'home-needs-deal → /post/[id] id=p1&txId=t1',
            'home-needs-vote → /(tabs)/projects section=decide',
            'home-needs-message → /chat/[id] id=dm1',
            'home-needs-group → /chat/[id] id=g1&group=1',
            'home-step-photo → /(tabs)/settings section=profile',
            'home-step-invite → /(tabs)/people view=invites',
            'home-tip-read-more → /guide/[slug] slug=posting',
            'home-deals-line → /post/[id] id=p1&txId=t1',
            'home-enterprise-line → /treasury-manage publicKey=ent1&name=Tool Library',
            'home-event-e1 → /post/[id] id=e1',
            'home-events-calendar → /calendar',
            'home-events-all → /(tabs)/market filter=events',
            'home-market-p1 → /post/[id] id=p1',
            'home-market-all → /(tabs)/market',
            'home-decide-decisions → /(tabs)/projects section=decide',
            'home-decide-polls → /(tabs)/market filter=polls',
            'home-group-g1 → /chat/[id] id=g1&group=1',
            'home-group-ent1 → /chat/[id] id=ent1&enterprise=1',
            'home-group-ev1 → /chat/[id] id=ev1&event=1',
            'home-groups-all → /(tabs)/chats view=groups',
            'home-joined-line → /(tabs)/people',
            'home-pulse-q1 → /(tabs)/pulse open=q1',
            'home-pulse-all → /(tabs)/pulse',
            'home-beans-line → /(tabs)/ledger',
            'home-invite → /(tabs)/people view=invites',
        ],
        2: [
            'home-needs-deal → /(tabs)/market tab=deals',
            'home-needs-message → /(tabs)/chats view=messages&filter=unread',
            'home-needs-group → /(tabs)/chats view=groups',
            'home-step-photo → /(tabs)/settings section=profile',
            'home-tip-read-more → /guide/[slug] slug=posting',
            'home-deals-line → /(tabs)/market tab=deals',
            'home-enterprise-line → /treasury-detail publicKey=ent1&name=Tool Library',
            'home-event-e1 → /post/[id] id=e1',
            'home-events-calendar → /calendar',
            'home-events-all → /(tabs)/market filter=events',
            'home-market-p1 → /post/[id] id=p1',
            'home-market-all → /(tabs)/market',
            'home-decide-decisions → /(tabs)/projects section=decide',
            'home-group-g1 → /chat/[id] id=g1&group=1',
            'home-group-ent1 → /chat/[id] id=ent1&enterprise=1',
            'home-group-ev1 → /chat/[id] id=ev1&event=1',
            'home-groups-all → /(tabs)/chats view=groups',
            'home-joined-line → /(tabs)/people',
            'home-pulse-q1 → /(tabs)/pulse open=q1',
            'home-pulse-all → /(tabs)/pulse',
            'home-beans-line → /(tabs)/ledger',
        ],
    },
    // Find your community (H4) right under Needs you, its three actions each opening a screen the global node shows (no
    // place known here, so "Tell me" opens Communities near you to ask for one, and "or type your town" opens it with its
    // town box open); First steps' global words for the member's first 14 days, the first post made or not (both cases
    // are 3 days in; no limits sent here; #1517), with the ask, as the community listed is within reach; no money cards
    // and no invite whatever the answer holds, no Decisions and no vote in Needs you (Commons is hidden there): the
    // Decide card is polls only, opening the Market's Polls. Who joined is a count there, with nothing to open.
    global: {
        1: [
            'home-needs-message → /chat/[id] id=dm1',
            'home-needs-group → /chat/[id] id=g1&group=1',
            'home-find-near → /find-community',
            'home-find-start → /start-community',
            'home-find-watch → /find-community',
            'home-find-type-town → /find-community town=1',
            'home-step-area → /your-area',
            'home-step-photo → /(tabs)/settings section=profile',
            'home-step-sawLedger → /(tabs)/ledger',
            'home-step-saidHello → /(tabs)/people view=community',
            'home-step-watch → /find-community',
            'home-tip-read-more → /guide/[slug] slug=posting',
            'home-event-e1 → /post/[id] id=e1',
            'home-events-calendar → /calendar',
            'home-events-all → /(tabs)/market filter=events',
            'home-market-p1 → /post/[id] id=p1',
            'home-market-all → /(tabs)/market',
            'home-group-g1 → /chat/[id] id=g1&group=1',
            'home-group-ent1 → /chat/[id] id=ent1&enterprise=1',
            'home-group-ev1 → /chat/[id] id=ev1&event=1',
            'home-groups-all → /(tabs)/chats view=groups',
            'home-pulse-q1 → /(tabs)/pulse open=q1',
            'home-pulse-all → /(tabs)/pulse',
        ],
        2: [
            'home-needs-message → /(tabs)/chats view=messages&filter=unread',
            'home-needs-group → /(tabs)/chats view=groups',
            'home-find-near → /find-community',
            'home-find-start → /start-community',
            'home-find-watch → /find-community',
            'home-find-type-town → /find-community town=1',
            'home-step-area → /your-area',
            'home-step-photo → /(tabs)/settings section=profile',
            'home-step-sawLedger → /(tabs)/ledger',
            'home-step-saidHello → /(tabs)/people view=community',
            'home-step-watch → /find-community',
            'home-tip-read-more → /guide/[slug] slug=posting',
            'home-event-e1 → /post/[id] id=e1',
            'home-events-calendar → /calendar',
            'home-events-all → /(tabs)/market filter=events',
            'home-market-p1 → /post/[id] id=p1',
            'home-market-all → /(tabs)/market',
            'home-group-g1 → /chat/[id] id=g1&group=1',
            'home-group-ent1 → /chat/[id] id=ent1&enterprise=1',
            'home-group-ev1 → /chat/[id] id=ev1&event=1',
            'home-groups-all → /(tabs)/chats view=groups',
            'home-pulse-q1 → /(tabs)/pulse open=q1',
            'home-pulse-all → /(tabs)/pulse',
        ],
    },
};

/** Controls that act on Home itself rather than open a screen. */
const IN_PLACE = /^(home-card-[a-z]+-menu|home-add-card|home-step-offer|home-step-post-offer|home-step-post|home-market-tune|home-notice-line|home-needs-admin|home-step-interests|home-interest-[a-z]+|home-tip-next|home-tips-dont-show|home-community-shape-summary)$/;

/** Ids a link passes as they are; every other param's value must be one its screen names. */
const FREE_PARAMS = new Set(['id', 'txId', 'publicKey', 'name']);

/** Why a link is wrong on this node, or null: it must land on a screen this node shows, which reads what it is given and shows what the line names. */
function wrongOn(features: HomeAnswer['features'], l: Link): string | null {
    const file = resolves(l.href.pathname);
    if (!file) return 'no such screen';
    const tab = tabOf(l.href.pathname);
    if (tab && (hiddenTabsFor(features) as string[]).includes(tab)) return `the ${tab} tab, which this node hides`;
    const params = l.href.params ?? {};
    const read = paramsRead(file);
    for (const k of Object.keys(params)) if (!read.has(k)) return `${k}, which its screen never reads`;
    if (tab === 'projects' && params.section && commonsSectionFor(params.section, features) !== params.section) {
        return `Commons → ${params.section}, which this node shows as ${commonsSectionFor(params.section, features)}`;
    }
    if (tab === 'market' && params.filter && marketFilterFromLink(params.filter) !== params.filter) return `the Market's ${params.filter}, which it doesn't take`;
    const text = (fs.readFileSync(file, 'utf-8'));
    for (const [k, v] of Object.entries(params)) {
        // A guide page (the Tips card's Read more) is named by the bundled guide, not by its screen: it must be one of its pages.
        if (k === 'slug') {
            if (!getBundledGuide().guides.some(g => g.slug === v)) return `slug=${v}, which the bundled guide has no page for`;
            continue;
        }
        // `open` on the Pulse is the id of the post tapped, as `id` is elsewhere.
        if (FREE_PARAMS.has(k) || v === '1' || (tab === 'projects' && k === 'section') || (tab === 'market' && k === 'filter') || (tab === 'pulse' && k === 'open')) continue;
        if (!text.includes(`'${v}'`)) return `${k}=${v}, which its screen never names`;
    }
    return null;
}

describe('every line on Home opens a screen this node shows, with what the line names (PR #1483 review 4165383429)', () => {
    for (const profile of ['local', 'global'] as const) {
        for (const variant of [1, 2] as const) {
            it(`${profile} node, case ${variant}: the table, and every row checked`, async () => {
                const { answer, links, inPlace } = await linksOn(profile, variant);
                expect(links.map(fmt)).toEqual(TABLE[profile][variant]);
                expect(links.map(l => [fmt(l), wrongOn(l.control === 'home-step-sawLedger' ? { ...answer.features, showcase: true } : answer.features, l)]).filter(([, why]) => why)).toEqual([]);
                expect(inPlace.filter(k => !IN_PLACE.test(k))).toEqual([]);
            });
        }
    }

    // Its requests are approved in its keepers' console, not on its page (S7; PR #2405 review 4355985757).
    it('Your enterprise with a request waiting: the line says it opens Manage', async () => {
        await linksOn('local', 1);
        expect(byLabel('Tool Library: 1 request to approve. Opens Manage.')).not.toBeNull();
    });

    it('Your enterprise with no request waiting: the line says it opens the enterprise', async () => {
        await linksOn('local', 2);
        expect(byLabel('Tool Library: No requests waiting. Opens the enterprise.')).not.toBeNull();
    });

    it('a poll on the global node: the line says where it goes, and goes there; never to Commons, which global hides', async () => {
        await linksOn('global', 1);
        // Core's one rule (CARD-FRAME §1.2): no Decide card on the worldwide community, whatever its answer holds; its polls
        // are the Market's Polls pill.
        expect(byLabel('2 polls open. Opens the polls, in the Market.')).toBeNull();
        expect(document.querySelector('[data-testid="home-card-decide"]')).toBeNull();
        expect(document.querySelector('[data-testid="home-decide-decisions"]')).toBeNull();
        expect((hiddenTabsFor(GLOBAL_FEATURES) as string[])).toContain('projects');
        expect(marketFilterFromLink('polls')).toBe('polls');
        // The check is not passing on nothing: the link this card had before is wrong on both kinds of node.
        const before: Link = { card: 'decide', control: 'home-decide-line', href: { pathname: '/(tabs)/projects', params: { section: 'decide' } } };
        expect(wrongOn(GLOBAL_FEATURES, before)).toBe('the projects tab, which this node hides');
        expect(wrongOn({ ...LOCAL_FEATURES, beans: true, decisions: false }, before)).toBe('Commons → decide, which this node shows as groups');
        expect(wrongOn(LOCAL_FEATURES, { ...before, href: { pathname: '/(tabs)/market', params: { filter: 'nope' } } })).toBe("the Market's nope, which it doesn't take");
        expect(wrongOn(LOCAL_FEATURES, { ...before, href: { pathname: '/(tabs)/people', params: { mode: 'x' } } })).toBe('mode, which its screen never reads');
        // The Market opens on its Polls pill from that link (app/(tabs)/market.tsx), as it does on Events for "All events".
        const market = fs.readFileSync(path.join(__dirname, '../../app/(tabs)/market.tsx'), 'utf-8');
        expect(market).toMatch(/const pill = marketFilterFromLink\(params\.filter\);\s*if \(pill\) \{\s*selectType\(pill\);/);
    });

    // #1517 on the real screen (320dp, text at 1.3x): global case 1 is a member 3 days in with the post made and no limits.
    it('a global member 3 days in with the post made keeps First steps (#1517)', async () => {
        const base = everyCard('global', 1);
        node.answer = base;
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        expect(cards()).toContain('steps');
        // The post made is a line done: drawn ticked, opening nothing, and counted (S5's tick list, DESIGN-onboarding-home-landing-fable.md §4.1).
        expect(byLabel('Post something free or for swap, done')!.getAttribute('role')).not.toBe('button');
        expect(document.querySelector('[data-testid="home-steps-count"]')!.textContent).toMatch(/^[1-9]\d* of \d+ done$/);
        expect(document.querySelector('[data-testid="home-step-watch"]')).not.toBeNull();
        expect(document.querySelector('[data-testid="home-step-ask"]')).toBeNull();
    });

    // Find your community on the real screen (rehearsal B2, privacy review M3): far is not near, Start leads when nothing
    // listed is near, and nothing says "none" before the node has fetched the directory.
    const findCard = () => document.querySelector('[data-testid="home-card-find"]') as HTMLElement;
    const findButtons = () => Array.from(findCard().querySelectorAll('button')).map(b => b.getAttribute('data-testid'));
    it('Find your community, a member in Nairobi: Lismore 12,489 km away is named as far, and Start a community leads', async () => {
        const base = everyCard('global', 1);
        const lismore = { ...(base.cards.find!.communities[0] as Record<string, unknown>), name: 'Lismore', distanceKm: 12_489 };
        node.answer = { ...base, cards: { ...base.cards, find: findBody({ communities: [lismore] }) } };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        expect(findCard().textContent).toContain('No community near you yet. The nearest listed is Lismore, 12,489 km away.');
        expect(findCard().textContent).not.toMatch(/Lismore is 12,489/);
        expect(findButtons().slice(0, 2)).toEqual(['home-find-start', 'home-find-near']);
    });

    it('Find your community, near: Communities near you leads, Start follows', async () => {
        node.answer = everyCard('global', 1);
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        expect(findCard().textContent).toContain('Byron Shire BeanPool is 12 km away.');
        expect(findButtons().slice(0, 2)).toEqual(['home-find-near', 'home-find-start']);
    });

    it('Find your community before the node has fetched the directory: no "none", the truth', async () => {
        const base = everyCard('global', 1);
        node.answer = { ...base, cards: { ...base.cards, find: findBody({ communities: [], communityCount: 0, directoryFetchedAt: null }) } };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        expect(findCard().textContent).toContain("The list of communities isn't available right now. Try again soon.");
        expect(findCard().textContent).not.toMatch(/No community/);
    });

    it('a poll and no Decision on a local node: the polls line opens the Market\'s polls, not Decide (which lists Decisions only)', async () => {
        node.answer = { ...localMember(), cards: { ...localMember().cards, decide: { open: 0, soonestClosesAt: null, polls: 1, pollsMore: false } } };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        await act(async () => { byLabel('1 poll open. Opens the polls, in the Market.')!.click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/market', params: { filter: 'polls' } });
        expect(nav.router.push).not.toHaveBeenCalledWith(expect.objectContaining({ pathname: '/(tabs)/projects' }));
    });

    it('Home\'s rule for Commons → Decide is the tab strip\'s and Commons\' own, on every mix of switches', () => {
        for (const beans of [true, false, undefined]) {
            for (const decisions of [true, false, undefined]) {
                const f = { beans, decisions };
                expect(decideOnNode(f)).toBe(decisionsOn(f) && !(hiddenTabsFor(f) as string[]).includes('projects'));
            }
        }
    });

    it('a vote line the node sends where Commons → Decide isn\'t there is left out, on Home and in the header alike (both merge the same way)', () => {
        const vote = { kind: 'vote' as const, count: 1, accent: true, label: 'Vote closes in 5 hours: Compost bay', target: { to: 'decide' as const } };
        const dm = { kind: 'message' as const, count: 1, accent: false, label: 'Unread message from Ana', target: { to: 'chat' as const, conversationId: 'dm1' } };
        expect(mergeNeeds([vote, dm], null, Date.now(), GLOBAL_FEATURES).map(e => e.kind)).toEqual(['message']);
        expect(mergeNeeds([vote, dm], null, Date.now(), LOCAL_FEATURES).map(e => e.kind)).toEqual(['vote', 'message']);
        const header = fs.readFileSync(path.join(__dirname, '../../components/NeedsYouIcons.tsx'), 'utf-8');
        expect(header).toMatch(/mergeNeeds\(home\.current\.items, [^;]*, home\.current\.features\)/);
    });

    it('the "one way back" card\'s own link (drawn by OneWayBackCard) opens Settings, which no node hides, on a section it opens', () => {
        const card = fs.readFileSync(path.join(__dirname, '../../components/OneWayBackCard.tsx'), 'utf-8');
        const pushes = [...card.matchAll(/openTab\(\{ pathname: '([^']+)', params: \{ section: '([^']+)' \} \}\)/g)];
        expect(pushes.map(m => `${m[1]} ${m[2]}`)).toEqual(['/(tabs)/settings protection']);
        for (const features of [LOCAL_FEATURES, GLOBAL_FEATURES]) {
            expect(wrongOn(features, { card: 'safety', control: 'one-way-back', href: { pathname: pushes[0][1], params: { section: pushes[0][2] } } })).toBeNull();
        }
    });
});

// ── A visitor tailors nothing; a refused save is not sent again (PR #1483 review 4165383753) ─────────────────────────

/** The global node's answer to a key with no account there (routes/home.ts): the public cards, `welcome`, no `me`. */
function visitorAnswer(): HomeAnswer {
    const now = Date.now();
    return {
        generatedAt: iso(now), profile: 'global', features: GLOBAL_FEATURES, welcome: true, me: null, layout: null,
        cards: {
            events: { items: [{ id: 'e1', title: 'Beach clean', startsAt: iso(now + 24 * H), endsAt: null, place: null, rsvp: null }], radiusKm: 50 },
            market: { items: [{ id: 'p1', type: 'offer', title: 'Seedlings to give away', category: 'garden', photoUrl: null, distanceKm: 3 }], total14d: 1, more: false, examples: true },
            community: { name: 'BeanPool', members: 2310, communities: 38 },
        },
    };
}

describe('a visitor on the global node: its public cards, nothing to tailor, nothing sent', () => {
    it('no "…", no Arrange, no hint, no Tune; a layout the phone has is neither drawn nor sent, read after read', async () => {
        node.answer = visitorAnswer();
        node.refuse = 400; // as the node refuses a Home save from a key that is no member there
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify({ v: 1, order: [], hidden: ['events'], dismissed: {}, updatedAt: new Date().toISOString() }));
        await render();
        // A visitor's Home is the newcomer's (CARD-FRAME §3): New in the Market before Coming up.
        expect(cards()).toEqual(['market', 'events', 'community']);
        expect(document.querySelectorAll('[aria-label^="Card options for"]')).toHaveLength(0);
        expect(document.querySelector('[data-testid="home-arrange-open"]')).toBeNull();
        expect(document.querySelector('[data-testid="home-hint"]')).toBeNull();
        expect(document.body.textContent).not.toContain('This is your Home');
        expect(document.querySelector('[data-testid="home-market-tune"]')).toBeNull();
        for (let i = 0; i < 3; i++) {
            await act(async () => { nav.focus?.(); });
            await settle();
        }
        expect(node.requests.filter(r => r.method === 'POST')).toEqual([]);
        expect(homeReads()).toHaveLength(4);
    });
});

describe('a layout save the node refuses is not sent again at every read', () => {
    it('the account\'s copy stands: drawn, kept on the phone, and the next reads send nothing', async () => {
        node.refuse = 403;
        const key = homeLayoutStoreKey(who.identity.publicKey, NODE);
        mem.store.set(key, JSON.stringify({ v: 2, cards: [{ id: 'beans', type: 'beans' }], dismissed: {}, updatedAt: new Date().toISOString() }));
        await render();
        expect(node.requests.filter(r => r.method === 'POST')).toHaveLength(1);
        for (let i = 0; i < 3; i++) {
            await act(async () => { nav.focus?.(); });
            await settle();
        }
        expect(node.requests.filter(r => r.method === 'POST')).toHaveLength(1);
        expect(cards()).toContain('pulse');
        expect(JSON.parse(mem.store.get(key)!).cards.map((c: { id: string }) => c.id)).toContain('pulse');
    });

    it('a node from before the frame refuses the new shape: the cards stay on the phone, Arrange says so, and each landing sends them again (CARD-FRAME §2.3)', async () => {
        node.answer = { ...localMember(), layout: { v: 1, order: ['beans'], hidden: ['pulse'], dismissed: {}, updatedAt: iso(Date.now() - 72 * H) } as never };
        node.refuse = 400;
        const key = homeLayoutStoreKey(who.identity.publicKey, NODE);
        const mine = { v: 2, cards: [{ id: 'search-k7mq', type: 'search', settings: { q: 'eggs', kind: 'any' } }, { id: 'beans', type: 'beans' }], dismissed: {}, updatedAt: new Date().toISOString() };
        mem.store.set(key, JSON.stringify(mine));
        await render();
        expect(cards().slice(0, 2)).toEqual(['search-k7mq', 'beans']);
        expect(JSON.parse(mem.store.get(key)!)).toEqual(mine);
        const posts = () => node.requests.filter(r => r.method === 'POST').length;
        expect(posts()).toBe(1);
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        expect(document.querySelector('[data-testid="home-arrange-not-on-account"]')?.textContent).toBe("Your community's server needs an update before your cards follow you to other devices.");
        await act(async () => { (document.querySelector('[data-testid="home-arrange-done"]') as HTMLElement).click(); });
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(posts()).toBe(2);
        expect(cards().slice(0, 2)).toEqual(['search-k7mq', 'beans']);
    });

    // Review of #1699, finding 1: a POST at every read (each 2-minute poll, each doorbell) while Home was in front.
    it('the refused list goes again once per landing: never at a poll, a doorbell or an add\'s own read', async () => {
        const spy = vi.spyOn(globalThis, 'setInterval');
        try {
            node.answer = { ...localMember(), layout: { v: 1, order: ['beans'], hidden: ['pulse'], dismissed: {}, updatedAt: iso(Date.now() - 72 * H) } as never };
            node.refuse = 400;
            const key = homeLayoutStoreKey(who.identity.publicKey, NODE);
            mem.store.set(key, JSON.stringify({ v: 2, cards: [{ id: 'search-k7mq', type: 'search', settings: { q: 'eggs', kind: 'any' } }, { id: 'beans', type: 'beans' }], dismissed: {}, updatedAt: new Date().toISOString() }));
            const posts = () => node.requests.filter(r => r.method === 'POST' && new URL(r.url).pathname === '/api/members/preferences').length;
            await render();
            expect(posts()).toBe(1);
            const poll = spy.mock.calls.filter(c => c[1] === HOME_SAFETY_POLL_MS).at(-1)![0] as () => void;
            for (let i = 0; i < 3; i++) {
                await act(async () => { poll(); });
                await settle();
            }
            const ws = vi.mocked(DeviceEventEmitter.addListener).mock.calls.filter(c => c[0] === 'ws_activity').at(-1)![1] as (d: unknown) => void;
            await act(async () => { ws({ type: 'new_post' }); });
            await act(async () => { await new Promise(r => setTimeout(r, 3_300)); });
            await settle();
            expect(homeReads()).toHaveLength(5);
            expect(posts()).toBe(1);
            // An add: its own save, then its read, and that read sends nothing.
            const before = node.requests.length;
            await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
            await act(async () => { byLabel('Add The Pulse to Home')!.click(); });
            await settle(20);
            expect(node.requests.slice(before).map(r => `${r.method} ${new URL(r.url).pathname}`)).toEqual(['POST /api/members/preferences', 'GET /api/home']);
            expect(cards()[0]).toBe('pulse');
            // The next landing sends it once more.
            await act(async () => { nav.focus?.(); });
            await settle();
            expect(posts()).toBe(3);
        } finally { spy.mockRestore(); }
    });

    // Review of #1699 (confirmation), note 1: the line stayed until an edit or a restart.
    it('P6: the node is updated and another device saved a newer list: that list stands, nothing is sent, and Arrange no longer says the server needs an update', async () => {
        node.answer = { ...localMember(), layout: { v: 1, order: ['beans'], hidden: ['pulse'], dismissed: {}, updatedAt: iso(Date.now() - 72 * H) } as never };
        node.refuse = 400;
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify({ v: 2, cards: [{ id: 'search-k7mq', type: 'search', settings: { q: 'eggs', kind: 'any' } }, { id: 'beans', type: 'beans' }], dismissed: {}, updatedAt: iso(Date.now() - H) }));
        await render();
        expect(await notOnAccountShown()).toBe(true);
        node.refuse = 0;
        node.answer = { ...localMember(), layout: { v: 2, cards: [{ id: 'pulse', type: 'pulse' }, { id: 'beans', type: 'beans' }], dismissed: {}, updatedAt: new Date().toISOString() } as never };
        const before = node.requests.length;
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(trace(before).filter(t => t.startsWith('POST'))).toEqual([]);
        expect(cards().slice(0, 2)).toEqual(['pulse', 'beans']);
        expect(await notOnAccountShown()).toBe(false);
    });

    it('a member who never edited adds a card on a node from before the frame: one save, then one read', async () => {
        // firstOffer: Grow your community, the card added below, is drawn once the member has offered something.
        node.answer = { ...localMember(), me: { ...localMember().me!, joinedAt: iso(Date.now() - 30 * 24 * H), firstOffer: true }, layout: null };
        node.refuse = 400;
        mem.store.delete(homeLayoutStoreKey(who.identity.publicKey, NODE));
        await render();
        const before = node.requests.length;
        await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
        // Grow your community: a card the default list leaves out (the Pulse is in it since DESIGN-pulse-home-fable.md §3.5).
        await act(async () => { byLabel('Add Grow your community to Home')!.click(); });
        await settle(20);
        expect(node.requests.slice(before).map(r => `${r.method} ${r.status}`)).toEqual(['POST 400', 'GET 200']);
        expect(cards()[0]).toBe('invite');
    });
});

// ── Arrange (DESIGN-home-layout-fable.md §3.2, slice L2): one way to move a card, on the card ─────────────────────────

describe('Arrange', () => {
    const open = async () => { await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); }); };
    const done = async () => { await act(async () => { (document.querySelector('[data-testid="home-arrange-done"]') as HTMLElement).click(); }); };
    const press = async (id: string) => { await act(async () => { (document.querySelector(`[data-testid="${id}"]`) as HTMLElement).click(); }); await settle(); };
    const has = (id: string) => !!document.querySelector(`[data-testid="${id}"]`);
    const sent = () => node.requests.filter(r => r.method === 'POST' && r.body.includes('home.layout'));

    const quiets = () => Array.from(document.querySelectorAll('[data-testid^="home-quiet-"]')) as HTMLElement[];
    const stripIds = () => Array.from(document.querySelectorAll('[data-testid^="home-arrange-"][data-testid$="-row"]'))
        .map(e => e.getAttribute('data-testid')!.replace(/^home-arrange-/, '').replace(/-row$/, ''));

    it('Arrange › is Home itself: the same cards in the same order, bodies and all, their insides quiet, no "…", Done in the floating button\'s place, and it is said', async () => {
        await render();
        const before = cards();
        expect(before.length).toBeGreaterThan(4);
        expect(has('home-market-all')).toBe(true);
        expect(has('home-add-post')).toBe(true);
        expect(quiets()).toHaveLength(0);
        await open();
        // The same cards in the same order, none folded away: the six you see are the six you move.
        expect(cards()).toEqual(before);
        expect(has('home-market-all')).toBe(true);
        expect(has('home-card-events-menu')).toBe(false);
        expect(has('home-add-post')).toBe(false);
        expect(byLabel('Done arranging Home')).not.toBeNull();
        // The phone can drag (slice A4): it promises the hold as the web does (§2.9).
        expect(document.querySelector('[data-testid="home-arrange-bar"]')!.textContent).toBe("Arrange Home: hold a card to drag it, or use the arrows. Done when you're happy.");
        expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Arrange Home. Hold a card to drag it, or use the arrows on each card.');
        // Every card's inside is quiet: no touch reaches it, TalkBack and VoiceOver skip it, and it is dimmed. The band is not inside it.
        expect(quiets().map(q => q.getAttribute('data-testid')!.replace('home-quiet-', ''))).toEqual(before);
        for (const q of quiets()) {
            expect(q.getAttribute('data-pointer-events'), q.getAttribute('data-testid')!).toBe('none');
            expect(q.getAttribute('data-ifa')).toBe('no-hide-descendants');
            expect(q.getAttribute('aria-hidden')).toBe('true');
            expect(JSON.parse(q.getAttribute('data-style')!).opacity).toBe(QUIET_OPACITY);
            expect(q.querySelector('[data-testid^="card-band-"]')).toBeNull();
        }
        expect(quiets().find(q => q.getAttribute('data-testid') === 'home-quiet-market')!.contains(document.querySelector('[data-testid="home-market-all"]'))).toBe(true);
        // Each band keeps a heading and offers its own arrows (or Stays here), reachable outside the quiet part.
        for (const id of before) {
            const band = document.querySelector(`[data-testid="card-band-${id}"]`)!;
            expect(band.querySelector('[role="heading"]'), id).not.toBeNull();
            expect(band.querySelector(`[data-testid="home-arrange-${id}-down"], [data-testid="home-arrange-${id}-stays"]`), id).not.toBeNull();
        }
        await done();
        expect(quiets()).toHaveLength(0);
        expect(cards()).toEqual(before);
    });

    it('a card\'s inside is never unmounted and mounted again when Arrange opens or closes: the same elements stand through Home → Arrange › → Done (a tool\'s read and Find your community\'s lines live in them)', async () => {
        examplesLife.mounts = 0;
        examplesLife.unmounts = 0;
        // A node that asks for the Market's example listings under a few real ones (HomeAnswer cards.market.examples).
        node.answer.cards.market!.examples = true;
        await render();
        // Every element a card draws below its band, as Home draws it. A body React rebuilt would come back as new elements,
        // and these would be left out of the page.
        const insides = () => {
            const out: Element[] = [];
            for (const id of cards()) {
                const card = document.querySelector(`[data-testid="home-card-${id}"]`)!;
                for (const e of Array.from(card.querySelectorAll('*'))) {
                    if (e.closest('[data-testid^="card-band-"]')) continue;
                    if ((e.getAttribute('data-testid') ?? '').startsWith('home-quiet-')) continue;
                    // Arrange's hold surface (the drag's handle, slice A4) is Arrange's own, as the band's arrows are: not the inside.
                    if ((e.getAttribute('data-testid') ?? '').startsWith('home-hold-')) continue;
                    out.push(e);
                }
            }
            return out;
        };
        // The one wrapper each card's inside sits in (the card's child right after its band; in Arrange the hold surface comes
        // before the band, slice A4): the same element in all three states.
        const wrapperOf = (id: string) => document.querySelector(`[data-testid="home-card-${id}"] > [data-testid^="card-band-"] + *`)!;
        const wrappers = cards().map(wrapperOf);
        expect(wrappers.every(w => w && !w.hasAttribute('data-testid'))).toBe(true);
        const atHome = insides();
        expect(atHome.length).toBeGreaterThan(40);
        expect(atHome.every(e => e.isConnected)).toBe(true);
        // A body with a mount of its own to count (the Market's example listings, mocked above) is on Home for this to mean something.
        expect(has('example-listings')).toBe(true);
        expect(examplesLife).toEqual({ mounts: 1, unmounts: 0 });
        await open();
        expect(quiets().length).toBeGreaterThan(4);
        expect(cards().map(wrapperOf)).toEqual(wrappers);
        expect(cards().every(id => wrapperOf(id) === wrappers[cards().indexOf(id)] && quiets().includes(wrapperOf(id) as HTMLElement))).toBe(true);
        expect(atHome.filter(e => !e.isConnected).map(e => e.getAttribute('data-testid') ?? e.tagName)).toEqual([]);
        expect(examplesLife).toEqual({ mounts: 1, unmounts: 0 });
        const inArrange = insides();
        await done();
        expect(quiets()).toHaveLength(0);
        expect(cards().every(id => wrapperOf(id) === wrappers[cards().indexOf(id)])).toBe(true);
        expect(atHome.filter(e => !e.isConnected).map(e => e.getAttribute('data-testid') ?? e.tagName)).toEqual([]);
        expect(inArrange.filter(e => !e.isConnected).map(e => e.getAttribute('data-testid') ?? e.tagName)).toEqual([]);
        expect(examplesLife).toEqual({ mounts: 1, unmounts: 0 });
    });

    it('the bar stands above the card list, not among the cards: no card has a different place in the list when Arrange opens (cardY)', async () => {
        await render();
        const list = () => document.querySelector('[data-testid="home-card-events"]')!.parentElement!.parentElement!;
        // Each card's index among the list's children (a wrapper with no card in it, the "way back" card while it is away, counts as a child).
        const place = () => {
            const at: Record<string, number> = {};
            Array.from(list().children).forEach((w, i) => { const id = w.querySelector('[data-testid^="home-card-"]')?.getAttribute('data-testid'); if (id) at[id] = i; });
            return at;
        };
        const was = place();
        expect(Object.keys(was).length).toBeGreaterThan(4);
        await open();
        const bar = document.querySelector('[data-testid="home-arrange-bar"]')!;
        expect(list().contains(bar)).toBe(false);
        expect(bar.parentElement).toBe(list().parentElement);
        // Every card ahead of the community card has the same neighbours as before; the strip and the tile come after them.
        const now = place();
        for (const [id, at] of Object.entries(was)) if (id !== 'home-card-community') expect(now[id], id).toBe(at);
        await done();
        expect(place()).toEqual(was);
    });

    it('the bar pushes the cards down by its height and nothing else: a view scrolled down goes down with them, once, so the card held stays where it was', async () => {
        await render();
        const scrollTo = async (y: number) => { await act(async () => { hooks.handlers.get('home-scroll')!.onScroll!({ nativeEvent: { contentOffset: { y } } }); }); };
        const barHeight = async (height: number) => { await act(async () => { hooks.handlers.get('home-arrange-bar')!.onLayout!({ nativeEvent: { layout: { height } } }); }); };
        await scrollTo(300);
        await open();
        hooks.scrollTo.mockClear();
        await barHeight(104);
        expect(hooks.scrollTo.mock.calls).toEqual([[{ y: 404, animated: false }]]);
        // The bar measuring again later (its line wrapping afresh) moves nothing.
        await barHeight(120);
        expect(hooks.scrollTo).toHaveBeenCalledTimes(1);
        await done();
        // At the top of the list there is nothing to keep.
        await scrollTo(0);
        hooks.scrollTo.mockClear();
        await open();
        await barHeight(104);
        expect(hooks.scrollTo).not.toHaveBeenCalled();
    });

    it('↑ and ↓ swap the card with its neighbour, in one save of the whole list, and say where it stands now', async () => {
        await render();
        await open();
        const before = cards();
        const at = before.indexOf('events');
        const posts = sent().length;
        await press('home-arrange-events-down');
        const after = [...before];
        [after[at], after[at + 1]] = [after[at + 1], after[at]];
        expect(cards()).toEqual(after);
        expect(sent().length).toBe(posts + 1);
        const movable = before.filter(id => !has(`home-arrange-${id}-stays`));
        expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(`Coming up moved to ${movable.indexOf('events') + 2} of ${movable.length}`);
        await press('home-arrange-events-up');
        expect(cards()).toEqual(before);
        await done();
        expect(has('home-arrange-bar')).toBe(false);
        expect(has('home-market-all')).toBe(true);
    });

    it('the first card can\'t go up and the last can\'t go down; an arrow says so to a screen reader', async () => {
        await render();
        await open();
        const movable = cards().filter(id => !has(`home-arrange-${id}-stays`));
        const off = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.getAttribute('aria-disabled');
        expect(off(`home-arrange-${movable[0]}-up`)).toBe('true');
        expect(off(`home-arrange-${movable[0]}-down`)).toBeNull();
        expect(off(`home-arrange-${movable.at(-1)}-down`)).toBe('true');
    });

    it('Stays here on the fixed two and a pinned Find: no arrows there', async () => {
        node.answer = everyCard('global', 1);
        await render();
        await open();
        for (const id of ['find', 'community']) {
            expect(document.querySelector(`[data-testid="home-arrange-${id}-stays"]`)?.textContent, id).toBe('Stays here');
            expect(has(`home-arrange-${id}-up`), id).toBe(false);
        }
    });

    const mineOf = (ids: string[]) => {
        const mine = { v: 2, cards: ids.map(id => ({ id, type: id })), dismissed: {}, updatedAt: iso(Date.now() - 72 * H) };
        node.answer = { ...localMember(), layout: mine as never };
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(mine));
    };

    it('a card with nothing to show is in the strip under the cards, with Remove and no arrows: it goes, is said and saved; a card that is drawn keeps Remove in its "…"', async () => {
        mineOf(['market', 'decide', 'pulse']);
        await render();
        expect(cards()).not.toContain('decide');
        await open();
        // Not a band among the others: no card, no arrows, no "Stays here"; one block after the cards, before "＋ Add a card".
        expect(cards()).not.toContain('decide');
        expect(has('home-arrange-decide-up') || has('home-arrange-decide-down') || has('home-arrange-decide-stays')).toBe(false);
        expect(stripIds()).toEqual(['decide']);
        expect(document.querySelector('[data-testid="home-arrange-strip-heading"]')!.textContent).toBe('Nothing to show now');
        expect(document.querySelector('[data-testid="home-arrange-strip-heading"]')!.getAttribute('role')).toBe('heading');
        expect(document.querySelector('[data-testid="home-arrange-decide-name"]')!.textContent).toBe('Decide');
        const strip = document.querySelector('[data-testid="home-arrange-strip"]')!;
        const add = document.querySelector('[data-testid="home-arrange-add"]')!;
        expect(strip.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(document.querySelector('[data-testid="home-card-pulse"]')!.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(byLabel('Remove Decide from Home')).not.toBeNull();
        // Decide has settings, so the strip offers them (a card with none, like The Pulse, would not).
        expect(byLabel('Settings for Decide')).not.toBeNull();
        expect(has('home-arrange-market-remove')).toBe(false);
        await press('home-arrange-decide-remove');
        expect(cards()).not.toContain('decide');
        expect(sentIds(sent().at(-1)!)).toEqual(['market', 'pulse']);
        expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Decide removed. Add a card brings it back.');
        // Nothing left to show: the strip is not drawn at all, and Arrange stands.
        expect(has('home-arrange-strip')).toBe(false);
        expect(has('home-arrange-bar')).toBe(true);
    });

    it('a Home where every listed card is drawn has no strip', async () => {
        mineOf(['market', 'pulse']);
        await render();
        await open();
        expect(has('home-arrange-bar')).toBe(true);
        expect(has('home-arrange-strip')).toBe(false);
        expect(stripIds()).toEqual([]);
    });

    it('↑ and ↓ move a card among the drawn ones only: a card with nothing to show keeps its saved place', async () => {
        // Coming up is first, Decide (nothing to show) second, The Pulse third, the Market fourth.
        mineOf(['events', 'decide', 'pulse', 'market']);
        await render();
        expect(cards().filter(id => ['events', 'pulse', 'market'].includes(id))).toEqual(['events', 'pulse', 'market']);
        await open();
        await press('home-arrange-events-down');
        // Coming up swapped with The Pulse, the next card you can see; Decide is still second in the list.
        expect(sentIds(sent().at(-1)!)).toEqual(['pulse', 'decide', 'events', 'market']);
        expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Coming up moved to 2 of 3');
        expect(stripIds()).toEqual(['decide']);
    });

    it('↓ on the card above an arriving Learn card moves it under Learn: Learn kept first with its stamp, in one save, and said (review of #3154)', async () => {
        mineOf(['events', 'market']);
        const page = { id: 'k-bins', title: 'Bins day', line: 'The first line of the page.', topic: 'services', photo: null, checkedAt: iso(Date.now()), helped: 2, pinned: false, outdated: false };
        node.answer = { ...node.answer, cards: { ...node.answer.cards, learn: { rows: [page] } } };
        await render();
        expect(cards().filter(id => ['events', 'market', 'learn'].includes(id))).toEqual(['events', 'market', 'learn']);
        await open();
        const posts = sent().length;
        vi.mocked(AccessibilityInfo.announceForAccessibility).mockClear();
        // Learn moves with the member's cards, so the Market's ↓ is on, and it does what it shows.
        expect(has('home-arrange-market-down')).toBe(true);
        await press('home-arrange-market-down');
        expect(sent().length).toBe(posts + 1);
        expect(sentIds(sent().at(-1)!)).toEqual(['events', 'learn', 'market']);
        expect(Object.keys(JSON.parse(sent().at(-1)!.body).preferences['home.layout'].dismissed)).toEqual(['new:learn']);
        expect(cards().filter(id => ['events', 'market', 'learn'].includes(id))).toEqual(['events', 'learn', 'market']);
        expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(expect.stringMatching(/ moved to 3 of 3$/));
    });

    it('"Your way back in", when it is up, gets a band of its own in Arrange (it has none on Home) with arrows that move it; the card under it goes quiet', async () => {
        node.answer = everyCard('global', 1);
        await render();
        await act(async () => { safety.props.onUp(true); });
        await settle(2);
        expect(safety.props.band).toBeUndefined();
        expect(has('home-arrange-safety-down')).toBe(false);
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        // Up, so drawn, so one of the cards that move; not a row in the strip.
        expect(safety.props.band).toBeDefined();
        expect(has('home-arrange-safety-down')).toBe(true);
        expect(byLabel('Move Your way back in down')).not.toBeNull();
        expect(stripIds()).not.toContain('safety');
        const posts = sent().length;
        await press('home-arrange-safety-down');
        expect(sent().length).toBe(posts + 1);
        const ids = sentIds(sent().at(-1)!);
        expect(ids.indexOf('safety')).toBeGreaterThan(0);
        await done();
        expect(safety.props.band).toBeUndefined();
    });

    it('the Beans example, which Home draws under the first card, is not lost when that card is the community card, the only one drawn: it goes with it', async () => {
        const base = everyCard('global', 1);
        const mine = { v: 2, cards: [{ id: 'community', type: 'community' }], dismissed: {}, updatedAt: iso(Date.now() - 72 * H) };
        node.answer = { ...base, features: { ...base.features, showcase: true }, layout: mine as never, cards: { ...base.cards, needs: { items: [] }, find: undefined, steps: undefined } };
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(mine));
        await render();
        expect(cards()).toEqual(['community', 'beans-preview']);
        // What the two cards draw, as Home draws it: the example's whole frame (its band carries a pill that stays, untouchable, in
        // Arrange) and the community card's inside. None of it may be rebuilt when Arrange opens or closes.
        const beansEls = Array.from(document.querySelector('[data-testid="home-card-beans-preview"]')!.querySelectorAll('*'));
        const communityInside = Array.from(document.querySelector('[data-testid="home-card-community"]')!.querySelectorAll('*'))
            .filter(e => !e.closest('[data-testid^="card-band-"]'));
        const pillWrapper = document.querySelector('[data-testid="card-band-beans-preview"] [data-ifa]')!;
        expect(beansEls).toContain(pillWrapper);
        expect(pillWrapper.getAttribute('data-ifa')).toBe('auto');
        expect(pillWrapper.getAttribute('data-pointer-events')).toBe('auto');
        expect(pillWrapper.getAttribute('aria-hidden')).toBeNull();
        const gone = (els: Element[]) => els.filter(e => !e.isConnected).map(e => e.getAttribute('data-testid') ?? e.tagName);
        await open();
        // The community card is after the strip and the tile in Arrange; the example stays under it, quiet and with no arrows.
        expect(cards()).toEqual(['community', 'beans-preview']);
        expect(has('home-quiet-beans-preview')).toBe(true);
        expect(has('home-arrange-beans-preview-up') || has('home-arrange-beans-preview-down')).toBe(false);
        expect(gone(beansEls)).toEqual([]);
        expect(gone(communityInside)).toEqual([]);
        // The pill's wrapper is the same element, now quiet: only its props changed.
        expect(document.querySelector('[data-testid="card-band-beans-preview"] [data-ifa]')).toBe(pillWrapper);
        expect(pillWrapper.getAttribute('data-ifa')).toBe('no-hide-descendants');
        expect(pillWrapper.getAttribute('data-pointer-events')).toBe('none');
        expect(pillWrapper.getAttribute('aria-hidden')).toBe('true');
        await done();
        expect(cards()).toEqual(['community', 'beans-preview']);
        expect(gone(beansEls)).toEqual([]);
        expect(gone(communityInside)).toEqual([]);
        expect(document.querySelector('[data-testid="card-band-beans-preview"] [data-ifa]')).toBe(pillWrapper);
        expect(pillWrapper.getAttribute('data-ifa')).toBe('auto');
        expect(pillWrapper.getAttribute('aria-hidden')).toBeNull();
    });

    it('a card with settings and nothing to show keeps Settings… here: the only way to give Sun and moon its place', async () => {
        const mine = { v: 2, cards: [{ id: 'sky', type: 'sky' }, { id: 'market', type: 'market' }], dismissed: {}, updatedAt: iso(Date.now() - 72 * H) };
        node.answer = { ...localMember(), layout: mine as never };
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(mine));
        await render();
        await open();
        expect(byLabel('Settings for Sun and moon')).not.toBeNull();
        await press('home-arrange-sky-settings');
        await settle(5);
        expect(has('card-settings-sheet')).toBe(true);
        expect(has('home-arrange-bar')).toBe(true);
    });

    it('+ Add a card opens the picker; the new card comes in first, and Arrange stands', async () => {
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-card-pulse-menu"]') as HTMLElement).click(); });
        await act(async () => { byLabel('Remove The Pulse from Home')!.click(); });
        await settle();
        await open();
        expect(byLabel('Add a card to Home')!.getAttribute('data-testid')).toBe('home-arrange-add');
        await press('home-arrange-add');
        await act(async () => { byLabel('Add The Pulse to Home')!.click(); });
        await settle();
        expect(has('home-arrange-bar')).toBe(true);
        expect(cards()[0]).toBe('pulse');
        expect(has('home-arrange-pulse-down')).toBe(true);
    });

    it('Reset to defaults gives the newcomer\'s list, and Arrange stands', async () => {
        await render();
        await open();
        await press('home-arrange-reset');
        expect(has('home-arrange-bar')).toBe(true);
        await done();
        expect(cards()).toEqual(NEWCOMER_DRAWN);
    });

    it('Undo after Reset to defaults brings back the Home from before, even after Reset twice (review of #3113)', async () => {
        await render();
        await open();
        await press('home-arrange-events-down');
        const moved = cards();
        expect(moved).not.toEqual(NEWCOMER_DRAWN);
        await press('home-arrange-reset');
        expect(has('home-reset-undo-line')).toBe(true);
        // The Reset row is still there under Arrange: a second tap must not make the reset list the one Undo restores.
        await press('home-arrange-reset');
        await press('home-reset-undo');
        expect(has('home-reset-undo-line')).toBe(false);
        await done();
        expect(cards()).toEqual(moved);
    });

    it('Done saves nothing, and gives TalkBack back what opened it; from a "…", that "…"', async () => {
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-card-events-menu"]') as HTMLElement).click(); });
        await press('home-menu-arrange');
        expect(has('home-arrange-bar')).toBe(true);
        const posts = sent().length;
        vi.mocked(AccessibilityInfo.sendAccessibilityEvent).mockClear();
        await done();
        await settle(40);
        expect(sent().length).toBe(posts);
        expect(has('home-card-events-menu')).toBe(true);
    });

    it('Android\'s Back is Done, and only while Arrange is up', async () => {
        await render();
        back.add.mockClear();
        await open();
        expect(back.add).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));
        const onBack = back.add.mock.calls.at(-1)!.at(1) as unknown as () => boolean;
        await act(async () => { expect(onBack()).toBe(true); });
        expect(has('home-arrange-bar')).toBe(false);
    });

    it('holding a band enters; Getting started and a visitor have no hold', async () => {
        await render();
        const hold = (id: string) => (document.querySelector(`[data-testid="card-band-${id}"]`) as HTMLElement);
        await act(async () => { hold('events').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
        expect(has('home-arrange-bar')).toBe(true);
        await done();
    });

    it('leaving Home ends it: every move is already saved', async () => {
        await render();
        await open();
        await act(async () => { nav.blur?.(); });
        expect(has('home-arrange-bar')).toBe(false);
    });

    it('the order is what comes back: the next landing draws the moved order, the same shape, nothing new in it', async () => {
        await render();
        const was = cards();
        await open();
        await press('home-arrange-events-down');
        await done();
        const list = JSON.parse(sent().at(-1)!.body).preferences['home.layout'];
        expect(Object.keys(list).sort()).toEqual(['cards', 'dismissed', 'updatedAt', 'v']);
        const order = cards();
        // The move shows, or the two reads below would agree about nothing.
        expect(order).not.toEqual(was);
        expect(order.indexOf('events')).toBeGreaterThan(was.indexOf('events'));
        node.answer = { ...node.answer, layout: list };
        act(() => root?.unmount());
        host?.remove();
        // A new phone: nothing kept here, the account's list alone.
        for (const key of homeKeys()) mem.store.delete(key);
        await render();
        expect(cards()).toEqual(order);
    });

    // ── The drag (DESIGN-home-arrange-in-place-fable.md §2.2, §2.3, §5 slice A4) ──────────────────────────────────────────
    // Nothing here draws a frame: each card's wrapper is laid out by hand (one under the other, as the phone's one column
    // is), a hold is the mock's long press at a place on the page, and the moves are the lifted card's PanResponder's.
    describe('the drag (slice A4)', () => {
        const CARD_DP = 150;
        const slots = () => Array.from(document.querySelectorAll('[data-testid^="home-slot-"]')).map(e => e.getAttribute('data-testid')!.replace('home-slot-', ''));
        const layOut = async () => {
            const ids = slots();
            await act(async () => {
                ids.forEach((id, k) => hooks.handlers.get(`home-slot-${id}`)!.onLayout!({ nativeEvent: { layout: { x: 0, y: k * CARD_DP, width: 320, height: CARD_DP } } }));
            });
            return ids;
        };
        const at = (ids: string[], id: string, dy = CARD_DP / 2) => ids.indexOf(id) * CARD_DP + dy;
        const hold = async (testId: string, y: number) => {
            await act(async () => { document.querySelector(`[data-testid="${testId}"]`)!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 100, clientY: y })); });
        };
        /** The PanResponder of the card that is lifted: the only one that asks for the moving finger. */
        const pan = () => {
            const mine = hooks.pans.filter(p => p.onMoveShouldSetPanResponderCapture());
            expect(mine).toHaveLength(1);
            return mine[0];
        };
        const move = async (y: number) => { await act(async () => { const p = pan(); p.onPanResponderGrant(); p.onPanResponderMove({}, { moveX: 100, moveY: y }); }); };
        const release = async () => { await act(async () => { pan().onPanResponderRelease(); }); await settle(); };
        // The list's scrolling AND its pull-to-refresh: both off while a card is carried, both on otherwise.
        const scrollOff = () => {
            const list = document.querySelector('[data-testid="home-scroll"]')!;
            expect(list.getAttribute('data-refresh')).toBe(list.getAttribute('data-scroll') === 'off' ? 'off' : 'on');
            return list.getAttribute('data-scroll') === 'off';
        };
        const savedOrder = () => (JSON.parse(sent().at(-1)!.body).preferences['home.layout'].cards as Array<{ id: string }>).map(c => c.id);
        const movableIds = () => cards().filter(id => !has(`home-arrange-${id}-stays`));
        const unmount = () => { act(() => root?.unmount()); root = null; host?.remove(); hooks.pans.length = 0; };

        it('nothing takes the finger until a hold lifts a card: taps, arrows and a swipe stay where they are, and no band is carried', async () => {
            await render();
            await open();
            await layOut();
            expect(hooks.pans.length).toBeGreaterThan(3);
            expect(hooks.pans.every(p => p.onStartShouldSetPanResponder() === false)).toBe(true);
            expect(hooks.pans.every(p => p.onMoveShouldSetPanResponderCapture() === false)).toBe(true);
            expect(has('home-arrange-ghost')).toBe(false);
            expect(scrollOff()).toBe(false);
            // A hold surface on every card that moves, none on a card that stays, and none TalkBack can land on.
            for (const id of movableIds()) expect(document.querySelector(`[data-testid="home-hold-${id}"]`)?.getAttribute('data-ifa'), id).toBe('no');
            for (const id of cards().filter(i => has(`home-arrange-${i}-stays`))) expect(has(`home-hold-${id}`), id).toBe(false);
        });

        it('hold → lift → move → drop: card 4 carried above card 1 is drawn there as it moves, saved in that order once, and said; the band is carried only while it is held', async () => {
            await render();
            await open();
            const ids = await layOut();
            const movable = movableIds();
            const [first, , , fourth] = movable;
            const posts = sent().length;
            await hold(`home-hold-${fourth}`, at(ids, fourth));
            // Lifted: the list stops scrolling, the band is in the finger, the card is dimmed and ringed where it stands.
            expect(has('home-arrange-ghost')).toBe(true);
            expect(document.querySelector('[data-testid="home-arrange-ghost"]')!.getAttribute('aria-hidden')).toBe('true');
            expect(has(`home-lifted-${fourth}`)).toBe(true);
            expect(scrollOff()).toBe(true);
            expect(slots()).toEqual(ids);
            // Over card 1: the card is laid out in card 1's place and card 1 moves down (the preview).
            await move(at(ids, first, 10));
            const preview = cards();
            expect(preview.indexOf(fourth)).toBe(preview.indexOf(first) - 1);
            expect(movableIds().slice(0, 2)).toEqual([fourth, first]);
            expect(sent().length).toBe(posts);
            await release();
            // Saved once, as the preview showed; the band goes (reduced motion here: at once); the list scrolls again.
            expect(sent().length).toBe(posts + 1);
            // (The community card is last and fixed: the saved list doesn't name it.)
            expect(savedOrder().filter(id => preview.includes(id))).toEqual(preview.filter(id => savedOrder().includes(id)));
            expect(savedOrder().indexOf(fourth)).toBeLessThan(savedOrder().indexOf(first));
            expect(cards()).toEqual(preview);
            expect(has('home-arrange-ghost')).toBe(false);
            expect(has(`home-lifted-${fourth}`)).toBe(false);
            expect(scrollOff()).toBe(false);
            expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(expect.stringMatching(/ moved to 1 of \d+$/));
            expect(has('home-arrange-bar')).toBe(true);
        });

        it('the band held on Home opens Arrange with its card already lifted; let go without moving, Arrange stays open with nothing lifted and nothing saved', async () => {
            await render();
            const ids = await layOut();
            const movable = cards().filter(id => document.querySelector(`[data-testid="home-card-${id}-menu"]`));
            const card = movable[1];
            const posts = sent().length;
            await hold(`card-band-${card}`, at(ids, card, 20));
            expect(has('home-arrange-bar')).toBe(true);
            expect(has('home-arrange-ghost')).toBe(true);
            expect(has(`home-lifted-${card}`)).toBe(true);
            expect(scrollOff()).toBe(true);
            // The finger leaves the screen: the wrapper never took the touch.
            await act(async () => { document.querySelector(`[data-testid="home-slot-${card}"]`)!.dispatchEvent(new Event('touchend', { bubbles: true })); });
            await settle();
            expect(has('home-arrange-bar')).toBe(true);
            expect(has('home-arrange-ghost')).toBe(false);
            expect(has(`home-lifted-${card}`)).toBe(false);
            expect(scrollOff()).toBe(false);
            expect(sent().length).toBe(posts);
            await done();
        });

        it('Back puts a carried card back and saves nothing, with Arrange still open; the next Back is Done', async () => {
            await render();
            back.add.mockClear();
            await open();
            const ids = await layOut();
            const [first, second] = movableIds();
            const before = cards();
            const posts = sent().length;
            await hold(`home-hold-${second}`, at(ids, second));
            await move(at(ids, first, 5));
            expect(cards()).not.toEqual(before);
            const onBack = back.add.mock.calls.at(-1)!.at(1) as unknown as () => boolean;
            await act(async () => { expect(onBack()).toBe(true); });
            expect(cards()).toEqual(before);
            expect(has('home-arrange-ghost')).toBe(false);
            expect(scrollOff()).toBe(false);
            expect(has('home-arrange-bar')).toBe(true);
            expect(sent().length).toBe(posts);
            await act(async () => { expect(onBack()).toBe(true); });
            expect(has('home-arrange-bar')).toBe(false);
        });

        it('leaving Home, the app going to the background, and the screen going away put a carried card back and save nothing', async () => {
            for (const how of ['blur', 'background', 'unmount'] as const) {
                await render();
                await open();
                const ids = await layOut();
                const [first, second] = movableIds();
                const posts = sent().length;
                await hold(`home-hold-${second}`, at(ids, second));
                await move(at(ids, first, 5));
                expect(scrollOff(), how).toBe(true);
                if (how === 'blur') await act(async () => { nav.blur?.(); });
                if (how === 'background') {
                    const onChange = vi.mocked(AppState.addEventListener).mock.calls.filter(c => c[0] === 'change').at(-1)![1] as (s: string) => void;
                    await act(async () => { onChange('background'); });
                }
                if (how === 'unmount') unmount();
                await settle();
                expect(sent().length, how).toBe(posts);
                if (how !== 'unmount') {
                    expect(has('home-arrange-ghost'), how).toBe(false);
                    expect(scrollOff(), how).toBe(false);
                    unmount();
                }
            }
        });

        it('TalkBack on: a hold never lifts a card (the arrows are its way)', async () => {
            vi.mocked(AccessibilityInfo.isScreenReaderEnabled).mockResolvedValue(true);
            try {
                await render();
                await open();
                const ids = await layOut();
                const [first] = movableIds();
                await hold(`home-hold-${first}`, at(ids, first));
                expect(has('home-arrange-ghost')).toBe(false);
                expect(scrollOff()).toBe(false);
                expect(hooks.pans.every(p => p.onMoveShouldSetPanResponderCapture() === false)).toBe(true);
            } finally {
                vi.mocked(AccessibilityInfo.isScreenReaderEnabled).mockResolvedValue(false);
            }
        });

        it('reduced motion: no reflow animation and the band goes at once; with motion: a 150 ms slide at each change of place and the band settles in 120 ms; the same list saved either way', async () => {
            const { LayoutAnimation } = await import('react-native');
            const lists: string[][] = [];
            for (const calm of [true, false]) {
                vi.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValue(calm);
                // The band's drop timer, held by the test (motion on only): asked for, with the time it was asked for, and not yet run.
                const drops: Array<{ run: () => void; ms: number }> = [];
                let holding: { mockRestore(): void } | null = null;
                try {
                    await render();
                    await open();
                    const ids = await layOut();
                    const [first, , third] = movableIds();
                    vi.mocked(LayoutAnimation.configureNext).mockClear();
                    vi.mocked(LayoutAnimation.create).mockClear();
                    await hold(`home-hold-${third}`, at(ids, third));
                    await move(at(ids, first, 5));
                    if (!calm) {
                        // "The band is still there just after the drop" cannot be a race between 120 ms of the wall clock and the
                        // ten rounds of `settle` that follow the release: a loaded machine runs those rounds past 120 ms and the band
                        // is gone before it is looked at (the nightly's, 6 and 7 Nov). The 120 ms timer (useArrangeDrag's `ended`) is
                        // the one timer held back; every other timer, `settle`'s included, is the real one.
                        const realSetTimeout = globalThis.setTimeout;
                        holding = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms?: number, ...rest: unknown[]) => {
                            if (ms !== 120) return realSetTimeout(run, ms, ...rest);
                            drops.push({ run, ms });
                            return 0;
                        }) as unknown as typeof setTimeout);
                    }
                    await release();
                    lists.push(savedOrder());
                    if (calm) {
                        expect(LayoutAnimation.configureNext).not.toHaveBeenCalled();
                        expect(has('home-arrange-ghost')).toBe(false);
                    } else {
                        expect(LayoutAnimation.create).toHaveBeenCalledWith(150, 'easeInEaseOut', 'opacity');
                        expect(LayoutAnimation.configureNext).toHaveBeenCalled();
                        // The band settles in 120 ms: it was asked to go in exactly that, and it goes when that time is up, not before.
                        expect(drops.map(d => d.ms)).toEqual([120]);
                        expect(has('home-arrange-ghost')).toBe(true);
                        await act(async () => { drops[0].run(); });
                        expect(has('home-arrange-ghost')).toBe(false);
                    }
                } finally {
                    holding?.mockRestore();
                    vi.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValue(true);
                    unmount();
                    // The second phone starts from the same list (the first one's drop is not on it).
                    for (const key of homeKeys()) mem.store.delete(key);
                    node.answer = localMember();
                }
            }
            expect(lists).toHaveLength(2);
            expect(lists[1]).toEqual(lists[0]);
        });

        // ── Arrange keeps the member's place, whatever stands above the cards (review of #3343) ──
        // Nothing here draws a frame, so `frame` lays one out as a phone would: each thing drawn above the list stands its own
        // height (Home's once card ONCE_DP, the bar BAR_DP, anything else ABOVE_DP), each slot of the list a card's height while it
        // holds one and nothing while it holds none, the way-back card plus what its band adds in Arrange (it sits
        // HOME_CARD_PADDING_DP into the card's frame), the community's welcome its own. The screen is handed those places as
        // onLayout would; its scrollTo is read back as onScroll. No jump: every card from the one the member was looking at down
        // stands where it stood on the screen; a card carried on from a hold on Home stays under the finger and in its own place.
        describe("Arrange keeps the member's place whatever stands above the cards: one row per thing x opening, leaving, a hold carried on (review of #3343)", () => {
            const ABOVE_DP = 40;
            const ONCE_DP = 380;
            const BAR_DP = 104;
            const BAND_DP = 48;
            const WELCOME_DP = 220;
            const TOP = 30;
            /** Where a carried card stands on the screen: clear of both edges at the floor's 569 dp. */
            const CARRY_TOP = 200;
            const view = { y: 0 };
            const scrollTo = async (y: number) => {
                view.y = y;
                await act(async () => { hooks.handlers.get('home-scroll')!.onScroll!({ nativeEvent: { contentOffset: { y } } }); });
            };
            const lay = (id: string, y: number, height: number) => hooks.handlers.get(id)!.onLayout!({ nativeEvent: { layout: { x: 0, y, width: 320, height } } });
            const slotHeight = (slot: Element) => {
                let h = 0;
                if (slot.querySelector('[data-testid="one-way-back"]')) h += CARD_DP + (slot.querySelector('[data-testid^="card-band-"]') ? BAND_DP - HOME_CARD_PADDING_DP : 0);
                else if (slot.querySelector('[data-testid^="home-card-"]')) h += CARD_DP;
                if (slot.querySelector('[data-testid="home-welcome-community"]')) h += WELCOME_DP;
                return h;
            };
            /** One frame: lays out what is drawn now, hands each place to the screen, and gives each card's top in the scroll's content. */
            const frame = async () => {
                const scroll = document.querySelector('[data-testid="home-scroll"]')!;
                const list = document.querySelector('[data-testid="home-list"]')!;
                const tops = new Map<string, number>();
                await act(async () => {
                    let y = 0;
                    for (const el of Array.from(scroll.children)) {
                        if (el === list) break;
                        const id = el.getAttribute('data-testid');
                        const h = id === 'home-arrange-bar' ? BAR_DP : id === 'home-notify-once' ? ONCE_DP : ABOVE_DP;
                        if (id === 'home-arrange-bar') lay(id, y, h);
                        y += h;
                    }
                    lay('home-list', y, 3000);
                    let inList = 0;
                    for (const el of Array.from(list.children)) {
                        const id = el.getAttribute('data-testid') ?? '';
                        if (!id.startsWith('home-slot-')) { inList += id === 'home-welcome-community' ? WELCOME_DP : 100; continue; }
                        const h = slotHeight(el);
                        lay(id, inList, h);
                        tops.set(id.replace('home-slot-', ''), y + inList);
                        inList += h;
                    }
                    const band = document.querySelector('[data-testid="one-way-back"] [data-testid^="card-band-"]');
                    if (band) lay(band.getAttribute('data-testid')!, 0, BAND_DP);
                });
                return tops;
            };
            /** The screen's own scrollTo since `mark`, as the list answers it. */
            const follow = async (mark: number) => {
                const asked = hooks.scrollTo.mock.calls.slice(mark);
                if (asked.length) await scrollTo(Math.max(0, (asked.at(-1)![0] as { y: number }).y));
            };
            /** Each drawn card's top on the screen, from the card the place is kept by down (not the community card, which the strip and the tile go above). */
            const onScreen = (tops: Map<string, number>, from: string, order: string[]) => Object.fromEntries(
                order.slice(order.indexOf(from)).filter(id => id !== 'community' && tops.has(id)).map(id => [id, tops.get(id)! - view.y]),
            );
            /** The first card that moves, under what the row is about: the card the member is looking at (or holds). */
            const anchorUnder = (thing: Element) => {
                const slot = Array.from(document.querySelectorAll('[data-testid^="home-slot-"]')).find(el =>
                    !!(thing.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) && !thing.contains(el) && !el.contains(thing)
                    && !!el.querySelector('[data-testid$="-menu"]'));
                expect(slot, 'a card that moves, under it').toBeDefined();
                return slot!.getAttribute('data-testid')!.replace('home-slot-', '');
            };
            const drawnOrder = () => Array.from(document.querySelectorAll('[data-testid^="home-slot-"]')).map(e => e.getAttribute('data-testid')!.replace('home-slot-', ''));
            const DECLINED_147 = { state: 'declined', updatedAt: Date.now() - 20 * 86_400_000 };
            const newcomer = (gotIt: boolean): HomeAnswer => {
                const a = localMember();
                const { tour: _t, ...me } = a.me!;
                return {
                    ...a,
                    me: { ...me, joinedAt: iso(Date.now() - 3 * 24 * H), invitedBy: { key: 'aa'.repeat(32), name: 'Asha' }, ...(gotIt ? { tour: { v: 1, state: 'skipped', at: iso(Date.now() - H) } } : {}) } as HomeAnswer['me'],
                    layout: null,
                    cards: { ...a.cards, community: { name: 'Riverside', members: 84, tradesThisMonth: 23, welcome: "G'day and welcome." } as HomeAnswer['cards']['community'] },
                };
            };
            const asNewcomer = (gotIt: boolean) => {
                tourStore.closeTour();
                mem.store.delete(homeLayoutStoreKey(who.identity.publicKey, NODE));
                mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
                node.answer = newcomer(gotIt);
            };
            const THINGS: Array<{ name: string; setup: () => void; thing: () => Element | null }> = [
                {
                    // Up with the way-back card due and held behind it: in Arrange neither may come or go.
                    name: "Home's once card, above the list, with the way-back card held",
                    setup: () => {
                        phoneSays.now = { status: 'undetermined', canAskAgain: true };
                        mem.store.set(NOTIFICATION_PERMISSION_STORE_KEY, JSON.stringify(DECLINED_147));
                        safety.due = true;
                    },
                    thing: () => document.querySelector('[data-testid="home-notify-once"]'),
                },
                { name: "BeanPool's welcome tile, the community's welcome under it", setup: () => asNewcomer(false), thing: () => document.querySelector('[data-testid="home-welcome-community"]') },
                { name: "the community's welcome alone at the top (after BeanPool's Got it)", setup: () => asNewcomer(true), thing: () => document.querySelector('[data-testid="home-welcome-community"]') },
                { name: 'the way-back card, which has a band only in Arrange', setup: () => { safety.due = true; }, thing: () => document.querySelector('[data-testid="one-way-back"]') },
            ];

            for (const { name, setup, thing } of THINGS) {
                describe(name, () => {
                    const landed = async () => {
                        setup();
                        await render();
                        await settle(4);
                        const el = thing();
                        expect(el, 'drawn on Home').not.toBeNull();
                        const tops = await frame();
                        const anchor = anchorUnder(el!);
                        await scrollTo(tops.get(anchor)! - TOP);
                        return { el: el!, anchor, tops: await frame() };
                    };

                    it('opening Arrange: the cards stay where they were on the screen, and it is still there, the same', async () => {
                        const { el, anchor, tops } = await landed();
                        const order = drawnOrder();
                        const before = onScreen(tops, anchor, order);
                        expect(before[anchor]).toBe(TOP);
                        const mark = hooks.scrollTo.mock.calls.length;
                        await open();
                        const after = await frame();
                        await follow(mark);
                        expect(has('home-arrange-bar')).toBe(true);
                        expect(thing()).toBe(el);
                        expect(drawnOrder().slice(0, order.length)).toEqual(order);
                        expect(onScreen(after, anchor, order)).toEqual(before);
                        await done();
                    });

                    it('leaving Arrange (Done): the cards stay where they were on the screen', async () => {
                        const { el, anchor } = await landed();
                        let mark = hooks.scrollTo.mock.calls.length;
                        await open();
                        let tops = await frame();
                        await follow(mark);
                        await scrollTo(tops.get(anchor)! - TOP);
                        tops = await frame();
                        const order = drawnOrder().filter(id => id !== 'community');
                        const before = onScreen(tops, anchor, order);
                        expect(before[anchor]).toBe(TOP);
                        mark = hooks.scrollTo.mock.calls.length;
                        await done();
                        tops = await frame();
                        await follow(mark);
                        expect(has('home-arrange-bar')).toBe(false);
                        expect(thing()).toBe(el);
                        expect(onScreen(tops, anchor, order)).toEqual(before);
                    });

                    it('a hold on Home carried on: the card stays under the finger, in its own place at the first move, and nothing is saved', async () => {
                        const { el, anchor, tops: landedAt } = await landed();
                        // Held away from the screen's edges, as a still finger on a phone is: within EDGE_DP of an edge the
                        // list scrolls by itself (its own rows). And no frame runs between the hold and the drop: the edge
                        // scroll needs the screen's height, which nothing measures here (CI red at 02f0efc7: a frame came in
                        // before the drop and the list scrolled under the finger).
                        await scrollTo(Math.max(0, landedAt.get(anchor)! - CARRY_TOP));
                        const at = (await frame()).get(anchor)! - view.y;
                        expect(at).toBeGreaterThan(EDGE_DP);
                        const frames = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => 0);
                        try {
                            const order = cards();
                            const posts = sent().length;
                            const mark = hooks.scrollTo.mock.calls.length;
                            // The band, 20 dp into the card, where the card stands on the screen.
                            await hold(`card-band-${anchor}`, at + 20);
                            expect(has('home-arrange-bar')).toBe(true);
                            expect(has(`home-lifted-${anchor}`)).toBe(true);
                            const tops = await frame();
                            await follow(mark);
                            expect(thing()).toBe(el);
                            expect(tops.get(anchor)! - view.y).toBe(at);
                            await move(at + 20);
                            expect(cards()).toEqual(order);
                            await release();
                            expect(sent().length).toBe(posts);
                            expect(cards()).toEqual(order);
                        } finally {
                            frames.mockRestore();
                        }
                    });
                });
            }
        });
    });
});

// ── Arrange offers only what this node can show (PR #1483 review 4165384151) ─────────────────────────────────────────

/**
 * Every card Arrange offers to move, set up or remove, in the order of the member's list: the drawn cards that carry arrows,
 * and the strip's rows. (Stays here is not offered. The Beans example is no card of the member's list.)
 */
const editRows = () => {
    const strip = Array.from(document.querySelectorAll('[data-testid^="home-arrange-"][data-testid$="-row"]'))
        .map(e => e.getAttribute('data-testid')!.replace(/^home-arrange-/, '').replace(/-row$/, ''));
    const bands = Array.from(document.querySelectorAll('[data-testid^="home-card-"]'))
        .map(e => e.getAttribute('data-testid')!.replace('home-card-', ''))
        .filter(id => !id.endsWith('-menu') && id !== 'beans-preview' && !document.querySelector(`[data-testid="home-arrange-${id}-stays"]`))
        .concat(Array.from(document.querySelectorAll('[data-testid^="home-arrange-"][data-testid$="-down"]')).map(e => e.getAttribute('data-testid')!.replace(/^home-arrange-/, '').replace(/-down$/, '')));
    const order = ((node.answer.layout as { cards: { id: string }[] }).cards).map(c => c.id);
    return [...new Set([...bands, ...strip])].sort((a, b) => order.indexOf(a) - order.indexOf(b));
};
/** The words Arrange puts on screen to name its cards: every band's caption and the strip. Not the cards' insides. */
const offeredText = () => [...Array.from(document.querySelectorAll('[data-testid^="card-band-"]')), document.querySelector('[data-testid="home-arrange-strip"]')]
    .map(e => e?.textContent ?? '').join(' ');
const pickerRows = () => Array.from(document.querySelectorAll('[data-testid^="add-card-"]'))
    .map(e => e.getAttribute('data-testid')!.replace('add-card-', ''))
    .filter(id => !/-(add|on-home|count|status)$/.test(id) && !/^(sheet|done|note|group-.*)$/.test(id));

describe('Arrange offers only the cards this node can show', () => {
    it('the global node: no Your deals, Your enterprise, Your Beans or Grow your community; First steps since H4; Find your community not while pinned', async () => {
        node.answer = everyCard('global', 1);
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        // Core's one rule (CARD-FRAME §1.2): no Decide on the worldwide community either.
        expect(editRows()).toEqual(['safety', 'steps', 'tips', 'interests', 'events', 'market', 'groups', 'joined', 'pulse', 'notices']);
        expect(offeredText()).not.toMatch(/Your deals|Your enterprise|Your Beans|Grow your community/i);
        expect(document.querySelector('[data-testid="home-arrange-find-stays"]')?.textContent).toBe('Stays here');
        // The picker lists the same: no money cards, no Decide, no invites, and no Find your community while it is pinned.
        await act(async () => { (document.querySelector('[data-testid="home-arrange-add"]') as HTMLElement).click(); });
        await settle(2);
        const rows = pickerRows();
        expect(rows.length).toBeGreaterThan(5);
        for (const t of ['beans', 'deals', 'enterprise', 'decide', 'invite', 'find']) expect(rows, t).not.toContain(t);
        expect(document.body.textContent).toContain('Near you');
    });

    it('the global node after a member\'s first 30 days: Find your community is listed in its place, with its arrows', async () => {
        const a = everyCard('global', 1);
        node.answer = { ...a, me: { ...a.me!, joinedAt: iso(Date.now() - 31 * 24 * H) } };
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        expect(editRows()).toEqual(['safety', 'find', 'steps', 'tips', 'interests', 'events', 'market', 'groups', 'joined', 'pulse', 'notices']);
        expect(document.querySelector('[data-testid="home-arrange-find-down"]')).not.toBeNull();
        expect(document.querySelector('[data-testid="home-arrange-find-stays"]')).toBeNull();
    });

    it('a local community with Beans, escrow, enterprises and invites: every card but Find your community and "Your way back in" (no 12-words door)', async () => {
        node.answer = everyCard('local', 1);
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        expect(editRows()).toEqual(['steps', 'tips', 'interests', 'deals', 'enterprise', 'events', 'market', 'decide', 'groups', 'joined', 'pulse', 'beans', 'notices', 'invite']);
        expect(offeredText()).not.toContain('Your way back in');
    });

    it('a node whose 12-words door has shut still draws and offers the "Your way back in" it sends a member who came in by it', async () => {
        const a = everyCard('global', 1);
        node.answer = { ...a, features: { ...GLOBAL_FEATURES, wordsDoor: false }, cards: { ...a.cards, safety: { words: true, signInLinked: false } } };
        await render();
        // The card is drawn by OneWayBackCard, which decides when it is up: it is given the node's word.
        expect(safety.props.homeWord).toEqual({ url: NODE, standing: { words: true, joinedAt: Date.parse(a.me!.joinedAt!) } });
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        expect(editRows()[0]).toBe('safety');
    });

    // Review of #3114, round 2, finding 1 (slice D2b): an invite-only local node sends `wordsDoor: false`; core's gate now
    // passes a member whose 12 words are the only way back (`me.wayBack` 'words'), and the phone hands it the answer's `me`.
    it('an invite-only local community (wordsDoor false): "Your way back in" is asked, given Home\'s word, listed in Arrange and offered by Add a card to a member with me.wayBack words', async () => {
        const a = everyCard('local', 1);
        expect(a.features.wordsDoor).toBe(false);
        node.answer = { ...a, me: { ...a.me!, wayBack: 'words' } };
        await render();
        expect(homeCards().at(-1)).toContain('safety');
        // No sign-in can be added here (no `cards.safety`), and nothing said yet.
        expect(safety.props.homeWord).toEqual({ url: NODE, standing: { words: true, joinedAt: Date.parse(a.me!.joinedAt!), door: false, kept: false } });
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        expect(editRows()).toContain('safety');
        expect(offeredText()).toContain('Your way back in');
    });

    it('an invite-only local community (wordsDoor false): Add a card offers "Your way back in" to a member with me.wayBack words whose list lacks it, and not to one whose node says nothing', async () => {
        const base = everyCard('local', 1);
        const listed = base.layout!;
        const less = { ...listed, cards: listed.cards.filter(c => c.type !== 'safety') };
        const offered = async (me: HomeAnswer['me']) => {
            node.answer = { ...base, me, layout: less };
            node.requests = [];
            await render();
            await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
            await act(async () => { (document.querySelector('[data-testid="home-arrange-add"]') as HTMLElement).click(); });
            await settle(2);
            const rows = pickerRows();
            act(() => root?.unmount());
            host?.remove();
            root = null;
            host = null;
            return rows;
        };
        const rows = await offered({ ...base.me!, wayBack: 'words' });
        expect(rows.length).toBeGreaterThan(5);
        expect(rows).toContain('safety');
        expect(await offered(base.me)).not.toContain('safety');
    });

    // Review of #3114, round 2, finding 2: the node stops sending `steps` once First steps' days are up or every line is
    // done; the account's say-so comes on every answer of the member's own (`me.wordsKept`) and still ends the card.
    it('day 15 on global, First steps no longer sent: the account\'s say-so (me.wordsKept) reaches the card as kept', async () => {
        const a = globalMember(15);
        const noSteps = { ...a.cards, steps: undefined };
        node.answer = { ...a, me: { ...a.me!, wayBack: 'words', wordsKept: true }, cards: { ...noSteps, safety: { words: true, signInLinked: false } } };
        await render();
        expect(homeCards().at(-1)).toContain('safety');
        expect(safety.props.homeWord).toEqual({ url: NODE, standing: { words: true, joinedAt: Date.parse(a.me!.joinedAt!), door: true, kept: true } });
        expect(document.querySelector('[data-testid="home-card-steps"]')).toBeNull();
    });

    it('a local member whose every First steps line is done (none sent): the account\'s say-so (me.wordsKept) reaches the card as kept; not said, it is not', async () => {
        const a = localMember();
        const noSteps = { ...a.cards, steps: undefined };
        node.answer = { ...a, features: { ...a.features, wordsDoor: false }, me: { ...a.me!, wayBack: 'words', wordsKept: true }, cards: noSteps };
        await render();
        expect(safety.props.homeWord).toEqual({ url: NODE, standing: { words: true, joinedAt: Date.parse(a.me!.joinedAt!), door: false, kept: true } });
        act(() => root?.unmount());
        host?.remove();
        root = null;
        host = null;
        safety.props = null;
        node.answer = { ...node.answer, me: { ...node.answer.me!, wordsKept: false } };
        await render();
        expect(safety.props.homeWord.standing.kept).toBe(false);
    });

    it('First steps\' "Keep your 12 words safe": drawn while not said, gone with the card when the account\'s say-so (me.wordsKept) is its last line', async () => {
        const a = localMember();
        const lastLine = { ...a.cards.steps!, firstOffer: true, firstPost: true, photo: true, interests: true, invited: true, firstNeed: true, words: false };
        node.answer = { ...a, me: { ...a.me!, wayBack: 'words', firstOffer: true, wordsKept: false }, cards: { ...a.cards, steps: lastLine } };
        await render();
        expect(document.querySelector('[data-testid="home-step-words"]')).not.toBeNull();
        act(() => root?.unmount());
        host?.remove();
        root = null;
        host = null;
        node.answer = { ...node.answer, me: { ...node.answer.me!, wordsKept: true } };
        await render();
        expect(document.querySelector('[data-testid="home-step-words"]')).toBeNull();
        expect(cards()).not.toContain('steps');
    });
});

// ── The account leaving while Home's read is out (PR #1483 review 4166559191) ─────────────────────────────────────────

/** Everything Home keeps on the phone: every key under its prefix, and the stars. */
const homeKeys = () => [...mem.store.keys()].filter(k => k.startsWith('beanpool_home') || k === 'bp_fav_categories').sort();

describe('the account leaves the phone while Home\'s read is out: the screen writes nothing back for it', () => {
    /** A first landing whose read is held at the node: the answer would bring the account's stars and its first reveal. */
    async function landHeld(): Promise<() => void> {
        node.answer = { ...localMember(), me: { ...localMember().me!, interests: ['food'] } };
        let release!: () => void;
        node.homeGate = new Promise<void>(r => { release = r; });
        // A first landing: nothing of Home on the phone yet.
        mem.store.delete(homeLayoutStoreKey(who.identity.publicKey, NODE));
        await render();
        expect(homeKeys()).toEqual([]);
        return release;
    }

    it('Sign Out\'s wipe, then the read lands while the screen still holds the account: no answer, stars, owed save, reveal or hint come back', async () => {
        const release = await landHeld();
        // account-leaves-phone.ts: the key comes off the phone, then the one wipe (identity.ts wipeIdentity).
        announceAccountOnPhone(null);
        await act(async () => { await wipeIdentityScopedStorage(AsyncStorage as never); });
        release();
        await settle();
        expect(homeKeys()).toEqual([]);
        expect(node.requests.filter(r => r.method === 'POST')).toEqual([]);
    });

    it('Replace: the wipe, the restored account on the phone, then the replaced account\'s read lands: nothing of it is kept', async () => {
        const release = await landHeld();
        // restore-account.ts saveRestoredAccount: the wipe, then the restored key written (identity.ts importIdentity announces it).
        await act(async () => { await wipeIdentityScopedStorage(AsyncStorage as never); });
        announceAccountOnPhone((await draftIdentity()).publicKey);
        release();
        await settle();
        expect(homeKeys()).toEqual([]);
        expect(node.requests.filter(r => r.method === 'POST')).toEqual([]);
    });
});

// ── A landing that joins Home's read already out (PR #1483 review 4168250992) ─────────────────────────────────────────

describe('a landing that joins the read already out judges its answer by when that read was sent', () => {
    const phoneStars = () => JSON.parse(mem.store.get('bp_fav_categories') ?? '[]');
    const interestPosts = () => node.requests.filter(r => r.method === 'POST' && 'interests' in JSON.parse(r.body).preferences)
        .map(r => JSON.parse(r.body).preferences.interests);
    const tap = async (testId: string) => {
        await act(async () => { (document.querySelector(`[data-testid="${testId}"]`) as HTMLElement).click(); });
        await settle();
    };

    /** Home is in front and a focus sends a read, held at the node: its answer says what the row held as it arrived. */
    async function focusWithReadHeld(): Promise<() => void> {
        let release!: () => void;
        node.homeGate = new Promise<void>(r => { release = r; });
        await act(async () => { nav.focus?.(); });
        await settle();
        return release;
    }

    it('the review\'s run: Food saved while the read is out, then a second landing joins it; Food stays, and the next star keeps it', async () => {
        node.keepsRow = true;
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const release = await focusWithReadHeld();
        // The member taps Food; its save lands: the row, the phone and the flag all say ['food'].
        await tap('home-interest-food');
        expect(node.answer.me!.interests).toEqual(['food']);
        expect(phoneStars()).toEqual(['food']);
        // Home gets focus again while the read is still out (the app back to the front, back from the Market): it joins it.
        await act(async () => { nav.focus?.(); });
        await settle();
        release();
        await settle();
        expect(homeReads()).toHaveLength(2);
        // The read was sent before the save landed: neither landing takes its list over the phone's.
        expect(document.querySelector('[data-testid="home-interest-food"]')!.getAttribute('aria-selected')).toBe('true');
        expect(marketOrder()).toEqual(['p3', 'p1', 'p2']);
        expect(phoneStars()).toEqual(['food']);
        // The member stars Labour: the row keeps both (the review measured ["labour"]).
        await openMore('labour');
        await tap('home-interest-labour');
        expect(interestPosts()).toEqual([['food'], ['food', 'labour']]);
        expect(node.answer.me!.interests).toEqual(['food', 'labour']);
        // The next landing agrees with the row, and sends nothing.
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(homeReads()).toHaveLength(3);
        expect(phoneStars()).toEqual(['food', 'labour']);
        expect(interestPosts()).toHaveLength(2);
    });

    it('the control: the same run without the second landing keeps Food too', async () => {
        node.keepsRow = true;
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const release = await focusWithReadHeld();
        await tap('home-interest-food');
        release();
        await settle();
        expect(homeReads()).toHaveLength(2);
        expect(document.querySelector('[data-testid="home-interest-food"]')!.getAttribute('aria-selected')).toBe('true');
        expect(phoneStars()).toEqual(['food']);
    });

    it('the control: a read sent with no save out, joined by a second landing, is the account\'s word (Food cleared in the web app)', async () => {
        node.keepsRow = true;
        node.answer = { ...localMember(), me: { ...localMember().me!, interests: ['food'] } };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        expect(phoneStars()).toEqual(['food']);
        expect(marketOrder()).toEqual(['p3', 'p1', 'p2']);
        // The web app clears Food; then a focus sends a read, and a second landing joins it. No star is tapped.
        node.answer = { ...node.answer, me: { ...node.answer.me!, interests: [] } };
        const release = await focusWithReadHeld();
        await act(async () => { nav.focus?.(); });
        await settle();
        release();
        await settle();
        expect(homeReads()).toHaveLength(2);
        expect(phoneStars()).toEqual([]);
        expect(marketOrder()).toEqual(['p1', 'p2', 'p3']);
        expect(interestPosts()).toEqual([]);
    });
});

// ── Where only a community's admins invite (PR #1483 review 4166559683) ───────────────────────────────────────────────

describe('where only a community\'s admins invite, Home asks only them to', () => {
    /** A member a while in on a "Known" community (`door: 'admins'`): an Offer posted, a photo, a star; no invite made. */
    function knownCommunity(): HomeAnswer {
        const a = localMember();
        return {
            ...a,
            features: { ...a.features, door: 'admins' },
            me: { ...a.me!, interests: ['food'], firstOffer: true },
            cards: { ...a.cards, steps: { ...a.cards.steps!, firstOffer: true, firstPost: true, photo: true, interests: true, invited: false } },
        };
    }

    it('a plain member: no Grow your community, no invite step (First steps is done), nothing that opens Invites, none offered in Arrange', async () => {
        node.answer = knownCommunity();
        node.role = null;
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        expect(cards()).not.toContain('invite');
        expect(cards()).not.toContain('steps');
        const { links } = await pressEverything();
        expect(links.filter(l => l.href.pathname === '/(tabs)/people' && l.href.params?.view === 'invites').map(fmt)).toEqual([]);
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        expect(editRows()).not.toContain('invite');
    });

    it('an admin there: Grow your community and the invite step, each opening Invites', async () => {
        node.answer = knownCommunity();
        node.role = 'admin';
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        expect(cards()).toEqual(expect.arrayContaining(['steps', 'invite']));
        const { links } = await pressEverything();
        expect(links.filter(l => l.href.params?.view === 'invites').map(fmt)).toEqual([
            'home-step-invite → /(tabs)/people view=invites',
            'home-invite → /(tabs)/people view=invites',
        ]);
    });
});

// ── The global node's Home (slice H4) ──────────────────────────────────────────────────────────────────────────────────

/** The phone's copy of the node's profile (utils/node-profile.ts, which the tab strip keeps): what Home goes by before an answer. */
function rememberProfile(profile: 'local' | 'global') {
    mem.store.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile, features: {}, checkedAt: new Date().toISOString() } }));
}

/** A new member of the global node by 12 words, `days` after joining: limits on, a community 12 km away, listings near. */
function globalMember(days = 3): HomeAnswer {
    const now = Date.now();
    const joinedAt = iso(now - days * 24 * H);
    return {
        generatedAt: iso(now), profile: 'global', features: GLOBAL_FEATURES,
        me: {
            joinedAt, isKeeper: false, interests: [], area: null, firstOffer: false, standing: 'member', tour: TOUR_ENDED,
            probation: { onProbation: true, rules: 'words', limits: { posts: { limit: 2 }, photos: { limit: 4 }, new_dm_recipients: { limit: 3 } }, endsWhen: { hours: 168, keptPosts: 3 } },
        },
        layout: everyV1Card(now),
        cards: {
            find: findBody(),
            steps: { joinedAt, firstOffer: false, firstPost: false, photo: false, interests: false, invited: null, area: false, knocked: null },
            events: { items: [{ id: 'e1', title: 'Beach clean', startsAt: iso(now + 24 * H), endsAt: null, place: 'Brunswick', rsvp: null, distanceKm: 8 }], radiusKm: 50 },
            // Newest first as a node with no point would send them: the phone puts the nearest first.
            market: { items: [
                { id: 'p1', type: 'offer', title: 'Lemons to give away', category: 'food', photoUrl: null, distanceKm: 18 },
                { id: 'p2', type: 'need', title: 'Borrow a drill', category: 'tools', photoUrl: null, distanceKm: 3 },
                { id: 'p3', type: 'offer', title: 'Old bikes', category: 'goods', photoUrl: null, distanceKm: null },
                { id: 'p4', type: 'offer', title: 'Seedlings', category: 'garden', photoUrl: null, distanceKm: 0.5 },
            ], total14d: 4, more: false },
            // Names the global node never sends (§13 Q4): the phone draws none whatever an answer holds.
            joined: { count7d: 14, radiusKm: 50, names: [{ callsign: 'Ana', avatarUrl: null }, { callsign: 'Kofi', avatarUrl: null }] },
            community: { name: 'BeanPool', members: 2310, communities: 38 },
        },
    };
}

const homeCards = () => homeReads().map(r => new URL(r.url).searchParams.get('cards')!.split(','));

describe('Home\'s "How this community works": the floor and the rule, from what the node sends (review of #2746)', () => {
    it('the summary line opens the sheet on the floor, then the rule', async () => {
        const a = localMember();
        // features on GET /api/home, for a member of a known community (apps/server config/features-for.ts).
        node.answer = { ...a, features: { ...a.features, door: 'members', knocks: true, knownFloor: 1000, debtLinePct: 50, quietDays: 60 } as HomeAnswer['features'] };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const summary = document.querySelector('[data-testid="home-community-shape-summary"]') as HTMLElement;
        expect(summary).toBeTruthy();
        await act(async () => { summary.click(); });
        expect(document.querySelector('[data-testid="community-shape-sheet"]')?.textContent)
            .toContain("get a credit line of 10 Beans.People who give credit here (the owners, admins and vouchers) can see your balance and your credit line, and each look is recorded. The admins also keep a list of confirmed members who owe more than half their credit line, or are in debit and haven't made a sale for 60 days.");
    });

    it('who decides a removal, from beside the features a member\'s Home says (removal jury J3)', async () => {
        const a = localMember();
        node.answer = { ...a, features: { ...a.features, door: 'members', knocks: true, decisions: true }, removalDecider: 'jury' };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const summary = document.querySelector('[data-testid="home-community-shape-summary"]') as HTMLElement;
        expect(summary).toBeTruthy();
        await act(async () => { summary.click(); });
        expect(document.querySelector('[data-testid="community-shape-sheet"]')?.textContent).toContain('decided by a jury drawn at random; while fewer than 36 members could serve on one, by everyone who can vote');
    });
});

describe('the global node\'s Home (H4): Find your community on top, the global First steps, a count of who joined, Near you by distance', () => {
    it('one request; Find your community first, with no "…" for the first 30 days; the cards in the design\'s order', async () => {
        node.answer = globalMember(3);
        await render();
        expect(node.requests.map(r => `${r.method} ${new URL(r.url).pathname}`)).toEqual(['GET /api/home']);
        expect(cards()).toEqual(['find', 'steps', 'tips', 'interests', 'events', 'market', 'joined', 'community']);
        expect(byLabel('Card options for Find your community')).toBeNull();
        expect(byLabel('Card options for Your first week')).not.toBeNull();
        const card = document.querySelector('[data-testid="home-card-find"]')!;
        expect(card.querySelector('[role="heading"]')?.textContent).toBe('Find your community');
        expect(card.textContent).toContain('Byron Shire BeanPool is 12 km away. Ask to join, and trade with your neighbours there.');
        expect(card.textContent).toContain('9 listings within 25 km of you');
        // Its three actions, each a 48dp Home button that reports where it rests to "+ ADD POST".
        expect(['home-find-near', 'home-find-start', 'home-find-watch'].map(t => document.querySelector(`[data-testid="${t}"]`)?.textContent))
            .toEqual(['Communities near you', 'Start a community', 'Tell me when one starts here']);
    });

    it('a layout that hides it or moves it down (another phone, the web app) is overruled while it is pinned: drawn first, asked for, nothing to hide it with', async () => {
        node.answer = { ...globalMember(3), layout: { v: 1, order: ['market', 'events', 'find'], hidden: ['find'], dismissed: {}, updatedAt: new Date().toISOString() } as never };
        await render();
        expect(cards()[0]).toBe('find');
        expect(cards().slice(0, 4)).toEqual(['find', 'market', 'events', 'steps']);
        expect(homeCards().at(-1)).toContain('find');
        // Nothing moves above it: the card under it can't move up.
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        expect(byLabel('Move Near you up')!.getAttribute('aria-disabled')).toBe('true');
    });

    it('after 30 days: its "…" removes it, the layout is saved, and the next read no longer asks for it', async () => {
        node.answer = globalMember(31);
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        expect(cards()[0]).toBe('find');
        await act(async () => { byLabel('Card options for Find your community')!.click(); });
        await act(async () => { byLabel('Remove Find your community from Home')!.click(); });
        await settle();
        expect(cards()).not.toContain('find');
        const post = node.requests.find(r => r.method === 'POST')!;
        expect(JSON.parse(post.body).preferences['home.layout'].cards.map((c: { id: string }) => c.id)).not.toContain('find');
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(homeCards().at(-1)).not.toContain('find');
    });

    it('Who joined: a count by area, no names or faces, nothing to open', async () => {
        node.answer = globalMember(3);
        await render();
        const line = document.querySelector('[data-testid="home-joined-line"]')!;
        expect(line.getAttribute('aria-label')).toBe('14 people within 50 km joined this week.');
        expect(line.tagName).not.toBe('BUTTON');
        expect(document.querySelectorAll('[data-avatar]')).toHaveLength(0);
        expect(document.querySelector('[data-testid="home-card-joined"]')!.textContent).not.toMatch(/Ana|Kofi/);
    });

    it('"Near you": nearest first by distance; a star puts its category first, each part nearest first, in place', async () => {
        node.answer = globalMember(3);
        await render();
        expect(document.querySelector('[data-testid="home-card-market"] [role="heading"]')?.textContent).toBe('Near you');
        expect(marketOrder()).toEqual(['p4', 'p2', 'p1', 'p3']);
        expect(byLabel('Need: Borrow a drill. 3.0 km. Tools. Opens the listing.')).not.toBeNull();
        expect(byLabel('Offer: Seedlings. 500 m. Garden. Opens the listing.')).not.toBeNull();
        node.hang = true;
        await act(async () => { (document.querySelector('[data-testid="home-interest-food"]') as HTMLElement).click(); });
        await settle(3);
        expect(marketOrder()).toEqual(['p1', 'p4', 'p2', 'p3']);
    });

    it('First steps\' global words and the new-account limits; each line opens a screen the global node shows', async () => {
        node.answer = globalMember(3);
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const steps = document.querySelector('[data-testid="home-card-steps"]')!;
        // Every line in its order, "Choose a name" ticked from the start (S5's tick list), and the count says it.
        expect(Array.from(steps.querySelectorAll('[data-testid^="home-step-"]')).filter(e => e.getAttribute('data-testid') !== 'home-step-post-offer').map(e => e.getAttribute('aria-label')))
            .toEqual([
                'Choose a name, done',
                'Say roughly where you are, not done yet',
                'Add a picture (a preset counts), not done yet',
                'Look at an example Ledger, not done yet',
                'Post something free or for swap, not done yet',
                'Say hello to someone near you, not done yet',
                "Tell me when a community starts here, or say you'd help start one, not done yet",
            ]);
        expect(steps.querySelector('[data-testid="home-steps-count"]')?.textContent).toBe('1 of 7 done');
        expect(steps.querySelector('[data-testid="home-steps-limits"]')?.textContent).toBe('For your first 7 days: 2 posts and 3 new chats a day.');
        expect(steps.textContent).not.toMatch(/Post your first Offer|Add a photo|Invite someone/);
        await act(async () => { (steps.querySelector('[data-testid="home-step-area"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith('/your-area');
        await act(async () => { (steps.querySelector('[data-testid="home-step-photo"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/settings', params: { section: 'profile' } });
        await act(async () => { (steps.querySelector('[data-testid="home-step-sawLedger"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith('/(tabs)/ledger');
        await act(async () => { (steps.querySelector('[data-testid="home-step-post"]') as HTMLElement).click(); });
        // The first post on the global community also starts from the sheet; "Something else" is the blank composer.
        expect(document.querySelector('[data-testid="starter-offers-sheet"]')).not.toBeNull();
        await act(async () => { (document.querySelector('[data-testid="starter-offer-other"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/new-listing', params: { newPost: 'offer' } });
        await act(async () => { (steps.querySelector('[data-testid="home-step-saidHello"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/people', params: { view: 'community' } });
        await act(async () => { (steps.querySelector('[data-testid="home-step-watch"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith('/find-community');
    });

    it('a knock this phone sent: the ask goes from First steps, and Find your community says the answer', async () => {
        node.answer = globalMember(3);
        await rememberKnock(who.identity.publicKey, { url: 'https://byron.example.org', name: 'Byron Shire BeanPool' });
        await render();
        expect(document.querySelector('[data-testid="home-step-ask"]')).toBeNull();
        expect(document.querySelector('[data-testid="home-step-post"]')).not.toBeNull();
        // L1 replaced the unmeasured "Waiting for X: usually a few days." with the honest waiting card: when it was asked, and that it arrived.
        const waiting = document.querySelector('[data-testid="home-find-waiting-https://byron.example.org"]')!;
        expect(waiting.textContent).toContain('You asked to join Byron Shire BeanPool on');
        expect(waiting.textContent).toContain('Your request arrived.');
        expect(document.querySelector('[data-testid="home-card-find"]')!.textContent).not.toContain('usually a few days');
        // Only the community it asked, signed for there.
        const asks = node.requests.filter(r => new URL(r.url).pathname === '/api/join/knock/status');
        expect(asks.map(r => new URL(r.url).origin)).toEqual(['https://byron.example.org']);
    });

    // Decided 29 Oct 2026 (PR #2573): a request the community no longer holds keeps Find pinned until the member taps Got it
    // (or day 61 after the send); a Cancel that worked keeps the card, and with it the pin, for that Home visit.
    it('past day 30, a request the community no longer holds: Find stays pinned with Got it, and Got it releases the pin', async () => {
        node.answer = globalMember(40);
        node.knockStatus = 'none';
        const url = 'https://byron.example.org';
        await rememberKnock(who.identity.publicKey, { url, name: 'Byron Shire BeanPool' });
        await render();
        await settle();
        const waiting = document.querySelector(`[data-testid="home-find-waiting-${url}"]`)!;
        expect(waiting.textContent).toContain('This request is no longer open. You can ask again.');
        expect(waiting.textContent).not.toContain('No answer came');
        expect(document.querySelector(`[data-testid="home-find-cancel-${url}"]`)).toBeNull();
        // Pinned: first, and nothing to move or remove it with.
        expect(cards()[0]).toBe('find');
        expect(byLabel('Card options for Find your community')).toBeNull();

        await act(async () => { (document.querySelector(`[data-testid="home-find-gotit-${url}"]`) as HTMLElement).click(); });
        await settle();

        // Forgotten by the phone, the card gone, and Find is a card like any other again.
        expect(document.querySelector(`[data-testid="home-find-waiting-${url}"]`)).toBeNull();
        expect(JSON.parse(mem.store.get(KNOCKS_STORE_KEY) ?? '{"knocks":[]}').knocks).toEqual([]);
        expect(byLabel('Card options for Find your community')).not.toBeNull();
    });

    it('past day 30, a request still waiting keeps Find pinned and has no Got it', async () => {
        node.answer = globalMember(40);
        node.knockStatus = 'pending';
        const url = 'https://byron.example.org';
        await rememberKnock(who.identity.publicKey, { url, name: 'Byron Shire BeanPool' });
        await render();
        await settle();
        expect(document.querySelector(`[data-testid="home-find-gotit-${url}"]`)).toBeNull();
        expect(byLabel('Card options for Find your community')).toBeNull();
    });

    it('a Cancel that worked: the card stays with the cancelled line for this visit, and Find stays where it was', async () => {
        node.answer = globalMember(40);
        node.knockStatus = 'pending';
        const url = 'https://byron.example.org';
        await rememberKnock(who.identity.publicKey, { url, name: 'Byron Shire BeanPool' });
        await render();
        await settle();
        await act(async () => { (document.querySelector(`[data-testid="home-find-cancel-${url}"]`) as HTMLElement).click(); });
        const confirm = vi.mocked(Alert.alert).mock.calls.at(-1)![2]!.find(b => b.style === 'destructive')!;
        await act(async () => { await confirm.onPress!(); });
        await settle();

        const waiting = document.querySelector(`[data-testid="home-find-waiting-${url}"]`)!;
        expect(waiting).not.toBeNull();
        expect(waiting.textContent).toContain('You cancelled your request. You can ask again after 24 hours.');
        expect(document.querySelector(`[data-testid="home-find-cancel-${url}"]`)).toBeNull();
        expect(cards()[0]).toBe('find');
        expect(node.requests.filter(r => new URL(r.url).pathname === '/api/join/knock/cancel')).toHaveLength(1);
    });

    // LG-L1-W (review of #2573): the next read of that visit re-reads the phone's knocks, where the cancelled one is no longer
    // listed. The line and the pin stay until Home loses focus (Fable's pick: the Cancel's line is for THIS Home visit).
    describe('a Cancel that worked: its line stays for the whole Home visit, and goes when Home loses focus', () => {
        const url = 'https://byron.example.org';
        const waitingCard = () => document.querySelector(`[data-testid="home-find-waiting-${url}"]`);
        const CANCELLED = 'You cancelled your request. You can ask again after 24 hours.';
        /** Home read again within the visit: the app coming back to the front while Home is shown. */
        const refreshInVisit = async () => {
            // The app coming back to the front reaches every listener, as the OS delivers it: Home's own, and the Find card's
            // watcher (utils/use-knock-status-watch.ts), which registers after it.
            const listeners = vi.mocked(AppState.addEventListener).mock.calls.filter(c => c[0] === 'change').map(c => c[1] as (s: string) => void);
            expect(listeners.length).toBeGreaterThan(0);
            await act(async () => { for (const onChange of listeners) onChange('active'); });
            await settle();
        };
        const cancelIt = async () => {
            await act(async () => { (document.querySelector(`[data-testid="home-find-cancel-${url}"]`) as HTMLElement).click(); });
            const confirm = vi.mocked(Alert.alert).mock.calls.at(-1)![2]!.find(b => b.style === 'destructive')!;
            await act(async () => { await confirm.onPress!(); });
            await settle();
        };
        const leaveAndReturn = async () => {
            await act(async () => { nav.blur!(); });
            // Leaving Home drops the visit's cancelled knocks at once (index.tsx focus cleanup), before any return.
            expect(waitingCard()).toBeNull();
            await act(async () => { nav.focus!(); });
            await settle();
        };

        it('past day 30 (pinned by the wait alone): the next read keeps the card, its line and the pin; leaving Home and coming back drops them', async () => {
            node.answer = globalMember(40);
            node.knockStatus = 'pending';
            await rememberKnock(who.identity.publicKey, { url, name: 'Byron Shire BeanPool' });
            await render();
            await settle();
            await cancelIt();
            expect(waitingCard()?.textContent).toContain(CANCELLED);

            const reads = homeReads().length;
            await refreshInVisit();
            expect(homeReads().length).toBeGreaterThan(reads);
            expect(waitingCard()?.textContent).toContain(CANCELLED);
            expect(document.querySelector(`[data-testid="home-find-cancel-${url}"]`)).toBeNull();
            expect(cards()[0]).toBe('find');
            expect(byLabel('Card options for Find your community')).toBeNull();
            // The line is for the visit alone: the phone has the request cancelled, and the next visit draws no card for it.
            expect(JSON.parse(mem.store.get(KNOCKS_STORE_KEY)!).knocks[0].cancelledAt).toEqual(expect.any(String));

            await leaveAndReturn();
            expect(waitingCard()).toBeNull();
            expect(document.body.textContent).not.toContain(CANCELLED);
            // Nothing open there any more, so Find is a card like any other again: its "…" is back (the pin went with the visit).
            expect(byLabel('Card options for Find your community')).not.toBeNull();
        });

        it('in the first 30 days (pinned anyway): the line also stays through the read, and goes with the visit', async () => {
            node.answer = globalMember(3);
            node.knockStatus = 'pending';
            await rememberKnock(who.identity.publicKey, { url, name: 'Byron Shire BeanPool' });
            await render();
            await settle();
            await cancelIt();
            await refreshInVisit();
            expect(waitingCard()?.textContent).toContain(CANCELLED);
            expect(cards()[0]).toBe('find');

            await leaveAndReturn();
            expect(waitingCard()).toBeNull();
            expect(cards()[0]).toBe('find');
        });

        it('a Cancel that finishes after Home lost focus leaves no line for the next visit', async () => {
            node.answer = globalMember(40);
            node.knockStatus = 'pending';
            await rememberKnock(who.identity.publicKey, { url, name: 'Byron Shire BeanPool' });
            await render();
            await settle();
            await act(async () => { (document.querySelector(`[data-testid="home-find-cancel-${url}"]`) as HTMLElement).click(); });
            const confirm = vi.mocked(Alert.alert).mock.calls.at(-1)![2]!.find(b => b.style === 'destructive')!;
            let done!: Promise<void>;
            await act(async () => { done = Promise.resolve(confirm.onPress!()); nav.blur!(); });
            await act(async () => { await done; });
            await settle();
            // The late Cancel lands while Home is away: it leaves nothing behind for the next visit (the guard's else-branch).
            expect(waitingCard()).toBeNull();
            await act(async () => { nav.focus!(); });
            await settle();
            expect(waitingCard()).toBeNull();
            expect(document.body.textContent).not.toContain(CANCELLED);
        });
    });

    // A list that does not hold Find, as the newcomer's and the starter set are (Lounge L1, review of #2573). The stub node
    // answers every card whatever `cards=` says, so what proves the card is asked for is the reads' `cards=`.
    const withoutFind = (now: number) => ({ v: 2 as const, cards: [{ id: 'market', type: 'market' }, { id: 'events', type: 'events' }], dismissed: {}, updatedAt: iso(now - 72 * H) });
    const useList = (layout: ReturnType<typeof withoutFind>) => {
        node.answer = { ...node.answer, layout: layout as never };
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(layout));
    };

    it('a newcomer with no wait still has Find asked for and drawn first, from a list that does not hold it', async () => {
        node.answer = globalMember(3);
        useList(withoutFind(Date.now()));
        await render();
        expect(homeCards().every(c => c.includes('find'))).toBe(true);
        expect(cards()[0]).toBe('find');
        expect(byLabel('Card options for Find your community')).toBeNull();
    });

    it('past day 30 with no wait it is not asked for and not drawn, from a list that does not hold it (the first read, with no answer in hand, asks for it until an answer says)', async () => {
        node.answer = globalMember(40);
        useList(withoutFind(Date.now()));
        await render();
        expect(cards()).not.toContain('find');
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(homeCards().length).toBeGreaterThan(1);
        expect(homeCards().slice(1).some(c => c.includes('find'))).toBe(false);
        expect(cards()).not.toContain('find');
    });

    it('past day 30 with a request that waits, from a list that does not hold Find: it is asked for, and the waiting card is drawn with no "…"', async () => {
        node.answer = globalMember(40);
        useList(withoutFind(Date.now()));
        await rememberKnock(who.identity.publicKey, { url: 'https://byron.example.org', name: 'Byron Shire BeanPool' });
        await render();
        // The first read could not know the knock (it is read after the answer): the card is asked for once the phone does.
        expect(homeCards().some(c => c.includes('find'))).toBe(true);
        expect(homeCards().at(-1)).toContain('find');
        expect(cards()[0]).toBe('find');
        expect(document.querySelector('[data-testid="home-find-waiting-https://byron.example.org"]')?.textContent).toContain('You asked to join Byron Shire BeanPool on');
        expect(byLabel('Card options for Find your community')).toBeNull();
        // Every read after that asks for it too, and no extra read is made for it each time.
        const without = homeCards().filter(c => !c.includes('find')).length;
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(homeCards().filter(c => !c.includes('find')).length).toBe(without);
        expect(homeCards().at(-1)).toContain('find');
    });

    it('the place: on the global node the phone\'s last known one (only where already allowed), to two decimals; never asked for', async () => {
        node.answer = globalMember(3);
        rememberProfile('global');
        loc.status = 'granted';
        loc.last = { coords: { latitude: -28.643_21, longitude: 153.612_34 } };
        await render();
        const q = new URL(homeReads()[0].url).searchParams;
        expect([q.get('lat'), q.get('lng')]).toEqual(['-28.64', '153.61']);
        expect(boundSignatureValid(homeReads()[0], who.identity.publicKey)).toBe(true);
        expect(loc.asked).toBe(0);
        // "Tell me when one starts here" keeps a watch there, on the community Home is read from.
        await act(async () => { (document.querySelector('[data-testid="home-find-watch"]') as HTMLElement).click(); });
        await settle();
        const watch = node.requests.find(r => new URL(r.url).pathname === '/api/global/watches')!;
        expect(new URL(watch.url).origin).toBe(NODE);
        expect(document.querySelector('[data-testid="home-find-watch-note"]')?.textContent).toBe("Done. You'll be told when a community starts near here.");
        expect(document.querySelector('[data-testid="home-find-watch"]')).toBeNull();
    });

    it('location not allowed: no place sent and none asked for; the first read with no profile known sends none, the next (the answer said global) does', async () => {
        node.answer = globalMember(3);
        await render();
        expect(new URL(homeReads()[0].url).searchParams.has('lat')).toBe(false);
        loc.status = 'granted';
        loc.last = { coords: { latitude: -28.643_21, longitude: 153.612_34 } };
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(new URL(homeReads()[1].url).searchParams.get('lat')).toBe('-28.64');
        expect(loc.asked).toBe(0);
    });
});

describe('a standby from before the frame and a phone with no copy (review of #1699, finding 2)', () => {
    const at = () => iso(Date.now() - 2 * H);
    const real = (when: string) => ({ v: 2, cards: [
        { id: 'pulse', type: 'pulse' }, { id: 'search-k2x7', type: 'search', settings: { q: 'eggs', kind: 'any' } }, { id: 'market', type: 'market' },
    ], dismissed: {}, updatedAt: when });
    const posts = () => node.requests.filter(r => r.method === 'POST' && new URL(r.url).pathname === '/api/members/preferences');
    const phoneIds = () => JSON.parse(mem.store.get(homeLayoutStoreKey(who.identity.publicKey, NODE)) ?? 'null')?.cards?.map((c: { id: string }) => c.id);

    async function onTheStandby(when: string) {
        // The standby answers the member's version-2 row as an empty version-1 list with the same date, and refuses a save.
        node.answer = { ...localMember(), layout: { v: 1, order: [], hidden: [], dismissed: {}, updatedAt: when } as never };
        node.refuse = 400;
        mem.store.delete(homeLayoutStoreKey(who.identity.publicKey, NODE));
        await render();
        // Not every version-1 card: the newcomer's list.
        expect(cards()).toEqual(NEWCOMER_DRAWN);
        await act(async () => { byLabel('Card options for Coming up')!.click(); });
        await act(async () => { byLabel('Remove Coming up from Home')!.click(); });
        await settle();
        expect(cards()).not.toContain('events');
        expect(posts().map(p => p.status)).toEqual([400]);
    }

    async function primaryBack(when: string) {
        node.refuse = 0;
        node.answer = { ...localMember(), layout: real(when) as never };
        const before = node.requests.length;
        await act(async () => { nav.focus?.(); });
        await settle();
        return before;
    }

    it('R5: the newcomer\'s list is drawn, an edit stays on the phone, and once the primary is back its list wins: nothing of the edit is sent', async () => {
        const when = at();
        await onTheStandby(when);
        const before = await primaryBack(when);
        expect(posts().filter(p => node.requests.indexOf(p) >= before)).toEqual([]);
        expect(cards()).toEqual(['pulse', 'search-k2x7', 'market', 'community']);
        expect(phoneIds()).toEqual(['pulse', 'search-k2x7', 'market']);
        // And it stays so: the next landing sends nothing either.
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(posts().filter(p => node.requests.indexOf(p) >= before)).toEqual([]);
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        expect(document.querySelector('[data-testid="home-arrange-not-on-account"]')).toBeNull();
    });

    it('the mark outlives the app: closed and opened again on the standby, then the primary back with a later list, the account\'s still wins', async () => {
        const when = at();
        await onTheStandby(when);
        act(() => root?.unmount());
        host?.remove();
        resetHomeStoreForTests();
        await render();
        expect(cards()).not.toContain('events');
        const before = await primaryBack(iso(Date.now() - H));
        expect(posts().filter(p => node.requests.indexOf(p) >= before)).toEqual([]);
        expect(cards()).toEqual(['pulse', 'search-k2x7', 'market', 'community']);
    });

    // Review of #1699 (confirmation), finding 1: an edit made while the phone's list is the phone's only sent it at once, so
    // the newcomer's placeholder list overwrote the member's real one when the primary was back before the phone read.
    function asOnTheStandby(when: string) {
        node.answer = { ...localMember(), layout: { v: 1, order: [], hidden: [], dismissed: {}, updatedAt: when } as never };
        node.refuse = 400;
        mem.store.delete(homeLayoutStoreKey(who.identity.publicKey, NODE));
    }

    it('P1b: the primary is back and the first edit comes before the phone reads: the read decides, the account\'s list wins, and the newcomer\'s list is never sent', async () => {
        const when = at();
        asOnTheStandby(when);
        await render();
        expect(cards()).toEqual(NEWCOMER_DRAWN);
        node.refuse = 0;
        node.answer = { ...localMember(), layout: real(when) as never };
        const before = node.requests.length;
        await removeVia('events');
        expect(posts().filter(p => node.requests.indexOf(p) >= before)).toEqual([]);
        // The edit's own read, then one more for the cards the account's list names that the edit's didn't.
        expect(trace(before)).toEqual(['GET /api/home 200', 'GET /api/home 200']);
        expect(new URL(homeReads().at(-1)!.url).searchParams.get('cards')!.split(',')).toEqual(expect.arrayContaining(['pulse', 'search-k2x7', 'market']));
        expect(cards()).toEqual(['pulse', 'search-k2x7', 'market', 'community']);
        expect(phoneIds()).toEqual(['pulse', 'search-k2x7', 'market']);
        expect(mem.store.has(markKey())).toBe(false);
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(posts().filter(p => node.requests.indexOf(p) >= before)).toEqual([]);
        expect(cards()).toEqual(['pulse', 'search-k2x7', 'market', 'community']);
    });

    it('P1: an edit on the standby, then the primary is back and the member edits again before the phone reads: the account\'s list still wins', async () => {
        const when = at();
        await onTheStandby(when);
        node.refuse = 0;
        node.answer = { ...localMember(), layout: real(when) as never };
        const before = node.requests.length;
        await removeVia('market');
        expect(posts().filter(p => node.requests.indexOf(p) >= before)).toEqual([]);
        expect(cards()).toEqual(['pulse', 'search-k2x7', 'market', 'community']);
        expect(phoneIds()).toEqual(['pulse', 'search-k2x7', 'market']);
        expect(mem.store.has(markKey())).toBe(false);
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(posts().filter(p => node.requests.indexOf(p) >= before)).toEqual([]);
    });

    it('on the standby an edit reads first, then goes once and is refused; a second edit sends nothing; the next landing sends it once more', async () => {
        const when = at();
        asOnTheStandby(when);
        await render();
        let before = node.requests.length;
        await removeVia('events');
        // Each read asks the edited list, so it carries no tag (another list): a 200.
        expect(trace(before)).toEqual(['GET /api/home 200', 'POST /api/members/preferences 400']);
        // The newcomer's list less Coming up (the cards with nothing to say are on it, drawn when they have something).
        expect(sentIds(posts().at(-1)!)).toEqual(STARTER_LESS_EVENTS);
        expect(mem.store.get(markKey())).toBe(when);
        before = node.requests.length;
        await removeVia('market');
        expect(trace(before)).toEqual(['GET /api/home 200']);
        expect(cards()).toEqual(NEWCOMER_DRAWN.filter(id => id !== 'market' && id !== 'events'));
        before = node.requests.length;
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(trace(before)).toEqual(['GET /api/home 304', 'POST /api/members/preferences 400']);
        expect(sentIds(posts().at(-1)!)).toEqual(STARTER_LESS_BOTH);
    });

    it('an updated node that holds a real empty version-1 list gets the edit right after the read, and the mark is gone', async () => {
        const when = at();
        asOnTheStandby(when);
        node.refuse = 0;
        await render();
        const before = node.requests.length;
        await removeVia('events');
        expect(trace(before)).toEqual(['GET /api/home 200', 'POST /api/members/preferences 200']);
        expect(sentIds(posts().at(-1)!)).toEqual(STARTER_LESS_EVENTS);
        expect(mem.store.has(markKey())).toBe(false);
        expect(phoneIds()).toEqual(STARTER_LESS_EVENTS);
    });
});

describe('a read that overtakes the first save\'s answer on an empty version-1 list: the newer edit stands and is sent (review of #1701 confirmation, finding 2)', () => {
    const posts = () => node.requests.filter(r => r.method === 'POST' && new URL(r.url).pathname === '/api/members/preferences');
    const ids = (l: unknown) => ((l as { cards?: { id: string }[] } | null)?.cards ?? []).map(c => c.id);
    const phoneIds = () => ids(JSON.parse(mem.store.get(homeLayoutStoreKey(who.identity.publicKey, NODE)) ?? 'null'));
    const sentKey = () => homeLayoutPhoneOnlySentStoreKey(who.identity.publicKey, NODE);
    const stampOf = (l: unknown) => ((l as { updatedAt?: string } | null)?.updatedAt ? Date.parse((l as { updatedAt: string }).updatedAt) : -Infinity);
    // The newcomer's list less Coming up, then less the Market too (the cards with nothing to say are on it).
    const LESS_EVENTS = STARTER_LESS_EVENTS;
    const LESS_BOTH = STARTER_LESS_BOTH;

    function emptyV1(when: string) {
        node.answer = { ...localMember(), layout: { v: 1, order: [], hidden: [], dismissed: {}, updatedAt: when } as never };
        mem.store.delete(homeLayoutStoreKey(who.identity.publicKey, NODE));
    }

    /** The node keeps a layout save at once (the newer by date, as home-preferences.ts does); the first one's answer waits. */
    function slowFirstSave() {
        const real = globalThis.fetch;
        const log: string[] = [];
        let release = () => {};
        const gate = new Promise<void>(r => { release = r; });
        let held = false;
        globalThis.fetch = vi.fn(async (input: any, init: any = {}) => {
            const res = await real(input, init);
            if (new URL(String(input)).pathname !== '/api/members/preferences' || init.method !== 'POST' || res.status !== 200) return res;
            const l = JSON.parse(init.body).preferences['home.layout'];
            if (l && stampOf(l) >= stampOf(node.answer.layout)) node.answer = { ...node.answer, layout: l };
            log.push(`POST ${ids(l).join(',')}`);
            if (!held) {
                held = true;
                await gate;
                log.push('answered');
            }
            return res;
        }) as any;
        return { log, release: () => release() };
    }

    /**
     * As home-preferences.ts: the node keeps the newer by date, a date ahead of its clock held to its now (`behindMs`: its
     * clock is that far behind the phone's), and answers what it keeps; the first save's answer waits (`holdFirst`).
     */
    function slowClampedSave(behindMs: number, holdFirst = true) {
        const real = globalThis.fetch;
        const log: string[] = [];
        const kept: number[] = [];
        let release = () => {};
        const gate = new Promise<void>(r => { release = r; });
        let held = !holdFirst;
        globalThis.fetch = vi.fn(async (input: any, init: any = {}) => {
            const res = await real(input, init);
            if (new URL(String(input)).pathname !== '/api/members/preferences' || init.method !== 'POST' || res.status !== 200) return res;
            const sent = JSON.parse(init.body).preferences['home.layout'];
            // The node's clock is behind by behindMs; a runner that stalls longer than that between the stamp and the POST would
            // otherwise leave the save un-clamped, and the case would not test the clamp at all.
            const nodeNow = behindMs ? Math.min(Date.now() - behindMs, stampOf(sent) - 1) : Date.now();
            const l = sent && stampOf(sent) > nodeNow ? { ...sent, updatedAt: new Date(nodeNow).toISOString() } : sent;
            if (l) kept.push(stampOf(l));
            if (l && stampOf(l) >= stampOf(node.answer.layout)) node.answer = { ...node.answer, layout: l };
            log.push(`POST ${ids(sent).join(',')}`);
            if (!held) {
                held = true;
                await gate;
                log.push('answered');
            }
            return new Response(JSON.stringify({ success: true, 'home.layout': node.answer.layout }), { status: 200 });
        }) as any;
        return { log, kept, release: () => release() };
    }

    for (const [behind, gap] of [[200, 0], [5_000, 0], [200, 400]]) {
        it(`NX1: X1 with the node's clock ${behind} ms behind the phone's${gap ? `, the second edit ${gap} ms after the first` : ''}, so the node dates the first save earlier than sent: both edits stand, on the account too (review of #1715, finding 1)`, async () => {
            emptyV1(iso(Date.now() - 2 * H));
            const save = slowClampedSave(behind);
            await render();
            let before = node.requests.length;
            await removeVia('events');
            expect(trace(before)).toEqual(['GET /api/home 200', 'POST /api/members/preferences 200']);
            // The second edit's read carries the first save back with the node's date, not the one the phone sent.
            if (gap) await act(async () => { await new Promise(r => setTimeout(r, gap)); });
            before = node.requests.length;
            await removeVia('market');
            expect(save.log).not.toContain('answered');
            // (The node's copy of the FIRST save; by now it may hold the second, dated later under a slow runner.)
            expect(save.kept[0]).toBeLessThan(Date.parse(JSON.parse(posts()[0].body).preferences['home.layout'].updatedAt));
            expect(trace(before)).toEqual(['GET /api/home 200', 'POST /api/members/preferences 200']);
            expect(sentIds(posts().at(-1)!)).toEqual(LESS_BOTH);
            save.release();
            await settle();
            expect(cards()).not.toContain('market');
            expect(cards()).not.toContain('events');
            expect(ids(node.answer.layout)).toEqual(LESS_BOTH);
            expect(phoneIds()).toEqual(LESS_BOTH);
            expect(mem.store.has(markKey())).toBe(false);
            expect(mem.store.has(sentKey())).toBe(false);
            // And it stays so at the next landing, which sends nothing: the phone's copy took the node's date from the save's
            // answer (review of #1715, note 1).
            before = node.requests.length;
            await act(async () => { nav.focus?.(); });
            await settle();
            expect(cards()).not.toContain('market');
            expect(ids(node.answer.layout)).toEqual(LESS_BOTH);
            expect(posts().filter(p => node.requests.indexOf(p) >= before)).toEqual([]);
        });
    }

    it('NS2: the member\'s own list, the node\'s clock 5 s behind the phone\'s: one Remove is sent once, and a return sends nothing (review of #1715, note 1)', async () => {
        node.answer = { ...localMember(), layout: { v: 2, cards: [{ id: 'events', type: 'events' }, { id: 'market', type: 'market' }, { id: 'pulse', type: 'pulse' }], dismissed: {}, updatedAt: iso(Date.now() - 2 * H) } as never };
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(node.answer.layout));
        slowClampedSave(5_000, false);
        await render();
        await removeVia('events');
        expect(posts()).toHaveLength(1);
        expect(ids(node.answer.layout)).toEqual(['market', 'pulse']);
        const before = node.requests.length;
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(trace(before)).toContain('GET /api/home 200');
        expect(posts()).toHaveLength(1);
        expect(cards()).not.toContain('events');
        expect(phoneIds()).toEqual(['market', 'pulse']);
        expect(JSON.parse(mem.store.get(homeLayoutStoreKey(who.identity.publicKey, NODE))!).updatedAt).toBe((node.answer.layout as { updatedAt: string }).updatedAt);
    });

    it('NX1, the edits kept with the mark: the node\'s clock 5 s behind, the app closed before the first save answers and the second edit\'s read failed; opened again, the node\'s copy of the first save is still the phone\'s own, so the newer edit wins and is sent', async () => {
        emptyV1(iso(Date.now() - 2 * H));
        slowClampedSave(5_000);
        await render();
        await removeVia('events');
        expect(posts()).toHaveLength(1);
        node.down = true;
        await removeVia('market');
        expect(cards()).not.toContain('market');
        act(() => root?.unmount());
        host?.remove();
        resetHomeStoreForTests();
        node.down = false;
        const before = node.requests.length;
        await render();
        expect(trace(before)).toEqual(['GET /api/home 200', 'POST /api/members/preferences 200']);
        expect(sentIds(posts().at(-1)!)).toEqual(LESS_BOTH);
        expect(cards()).not.toContain('market');
        expect(ids(node.answer.layout)).toEqual(LESS_BOTH);
        expect(mem.store.has(markKey())).toBe(false);
    });

    it('a date an older build kept with the mark (no print) still loads and still matches the phone\'s own save by its date', async () => {
        emptyV1(iso(Date.now() - 2 * H));
        slowFirstSave();
        await render();
        await removeVia('events');
        const first = JSON.parse(posts()[0].body).preferences['home.layout'].updatedAt;
        node.down = true;
        await removeVia('market');
        act(() => root?.unmount());
        host?.remove();
        resetHomeStoreForTests();
        // As the build before the print kept it: the dates alone.
        mem.store.set(sentKey(), JSON.stringify([first]));
        node.down = false;
        const before = node.requests.length;
        await render();
        expect(trace(before)).toEqual(['GET /api/home 200', 'POST /api/members/preferences 200']);
        expect(sentIds(posts().at(-1)!)).toEqual(LESS_BOTH);
        expect(ids(node.answer.layout)).toEqual(LESS_BOTH);
    });

    it('X1: Remove Coming up, then Remove the Market before the first save answers, and the second edit\'s read answers first: both stand, on the account too', async () => {
        emptyV1(iso(Date.now() - 2 * H));
        const save = slowFirstSave();
        await render();
        expect(cards()).toEqual(NEWCOMER_DRAWN);
        let before = node.requests.length;
        await removeVia('events');
        expect(trace(before)).toEqual(['GET /api/home 200', 'POST /api/members/preferences 200']);
        // The node has the first save; its answer is still out. The second edit's read answers before it.
        before = node.requests.length;
        await removeVia('market');
        expect(save.log).not.toContain('answered');
        expect(cards()).not.toContain('market');
        expect(cards()).not.toContain('events');
        expect(trace(before)).toEqual(['GET /api/home 200', 'POST /api/members/preferences 200']);
        expect(sentIds(posts().at(-1)!)).toEqual(LESS_BOTH);
        save.release();
        await settle();
        expect(save.log).toEqual([`POST ${LESS_EVENTS.join(',')}`, `POST ${LESS_BOTH.join(',')}`, 'answered']);
        expect(cards()).not.toContain('market');
        expect(ids(node.answer.layout)).toEqual(LESS_BOTH);
        expect(phoneIds()).toEqual(LESS_BOTH);
        expect(mem.store.has(markKey())).toBe(false);
        expect(mem.store.has(sentKey())).toBe(false);
        // And it stays so: the next landing sends nothing.
        before = node.requests.length;
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(posts().filter(p => node.requests.indexOf(p) >= before)).toEqual([]);
        expect(cards()).not.toContain('market');
    });

    it('X1, the dates kept with the mark: the app closed before the first save answers and the second edit\'s read failed; opened again, the account\'s list is the phone\'s own save, so the newer edit wins and is sent', async () => {
        emptyV1(iso(Date.now() - 2 * H));
        slowFirstSave();
        await render();
        await removeVia('events');
        expect(posts()).toHaveLength(1);
        expect(JSON.parse(mem.store.get(sentKey())!)).toEqual([{ at: JSON.parse(posts()[0].body).preferences['home.layout'].updatedAt, print: expect.stringMatching(/^[0-9a-f]{16}$/) }]);
        node.down = true;
        await removeVia('market');
        expect(cards()).not.toContain('market');
        // The app is closed: the first save's answer reaches no screen.
        act(() => root?.unmount());
        host?.remove();
        resetHomeStoreForTests();
        node.down = false;
        const before = node.requests.length;
        await render();
        expect(trace(before)).toEqual(['GET /api/home 200', 'POST /api/members/preferences 200']);
        expect(sentIds(posts().at(-1)!)).toEqual(LESS_BOTH);
        expect(cards()).not.toContain('market');
        expect(cards()).not.toContain('events');
        expect(ids(node.answer.layout)).toEqual(LESS_BOTH);
        expect(mem.store.has(markKey())).toBe(false);
        expect(mem.store.has(sentKey())).toBe(false);
    });

    it('a standby\'s refusal keeps the mark and the date sent under it; the primary back with the member\'s real list still wins, nothing more is sent, and both go', async () => {
        const when = iso(Date.now() - 2 * H);
        emptyV1(when);
        node.refuse = 400;
        await render();
        await removeVia('events');
        expect(posts().map(p => p.status)).toEqual([400]);
        expect(mem.store.get(markKey())).toBe(when);
        expect(JSON.parse(mem.store.get(sentKey())!)).toEqual([{ at: JSON.parse(posts()[0].body).preferences['home.layout'].updatedAt, print: expect.stringMatching(/^[0-9a-f]{16}$/) }]);
        await removeVia('market');
        expect(posts()).toHaveLength(1);
        node.refuse = 0;
        node.answer = { ...localMember(), layout: { v: 2, cards: [
            { id: 'pulse', type: 'pulse' }, { id: 'search-k2x7', type: 'search', settings: { q: 'eggs', kind: 'any' } }, { id: 'market', type: 'market' },
        ], dismissed: {}, updatedAt: when } as never };
        const before = node.requests.length;
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(posts().filter(p => node.requests.indexOf(p) >= before)).toEqual([]);
        expect(cards()).toEqual(['pulse', 'search-k2x7', 'market', 'community']);
        expect(mem.store.has(markKey())).toBe(false);
        expect(mem.store.has(sentKey())).toBe(false);
    });

    it('Sign Out takes the mark and the dates sent under it with the account', async () => {
        emptyV1(iso(Date.now() - 2 * H));
        node.refuse = 400;
        await render();
        await removeVia('events');
        expect(mem.store.has(markKey())).toBe(true);
        expect(mem.store.has(sentKey())).toBe(true);
        announceAccountOnPhone(null);
        await act(async () => { await wipeIdentityScopedStorage(AsyncStorage as never); });
        expect(mem.store.has(markKey())).toBe(false);
        expect(mem.store.has(sentKey())).toBe(false);
    });
});

describe('two saved searches: each is named by its words, never in its caption (review of #1699, finding 4; slice F4)', () => {
    it('their "…", the menu, Arrange and the removed line each say the words, bounded; the caption stays the type\'s', async () => {
        const long = 'second hand children\'s bicycles near the school';
        const mine = { v: 2, cards: [
            { id: 'search-k2x7', type: 'search', settings: { q: 'eggs', kind: 'any' } },
            { id: 'search-m4p9', type: 'search', settings: { q: long, kind: 'any' } },
            { id: 'pulse', type: 'pulse' },
        ], dismissed: {}, updatedAt: iso(Date.now() - 72 * H) };
        node.answer = { ...localMember(), layout: mine as never };
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(mine));
        await render();
        expect(cards().slice(0, 2)).toEqual(['search-k2x7', 'search-m4p9']);
        const bounded = '"second hand children\'s b…"';
        for (const id of ['search-k2x7', 'search-m4p9']) {
            const card = document.querySelector(`[data-testid="home-card-${id}"]`)!;
            // The caption is the type's name; the words are the body's (and the labels').
            expect(card.querySelector('[role="heading"]')!.textContent).toBe('A saved search');
            expect(card.querySelector('[role="heading"]')!.getAttribute('aria-label')).toBe('A saved search');
            // The node answered no body for it (an older node, or before the save): it says it shows when the community answers.
            expect(card.querySelector('[data-testid="home-search-offline"]')!.textContent).toBe('Shows when your community answers');
            expect(card.textContent).not.toContain('coming app update');
        }
        expect(document.querySelector('[data-testid="home-card-search-k2x7"] [data-testid="home-search-words"]')!.textContent).toBe('eggs');
        expect(byLabel('Card options for "eggs"')).not.toBeNull();
        expect(byLabel(`Card options for ${bounded}`)).not.toBeNull();
        expect(byLabel('Card options for A saved search')).toBeNull();
        await act(async () => { byLabel('Card options for "eggs"')!.click(); });
        expect(byLabel('Settings for "eggs"')).not.toBeNull();
        // The menu's title is the card's name, drawn; only its labels carry the words.
        expect(document.querySelector('[role="heading"][aria-label=\'Card options for "eggs"\']')!.textContent).toBe('A saved search');
        await act(async () => { byLabel('Remove "eggs" from Home')!.click(); });
        await settle();
        expect(vi.mocked(AccessibilityInfo.announceForAccessibility)).toHaveBeenCalledWith('"eggs" removed. Add a card brings it back.');
        expect(cards()).not.toContain('search-k2x7');
        // Arrange: the card is the one Home draws (the type's caption, the words in its quiet body), and its arrows say the words, bounded.
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        const row = document.querySelector('[data-testid="home-card-search-m4p9"]')!;
        expect(row.querySelector('[data-testid^="card-band-"]')!.textContent).toContain('A saved search');
        expect(row.querySelector('[data-testid="home-search-words"]')!.textContent).toContain('second hand children\'s bicycles');
        expect(row.querySelector('[data-testid="home-quiet-search-m4p9"]')!.contains(row.querySelector('[data-testid="home-search-words"]'))).toBe(true);
        expect(byLabel(`Move ${bounded} down`)).not.toBeNull();
    });

    it('two searches with the same words and another kind: Arrange\'s arrows say the kind (review of #1716)', async () => {
        const mine = { v: 2, cards: [
            { id: 'search-k2x7', type: 'search', settings: { q: 'eggs', kind: 'offer' } },
            { id: 'search-m4p9', type: 'search', settings: { q: 'eggs', kind: 'need' } },
            { id: 'search-r8t2', type: 'search', settings: { q: 'eggs', kind: 'any' } },
        ], dismissed: {}, updatedAt: iso(Date.now() - 72 * H) };
        node.answer = { ...localMember(), layout: mine as never };
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(mine));
        await render();
        expect(byLabel('Card options for "eggs" (Offers)')).not.toBeNull();
        expect(byLabel('Card options for "eggs" (Needs)')).not.toBeNull();
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        // Three cards, as Home draws them, with the words in their quiet bodies; only the arrows' labels carry the kind.
        for (const id of ['search-k2x7', 'search-m4p9', 'search-r8t2']) {
            expect(document.querySelector(`[data-testid="home-card-${id}"] [data-testid="home-search-words"]`)!.textContent, id).toBe('eggs');
            expect(document.querySelector(`[data-testid="card-band-${id}"]`)!.textContent, id).toContain('A saved search');
        }
        expect(byLabel('Move "eggs" (Offers) down')).not.toBeNull();
        expect(byLabel('Move "eggs" (Needs) up')).not.toBeNull();
        expect(byLabel('Move "eggs" up')).not.toBeNull();
    });

    it('a new saved search is announced by its words', async () => {
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
        await act(async () => { byLabel('Add A saved search to Home')!.click(); });
        await settle(2);
        const input = document.querySelector('[data-testid="card-settings-words"]') as HTMLInputElement;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'duck eggs');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => { (document.querySelector('[data-testid="card-settings-done"]') as HTMLElement).click(); });
        await settle();
        expect(vi.mocked(AccessibilityInfo.announceForAccessibility)).toHaveBeenCalledWith('"duck eggs" added to Home');
    });
});

describe('the global node is never asked for a card it doesn\'t show (review of #1699, finding 5)', () => {
    it('a member for 60 days with a version-1 list: no read asks Beans, deals, enterprise or Decide', async () => {
        const base = globalMember(60);
        node.answer = { ...base, layout: { v: 1, order: ['pulse'], hidden: [], dismissed: {}, updatedAt: iso(Date.now() - 72 * H) } as never };
        mem.store.delete(homeLayoutStoreKey(who.identity.publicKey, NODE));
        // The phone's copy of the node's profile (utils/node-profile.ts, kept current by the tab strip): the first read, with
        // no answer in hand, asks the default list (DESIGN-home-default-fable.md §2.2) less what global never shows (§2.9).
        rememberProfile('global');
        await render();
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(homeReads().length).toBeGreaterThan(1);
        expect(homeCards()[0]).toEqual(expect.arrayContaining(['market', 'steps']));
        for (const asked of homeCards()) {
            for (const off of ['beans', 'deals', 'enterprise', 'decide']) expect(asked).not.toContain(off);
        }
        // The member's list is asked for what the node shows: The Pulse, Who joined.
        expect(homeCards().at(-1)).toEqual(expect.arrayContaining(['pulse', 'joined', 'groups']));
        expect(cards()).not.toContain('decide');
    });
});

describe('a local community\'s Home is H2\'s, whatever the answer or the phone holds (H4 changes nothing there)', () => {
    it('no Find your community, names and faces in Who joined, what\'s new first, no limits sentence, and no place sent', async () => {
        const a = localMember();
        node.answer = {
            ...a,
            me: { ...a.me!, probation: globalMember().me!.probation },
            cards: {
                ...a.cards,
                // What a local node never sends: the phone draws none of it.
                find: findBody(),
                market: { ...a.cards.market!, items: a.cards.market!.items.map((p, i) => ({ ...p, distanceKm: [9, 1, 4][i] })) },
            },
        };
        rememberProfile('local');
        loc.status = 'granted';
        loc.last = { coords: { latitude: -28.643_21, longitude: 153.612_34 } };
        await render();
        expect(cards()).toEqual(['steps', 'tips', 'interests', 'events', 'market', 'joined', 'pulse', 'beans', 'community']);
        expect(document.querySelector('[data-testid="home-card-find"]')).toBeNull();
        expect(document.querySelector('[data-testid="home-joined-line"]')?.getAttribute('aria-label')).toBe('Ana, Kofi and 3 more joined this week. Opens People.');
        expect(Array.from(document.querySelectorAll('[data-avatar]')).map(e => e.getAttribute('data-avatar'))).toEqual(['Ana', 'Kofi']);
        expect(marketOrder()).toEqual(['p1', 'p2', 'p3']);
        expect(document.querySelector('[data-testid="home-steps-limits"]')).toBeNull();
        expect(byLabel('Post your first Offer, not done yet')).not.toBeNull();
        expect(new URL(homeReads()[0].url).searchParams.has('lat')).toBe(false);
        expect(node.requests.map(r => `${r.method} ${new URL(r.url).pathname}`)).toEqual(['GET /api/home']);
        // Arrange offers no Find your community.
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        expect(editRows()).not.toContain('find');
    });
});

// ── Tips (scratch/home/TIPS-DESIGN-fable.md §1, §6 item 3) ──────────────────────────────────────────────────────────

describe('the Tips card: one tip at a time, and it ends', () => {
    const tipText = () => document.querySelector('[data-testid="home-tip-text"]')?.textContent ?? null;
    const tipsRecord = () => JSON.parse(mem.store.get(homeTipsStoreKey(who.identity.publicKey)) ?? 'null');
    const text = (id: string) => HOME_TIPS.find(t => t.id === id)!.text;
    const LOCAL_IDS = ['what-this-is', 'offer', 'beans', 'price', 'words', 'map', 'messages', 'deal', 'credit', 'levels', 'invites', 'groups', 'votes', 'private', 'guide'];
    const again = async () => {
        act(() => root?.unmount());
        host?.remove();
        await render();
    };

    it('a new member lands on the first tip, 1 of 15; Next draws the next one in place, announces it, and keeps focus on the same button', async () => {
        await render();
        expect(cards().slice(0, 3)).toEqual(['steps', 'tips', 'interests']);
        expect(document.querySelector('[data-testid="home-card-tips"]')?.textContent).toContain('Tips · 1 of 15');
        expect(tipText()).toBe(text('what-this-is'));
        const next = document.querySelector('[data-testid="home-tip-next"]') as HTMLElement;
        expect(next.getAttribute('aria-label')).toBe('Next tip');
        const page = getBundledGuide().guides.find(g => g.slug === 'how-it-works')!.title;
        expect(document.querySelector('[data-testid="home-tip-read-more"]')?.getAttribute('aria-label')).toBe(`Read more in the guide: ${page}`);
        await act(async () => { next.click(); });
        await settle();
        expect(tipText()).toBe(text('offer'));
        expect(document.querySelector('[data-testid="home-card-tips"]')?.textContent).toContain('Tips · 2 of 15');
        expect(document.querySelector('[data-testid="home-tip-next"]')).toBe(next);
        expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(text('offer'));
        expect(tipsRecord()).toMatchObject({ seen: ['what-this-is'], current: 'offer', currentShownOn: localDay(), dismissedAt: null });
        // Never asked of the node: the address, and so its tag, is what it was.
        for (const r of homeReads()) expect(new URL(r.url).searchParams.get('cards') ?? '').not.toMatch(/\btips\b/);
    });

    it('Read more opens the tip\'s guide page', async () => {
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-tip-read-more"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/guide/[slug]', params: { slug: 'how-it-works' } });
    });

    it('a landing on a later day advances once; the same day does not', async () => {
        mem.store.set(homeTipsStoreKey(who.identity.publicKey), JSON.stringify({ v: 1, seen: [], current: 'what-this-is', currentShownOn: '2020-01-01', dismissedAt: null }));
        await render();
        expect(tipText()).toBe(text('offer'));
        expect(tipsRecord()).toMatchObject({ seen: ['what-this-is'], current: 'offer', currentShownOn: localDay() });
        await again();
        expect(tipText()).toBe(text('offer'));
        expect(tipsRecord().seen).toEqual(['what-this-is']);
    });

    it('Done on the last tip: the card goes, and Arrange says "All tips seen"; Remove and Add a card again starts over', async () => {
        mem.store.set(homeTipsStoreKey(who.identity.publicKey), JSON.stringify({ v: 1, seen: LOCAL_IDS.filter(id => id !== 'guide'), current: 'guide', currentShownOn: localDay(), dismissedAt: null }));
        await render();
        const done = document.querySelector('[data-testid="home-tip-next"]') as HTMLElement;
        expect(done.textContent).toBe('Done');
        expect(done.getAttribute('aria-label')).toBe('Done with tips. The card goes.');
        expect(document.querySelector('[data-testid="home-card-tips"]')?.textContent).toContain('Tips · 15 of 15');
        await act(async () => { done.click(); });
        await settle();
        expect(cards()).not.toContain('tips');
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        // Nothing to show, so in the strip with what it would say; not a card among the others.
        expect(document.querySelector('[data-testid="home-arrange-tips-note"]')?.textContent).toContain('All tips seen');
        expect(document.querySelector('[data-testid="home-arrange-tips-row"]')).not.toBeNull();
        await act(async () => { byLabel('Remove Tips from Home')!.click(); });
        await settle();
        await act(async () => { (document.querySelector('[data-testid="home-arrange-add"]') as HTMLElement).click(); });
        await settle(2);
        await act(async () => { byLabel('Add Tips to Home')!.click(); });
        await settle();
        await act(async () => { (document.querySelector('[data-testid="home-arrange-done"]') as HTMLElement).click(); });
        expect(cards()).toContain('tips');
        expect(tipText()).toBe(text('what-this-is'));
    });

    it('Don\'t show tips again: the card goes, the record and the layout say so, the next landing has none; Add a card brings it back from tip 1', async () => {
        await render();
        const dont = document.querySelector('[data-testid="home-tips-dont-show"]') as HTMLElement;
        expect(dont.textContent).toBe("Don't show tips again");
        expect(dont.getAttribute('aria-label')).toBe("Don't show tips again. Add a card brings them back.");
        await act(async () => { dont.click(); });
        await settle();
        expect(cards()).not.toContain('tips');
        expect(tipsRecord().dismissedAt).toEqual(expect.any(String));
        const ids = (l: { cards: { id: string }[] }) => l.cards.map(c => c.id);
        expect(ids(JSON.parse(mem.store.get(homeLayoutStoreKey(who.identity.publicKey, NODE))!))).not.toContain('tips');
        const post = node.requests.find(r => r.method === 'POST')!;
        expect(ids(JSON.parse(post.body).preferences['home.layout'])).not.toContain('tips');
        expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Tips removed. Add a card brings it back.');
        await again();
        expect(cards()).not.toContain('tips');
        await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
        await act(async () => { byLabel('Add Tips to Home')!.click(); });
        await settle();
        expect(cards()).toContain('tips');
        expect(tipText()).toBe(text('what-this-is'));
        expect(tipsRecord()).toMatchObject({ seen: [], dismissedAt: null });
    });

    // PR #1694 review finding 1: the day advance belongs to the return to Home, whatever the read brings, and nothing
    // moves while Home is in front.
    /** The phone's date moves on a day: the tip on the card was first shown "yesterday". */
    const yesterday = () => {
        const r = tipsRecord();
        mem.store.set(homeTipsStoreKey(who.identity.publicKey), JSON.stringify({ ...r, currentShownOn: '2020-01-01' }));
    };
    /** Something on the node changes while Home stays in front (a 200 with a new answer). */
    const nodeChanges = () => {
        node.answer = { ...node.answer, cards: { ...node.answer.cards, community: { name: 'Mullumbimby', members: 82, tradesThisMonth: 23 } } };
    };
    /** A doorbell that matters to Home, and the read it brings after the settle (3 s). */
    const bell = async () => {
        const ws = vi.mocked(DeviceEventEmitter.addListener).mock.calls.filter(c => c[0] === 'ws_activity').at(-1)![1] as (d: unknown) => void;
        await act(async () => { ws({ type: 'new_post' }); });
        await act(async () => { await new Promise(r => setTimeout(r, 3_300)); });
        await settle();
    };
    /** The two-minute safety read while Home is in front (the interval's own callback, not two minutes of waiting). */
    const polls = () => {
        const spy = vi.spyOn(globalThis, 'setInterval');
        return {
            run: async () => {
                const tick = spy.mock.calls.filter(c => c[1] === HOME_SAFETY_POLL_MS).at(-1)![0] as () => void;
                await act(async () => { tick(); });
                await settle();
            },
            restore: () => spy.mockRestore(),
        };
    };

    it('a return to Home on a later day that the node answers 304 advances the tip once; a doorbell and the poll after it leave it', async () => {
        const poll = polls();
        try {
            await render();
            expect(tipText()).toBe(text('what-this-is'));
            yesterday();
            await act(async () => { nav.focus?.(); });
            await settle();
            expect(homeReads().map(r => r.status)).toEqual([200, 304]);
            expect(tipText()).toBe(text('offer'));
            expect(tipsRecord()).toMatchObject({ seen: ['what-this-is'], current: 'offer', currentShownOn: localDay() });
            // Home stays in front: a doorbell brings a changed answer, then the poll. The tip stays where it is.
            yesterday();
            nodeChanges();
            await bell();
            expect(homeReads().map(r => r.status)).toEqual([200, 304, 200]);
            expect(tipText()).toBe(text('offer'));
            node.answer = { ...node.answer, cards: { ...node.answer.cards, community: { name: 'Mullumbimby', members: 83, tradesThisMonth: 23 } } };
            await poll.run();
            expect(homeReads().map(r => r.status)).toEqual([200, 304, 200, 200]);
            expect(tipText()).toBe(text('offer'));
            expect(tipsRecord().seen).toEqual(['what-this-is']);
        } finally { poll.restore(); }
    }, 20_000);

    it('the app coming back on a later day with the community out of reach advances the tip once; a doorbell and the poll once it answers leave it', async () => {
        const poll = polls();
        try {
            await render();
            yesterday();
            node.down = true;
            // The app comes back while Home is in front (AppState 'active'): a return to Home.
            const resume = vi.mocked(AppState.addEventListener).mock.calls.filter(c => c[0] === 'change').at(-1)![1] as (s: string) => void;
            await act(async () => { resume('active'); });
            await settle();
            expect(homeReads().map(r => r.status)).toEqual([200, 0]);
            expect(document.querySelector('[data-testid="home-offline-note"]')).not.toBeNull();
            expect(tipText()).toBe(text('offer'));
            // The community answers again while Home stays in front: nothing moves the tip.
            yesterday();
            node.down = false;
            nodeChanges();
            await bell();
            expect(homeReads().map(r => r.status)).toEqual([200, 0, 200]);
            expect(tipText()).toBe(text('offer'));
            node.answer = { ...node.answer, cards: { ...node.answer.cards, community: { name: 'Mullumbimby', members: 83, tradesThisMonth: 23 } } };
            await poll.run();
            expect(homeReads().map(r => r.status)).toEqual([200, 0, 200, 200]);
            expect(tipText()).toBe(text('offer'));
            expect(tipsRecord().seen).toEqual(['what-this-is']);
        } finally { poll.restore(); }
    }, 20_000);

    // Finding 6: the tip a restart draws is the record's, from that day, so it moves on the next day's landing.
    it('Tips added again records tip 1 as shown today, so the next day\'s landing moves on from it', async () => {
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-tips-dont-show"]') as HTMLElement).click(); });
        await settle();
        await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
        await act(async () => { byLabel('Add Tips to Home')!.click(); });
        await settle();
        expect(tipText()).toBe(text('what-this-is'));
        expect(tipsRecord()).toMatchObject({ seen: [], current: 'what-this-is', currentShownOn: localDay(), dismissedAt: null });
        yesterday();
        await again();
        expect(tipText()).toBe(text('offer'));
    });

    // Finding 2: a node older than `tips` keeps the layout without it, so the switch-off must hold through the record.
    it('Remove on Tips from its "…" is "Don\'t show tips again": it holds on the next landing', async () => {
        await render();
        expect(cards()).toContain('tips');
        await act(async () => { (document.querySelector('[data-testid="home-card-tips-menu"]') as HTMLElement).click(); });
        await act(async () => { byLabel('Remove Tips from Home')!.click(); });
        await settle();
        expect(cards()).not.toContain('tips');
        expect(tipsRecord().dismissedAt).toEqual(expect.any(String));
        expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Tips removed. Add a card brings it back.');
        // The node keeps the list as sent.
        const sent = JSON.parse(node.requests.filter(r => r.method === 'POST').at(-1)!.body).preferences['home.layout'];
        expect(sent.cards.map((c: { id: string }) => c.id)).not.toContain('tips');
        node.answer = { ...node.answer, layout: sent };
        await again();
        expect(cards()).not.toContain('tips');
    });

    // Finding 3: Reset to defaults shows Tips again, so it starts the tips over (as switching it on does).
    it('Reset to defaults after "Don\'t show tips again" draws the card again, from tip 1', async () => {
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-tip-next"]') as HTMLElement).click(); });
        await act(async () => { (document.querySelector('[data-testid="home-tips-dont-show"]') as HTMLElement).click(); });
        await settle();
        expect(cards()).not.toContain('tips');
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        await act(async () => { (document.querySelector('[data-testid="home-arrange-reset"]') as HTMLElement).click(); });
        await settle();
        // The tips start over, so the card has something to show: it is a card among the others, not a row in the strip.
        expect(document.querySelector('[data-testid="home-card-tips"]')).not.toBeNull();
        expect(document.querySelector('[data-testid="home-arrange-tips-row"]')).toBeNull();
        await act(async () => { (document.querySelector('[data-testid="home-arrange-done"]') as HTMLElement).click(); });
        expect(cards()).toContain('tips');
        expect(tipText()).toBe(text('what-this-is'));
        expect(tipsRecord()).toMatchObject({ seen: [], current: 'what-this-is', currentShownOn: localDay(), dismissedAt: null });
    });

    it('the record holds on a node that drops the unknown id: a dismissed record keeps the card away though the layout shows it', async () => {
        mem.store.set(homeTipsStoreKey(who.identity.publicKey), JSON.stringify({ v: 1, seen: [], current: null, currentShownOn: null, dismissedAt: '2026-10-08T00:00:00.000Z' }));
        await render();
        expect(cards()).not.toContain('tips');
    });

    it('a visitor on the global node gets no tips; a suspended member still does', async () => {
        node.answer = visitorAnswer();
        await render();
        expect(cards()).not.toContain('tips');
        node.answer = { ...localMember(), me: { ...localMember().me!, standing: 'suspended' } };
        await again();
        expect(cards()).toContain('tips');
    });
});

describe('a saved search shows its listings (CARD-FRAME §4, §5.2 item 20; slice F4)', () => {
    const row = (id: string, title: string, type: 'offer' | 'need', km: number) => ({ id, type, title, category: 'food', price_c: 500, photoUrl: null, distanceKm: km });
    const withSearch = (body: unknown, q = 'eggs') => {
        const mine = { v: 2, cards: [{ id: 'pulse', type: 'pulse' }, { id: 'search-k2x7', type: 'search', settings: { q, kind: 'any', km: 5 } }, { id: 'market', type: 'market' }],
            dismissed: {}, updatedAt: iso(Date.now() - 72 * H) };
        const base = localMember();
        node.answer = { ...base, layout: mine as never, cards: { ...base.cards, ...(body ? { 'search-k2x7': body } : {}) } as never };
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(mine));
    };

    it('the words and distance first, four Market rows each opening its listing, and See more opening the Market with q=eggs', async () => {
        withSearch({ q: 'eggs', kind: 'any', category: null, km: 5, more: true, items: [
            row('p1', 'Chicken coop wanted', 'need', 0.2), row('p2', 'Fresh eggs', 'offer', 0.5), row('p3', 'Duck eggs', 'offer', 1.4), row('p4', 'Quail eggs', 'offer', 3),
        ] });
        await render();
        const card = document.querySelector('[data-testid="home-card-search-k2x7"]')!;
        // The caption is the type's, never the member's words; the first body line carries them.
        expect(card.querySelector('[role="heading"]')!.textContent).toBe('A saved search');
        expect(card.querySelector('[data-testid="home-search-words"]')!.textContent).toBe('eggs · within 5 km');
        const rows = Array.from(card.querySelectorAll('[data-testid^="home-search-row-"]'));
        expect(rows.map(r => r.getAttribute('data-testid'))).toEqual(['home-search-row-p1', 'home-search-row-p2', 'home-search-row-p3', 'home-search-row-p4']);
        expect(rows[0].textContent).toContain('Chicken coop wanted');
        expect(rows[0].textContent).toContain('NEED');
        expect(rows[1].textContent).toContain('5 Beans');
        expect(card.querySelector('[data-testid="home-search-offline"]')).toBeNull();
        expect(card.querySelector('[data-testid="home-search-empty"]')).toBeNull();
        await act(async () => { (rows[2] as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/post/[id]', params: { id: 'p3' } });
        const more = card.querySelector('[data-testid="home-search-more"]') as HTMLElement;
        expect(more.textContent).toBe('See more ›');
        expect(more.getAttribute('aria-label')).toBe('See more listings for eggs in the Market');
        await act(async () => { more.click(); });
        expect(nav.router.navigate).toHaveBeenCalledWith({ pathname: '/(tabs)/market', params: { q: 'eggs' } });
    });

    it('nothing found says so in its own words, and no See more without more', async () => {
        withSearch({ q: 'eggs', kind: 'any', category: null, km: 5, more: false, items: [] });
        await render();
        const card = document.querySelector('[data-testid="home-card-search-k2x7"]')!;
        expect(card.querySelector('[data-testid="home-search-empty"]')!.textContent).toBe('No eggs within 5 km right now');
        expect(card.querySelector('[data-testid="home-search-more"]')).toBeNull();
    });

    it('with no point the node ignored the distance: the first line is the words alone', async () => {
        withSearch({ q: 'eggs', kind: 'any', category: null, km: null, more: false, items: [row('p2', 'Fresh eggs', 'offer', 0.5)] });
        await render();
        const card = document.querySelector('[data-testid="home-card-search-k2x7"]')!;
        expect(card.querySelector('[data-testid="home-search-words"]')!.textContent).toBe('eggs');
        expect(card.querySelectorAll('[data-testid^="home-search-row-"]').length).toBe(1);
    });

    it('a kept answer for other words is no answer for these: it shows when the community answers', async () => {
        withSearch({ q: 'rye', kind: 'any', category: null, km: 5, more: false, items: [row('p9', 'Rye loaf', 'offer', 1)] });
        await render();
        const card = document.querySelector('[data-testid="home-card-search-k2x7"]')!;
        expect(card.querySelector('[data-testid="home-search-offline"]')!.textContent).toBe('Shows when your community answers');
        expect(card.textContent).not.toContain('Rye loaf');
    });

    it('a kept answer for another kind is no answer after Settings… changes it: no old rows (review of #1716, finding 2)', async () => {
        withSearch({ q: 'eggs', kind: 'offer', category: null, km: 5, more: false, items: [row('p2', 'Fresh eggs', 'offer', 0.5)] });
        await render();
        const card = document.querySelector('[data-testid="home-card-search-k2x7"]')!;
        expect(card.querySelector('[data-testid="home-search-offline"]')!.textContent).toBe('Shows when your community answers');
        expect(card.querySelectorAll('[data-testid^="home-search-row-"]').length).toBe(0);
        expect(card.textContent).not.toContain('Fresh eggs');
    });
});

describe('Save this search to Home from the Market: the saved search\'s sheet opens filled in, or Home says why not (Marty, 7 Oct)', () => {
    const EGGS = { q: 'eggs', kind: 'offer', category: 'food', km: 5 };
    const withArea = () => { node.answer = { ...localMember(), me: { ...localMember().me!, area: { lat: -28.55, lng: 153.5 } } }; };
    const withSearches = (settings: Record<string, unknown>[]) => {
        const mine = { v: 2, cards: [{ id: 'steps', type: 'steps' }, ...settings.map((st, i) => ({ id: `search-k${i}x7`, type: 'search', settings: st }))],
            dismissed: {}, updatedAt: iso(Date.now() - 72 * H) };
        node.answer = { ...node.answer, layout: mine as never };
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(mine));
    };
    const chosen = (id: string) => Array.from(document.querySelectorAll(`[data-testid="card-settings-${id}"] [aria-selected="true"]`), e => e.textContent);
    const posts = () => node.requests.filter(r => r.method === 'POST' && new URL(r.url).pathname === '/api/members/preferences');

    it('opens the sheet with the Market\'s words, Offers, Food and 5 km; Add to Home puts the search first and clears the param', async () => {
        withArea();
        nav.params = { saveSearch: JSON.stringify(EGGS) };
        await render();
        await settle(2);
        expect(nav.router.setParams).toHaveBeenCalledWith({ saveSearch: '' });
        expect(document.querySelector('[data-testid="card-settings-sheet"]')).not.toBeNull();
        expect((document.querySelector('[data-testid="card-settings-words"]') as HTMLInputElement).value).toBe('eggs');
        expect(chosen('kind')).toEqual(['Offers']);
        expect(chosen('km')).toEqual(['5 km']);
        expect(chosen('category')).toHaveLength(1);
        expect(document.querySelector('[data-testid="card-settings-category-food"]')!.getAttribute('aria-selected')).toBe('true');
        expect(document.querySelector('[data-testid="card-settings-done"]')!.textContent).toBe('Add to Home');
        expect(posts()).toHaveLength(0);
        await act(async () => { (document.querySelector('[data-testid="card-settings-done"]') as HTMLElement).click(); });
        await settle();
        expect(JSON.parse(posts()[0].body).preferences['home.layout'].cards[0]).toMatchObject({ type: 'search', settings: EGGS });
        expect(cards()[0]).toMatch(/^search-/);
        expect(document.querySelector('[data-testid="home-save-search-note"]')).toBeNull();
    });

    it('Cancel adds nothing and sends nothing', async () => {
        nav.params = { saveSearch: JSON.stringify(EGGS) };
        await render();
        await settle(2);
        await act(async () => { (document.querySelector('[data-testid="card-settings-cancel"]') as HTMLElement).click(); });
        await settle();
        expect(document.querySelector('[data-testid="card-settings-sheet"]')).toBeNull();
        expect(posts()).toHaveLength(0);
        expect(cards().some(id => id.startsWith('search-'))).toBe(false);
    });

    it('the same search on Home already: no sheet, no second copy, and Home says so', async () => {
        withArea();
        withSearches([{ ...EGGS, q: 'Eggs' }]);
        nav.params = { saveSearch: JSON.stringify(EGGS) };
        await render();
        await settle(2);
        expect(document.querySelector('[data-testid="card-settings-sheet"]')).toBeNull();
        expect(document.querySelector('[data-testid="home-save-search-note"]')!.textContent).toContain('"eggs" is on your Home already.');
        expect(posts()).toHaveLength(0);
        await act(async () => { byLabel('Close this note')!.click(); });
        expect(document.querySelector('[data-testid="home-save-search-note"]')).toBeNull();
    });

    it('five searches there: no sheet and no silent no, Home says how to make room', async () => {
        withSearches(['a', 'b', 'c', 'd', 'e'].map(q => ({ q, kind: 'any' })));
        nav.params = { saveSearch: JSON.stringify(EGGS) };
        await render();
        await settle(2);
        expect(document.querySelector('[data-testid="card-settings-sheet"]')).toBeNull();
        expect(document.querySelector('[data-testid="home-save-search-note"]')!.textContent).toContain('Home holds 5 saved searches. Remove one, then save "eggs" again.');
        expect(posts()).toHaveLength(0);
    });

    it('a param that is no search (no words, not JSON) opens nothing and says nothing', async () => {
        for (const bad of ['{', JSON.stringify({ q: '   ' }), 'eggs']) {
            nav.params = { saveSearch: bad };
            await render();
            await settle(2);
            expect(document.querySelector('[data-testid="card-settings-sheet"]')).toBeNull();
            expect(document.querySelector('[data-testid="home-save-search-note"]')).toBeNull();
            await act(async () => { root!.unmount(); });
            host!.remove();
            root = null;
            host = null;
        }
    });
});

/** The one-time line D2 deleted (DESIGN-home-default-fable.md §2.8): checked as words that must never show. */
const FEWER_CARDS_LINE = 'Home now starts with fewer cards. Add a card brings the rest back.';

describe('the frame on screen: the fewer-cards line, the standby tie, a newer app\'s card, Settings… (CARD-FRAME §1.3, §2.6; review of #1697)', () => {
    const DAY = 24 * H;
    const phoneKey = () => homeLayoutStoreKey(who.identity.publicKey, NODE);
    const fewerLines = () => Array.from(document.querySelectorAll('[data-testid="home-fewer"]'));
    const posts = () => node.requests.filter(r => r.method === 'POST' && new URL(r.url).pathname === '/api/members/preferences');
    const sentList = (r: { body: string }) => JSON.parse(r.body).preferences['home.layout'].cards as { id: string; type: string; settings?: unknown }[];
    const again = async () => {
        act(() => root?.unmount());
        host?.remove();
        await render();
    };
    /** A member here a month, before the frame: the node keeps no list for them (they never edited). */
    const longStanding = (layout: unknown): HomeAnswer => ({ ...localMember(), me: { ...localMember().me!, joinedAt: iso(Date.now() - 30 * DAY) }, layout: layout as never });

    // It said so once to a member here before the frame who never edited. Since D0 their Home starts with the whole
    // default list, longer than before, so it is said to nobody (DESIGN-home-default-fable.md §2.8; review of #3110).
    it('a member who never edited, here a month: no "Home now starts with fewer cards", on the first landing or a later one', async () => {
        node.answer = longStanding(null);
        mem.store.delete(phoneKey());
        await render();
        expect(fewerLines()).toHaveLength(0);
        expect(document.body.textContent).not.toContain(FEWER_CARDS_LINE);
        // Drawn with the newcomer's list (§3), New in the Market first (DESIGN-home-default-fable.md §2.2); First steps has
        // ended at 30 days (§2.4, slice D2: the phone keeps the node's own rule for an answer it holds).
        expect(cards()).toEqual(NEWCOMER_DRAWN.filter(id => id !== 'steps'));
        // Nothing is written for them: they still never edited.
        expect(mem.store.has(phoneKey())).toBe(false);
        expect(posts()).toHaveLength(0);
        await again();
        expect(fewerLines()).toHaveLength(0);
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(fewerLines()).toHaveLength(0);
    });

    // Review of #1699 (confirmation), finding 2: an empty version-1 list (a way-back dismissal on an older app, the web's
    // Reset) is unknown, so the newcomer's list is drawn. Such a member never moved or hid a card; the line was theirs
    // once, and since D0 it is nobody's (§2.8; review of #3110).
    it('P2: a member whose account list is an empty version 1 (only a way-back dismissal) and who has no copy here: the newcomer\'s list, no "fewer cards" line', async () => {
        node.answer = longStanding({ v: 1, order: [], hidden: [], dismissed: { safety: iso(Date.now() - 20 * DAY) }, updatedAt: iso(Date.now() - 20 * DAY) });
        mem.store.delete(phoneKey());
        await render();
        expect(cards()).toEqual(NEWCOMER_DRAWN.filter(id => id !== 'steps'));
        expect(fewerLines()).toHaveLength(0);
        expect(document.body.textContent).not.toContain(FEWER_CARDS_LINE);
        expect(posts()).toHaveLength(0);
        await again();
        expect(fewerLines()).toHaveLength(0);
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(fewerLines()).toHaveLength(0);
    });

    it('never for a member who edited: a version-1 list from an older app, a version-2 list, or an edit kept only on this phone', async () => {
        node.answer = longStanding({ v: 1, order: ['beans'], hidden: ['pulse'], dismissed: {}, updatedAt: iso(Date.now() - 72 * H) });
        mem.store.delete(phoneKey());
        await render();
        expect(cards()[0]).toBe('beans');
        expect(fewerLines()).toHaveLength(0);

        act(() => root?.unmount());
        host?.remove();
        mem.store.clear();
        resetHomeStoreForTests();
        mem.store.set('beanpool_anchor_url', NODE);
        node.answer = longStanding(everyV1Card(Date.now()));
        await render();
        expect(fewerLines()).toHaveLength(0);

        act(() => root?.unmount());
        host?.remove();
        mem.store.clear();
        resetHomeStoreForTests();
        mem.store.set('beanpool_anchor_url', NODE);
        node.answer = longStanding(null);
        mem.store.set(phoneKey(), JSON.stringify({ v: 2, cards: [{ id: 'pulse', type: 'pulse' }, { id: 'market', type: 'market' }], dismissed: {}, updatedAt: iso(Date.now() - H) }));
        await render();
        expect(cards()).toEqual(['pulse', 'market', 'community']);
        expect(fewerLines()).toHaveLength(0);
    });

    it('the standby tie (note b): an empty version-1 list from the account dated exactly like the phone\'s version-2 copy never replaces it, and nothing is sent', async () => {
        const at = iso(Date.now() - 2 * H);
        const mine = {
            v: 2,
            cards: [{ id: 'pulse', type: 'pulse' }, { id: 'search-k2x7', type: 'search', settings: { q: 'eggs', kind: 'any' } }, { id: 'market', type: 'market' }],
            dismissed: {},
            updatedAt: at,
        };
        mem.store.set(phoneKey(), JSON.stringify(mine));
        // What a standby from before the frame answers for that member's version-2 row: no order, nothing hidden, the same date.
        node.answer = { ...localMember(), layout: { v: 1, order: [], hidden: [], dismissed: {}, updatedAt: at } as never };
        await render();
        expect(cards()).toEqual(['pulse', 'search-k2x7', 'market', 'community']);
        expect(document.querySelector('[data-testid="home-search-words"]')?.textContent).toContain('eggs');
        expect(JSON.parse(mem.store.get(phoneKey())!)).toEqual(mine);
        expect(posts()).toHaveLength(0);
        // The next landing, the same answer read again, holds it too.
        await act(async () => { nav.focus?.(); });
        await settle();
        expect(homeReads()).toHaveLength(2);
        expect(cards()).toEqual(['pulse', 'search-k2x7', 'market', 'community']);
        expect(JSON.parse(mem.store.get(phoneKey())!)).toEqual(mine);
        expect(posts()).toHaveLength(0);
    });

    it.each([
        ['an empty version-1 list dated after the phone\'s copy (another device\'s newer edit, as the standby answers it)', { order: [], hidden: [] }, H],
        ['a version-1 list that names cards, dated exactly like the phone\'s copy', { order: ['beans'], hidden: ['pulse'] }, 0],
    ])('the account\'s version-1 copy never wins over the phone\'s version 2 on these: %s', async (_what, v1, later) => {
        const at = Date.now() - 2 * H;
        const mine = { v: 2, cards: [{ id: 'pulse', type: 'pulse' }, { id: 'market', type: 'market' }], dismissed: {}, updatedAt: iso(at) };
        mem.store.set(phoneKey(), JSON.stringify(mine));
        node.answer = { ...localMember(), layout: { v: 1, ...v1, dismissed: {}, updatedAt: iso(at + later) } as never };
        await render();
        expect(cards()).toEqual(['pulse', 'market', 'community']);
        expect(JSON.parse(mem.store.get(phoneKey())!)).toEqual(mine);
        expect(posts()).toHaveLength(0);
    });

    it('a card of a type this app doesn\'t know (a newer app\'s) is not drawn, and every save made here sends it byte for byte, Reset included', async () => {
        const garden = { id: 'garden-k2x7', type: 'garden', settings: { plot: 7, crops: ['kale', 'Beans'], note: 'ñ “quoted” 🌱', nested: { a: [1, 2.5, null, true] } } };
        const theirs = { v: 2, cards: [{ id: 'events', type: 'events' }, garden, { id: 'market', type: 'market' }, { id: 'pulse', type: 'pulse' }], dismissed: {}, updatedAt: iso(Date.now() - 72 * H) };
        node.answer = { ...localMember(), layout: theirs as never };
        mem.store.set(phoneKey(), JSON.stringify(theirs));
        await render();
        expect(cards()).toEqual(['events', 'market', 'pulse', 'community']);
        const exact = JSON.stringify(garden);

        // Remove, from the card's "…".
        await act(async () => { byLabel('Card options for The Pulse')!.click(); });
        await act(async () => { byLabel('Remove The Pulse from Home')!.click(); });
        await settle();
        expect(posts()).toHaveLength(1);
        expect(posts()[0].body).toContain(exact);
        expect(sentList(posts()[0]).map(c => c.id)).toEqual(['events', 'garden-k2x7', 'market']);

        // Move down, in Arrange: Coming up passes the Market on screen; the unseen card keeps its place.
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        await act(async () => { byLabel('Move Coming up down')!.click(); });
        await settle();
        await act(async () => { (document.querySelector('[data-testid="home-arrange-done"]') as HTMLElement).click(); });
        const moved = posts().at(-1)!;
        expect(moved.body).toContain(exact);
        expect(sentList(moved).map(c => c.id)).toEqual(['market', 'garden-k2x7', 'events']);

        // Reset to defaults, from Arrange: the newcomer's list, and the unseen card kept at its end.
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        await act(async () => { (document.querySelector('[data-testid="home-arrange-reset"]') as HTMLElement).click(); });
        await settle();
        const reset = posts().at(-1)!;
        expect(reset.body).toContain(exact);
        expect(sentList(reset).at(-1)).toEqual(garden);
        expect(cards()).not.toContain('garden-k2x7');
        // Every save sent it, and the phone's copy keeps it.
        for (const p of posts()) expect(p.body).toContain(exact);
        expect(mem.store.get(phoneKey())!).toContain(exact);
    });

    it('Settings… from a card\'s "…" opens its sheet with the words it has; Save changes them in place and says nothing is moved', async () => {
        const mine = {
            v: 2,
            cards: [{ id: 'events', type: 'events' }, { id: 'search-k2x7', type: 'search', settings: { q: 'eggs', kind: 'any' } }, { id: 'market', type: 'market' }],
            dismissed: {},
            updatedAt: iso(Date.now() - 72 * H),
        };
        node.answer = { ...localMember(), layout: mine as never };
        mem.store.set(phoneKey(), JSON.stringify(mine));
        await render();
        expect(cards()).toEqual(['events', 'search-k2x7', 'market', 'community']);
        // A type with no settings has no Settings…; the saved search's has.
        await act(async () => { byLabel('Card options for Coming up')!.click(); });
        expect(document.querySelector('[data-testid="home-menu-settings"]')).toBeNull();
        await act(async () => { byLabel('Cancel')!.click(); });
        // Named by its words (review of #1699, finding 4).
        await act(async () => { byLabel('Card options for "eggs"')!.click(); });
        expect(byLabel('Settings for "eggs"')).not.toBeNull();
        await act(async () => { byLabel('Settings for "eggs"')!.click(); });
        await settle(2);
        expect(document.querySelector('[data-testid="card-settings-sheet"]')).not.toBeNull();
        const input = document.querySelector('[data-testid="card-settings-words"]') as HTMLInputElement;
        expect(input.value).toBe('eggs');
        expect(byLabel('Save A saved search')).not.toBeNull();
        expect(byLabel('Add A saved search to Home')).toBeNull();
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'duck eggs');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        const before = node.requests.length;
        await act(async () => { byLabel('Save A saved search')!.click(); });
        await settle();
        expect(document.querySelector('[data-testid="card-settings-sheet"]')).toBeNull();
        // In place: the same id, the same spot, the new words; on screen and on the account.
        expect(cards()).toEqual(['events', 'search-k2x7', 'market', 'community']);
        expect(document.querySelector('[data-testid="home-search-words"]')?.textContent).toContain('duck eggs');
        const save = node.requests.slice(before).find(r => r.method === 'POST')!;
        expect(sentList(save)).toEqual([
            { id: 'events', type: 'events' }, { id: 'search-k2x7', type: 'search', settings: { q: 'duck eggs', kind: 'any', tags: ['animals.poultry.ducks', 'food.eggs'] } }, { id: 'market', type: 'market' },
        ]);
        expect(boundSignatureValid(save, who.identity.publicKey)).toBe(true);
    });
});

describe('sun and moon: worked out on the phone, from the place it already has (CARD-FRAME §4, §5.2 item 22)', () => {
    const MULLUM = { lat: -28.55, lng: 153.5 };
    const REYKJAVIK = { lat: 64.15, lng: -21.94 };
    /** The sun's half of the card's line, which can't tick over between the screen's moment and the test's (the moon's percent could). */
    const sunPart = (text: string) => text.slice(text.indexOf(' · '));
    const skyLine = () => document.querySelector('[data-testid="home-sky-line"]') as HTMLElement | null;
    function withSky(opts: { settings?: Record<string, unknown>; community?: typeof MULLUM | null; area?: typeof MULLUM | null }) {
        const now = Date.now();
        const base = localMember();
        const layout = { v: 2 as const, cards: [{ id: 'sky', type: 'sky', ...(opts.settings ? { settings: opts.settings } : {}) }, { id: 'steps', type: 'steps' }, { id: 'market', type: 'market' }], dismissed: {}, updatedAt: iso(now - 72 * H) };
        node.answer = {
            ...base,
            me: { ...base.me!, area: opts.area ?? null },
            layout,
            cards: { ...base.cards, community: { ...base.cards.community!, ...(opts.community ? { place: opts.community } : {}) } },
        };
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(layout));
    }

    it("draws the community's place: the moon, sunrise and sunset there on the phone's clock, and a screen-reader label in words", async () => {
        withSky({ community: MULLUM, area: REYKJAVIK });
        await render();
        expect(cards()).toContain('sky');
        const line = skyLine()!;
        const there = skyToday(MULLUM, Date.now());
        expect(line.textContent).toMatch(/^\S+ (New moon|Waxing crescent|First quarter|Waxing gibbous|Full moon|Waning gibbous|Last quarter|Waning crescent), \d{1,3}% · /);
        expect(sunPart(line.textContent!)).toBe(sunPart(there.text));
        expect(sunPart(line.textContent!)).not.toBe(sunPart(skyToday(REYKJAVIK, Date.now()).text));
        const label = line.getAttribute('aria-label')!;
        expect(label).toMatch(/^(Moon [a-z ]+|New moon|Full moon), \d{1,3} percent lit\. /);
        expect(label).not.toMatch(/[\u{1F311}-\u{1F318}]/u);
        expect(label.slice(label.indexOf('lit. '))).toBe(there.label.slice(there.label.indexOf('lit. ')));
        // Its caption is the type's own name; nothing on it is a target, so nothing for the floating button to step around.
        expect(document.querySelector('[data-testid="home-card-sky"]')!.textContent).toContain('Sun and moon');
        expect(document.querySelector('[data-testid="home-card-sky"] button:not([data-testid$="-menu"])')).toBeNull();
    });

    it("with no community place, the member's area; and 'Your area' puts the member's first", async () => {
        withSky({ area: REYKJAVIK });
        await render();
        expect(sunPart(skyLine()!.textContent!)).toBe(sunPart(skyToday(REYKJAVIK, Date.now()).text));
        act(() => root?.unmount());
        host?.remove();
        resetHomeStoreForTests();
        withSky({ community: MULLUM, area: REYKJAVIK, settings: { place: 'me' } });
        await render();
        expect(sunPart(skyLine()!.textContent!)).toBe(sunPart(skyToday(REYKJAVIK, Date.now()).text));
    });

    it('with no place at all, it is not drawn, and Arrange says why', async () => {
        withSky({});
        await render();
        expect(cards()).not.toContain('sky');
        expect(skyLine()).toBeNull();
        await act(async () => { (document.querySelector('[data-testid="home-arrange-open"]') as HTMLElement).click(); });
        expect(document.querySelector('[data-testid="home-arrange-sky-note"]')!.textContent).toContain(SKY_NO_PLACE_LINE);
        expect(document.querySelector('[data-testid="home-arrange-sky-row"]')).not.toBeNull();
        expect(SKY_NO_PLACE_LINE).toBe('Nothing to show now: no place is known.');
    });

    it('makes no request of its own: a landing with it asks exactly what a landing without it asks', async () => {
        const asked = () => node.requests.map(r => `${r.method} ${new URL(r.url).pathname}${new URL(r.url).search}`);
        withSky({ community: MULLUM });
        node.answer = { ...node.answer, layout: { ...node.answer.layout!, cards: node.answer.layout!.cards.filter(c => c.type !== 'sky') } };
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(node.answer.layout));
        // Both landings start from the same phone: nothing kept from the first is there for the second.
        const phone = new Map(mem.store);
        await render();
        const without = asked();
        act(() => root?.unmount());
        host?.remove();
        resetHomeStoreForTests();
        mem.store.clear();
        phone.forEach((v, k) => mem.store.set(k, v));
        node.requests = [];
        withSky({ community: MULLUM });
        await render();
        expect(cards()).toContain('sky');
        expect(asked()).toEqual(without);
        expect(homeReads().every(r => !new URL(r.url).searchParams.get('cards')!.split(',').includes('sky'))).toBe(true);
    });

    it("Add a card: Sun and moon under Around you; its sheet asks whose place; Add to Home saves it and reads nothing", async () => {
        withSky({ community: MULLUM, area: REYKJAVIK });
        node.answer = { ...node.answer, layout: { ...node.answer.layout!, cards: node.answer.layout!.cards.filter(c => c.type !== 'sky') } };
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(node.answer.layout));
        await render();
        await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
        const marks = Array.from(document.querySelectorAll('[data-testid^="add-card-group-"], [data-testid="add-card-sky"]'), e => e.getAttribute('data-testid'));
        expect(marks.slice(marks.indexOf('add-card-sky') - 1, marks.indexOf('add-card-sky') + 1)).toEqual(['add-card-group-around', 'add-card-sky']);
        await act(async () => { byLabel('Add Sun and moon to Home')!.click(); });
        await settle(2);
        const chips = Array.from(document.querySelectorAll('[data-testid="card-settings-place"] button'), e => e.textContent);
        expect(chips).toEqual(['Your community', 'Your area']);
        expect(Array.from(document.querySelectorAll('[data-testid="card-settings-place"] [aria-selected="true"]'), e => e.textContent)).toEqual(['Your community']);
        expect(document.querySelector('[data-testid="card-settings-words"]')).toBeNull();
        await act(async () => { (document.querySelector('[data-testid="card-settings-place-me"]') as HTMLElement).click(); });
        const before = node.requests.length;
        await act(async () => { (document.querySelector('[data-testid="card-settings-done"]') as HTMLElement).click(); });
        await settle();
        expect(cards()[0]).toBe('sky');
        expect(sunPart(skyLine()!.textContent!)).toBe(sunPart(skyToday(REYKJAVIK, Date.now()).text));
        expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Sun and moon added to Home');
        const after = node.requests.slice(before);
        expect(after.map(r => `${r.method} ${new URL(r.url).pathname}`)).toEqual(['POST /api/members/preferences']);
        expect(JSON.parse(after[0].body).preferences['home.layout'].cards[0]).toEqual({ id: 'sky', type: 'sky', settings: { place: 'me' } });
    });
});

describe('the Decide card shows just the votes that are yours: one setting on the card (My votes)', () => {
    const decideRow = (id: string, title: string, voted: boolean, inHours: number) => ({ id, title, closesAt: iso(Date.now() + inHours * H), voted });
    const ALL = [
        decideRow('d1', 'Compost bay', false, 2), decideRow('d2', 'Bus shelter', true, 5), decideRow('d3', 'Tool library', false, 9),
        decideRow('d4', 'Seed fund', false, 20), decideRow('d5', 'Hall roof', false, 30),
    ];
    /** What the node's decideCard answers for each setting (apps/server routes/home-answer.ts): three rows, five, or the member's own. */
    const decideFor = (show: unknown): HomeAnswer['cards']['decide'] => show === 'mine'
        ? { open: 1, soonestClosesAt: ALL[1].closesAt, polls: 0, pollsMore: false, items: [ALL[1]], poll: null }
        : { open: 5, soonestClosesAt: ALL[0].closesAt, polls: 0, pollsMore: false, items: show === 'open' ? ALL : ALL.slice(0, 3), poll: null };
    const phoneKey = () => homeLayoutStoreKey(who.identity.publicKey, NODE);
    function withDecide(settings?: Record<string, unknown>, onHome = true) {
        const base = localMember();
        const layout = {
            v: 2 as const, dismissed: {}, updatedAt: iso(Date.now() - 72 * H),
            cards: [{ id: 'market', type: 'market' }, ...(onHome ? [{ id: 'decide', type: 'decide', ...(settings ? { settings } : {}) }] : []), { id: 'events', type: 'events' }],
        };
        node.decideFor = decideFor;
        node.answer = { ...base, layout, cards: { ...base.cards, ...(onHome ? { decide: decideFor(settings?.show) } : {}) } };
        mem.store.set(phoneKey(), JSON.stringify(layout));
    }
    const rowIds = () => Array.from(document.querySelectorAll('[data-testid^="home-decide-d"]'), e => e.getAttribute('data-testid')!.replace('home-decide-', ''));
    const labels = () => Array.from(document.querySelectorAll('[data-testid="card-settings-show"] button'), e => e.textContent);
    const chosen = () => Array.from(document.querySelectorAll('[data-testid="card-settings-show"] [aria-selected="true"]'), e => e.textContent);
    const note = () => document.querySelector('[data-testid="card-settings-show-note"]')?.textContent;
    const sentCards = (r: { body: string }) => JSON.parse(r.body).preferences['home.layout'].cards as { id: string; type: string; settings?: unknown }[];
    const requestsAfter = (from: number) => node.requests.slice(from).filter(r => r.method === 'POST' || new URL(r.url).pathname === '/api/home');
    const openSettings = async () => {
        await act(async () => { byLabel('Card options for Decide')!.click(); });
        await act(async () => { byLabel('Settings for Decide')!.click(); });
        await settle(2);
    };

    it('Settings… from the card\'s "…": the three choices with the stored one chosen; My votes and Save keep the card where it is, save the setting, read Home after the save, and draw only the voted row', async () => {
        withDecide({ show: 'open' });
        await render();
        expect(cards()).toEqual(['market', 'decide', 'events', 'community']);
        // "All open" sends five rows, and the card draws all five (Summary's three stop at three).
        expect(rowIds()).toEqual(['d1', 'd2', 'd3', 'd4', 'd5']);
        await openSettings();
        expect(document.querySelector('[data-testid="card-settings-words"]')).toBeNull();
        expect(labels()).toEqual(['Summary', 'All open', 'My votes']);
        expect(chosen()).toEqual(['All open']);
        expect(note()).toBe('Up to five open Decisions, and the first poll.');
        expect(byLabel('Save Decide')).not.toBeNull();
        expect(byLabel('Add Decide to Home')).toBeNull();
        await act(async () => { (document.querySelector('[data-testid="card-settings-show-mine"]') as HTMLElement).click(); });
        expect(chosen()).toEqual(['My votes']);
        expect(note()).toBe('Open Decisions you voted in or proposed.');
        const before = node.requests.length;
        await act(async () => { byLabel('Save Decide')!.click(); });
        await settle();
        expect(document.querySelector('[data-testid="card-settings-sheet"]')).toBeNull();
        expect(cards()).toEqual(['market', 'decide', 'events', 'community']);
        expect(rowIds()).toEqual(['d2']);
        expect(document.querySelector('[data-testid="home-decide-d2"]')!.textContent).toContain('You voted');
        const sent = requestsAfter(before);
        expect(sent.map(r => `${r.method} ${new URL(r.url).pathname}`)).toEqual(['POST /api/members/preferences', 'GET /api/home']);
        expect(sentCards(sent[0])).toEqual([{ id: 'market', type: 'market' }, { id: 'decide', type: 'decide', settings: { show: 'mine' } }, { id: 'events', type: 'events' }]);
        expect(new URL(sent[1].url).searchParams.get('cards')!.split(',')).toContain('decide');
        expect(boundSignatureValid(sent[0], who.identity.publicKey)).toBe(true);
    });

    it('a card with no setting, or one this build cannot read, opens on Summary and draws three rows', async () => {
        for (const settings of [undefined, { show: 'watching', ids: ['d1'] }]) {
            withDecide(settings);
            await render();
            expect(rowIds()).toEqual(['d1', 'd2', 'd3']);
            await openSettings();
            expect(chosen(), JSON.stringify(settings)).toEqual(['Summary']);
            expect(note()).toBe('The Decisions closing soonest, and the first poll.');
            act(() => root?.unmount());
            host?.remove();
            resetHomeStoreForTests();
        }
    });

    it('Add a card: Decide asks what it shows first (Summary chosen); My votes and Add to Home save it first on Home, read after the save, and draw the voted row', async () => {
        withDecide(undefined, false);
        await render();
        expect(cards()).not.toContain('decide');
        await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
        await act(async () => { byLabel('Add Decide to Home')!.click(); });
        await settle(2);
        expect(chosen()).toEqual(['Summary']);
        expect(byLabel('Add Decide to Home')).not.toBeNull();
        await act(async () => { (document.querySelector('[data-testid="card-settings-show-mine"]') as HTMLElement).click(); });
        const before = node.requests.length;
        await act(async () => { (document.querySelector('[data-testid="card-settings-done"]') as HTMLElement).click(); });
        await settle();
        expect(cards()[0]).toBe('decide');
        expect(rowIds()).toEqual(['d2']);
        expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Decide added to Home');
        const sent = requestsAfter(before);
        expect(sent.map(r => `${r.method} ${new URL(r.url).pathname}`)).toEqual(['POST /api/members/preferences', 'GET /api/home']);
        expect(sentCards(sent[0])[0]).toEqual({ id: 'decide', type: 'decide', settings: { show: 'mine' } });
        expect(new URL(sent[1].url).searchParams.get('cards')!.split(',')).toContain('decide');
    });

    it('a node from before the setting answers the Summary card whatever is stored: the phone draws the rows it was sent', async () => {
        withDecide({ show: 'mine' });
        node.decideFor = null;
        node.answer = { ...node.answer, cards: { ...node.answer.cards, decide: decideFor('counts') } };
        await render();
        expect(rowIds()).toEqual(['d1', 'd2', 'd3']);
        expect(cards()).toEqual(['market', 'decide', 'events', 'community']);
    });
});

// ── Getting started (scratch/global-node/DESIGN-getting-started-fable.md §1–§3) ──────────────────────────────────────
describe('Getting started: a newcomer\'s Home is the card alone, the tour is theirs to start, and its end is kept on the account', () => {
    /** A member here for the first time: never saved a Home, never ended the tour, no copy on the phone. */
    const newcomer = (): HomeAnswer => {
        const a = localMember();
        const { tour: _t, ...me } = a.me!;
        return { ...a, me, layout: null };
    };
    const prefsPosts = (from = 0) => node.requests.slice(from).filter(r => r.method === 'POST' && new URL(r.url).pathname === '/api/members/preferences');
    beforeEach(() => {
        tourStore.closeTour();
        node.answer = newcomer();
        mem.store.delete(homeLayoutStoreKey(who.identity.publicKey, NODE));
    });

    it('a newcomer sees the WELCOME TO BEANPOOL! tile first and the default list under it: where they are, three facts, Show me around and Got it, no "…"; nothing folds behind it', async () => {
        await render();
        // DESIGN-home-default-fable.md §2.2: the cards are there from the first second. First steps above the Market (S5).
        expect(cards()).toEqual(['start', ...NEWCOMER_DRAWN]);
        // DESIGN-onboarding-home-landing-fable.md §4.1 (slice S5): How it Works' 363 words as the tile's 39.
        expect(document.querySelector('[data-testid="home-welcome-title"]')!.textContent).toBe('Welcome to BeanPool!');
        expect(document.querySelector('[data-testid="home-start-words"]')!.textContent).toBe("You're in Mullumbimby.");
        expect(Array.from(document.querySelectorAll('[data-testid^="home-welcome-fact-"]')).map(e => e.textContent)).toEqual([
            'Offer something first. Then ask for anything.',
            // The door to How Beans work: its "›" is joined by a no-break space, never on a line of its own.
            "Beans keep score: about 40 for an hour's help.\u00a0›",
            'Zero is a good balance: you give as much as you get.',
        ]);
        expect(document.body.textContent).not.toContain(START_CARD_WORDS);
        expect(document.querySelector('[data-testid="home-start-look"]')!.textContent).toBe('Show me around');
        expect(document.querySelector('[data-testid="home-start-skip"]')!.textContent).toBe('Got it');
        // Full on day one: no band.
        expect(document.querySelector('[data-testid="home-welcome-band-open"]')).toBeNull();
        // No inviter heard (this answer names none): no "Say hello" line.
        expect(document.querySelector('[data-testid="home-start-hello"]')).toBeNull();
        expect(document.querySelector('[data-testid="home-card-start-menu"]')).toBeNull();
        // The default list's bodies come with the first read.
        expect(new URL(homeReads()[0].url).searchParams.get('cards')!.split(',')).toEqual(expect.arrayContaining(['steps', 'events', 'market', 'notices']));
        // Never auto-plays.
        expect(tourStore.currentTour()).toBeNull();
    });

    // DESIGN-onboarding-home-landing-fable.md §4.1, §4.4 (slice S5; D2's links-only card is superseded): the window is 320 x
    // 569 dp with text at 1.3x (this file's useWindowDimensions); nothing here lays out a frame, so what is checked is the
    // order that decides the first screen: nothing above the tile but the page title (no notifications card, no 12-words
    // card on day one, no one-time line), then First steps, then New in the Market with its first row; the tile's two
    // actions are its own buttons. Its measures at 320 x 1.3 are home-layout-320.test.ts's; the pixels are the emulator's.
    it('320 x 569 x 1.3: the tile on top, then First steps, then the Market and its first row', async () => {
        await render();
        const scroll = document.querySelector('[data-testid="home-scroll"]')!;
        const firstSlot = scroll.querySelector('[data-testid^="home-slot-"]')!;
        // Everything drawn before the first card: the title and nothing that takes a row.
        const before = Array.from(scroll.querySelectorAll('[data-testid]')).filter(e => e.compareDocumentPosition(firstSlot) & Node.DOCUMENT_POSITION_FOLLOWING && !firstSlot.contains(e) && !e.contains(firstSlot))
            .map(e => e.getAttribute('data-testid'));
        expect(before.filter(id => !/^page-title-home/.test(id!))).toEqual([]);
        expect(document.body.textContent).not.toContain('Turn on notifications?');
        // The slots that draw something (Your way back in keeps an empty slot while its card is put away: no row).
        const slots = Array.from(scroll.querySelectorAll('[data-testid^="home-slot-"]')).filter(e => e.childElementCount > 0).map(e => e.getAttribute('data-testid'));
        expect(slots.slice(0, 3)).toEqual(['home-slot-start', 'home-slot-steps', 'home-slot-market']);
        expect(document.querySelector('[data-testid="home-slot-market"] [data-testid^="home-market-p"]')).not.toBeNull();
        // The tile's two actions, each its own 48 dp target (home-layout-320.test.ts measures them).
        const welcome = document.querySelector('[data-testid="home-card-start"]')!;
        expect(Array.from(welcome.querySelectorAll('[role="button"]')).map(b => b.getAttribute('data-testid')).filter(Boolean))
            .toEqual(['home-welcome-fact-scale', 'home-start-look', 'home-start-skip']);
    });

    // DESIGN-money-words §2.5: the Beans line is the door to How Beans work; nothing opens it by itself, and it writes nothing.
    it('the Beans line opens How Beans work, six short lines, and Got it shuts it', async () => {
        await render();
        expect(document.querySelector('[data-testid="how-beans-sheet"]')).toBeNull();
        const door = document.querySelector('[data-testid="home-welcome-fact-scale"]') as HTMLElement;
        expect(door.getAttribute('role')).toBe('button');
        for (const other of ['swap', 'zero']) expect(document.querySelector(`[data-testid="home-welcome-fact-${other}"]`)!.getAttribute('role')).toBeNull();
        await act(async () => { door.click(); });
        const sheet = () => document.querySelector('[data-testid="how-beans-sheet"]');
        expect(sheet()!.textContent).toContain('How Beans work');
        expect(Array.from(sheet()!.querySelectorAll('[data-testid="how-beans-lines"] > [data-testid]')).map(e => e.getAttribute('data-testid')))
            .toEqual(['how-beans-record', 'how-beans-hour', 'how-beans-held', 'how-beans-below', 'how-beans-offer', 'how-beans-commons']);
        expect(sheet()!.textContent).toContain("About 40 Beans for an hour's help.");
        await act(async () => { (document.querySelector('[data-testid="how-beans-got-it"]') as HTMLElement).click(); });
        expect(sheet()).toBeNull();
        expect(tourStore.currentTour()).toBeNull();
    });

    it('Look around starts the tour for this account at step 1 and sends nothing; the bar is the tab layout\'s, Home stays live', async () => {
        await render();
        const before = node.requests.length;
        await act(async () => { (document.querySelector('[data-testid="home-start-look"]') as HTMLElement).click(); });
        await settle();
        expect(tourStore.currentTour()).toMatchObject({ publicKey: who.identity.publicKey, step: 0 });
        expect(node.requests.slice(before).filter(r => r.method === 'POST')).toEqual([]);
        // Nothing is blocked: Add a card still opens while the tour runs.
        await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
        await settle();
        expect(document.querySelector('[data-testid="add-card-sheet"]')).not.toBeNull();
    });

    it('Got it: one layout write, the default list less Welcome (nothing added), the account\'s record "skipped" (1.4.7 Not now\'s), the tile gone', async () => {
        await render();
        const from = node.requests.length;
        await act(async () => { (document.querySelector('[data-testid="home-start-skip"]') as HTMLElement).click(); });
        await settle(20);
        const posts = prefsPosts(from).map(r => JSON.parse(r.body).preferences);
        const layoutWrite = posts.find(p => 'home.layout' in p);
        expect(layoutWrite['home.layout'].cards.map((c: { id: string }) => c.id)).toEqual([...HOME_STARTER_SET]);
        expect(posts.find(p => 'tour' in p)?.tour).toMatchObject({ v: 1, state: 'skipped' });
        expect(cards()).not.toContain('start');
        expect(cards()).toEqual(expect.arrayContaining(['steps', 'market', 'events']));
    });

    it('the last step offers no chips; Done removes Welcome, adds nothing and writes "done"', async () => {
        await render();
        // DESIGN-home-default-fable.md §2.3: Home already holds the default list. The bar's chip row is gone (D2): Home
        // lends the bar only the end and Take the tour again, nothing that adds a card.
        expect(Object.keys(tourStore.tourHome()!).sort()).toEqual(['end', 'restart']);
        const from = node.requests.length;
        await act(async () => { tourStore.tourHome()!.end('done'); });
        await settle(20);
        const posts = prefsPosts(from).map(r => JSON.parse(r.body).preferences);
        expect(posts.find(p => 'home.layout' in p)['home.layout'].cards.map((c: { id: string }) => c.id)).toEqual([...HOME_STARTER_SET]);
        expect(posts.find(p => 'tour' in p)?.tour).toMatchObject({ v: 1, state: 'done' });
        expect(cards()).not.toContain('start');
    });

    it('the account says the tour is done (another device): no card, the starter set; a member with a saved Home sees no change', async () => {
        node.answer = { ...newcomer(), me: { ...newcomer().me!, tour: { v: 1, state: 'done', at: iso(Date.now() - H) } } };
        await render();
        expect(cards()).not.toContain('start');
        expect(cards()).toEqual(expect.arrayContaining(['steps', 'market']));
        act(() => root?.unmount());
        host?.remove();
        const saved = localMember();
        const { tour: _t, ...me } = saved.me!;
        node.answer = { ...saved, me };
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(node.answer.layout));
        await render();
        expect(cards()).not.toContain('start');
        expect(cards()).toEqual(expect.arrayContaining(['steps', 'market', 'events', 'joined', 'pulse']));
    });

    it('a Skip made offline is kept on the phone and sent on the next Home open', async () => {
        await render();
        node.down = true;
        await act(async () => { (document.querySelector('[data-testid="home-start-skip"]') as HTMLElement).click(); });
        await settle(20);
        expect(await tourStore.pendingTourRecord(who.identity.publicKey)).toMatchObject({ state: 'skipped' });
        act(() => root?.unmount());
        host?.remove();
        node.down = false;
        const from = node.requests.length;
        await render();
        await settle(20);
        expect(prefsPosts(from).map(r => JSON.parse(r.body).preferences).some(p => p.tour?.state === 'skipped')).toBe(true);
        expect(await tourStore.pendingTourRecord(who.identity.publicKey)).toBeNull();
    });

    /** A member whose Home is saved (on the phone too) and whose tour ended. */
    const settled = (state: 'done' | 'skipped') => {
        const saved = localMember();
        node.answer = { ...saved, me: { ...saved.me!, tour: { v: 1, state, at: iso(Date.now() - H) } } };
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(node.answer.layout));
    };

    // DESIGN-home-default-fable.md §2.3 (slice D2): Welcome leaves when the tour is done or Not now and is never drawn after,
    // so the picker no longer offers it then (review B2's "drawn, as the picker says" holds the other way round: what the
    // picker offers is what is drawn). "Take the tour again" in Settings is the way back to the tour.
    for (const state of ['done', 'skipped'] as const) {
        it(`tour ${state}, Home saved: the picker offers no Welcome, as it would never be drawn`, async () => {
            settled(state);
            await render();
            expect(cards()).not.toContain('start');
            await act(async () => { (document.querySelector('[data-testid="home-add-card"]') as HTMLElement).click(); });
            await settle(2);
            expect(document.querySelector('[data-testid="add-card-sheet"]')).not.toBeNull();
            expect(byLabel('Add Welcome to Home')).toBeNull();
            expect(byLabel('Add Getting started to Home')).toBeNull();
            expect(byLabel('Add Coming up to Home') ?? byLabel('Add The Pulse to Home')).toBeDefined();
        });
    }

    // DESIGN-onboarding-home-landing-fable.md §4.2 (slice S5): after seven days the tile folds to one band with its ×, never
    // gone without the member's tap; the band opens the tile again, and its × is Got it.
    it('a newcomer 8 days in who never tapped Got it: the tile folded to one band on top, the rest of the default list as it was', async () => {
        node.answer = { ...newcomer(), me: { ...newcomer().me!, joinedAt: iso(Date.now() - 8 * 24 * H) } };
        await render();
        expect(cards()).toEqual(['start', ...NEWCOMER_DRAWN]);
        expect(document.querySelector('[data-testid="home-welcome-band-open"]')!.textContent).toBe('Welcome to BeanPool ›');
        expect(document.querySelector('[data-testid="home-welcome-title"]')).toBeNull();
        expect(byLabel('Put the welcome away')).not.toBeNull();
        // The band opens the full tile in place; nothing is written by it.
        const from = node.requests.length;
        await act(async () => { (document.querySelector('[data-testid="home-welcome-band-open"]') as HTMLElement).click(); });
        await settle();
        expect(document.querySelector('[data-testid="home-welcome-title"]')).not.toBeNull();
        expect(prefsPosts(from)).toEqual([]);
        // Inside the seven days it is the full tile.
        act(() => root?.unmount());
        host?.remove();
        node.answer = { ...newcomer(), me: { ...newcomer().me!, joinedAt: iso(Date.now() - 6 * 24 * H) } };
        await render();
        expect(cards()[0]).toBe('start');
        expect(document.querySelector('[data-testid="home-welcome-title"]')).not.toBeNull();
    });

    it("the band's × is Got it: the account's record 'skipped', the tile gone", async () => {
        node.answer = { ...newcomer(), me: { ...newcomer().me!, joinedAt: iso(Date.now() - 9 * 24 * H) } };
        await render();
        const from = node.requests.length;
        await act(async () => { byLabel('Put the welcome away')!.click(); });
        await settle(20);
        expect(prefsPosts(from).map(r => JSON.parse(r.body).preferences).find(p => 'tour' in p)?.tour).toMatchObject({ v: 1, state: 'skipped' });
        expect(cards()).not.toContain('start');
    });

    it("BeanPool's part once per phone: a second community on this phone draws no tile; the first keeps it", async () => {
        // The mark names another community: this one leaves BeanPool's part out.
        mem.store.set(homeWelcomePartStoreKey(who.identity.publicKey), JSON.stringify({ v: 1, where: 'hilltop.example', at: iso(Date.now() - H) }));
        await render();
        expect(cards()).toEqual(NEWCOMER_DRAWN);
        act(() => root?.unmount());
        host?.remove();
        // No mark yet: this community draws it and the mark then names it.
        mem.store.delete(homeWelcomePartStoreKey(who.identity.publicKey));
        await render();
        await settle(5);
        expect(cards()[0]).toBe('start');
        const mark = JSON.parse(mem.store.get(homeWelcomePartStoreKey(who.identity.publicKey))!);
        expect(mark).toMatchObject({ v: 1 });
        expect(mark.where).not.toBe('hilltop.example');
        // Opened again: the mark is its own, so the tile stays.
        act(() => root?.unmount());
        host?.remove();
        await render();
        expect(cards()[0]).toBe('start');
    });

    // Slice S7 (DESIGN-onboarding-home-landing-fable.md §4.1 item 2): whose invite brought them moved from BeanPool's tile to
    // the community's welcome card under it, with the same words and the same "Say hello ›".
    it('the community\'s welcome under the tile says who invited them, and "Say hello ›" opens the chat with that person', async () => {
        const inviter = 'aa'.repeat(32);
        node.answer = { ...newcomer(), me: { ...newcomer().me!, invitedBy: { key: inviter, name: 'Ana' } } };
        await render();
        const tile = document.querySelector('[data-testid="home-card-start"]')!;
        const welcome = document.querySelector('[data-testid="home-welcome-community"]')!;
        expect(tile.textContent).not.toContain('Ana invited you.');
        expect(document.querySelector('[data-testid="home-welcome-community-inviter"]')!.textContent).toBe('Ana invited you.');
        expect(document.querySelector('[data-testid="home-welcome-community-hello"]')!.textContent).toBe('Say hello ›');
        expect(welcome.contains(byLabel('Say hello to Ana'))).toBe(true);
        await act(async () => { (document.querySelector('[data-testid="home-welcome-community-hello"]') as HTMLElement).click(); });
        await settle(3);
        expect(dmStarts).toEqual([[who.identity.publicKey, inviter]]);
        expect(nav.router.push).toHaveBeenCalledWith('/chat/dm-with-inviter');
    });

    it('an owner alone on a new community: "You\'re the first one here." with Invite someone, in place of an inviter, on the community\'s welcome', async () => {
        const a = newcomer();
        node.answer = { ...a, me: { ...a.me!, invitedBy: null }, cards: { ...a.cards, community: { name: 'Mullumbimby', members: 1 } } };
        await render();
        expect(document.querySelector('[data-testid="home-welcome-community-first"]')!.textContent).toBe("You're the first one here.");
        expect(document.querySelector('[data-testid="home-welcome-community-hello"]')).toBeNull();
        expect(document.querySelector('[data-testid="home-card-start"]')!.textContent).not.toContain("You're the first one here.");
        await act(async () => { (document.querySelector('[data-testid="home-welcome-community-invite"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/people', params: { view: 'invites' } });
    });

    it('Take the tour again (the "?"): writes "open" to the account, puts the card back on top, starts at step 1 (review B4)', async () => {
        settled('done');
        await render();
        expect(cards()).not.toContain('start');
        const from = node.requests.length;
        await act(async () => { tourStore.tourHome()!.restart!(); });
        await settle(4);
        expect(prefsPosts(from).map(r => JSON.parse(r.body).preferences).some(p => p.tour?.state === 'open')).toBe(true);
        // Inside the member's first seven days (this one joined 3 days ago), before the account's answer says "open".
        expect(cards()[0]).toBe('start');
        expect(tourStore.currentTour()).toMatchObject({ publicKey: who.identity.publicKey, step: 0 });
    });

    it('Take the tour again after the first week: the tour starts, and no Welcome is added (it would not be drawn)', async () => {
        settled('done');
        node.answer = { ...node.answer, me: { ...node.answer.me!, joinedAt: iso(Date.now() - 30 * 24 * H) } };
        await render();
        const from = node.requests.length;
        await act(async () => { tourStore.tourHome()!.restart!(); });
        await settle(4);
        expect(tourStore.currentTour()).toMatchObject({ publicKey: who.identity.publicKey, step: 0 });
        expect(cards()).not.toContain('start');
        const layouts = prefsPosts(from).map(r => JSON.parse(r.body).preferences).filter(p => 'home.layout' in p);
        expect(layouts.every(p => !p['home.layout'].cards.some((c: { type: string }) => c.type === 'start'))).toBe(true);
    });

    // The card counts the tour's steps as the tab layout builds it: on the worldwide community with its showcase on,
    // the Ledger tab shows, so the tour has its Commons and Ledger steps (8, not 6) (scratch/reviews/sonnet-1857-sync-check.md).
    for (const showcase of [true, false]) {
        it(`a tour left at step 8 on the worldwide community, showcase ${showcase ? 'on: picked up at step 8' : 'off: held at its 6 steps'}`, async () => {
            const base = everyCard('global', 1);
            const { tour: _t, ...me } = base.me!;
            node.answer = { ...base, me, layout: null, features: { ...base.features, showcase } };
            mem.store.set(`beanpool_tour_progress_${who.identity.publicKey}`, JSON.stringify({ v: 1, step: 7, startedAt: iso(Date.now() - H) }));
            await render();
            // The default list under the pinned Find your community (DESIGN-home-default-fable.md §2.9): nothing folds behind Welcome.
            expect(cards()).toEqual(['needs', 'find', 'start', 'steps', 'market', 'events', 'pulse', 'groups', 'notices', 'joined', 'tips', 'community']);
            const step = showcase ? 7 : 5;
            expect(document.querySelector('[data-testid="home-start-look"]')!.textContent).toBe(`Pick up the tour at step ${step + 1} ›`);
            await act(async () => { (document.querySelector('[data-testid="home-start-look"]') as HTMLElement).click(); });
            await settle();
            expect(tourStore.currentTour()).toMatchObject({ publicKey: who.identity.publicKey, step });
        });
    }
});

// Where Beans are previewed (the worldwide community with its showcase on), Home's Your Beans card (scratch/global-node/
// DESIGN-global-showcase-fable.md §1 row 1): "hideable, default-on for new members like steps" — its own card, which only
// its own "Hide this card" puts away. It rode inside First steps before, and went whenever First steps did.
describe('the Your Beans card where Beans are previewed: its own card, put away only by its own Hide', () => {
    const showcase = (): HomeAnswer => { const base = everyCard('global', 1); return { ...base, features: { ...base.features, showcase: true } }; };
    const beansCard = () => document.querySelector('[data-testid="home-card-beans-preview"]');
    beforeEach(() => { mem.store.set(homeHintStoreKey(who.identity.publicKey), '1'); });

    it('sits right under First steps while that is up', async () => {
        node.answer = showcase();
        await render();
        const ids = cards();
        expect(ids).toContain('steps');
        expect(ids[ids.indexOf('steps') + 1]).toBe('beans-preview');
    });

    it('stays when First steps is removed through its "…" menu', async () => {
        node.answer = showcase();
        await render();
        await removeVia('steps');
        expect(cards()).not.toContain('steps');
        expect(beansCard()).not.toBeNull();
    });

    it('stays when the node sends no First steps (every line done, or past its days)', async () => {
        const a = showcase();
        node.answer = { ...a, cards: { ...a.cards, steps: undefined } };
        await render();
        expect(cards()).not.toContain('steps');
        expect(beansCard()).not.toBeNull();
    });

    it('its own Hide puts it away and First steps stays; on the next visit it never shows, not for a frame', async () => {
        node.answer = showcase();
        await render();
        await act(async () => { byLabel('Hide this card: Your Beans')!.click(); });
        await settle();
        expect(beansCard()).toBeNull();
        expect(cards()).toContain('steps');
        act(() => root?.unmount());
        host?.remove();
        let seen = false;
        const watch = new MutationObserver(() => { if (document.querySelector('[data-testid="home-card-beans-preview"]')) seen = true; });
        watch.observe(document.body, { childList: true, subtree: true });
        await render();
        watch.disconnect();
        expect(seen).toBe(false);
        expect(cards()).toContain('steps');
    });

    // A newcomer's global Home is the default list under Find your community (DESIGN-home-default-fable.md §2.9), and the
    // example still waits in the tour's Ledger step while Welcome is up (DESIGN-getting-started-fable.md pick 10). Skip brings it.
    it('a newcomer on the worldwide community: none while Welcome is up; Skip brings it, under First steps', async () => {
        const a = showcase();
        const { tour: _t, ...me } = a.me!;
        node.answer = { ...a, me, layout: null };
        mem.store.delete(homeLayoutStoreKey(who.identity.publicKey, NODE));
        tourStore.closeTour();
        await render();
        expect(cards().slice(0, 3)).toEqual(['needs', 'find', 'start']);
        expect(cards()).toContain('steps');
        expect(beansCard()).toBeNull();
        await act(async () => { (document.querySelector('[data-testid="home-start-skip"]') as HTMLElement).click(); });
        await settle(20);
        const ids = cards();
        expect(ids).not.toContain('start');
        expect(ids[ids.indexOf('steps') + 1]).toBe('beans-preview');
    });

    it('no such card on a local community, nor on the worldwide one with its showcase off', async () => {
        node.answer = everyCard('local', 1);
        await render();
        expect(beansCard()).toBeNull();
        act(() => root?.unmount());
        host?.remove();
        node.answer = everyCard('global', 1);
        await render();
        expect(cards()).toContain('steps');
        expect(beansCard()).toBeNull();
    });
});

// ── Home in the member's language (words slice S3, first lane) ────────────────────────────────────────────────────────
/**
 * In the pseudo-locale every sentence is accented, padded and bracketed (`[Ĥöɱé~]`), so any word drawn or said to a screen
 * reader with letters outside a bracket bypassed t(). What others wrote is shown as written and never translated: member
 * content (titles, names, places, a search's words) and, until the server's own words are translated (slice S4), the
 * node's sentences in its answer (a Needs you line's label, a notice's line, a level's name).
 */
describe('Home in the pseudo-locale: every word on it came through t() (words S3a)', () => {
    afterEach(() => setLanguage('en'));

    async function renderIn(lang: UiLang) {
        host = document.createElement('div');
        document.body.appendChild(host);
        root = createRoot(host);
        await act(async () => {
            root!.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: lang }, createElement(HomeScreen)) as unknown as Parameters<Root['render']>[0]);
        });
        await settle();
    }
    const OTHERS_KEYS = new Set(['title', 'name', 'place', 'callsign', 'label', 'line', 'tier', 'q']);
    function writtenByOthers(answer: unknown, extra: string[] = []): string[] {
        const out = new Set<string>(extra);
        const walk = (v: unknown, key?: string) => {
            if (typeof v === 'string') { if (key && OTHERS_KEYS.has(key) && /\p{L}/u.test(v)) out.add(v); return; }
            if (Array.isArray(v)) { v.forEach(x => walk(x, key)); return; }
            if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
        };
        walk(answer);
        // The Market's own example listings (mocked above: components/ExampleListings.tsx is the Market's, not Home's).
        out.add('Examples of what people post');
        return [...out].sort((a, b) => b.length - a.length);
    }
    /** Every text on screen, screen-reader label and announcement with letters outside a pseudo-locale bracket. */
    function bypassing(others: string[]): string[] {
        const out: string[] = [];
        const check = (text: string | null | undefined, where: string) => {
            if (!text) return;
            // Innermost brackets first: a translated sentence can hold another as a value ("[[Ƒööđ~], ñöţ šţāŕŕéđ~]").
            let rest = text;
            for (let was = ''; was !== rest;) { was = rest; rest = rest.replace(/\[[^[\]]*\]/g, ''); }
            for (const o of others) rest = rest.split(o).join('');
            if (/\p{L}/u.test(rest)) out.push(`${where}: ${JSON.stringify(text)}`);
        };
        const walker = document.createTreeWalker(host!, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) check(n.nodeValue, 'text');
        for (const e of Array.from(host!.querySelectorAll('[aria-label]'))) check(e.getAttribute('aria-label'), 'label');
        for (const [said] of vi.mocked(AccessibilityInfo.announceForAccessibility).mock.calls) check(said, 'said');
        return [...new Set(out)];
    }
    const pseudoText = () => {
        const walker = document.createTreeWalker(host!, NodeFilter.SHOW_TEXT);
        let n = 0;
        for (let x = walker.nextNode(); x; x = walker.nextNode()) if (/^\[.*\]$/s.test(x.nodeValue ?? '')) n += 1;
        return n;
    };
    const click = async (sel: string) => {
        const el = document.querySelector(sel) as HTMLElement | null;
        expect(el, sel).not.toBeNull();
        await act(async () => { el!.click(); });
        await settle(3);
    };

    for (const [name, make] of [
        ['a local member with every card (first branches)', () => everyCard('local', 1)],
        ['a local member with every card (other branches)', () => everyCard('local', 2)],
        ['a member of the worldwide community with every card it sends', () => everyCard('global', 1)],
        ['a new local member: First steps, tips, interests, the Market, Who joined, the Pulse, Beans', () => localMember()],
        ['a new member of the worldwide community: Find your community, the global First steps, the limits', () => globalMember(3)],
    ] as const) {
        it(`${name}: every card's words, captions, links and screen-reader labels`, async () => {
            node.answer = make();
            mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(node.answer.layout));
            vi.mocked(AccessibilityInfo.announceForAccessibility).mockClear();
            await renderIn('xx');
            expect(cards().length).toBeGreaterThan(5);
            expect(pseudoText()).toBeGreaterThan(20);
            expect(bypassing(writtenByOthers(node.answer))).toEqual([]);
        });
    }

    it("a newcomer's Getting started card", async () => {
        const a = localMember();
        const { tour: _t, ...me } = a.me!;
        node.answer = { ...a, me, layout: null };
        mem.store.delete(homeLayoutStoreKey(who.identity.publicKey, NODE));
        tourStore.closeTour();
        await renderIn('xx');
        expect(cards()).toContain('start');
        expect(bypassing(writtenByOthers(node.answer))).toEqual([]);
    });

    it('the menus and sheets: a card\'s "…", Arrange, Add a card, a saved search\'s settings; and what a Remove says', async () => {
        node.answer = localMember();
        vi.mocked(AccessibilityInfo.announceForAccessibility).mockClear();
        await renderIn('xx');
        const others = writtenByOthers(node.answer, ['eggs']);
        await click('[data-testid="home-card-events-menu"]');
        expect(document.querySelector('[data-modal]')).not.toBeNull();
        expect(bypassing(others)).toEqual([]);
        await click('[data-testid="home-menu-remove"]');
        expect(vi.mocked(AccessibilityInfo.announceForAccessibility).mock.calls.length).toBeGreaterThan(0);
        expect(bypassing(others)).toEqual([]);
        await click('[data-testid="home-arrange-open"]');
        expect(document.querySelector('[data-testid="home-arrange-done"]')).not.toBeNull();
        expect(bypassing(others)).toEqual([]);
        await click('[data-testid="home-arrange-done"]');
        await click('[data-testid="home-add-card"]');
        expect(document.querySelector('[data-modal]')).not.toBeNull();
        expect(bypassing(others)).toEqual([]);
        await click('[data-testid="add-card-search-add"]');
        await settle(5);
        expect(document.querySelector('[data-testid="card-settings-sheet"]')).not.toBeNull();
        expect(bypassing(others)).toEqual([]);
    });

    it('the sun and moon card', async () => {
        const now = Date.now();
        const base = localMember();
        const layout = { v: 2 as const, cards: [{ id: 'sky', type: 'sky' }, { id: 'steps', type: 'steps' }], dismissed: {}, updatedAt: iso(now - 72 * H) };
        node.answer = { ...base, layout, cards: { ...base.cards, community: { ...base.cards.community!, place: { lat: -28.55, lng: 153.5 } } } };
        mem.store.set(homeLayoutStoreKey(who.identity.publicKey, NODE), JSON.stringify(layout));
        await renderIn('xx');
        expect(cards()).toContain('sky');
        expect(bypassing(writtenByOthers(node.answer))).toEqual([]);
    });

    for (const [name, arrange] of [
        ['members only', () => { node.status = 403; }],
        ['the server needs an update', () => { node.status = 404; }],
        ['no answer yet', () => { node.hang = true; }],
        ['no connection', () => { node.down = true; }],
        ['no community', () => { mem.store.delete('beanpool_anchor_url'); }],
    ] as const) {
        it(`with no Home to draw (${name}): what it says, and its buttons`, async () => {
            mem.store.delete(homeLayoutStoreKey(who.identity.publicKey, NODE));
            arrange();
            await renderIn('xx');
            expect(pseudoText()).toBeGreaterThan(1);
            expect(bypassing(writtenByOthers(null))).toEqual([]);
        });
    }

    it('in English, nothing is bracketed (t() returns the sentence it is given)', async () => {
        node.answer = everyCard('local', 1);
        await renderIn('en');
        expect(pseudoText()).toBe(0);
        expect(document.body.textContent).toContain('New in the Market');
    });

    // Sweep B18 T6: a Decision to forgive a debt is worded from the figures its row carries (core decisionShownTitle), never
    // from its stored title, which is the English copy (here a stale one); a member's own Decision's title stays as written.
    const STORED_DEBT_TITLE = 'Forgive a debt of 1 Bean';
    const withDebtDecision = () => {
        const base = localMember();
        const now = Date.now();
        return { ...base, cards: { ...base.cards, decide: { open: 2, soonestClosesAt: iso(now + 9 * H), polls: 0, pollsMore: false, poll: null, items: [
            { id: 'd-debt', title: STORED_DEBT_TITLE, closesAt: iso(now + 9 * H), voted: false, effect: 'forgive_debt', params: { owed_c: 15000, repaid_c: 5000 } },
            { id: 'd-roof', title: 'Fix the hall roof', closesAt: iso(now + 10 * H), voted: true },
        ] } } };
    };
    for (const lang of ['en', 'xx'] as const) {
        it(`the Decide card's debt Decision is worded from its figures (${lang}), a member's own title as written`, async () => {
            node.answer = withDebtDecision();
            mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
            await renderIn(lang);
            const card = host!.querySelector('[data-testid="home-card-decide"]')!;
            const debtRow = host!.querySelector('[data-testid="home-decide-d-debt"]')!;
            expect(card.textContent).toContain('Fix the hall roof');
            expect(card.textContent).not.toContain(STORED_DEBT_TITLE);
            if (lang === 'en') {
                expect(debtRow.textContent).toContain('Forgive a debt of 100 Beans');
                expect(debtRow.getAttribute('aria-label')).toMatch(/^Forgive a debt of 100 Beans\. /);
            } else {
                expect(card.textContent).not.toContain('Forgive a debt');
                // Every title in the answer is others' words to the sweep above; the debt's stored English title is not.
                expect(bypassing(writtenByOthers(node.answer).filter(o => o !== STORED_DEBT_TITLE))).toEqual([]);
            }
        });
    }
});

describe('Home slice W5: the phone draws the cards\' real content (at 320 x 569 dp and 1.3x text)', () => {
    it('deals card: draws up to 3 deal rows with title, counterparty, waiting status and relative time, and All deals link', async () => {
        const now = Date.now();
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                deals: {
                    open: 2,
                    waiting: 1,
                    waitingOnMe: null,
                    items: [
                        { txId: 't1', postId: 'p1', title: 'Sourdough', with: 'Ana', waitsOnMe: true, at: iso(now - 2 * H) },
                        { txId: 't2', postId: 'p2', title: 'Mend clothes', with: 'Kofi', waitsOnMe: false, at: iso(now - 24 * H) },
                    ],
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        expect(document.querySelector('[data-testid="home-card-deals"]')).not.toBeNull();
        expect(document.querySelector('[data-testid="home-deal-t1"]')).not.toBeNull();
        expect(document.querySelector('[data-testid="home-deal-t2"]')).not.toBeNull();
        expect(document.querySelector('[data-testid="home-deal-t1"]')!.textContent).toContain('Sourdough · with Ana');
        expect(document.querySelector('[data-testid="home-deal-t1"]')!.textContent).toContain('waiting on you');
        expect(document.querySelector('[data-testid="home-deal-t2"]')!.textContent).toContain('Mend clothes · with Kofi');
        expect(document.querySelector('[data-testid="home-deal-t2"]')!.textContent).toContain('waiting on them');
        expect(document.querySelector('[data-testid="home-deals-all"]')).not.toBeNull();

        // Tapping deal row opens the deal
        Object.values(nav.router).forEach(f => f.mockClear());
        await act(async () => { (document.querySelector('[data-testid="home-deal-t1"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/post/[id]', params: { id: 'p1', txId: 't1' } });

        // Tapping All deals opens deals tab in market
        Object.values(nav.router).forEach(f => f.mockClear());
        await act(async () => { (document.querySelector('[data-testid="home-deals-all"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/market', params: { tab: 'deals' } });
    });

    it('enterprise card: draws lifecycle, balance & keepers, month figures, latest line, and requests waiting', async () => {
        const now = Date.now();
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                enterprise: {
                    id: 'ent1',
                    name: 'Riverside Ceramics',
                    requests: 3,
                    others: 0,
                    lifecycle: 'ongoing',
                    keepers: 3,
                    balance_c: 34000,
                    month: { trades: 5, in_c: 12000, out_c: 6000 },
                    latest: { amount_c: 1200, at: iso(now - 2 * H), kind: 'member', who: 'Ana' },
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const card = document.querySelector('[data-testid="home-card-enterprise"]')!;
        expect(card).not.toBeNull();
        expect(card.textContent).toContain('Riverside Ceramics · enterprise');
        expect(card.textContent).toContain('Balance 340 Beans · 3 keepers');
        expect(card.textContent).toContain('This month: 5 trades · 120 in · 60 out');
        expect(card.textContent).toContain('Latest: +12 Beans from Ana');
        expect(card.textContent).toContain('3 requests to approve');

        // Requests row opens manage
        Object.values(nav.router).forEach(f => f.mockClear());
        await act(async () => { (document.querySelector('[data-testid="home-enterprise-requests"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/treasury-manage', params: { publicKey: 'ent1', name: 'Riverside Ceramics' } });
    });

    it('enterprise card: latest line shows "to {who}" when amount is negative', async () => {
        const now = Date.now();
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                enterprise: {
                    id: 'ent1',
                    name: 'Riverside Ceramics',
                    requests: 0,
                    others: 0,
                    lifecycle: 'ongoing',
                    keepers: 2,
                    balance_c: 20000,
                    latest: { amount_c: -2000, at: iso(now - 2 * H), kind: 'member', who: 'Ana' },
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const card = document.querySelector('[data-testid="home-card-enterprise"]')!;
        expect(card.textContent).toContain('Latest: −20 Beans to Ana');
    });

    it('enterprise card: latest line names the Commons when who is null and kind is commons', async () => {
        const now = Date.now();
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                enterprise: {
                    id: 'ent1',
                    name: 'Riverside Ceramics',
                    requests: 0,
                    others: 0,
                    keepers: 2,
                    balance_c: 18000,
                    latest: { amount_c: -500, at: iso(now - 1 * H), kind: 'commons', who: null },
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const card = document.querySelector('[data-testid="home-card-enterprise"]')!;
        expect(card.textContent).toContain('Latest: −5 Beans to the Commons');
    });

    it('enterprise card: latest line names a deal when who is null and kind is deal', async () => {
        const now = Date.now();
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                enterprise: {
                    id: 'ent1',
                    name: 'Riverside Ceramics',
                    requests: 0,
                    others: 0,
                    keepers: 2,
                    balance_c: 23000,
                    latest: { amount_c: 5000, at: iso(now - 30 * 60_000), kind: 'deal', who: null },
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const card = document.querySelector('[data-testid="home-card-enterprise"]')!;
        expect(card.textContent).toContain('Latest: +50 Beans from a deal');
    });

    it('decide card: draws open decisions with closesIn and voting status, poll, and Decide link', async () => {
        const now = Date.now();
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                decide: {
                    open: 1,
                    soonestClosesAt: iso(now + 9 * H),
                    polls: 1,
                    pollsMore: false,
                    items: [
                        { id: 'd1', title: 'Compost bay', closesAt: iso(now + 9 * H), voted: false },
                    ],
                    poll: { id: 'poll1', title: 'Market on Sundays?', closesAt: iso(now + 24 * H) },
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const card = document.querySelector('[data-testid="home-card-decide"]')!;
        expect(card).not.toBeNull();
        expect(card.textContent).toContain('Compost bay');
        expect(card.textContent).toContain('Not yet');
        expect(card.textContent).toContain('Poll: Market on Sundays?');
        expect(document.querySelector('[data-testid="home-decide-all"]')).not.toBeNull();
        expect(document.querySelector('[data-testid="home-decide-d1"]')!.getAttribute('aria-label')).toBe('Compost bay. closes in 8 hours, Not yet. Opens Decide.');
        expect(document.querySelector('[data-testid="home-decide-poll"]')!.getAttribute('aria-label')).toBe(`Poll: Market on Sundays? Closes ${formatDate(new Date(now + 24 * H), 'day-month')}. Opens the poll.`);

        // Tapping decision opens Commons -> Decide
        Object.values(nav.router).forEach(f => f.mockClear());
        await act(async () => { (document.querySelector('[data-testid="home-decide-d1"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/projects', params: { section: 'decide' } });

        // Tapping poll opens poll post
        Object.values(nav.router).forEach(f => f.mockClear());
        await act(async () => { (document.querySelector('[data-testid="home-decide-poll"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/post/[id]', params: { id: 'poll1' } });
    });

    it('decide card: draws "N polls open" line and links to Market Polls when more than one poll is open alongside first poll', async () => {
        const now = Date.now();
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                decide: {
                    open: 1,
                    soonestClosesAt: iso(now + 9 * H),
                    polls: 3,
                    pollsMore: false,
                    items: [
                        { id: 'd1', title: 'Compost bay', closesAt: iso(now + 9 * H), voted: false },
                    ],
                    poll: { id: 'poll1', title: 'Market on Sundays?', closesAt: iso(now + 24 * H) },
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const card = document.querySelector('[data-testid="home-card-decide"]')!;
        expect(card).not.toBeNull();
        expect(card.textContent).toContain('Poll: Market on Sundays?');
        expect(card.textContent).toContain('3 polls open');

        const pollsRow = document.querySelector('[data-testid="home-decide-polls"]') as HTMLElement;
        expect(pollsRow).not.toBeNull();
        expect(pollsRow.getAttribute('aria-label')).toBe('3 polls open. Opens the polls, in the Market.');

        Object.values(nav.router).forEach(f => f.mockClear());
        await act(async () => { pollsRow.click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/market', params: { filter: 'polls' } });
    });

    it('groups card: draws each group\'s last line, and a locked group line opens the chat', async () => {
        const now = Date.now();
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                groups: {
                    total: 2,
                    items: [
                        {
                            id: 'g1', kind: 'group', name: 'Garden Group', unread: 4, muted: false,
                            last: { who: 'Ana', at: iso(now - 2 * H), text: 'Who has a ladder?' },
                        },
                        {
                            id: 'g2', kind: 'group', name: 'Secret Group', unread: 0, muted: false,
                            last: { who: 'Kofi', at: iso(now - 1 * H), text: '🔒 Message', locked: { ciphertext: 'c', nonce: 'n', metadata: null } },
                        },
                    ],
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const card = document.querySelector('[data-testid="home-card-groups"]')!;
        expect(card).not.toBeNull();
        expect(card.textContent).toContain('Garden Group · 4 new');
        expect(card.textContent).toContain('Ana');
        expect(card.textContent).toContain('Who has a ladder?');
        expect(card.textContent).toContain('Secret Group · quiet');
        expect(card.textContent).toContain('🔒 Message');

        // A locked group line opens the chat
        Object.values(nav.router).forEach(f => f.mockClear());
        await act(async () => { (document.querySelector('[data-testid="home-group-g2"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: 'g2', group: '1' } });
    });

    it('beans card: draws balance, room, this month trades/in/out, and tier badge', async () => {
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                beans: {
                    balance_c: -3500,
                    room_c: 16500,
                    tier: 'Resident',
                    activated: true,
                    frozen: false,
                    month: { trades: 3, in_c: 4000, out_c: 2500, fees_c: 0, more: false },
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const card = document.querySelector('[data-testid="home-card-beans"]')!;
        expect(card).not.toBeNull();
        expect(card.textContent).toContain('−35 Beans · room to spend 165');
        expect(card.textContent).toContain('This month: 3 trades · 40 in · 25 out');
        expect(card.textContent).toContain('Resident');
    });

    it('beans card: shows partial indicator when month.more is set so partial totals are never presented as complete', async () => {
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                beans: {
                    balance_c: 15000,
                    room_c: 25000,
                    tier: 'Resident',
                    activated: true,
                    frozen: false,
                    month: { trades: 200, in_c: 120000, out_c: 80000, fees_c: 0, more: true },
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const card = document.querySelector('[data-testid="home-card-beans"]')!;
        expect(card).not.toBeNull();
        expect(card.textContent).toContain('This month so far: 200 trades · 1,200 in · 800 out');
    });

    it('community card: draws narrow rows on local community (members/joined, trades/commons, listings/events)', async () => {
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                community: {
                    name: 'Mullumbimby',
                    members: 81,
                    joined7d: 4,
                    tradesThisMonth: 23,
                    commonsPot_c: 31000,
                    listings: 37,
                    eventsSoon: 3,
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const card = document.querySelector('[data-testid="home-card-community"]')!;
        expect(card).not.toBeNull();
        expect(card.textContent).toContain('81 members · 4 joined this week');
        expect(card.textContent).toContain('23 trades this month · Commons pot 310 Beans');
        expect(card.textContent).toContain('37 listings · 3 events coming up');
    });

    it('pulse card: draws up to 4 items with publishedAt formatted in relative time', async () => {
        const now = Date.now();
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                pulse: {
                    items: [
                        { id: 'q1', title: 'Post 1', thumbnailUrl: null, platform: 'youtube', callsign: 'Studio A', category: 'art', url: null, publishedAt: iso(now - 3 * H) },
                        { id: 'q2', title: 'Post 2', thumbnailUrl: null, platform: 'youtube', callsign: 'Studio B', category: 'music', url: null, publishedAt: iso(now - 5 * H) },
                        { id: 'q3', title: 'Post 3', thumbnailUrl: null, platform: 'youtube', callsign: 'Studio C', category: 'food', url: null, publishedAt: iso(now - 24 * H) },
                        { id: 'q4', title: 'Post 4', thumbnailUrl: null, platform: 'youtube', callsign: 'Studio D', category: 'eco', url: null, publishedAt: iso(now - 48 * H) },
                    ],
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const card = document.querySelector('[data-testid="home-card-pulse"]')!;
        expect(card).not.toBeNull();
        expect(document.querySelector('[data-testid="home-pulse-q1"]')).not.toBeNull();
        expect(document.querySelector('[data-testid="home-pulse-q2"]')).not.toBeNull();
        expect(document.querySelector('[data-testid="home-pulse-q3"]')).not.toBeNull();
        expect(document.querySelector('[data-testid="home-pulse-q4"]')).not.toBeNull();
        expect(card.textContent).toContain('by Studio A · 3h ago');
        expect(document.querySelector('[data-testid="home-pulse-q1"]')!.getAttribute('aria-label')).toBe('Post 1, by Studio A, 3h ago. Opens the Pulse.');
    });

    it('deals card: nullable counterparty renders cleanly without "with" and a11y has no double periods', async () => {
        const now = Date.now();
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                deals: {
                    open: 1,
                    waiting: 1,
                    waitingOnMe: null,
                    items: [
                        { postId: 'p1', txId: 't1', title: 'Sourdough', with: null, waitsOnMe: true, at: iso(now - 10 * 60_000) },
                    ],
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const row = document.querySelector('[data-testid="home-deal-t1"]')!;
        expect(row.textContent).toContain('Sourdough');
        expect(row.textContent).not.toContain('with');
        expect(row.getAttribute('aria-label')).toBe('Sourdough. waiting on you · 10m ago. Opens the deal.');
    });

    it('deals card: deleted listing with empty title renders label fallback without dangling with or blank row', async () => {
        const now = Date.now();
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                deals: {
                    open: 2,
                    waiting: 1,
                    waitingOnMe: null,
                    items: [
                        { postId: 'p1', txId: 't1', title: '', with: 'Ana', waitsOnMe: true, at: iso(now - 10 * 60_000) },
                        { postId: 'p2', txId: 't2', title: '', with: null, waitsOnMe: false, at: iso(now - 30 * 60_000) },
                    ],
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const row1 = document.querySelector('[data-testid="home-deal-t1"]')!;
        expect(row1.textContent).toContain('Deal · with Ana');

        const row2 = document.querySelector('[data-testid="home-deal-t2"]')!;
        expect(row2.textContent).toContain('Deal');
    });

    it('enterprise card: omits balance when Beans are disabled', async () => {
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                enterprise: {
                    id: 'ent1',
                    name: 'Riverside Ceramics',
                    requests: 0,
                    others: 0,
                    lifecycle: 'ongoing',
                    keepers: 2,
                    balance_c: undefined,
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const card = document.querySelector('[data-testid="home-card-enterprise"]')!;
        expect(card.textContent).toContain('2 keepers');
        expect(card.textContent).not.toContain('Balance');
        expect(card.textContent).not.toContain('0 Beans');
        const balRow = document.querySelector('[data-testid="home-enterprise-balance"]')!;
        expect(balRow.getAttribute('aria-label')).toBe('2 keepers. Opens the enterprise.');
    });

    it('decide card: omits Decide link when only poll is active, and poll a11y does not duplicate closes', async () => {
        const now = Date.now();
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                decide: {
                    open: 0,
                    soonestClosesAt: null,
                    polls: 1,
                    pollsMore: false,
                    items: [],
                    poll: { id: 'poll1', title: 'Sunday market?', closesAt: iso(now + 24 * H) },
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        expect(document.querySelector('[data-testid="home-decide-poll"]')).not.toBeNull();
        expect(document.querySelector('[data-testid="home-decide-all"]')).toBeNull();
        const pollRow = document.querySelector('[data-testid="home-decide-poll"]')!;
        expect(pollRow.getAttribute('aria-label')).not.toContain('Closes closes');
        expect(pollRow.getAttribute('aria-label')).toContain(`Closes ${formatDate(new Date(now + 24 * H), 'day-month')}`);
        expect(pollRow.getAttribute('aria-label')).toBe(`Poll: Sunday market? Closes ${formatDate(new Date(now + 24 * H), 'day-month')}. Opens the poll.`);
    });

    it('beans card: frozen member sees spending paused warning even when month is present', async () => {
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                beans: {
                    balance_c: 5000,
                    room_c: 10000,
                    tier: 'Resident',
                    activated: true,
                    frozen: true,
                    month: { trades: 2, in_c: 2000, out_c: 1000, fees_c: 0, more: false },
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const card = document.querySelector('[data-testid="home-card-beans"]')!;
        expect(card.textContent).toContain('Spending is paused for now. You can still receive and sell.');
        expect(card.textContent).toContain('This month: 2 trades · 20 in · 10 out');
    });

    it('community card: sole founder sees first-member onboarding prompt', async () => {
        const base = localMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                community: {
                    name: 'New Community',
                    members: 1,
                    joined7d: 1,
                    commonsPot_c: 0,
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const card = document.querySelector('[data-testid="home-card-community"]')!;
        expect(card.textContent).toContain("1 member. You're first. Invite someone.");
        expect(document.querySelector('[data-testid="home-community-row-members"]')).toBeNull();
    });

    it('community card: worldwide community draws directory count on row 2', async () => {
        const base = globalMember();
        node.answer = {
            ...base,
            cards: {
                ...base.cards,
                community: {
                    name: 'The global community',
                    members: 1200,
                    communities: 42,
                    listings: 500,
                },
            },
        };
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
        await render();
        const row2 = document.querySelector('[data-testid="home-community-row-trades"]')!;
        expect(row2).not.toBeNull();
        expect(row2.textContent).toBe('42 communities listed');
    });
});

describe('Home slice 4: a pinned row leads its card with 📌 (DESIGN-pinning-fable.md §2.2; 320 x 569 dp, text at 1.3x)', () => {
    afterEach(() => { scheme.dark = false; });

    for (const dark of [false, true]) {
        it(`${dark ? 'dark' : 'light'}: 📌 before the title of a pinned Offer, event and poll, first in their cards, on no other row`, async () => {
            scheme.dark = dark;
            const now = Date.now();
            const base = localMember();
            node.answer = {
                ...base,
                // The member stars food: the stars would put Garlic first, but a live pin leads.
                me: { ...base.me!, interests: ['food'] },
                cards: {
                    ...base.cards,
                    market: { items: [
                        { id: 'p3', type: 'offer', title: 'Garlic', category: 'food', price_c: 800, photoUrl: null },
                        { id: 'p1', type: 'offer', title: 'Sourdough', category: 'goods', price_c: 1200, photoUrl: null, pinned: true },
                        { id: 'p2', type: 'need', title: 'Help moving a couch', category: 'labour', photoUrl: null },
                    ], total14d: 3, more: false },
                    events: { items: [
                        { id: 'e9', title: 'Winter fair', startsAt: iso(now + 30 * 24 * H), endsAt: null, place: 'Town Hall', rsvp: null, pinned: true },
                        { id: 'e1', title: 'Seed swap', startsAt: iso(now + 24 * H), endsAt: null, place: null, rsvp: null },
                    ], radiusKm: null },
                    decide: {
                        open: 0, soonestClosesAt: null, polls: 2, pollsMore: false, items: [],
                        poll: { id: 'poll1', title: 'Market on Sundays?', closesAt: iso(now + 9 * 24 * H), pinned: true },
                    },
                },
            };
            mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
            await render();
            const text = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.textContent!;
            // The Market card: the pinned Offer first, then the pool as the stars order it.
            expect(marketOrder()).toEqual(['p1', 'p3', 'p2']);
            expect(text('home-market-p1')).toContain('📌 Sourdough');
            expect(text('home-market-p3')).not.toContain('📌');
            expect(text('home-market-p2')).not.toContain('📌');
            // Coming up: the pinned event leads, whatever its date, with the pin before its title.
            const events = Array.from(document.querySelectorAll('[data-testid^="home-event-e"]')).map(e => e.getAttribute('data-testid'));
            expect(events).toEqual(['home-event-e9', 'home-event-e1']);
            expect(text('home-event-e9')).toContain('· 📌 Winter fair, Town Hall');
            expect(text('home-event-e1')).not.toContain('📌');
            // Decide: the first open poll.
            expect(text('home-decide-poll')).toMatch(/^📌 Poll: Market on Sundays\?/);
            // Nothing else is said or drawn: one pin in each of the three cards, none elsewhere.
            expect((document.body.textContent!.match(/📌/g) ?? []).length).toBe(3);
            // A screen reader hears the rows as it did.
            expect(byLabel('Offer: Sourdough. 12 Beans. Goods. Opens the listing.')).not.toBeNull();
            expect(byLabel(`Poll: Market on Sundays? Closes ${formatDate(new Date(now + 9 * 24 * H), 'day-month')}. Opens the poll.`)).not.toBeNull();
        });
    }

    it('an older node sends no field: no pin anywhere', async () => {
        await render();
        expect(document.body.textContent).not.toContain('📌');
    });
});

// ── "What could you offer?" (cold start, slice O2): what Post your first Offer opens ─────────────────────────────────────

describe('What could you offer? (cold start O2): the sheet First steps opens, then the composer', () => {
    const open = async (testId = 'home-step-post-offer') => {
        await act(async () => { (document.querySelector(`[data-testid="${testId}"]`) as HTMLElement).click(); });
        await settle(3);
    };
    const sheet = () => document.querySelector('[data-testid="starter-offers-sheet"]');
    const rowLabels = () => Array.from(document.querySelectorAll('[data-testid^="starter-offer-"]')).map(e => e.getAttribute('aria-label'));
    const withStars = (interests: string[]): HomeAnswer => { const a = localMember(); return { ...a, me: { ...a.me!, interests } }; };
    beforeEach(() => {
        starterWorld.guide = DEFAULT_PRICING_CATALOG;
        starterWorld.opened.length = 0;
        starterWorld.opens = true;
    });

    it('a member who starred nothing sees an hour of help, lend a tool and the garden, each with the community guide\'s figure', async () => {
        await render();
        expect(sheet()).toBeNull();
        await open();
        expect(sheet()).not.toBeNull();
        expect(document.querySelector('[data-testid="starter-offers-title"]')!.textContent).toBe('What could you offer?');
        expect(document.querySelector('[data-testid="starter-offers-note"]')!.textContent).toBe('Pick one. Every word is yours to change before it posts.');
        expect(rowLabels()).toEqual([
            'An hour of help, 25 Beans an hour. Opens a new Offer with this filled in.',
            'Lend a tool, Free. Opens a new Offer with this filled in.',
            'Extra from the garden, 6 Beans. Opens a new Offer with this filled in.',
            'Something else. Opens a blank new Offer.',
        ]);
        // Nothing opened yet, and nothing said as done: a sheet is a door.
        expect(starterWorld.opened).toEqual([]);
        expect(nav.router.push).not.toHaveBeenCalledWith(expect.objectContaining({ pathname: '/new-listing' }));
        expect(document.querySelector('[data-testid="starter-offers-sheet"]')!.textContent).not.toMatch(/posted|sent|saved|published/i);
    });

    it('the rows follow what the member starred, in the order they starred it', async () => {
        node.answer = withStars(['animals', 'transport']);
        await render();
        await open();
        expect(rowLabels().slice(0, 3).map(l => l!.split(',')[0].split('.')[0])).toEqual(['Dog walking', 'A lift into town', 'Pet sitting']);
    });

    it('a row opens the composer with that draft (the door), and the sheet goes; the draft is the row\'s own words, price and category', async () => {
        await render();
        await open();
        await act(async () => { (document.querySelector('[data-testid="starter-offer-labour.1"]') as HTMLElement).click(); });
        await settle(3);
        expect(starterWorld.opened).toEqual([{
            title: 'An hour of help', description: 'An extra pair of hands for jobs around the house or yard. Tell me what and when.',
            category: 'labour', credits: 25, priceType: 'hourly',
            // The photo box's helping line rides on every opening (D5, decided 5 Dec 2026).
            photoHint: 'Add one photo: you, your garden, your tools, anything that shows it.',
        }]);
        expect(sheet()).toBeNull();
    });

    it('a second tap while the first pick is still opening the composer opens it once, not twice', async () => {
        await render();
        await open();
        // The door is still writing the first pick's draft (held here) when the member taps again.
        let release!: () => void;
        starterWorld.hold = new Promise<void>((resolve) => { release = resolve; });
        try {
            await act(async () => { (document.querySelector('[data-testid="starter-offer-tools.1"]') as HTMLElement).click(); });
            await settle(3);
            expect(starterWorld.opened).toHaveLength(1);
            await act(async () => { (document.querySelector('[data-testid="starter-offer-garden.1"]') as HTMLElement).click(); });
            await settle(3);
            expect(starterWorld.opened).toHaveLength(1);
            expect(sheet()).not.toBeNull();
        } finally {
            release();
            starterWorld.hold = Promise.resolve();
        }
        await settle(3);
        expect(starterWorld.opened).toHaveLength(1);
        expect(sheet()).toBeNull();
        // Once it has opened, the next pick (the sheet opened again) goes through as ever.
        await open();
        await act(async () => { (document.querySelector('[data-testid="starter-offer-garden.1"]') as HTMLElement).click(); });
        await settle(3);
        expect(starterWorld.opened).toHaveLength(2);
    });

    it('when the member keeps the unfinished post the door would have replaced, the sheet stays for another pick', async () => {
        starterWorld.opens = false;
        await render();
        await open();
        await act(async () => { (document.querySelector('[data-testid="starter-offer-tools.1"]') as HTMLElement).click(); });
        await settle(3);
        expect(starterWorld.opened).toHaveLength(1);
        expect(sheet()).not.toBeNull();
    });

    it('Cancel closes it: nothing opened, nothing written, no route', async () => {
        await render();
        await open();
        await act(async () => { (document.querySelector('[data-testid="starter-offers-cancel"]') as HTMLElement).click(); });
        expect(sheet()).toBeNull();
        expect(starterWorld.opened).toEqual([]);
        expect(nav.router.push).not.toHaveBeenCalledWith(expect.objectContaining({ pathname: '/new-listing' }));
    });

    it('Something else is the blank composer, as this step opened before', async () => {
        await render();
        await open();
        await act(async () => { (document.querySelector('[data-testid="starter-offer-other"]') as HTMLElement).click(); });
        expect(nav.router.push).toHaveBeenCalledWith({ pathname: '/new-listing', params: { newPost: 'offer' } });
        expect(starterWorld.opened).toEqual([]);
        expect(sheet()).toBeNull();
    });

    it('a guide that cannot be read: an hour opens at 40 Beans, a one-price row has no price and opens with it empty', async () => {
        starterWorld.guide = null;
        await render();
        await open();
        expect(rowLabels().slice(0, 3), 'Marty decided 5 Dec 2026: an hourly idea with no guide figure opens at 40 Beans').toEqual([
            'An hour of help, 40 Beans an hour. Opens a new Offer with this filled in.',
            'Lend a tool, Free. Opens a new Offer with this filled in.',
            'Extra from the garden. Opens a new Offer with this filled in.',
        ]);
        await act(async () => { (document.querySelector('[data-testid="starter-offer-garden.1"]') as HTMLElement).click(); });
        await settle(3);
        expect(starterWorld.opened).toEqual([expect.objectContaining({ category: 'garden', credits: null, priceType: 'fixed' })]);
    });

    it('where Beans are off (the global community) the same step opens it with no price column, and every draft free', async () => {
        node.answer = globalMember(3);
        await render();
        await open('home-step-post');
        expect(rowLabels().slice(0, 3)).toEqual([
            'An hour of help. Opens a new Offer with this filled in.',
            'Lend a tool. Opens a new Offer with this filled in.',
            'Extra from the garden. Opens a new Offer with this filled in.',
        ]);
        await act(async () => { (document.querySelector('[data-testid="starter-offer-labour.1"]') as HTMLElement).click(); });
        await settle(3);
        expect(starterWorld.opened).toEqual([expect.objectContaining({ category: 'labour', credits: 0, priceType: 'fixed' })]);
    });

    // DESIGN-home-default-fable.md §2.4 (slice D2): a step already done is not drawn at all (it used to be a ticked row
    // that opened nothing); the count says it.
    // First steps as a tick list (DESIGN-onboarding-home-landing-fable.md §4.1 item 4, slice S5): a line done stays, ticked,
    // and opens nothing; the ring and the count say how far along.
    it('a step already done is drawn ticked and opens nothing; the count says it', async () => {
        const a = localMember();
        node.answer = { ...a, cards: { ...a.cards, steps: { ...a.cards.steps!, firstOffer: true, firstPost: true, photo: false, invited: false } } };
        await render();
        expect(document.querySelector('[data-testid="home-step-post-offer"]')).toBeNull();
        const done = byLabel('Post your first Offer, done')!;
        expect(done).not.toBeNull();
        expect(done.getAttribute('role')).not.toBe('button');
        expect(done.querySelector('[data-testid="home-steps-tick-on"]')).not.toBeNull();
        await act(async () => { done.click(); });
        expect(document.querySelector('[data-testid="home-steps-count"]')!.textContent).toMatch(/^1 of \d+ done$/);
        expect(document.querySelector('[data-testid="home-steps-ring"]')).not.toBeNull();
        expect(sheet()).toBeNull();
    });
});

// Capacity rehearsal 7 Nov (scratch/global-node/REPORT-global-load-rehearsal-2026-11-07.md §5, §8 fix 2): every phone near a
// new listing read Home exactly 3 s on, so the node built about a hundred Homes back to back. A bell that reached a crowd now
// waits this device's own random 3 to 15 s; a bell about the member themself waits 3 s as before.
describe('the wait after a doorbell on Home', () => {
    const listing = (author: string, extra: Record<string, unknown> = {}) => ({
        type: 'new_post', post: { id: 'post-9', type: 'event', authorPublicKey: author, updatedAt: '2026-10-28T06:00:00.000Z', audienceScope: 'public', ...extra },
    });
    /** Rings Home's doorbell with Math.random at `random`, and returns the waits the screen set while it did. */
    const waitsFor = async (data: unknown, random: number) => {
        const ws = vi.mocked(DeviceEventEmitter.addListener).mock.calls.filter(c => c[0] === 'ws_activity').at(-1)![1] as (d: unknown) => void;
        const timers = vi.spyOn(globalThis, 'setTimeout');
        const rand = vi.spyOn(Math, 'random').mockReturnValue(random);
        try {
            await act(async () => { ws(data); });
            return timers.mock.calls.map(c => c[1]).filter((ms): ms is number => typeof ms === 'number');
        } finally {
            rand.mockRestore();
            timers.mockRestore();
        }
    };

    // One landing each: the first bell of a burst sets the turn, and later bells of it leave it where it is.
    it.each([[0, 3_000], [0.25, 6_000], [0.5, 9_000], [0.75, 12_000], [0.9999999, 15_000]])(
        'a new listing by someone else is read after this device\'s own random turn: Math.random at %s waits %s ms, never under 3 s or over 15 s',
        async (random, turn) => {
            await render();
            const waits = await waitsFor(listing('d'.repeat(64)), random);
            expect(waits).toContain(turn);
            expect(turn).toBeGreaterThanOrEqual(3_000);
            expect(turn).toBeLessThanOrEqual(15_000);
        },
    );

    it('the member\'s own listing, a deal\'s step and a bell naming no listing wait 3 s whatever the random says', async () => {
        await render();
        for (const bell of [listing(who.identity.publicKey), { type: 'transaction_completed' }, { type: 'new_post' }]) {
            const waits = await waitsFor(bell, 0.5);
            expect(waits).toContain(3_000);
            expect(waits).not.toContain(9_000);
        }
    });

    it('a crowd\'s bell still brings one read of Home, not none and not one per bell', async () => {
        await render();
        const before = homeReads().length;
        const ws = vi.mocked(DeviceEventEmitter.addListener).mock.calls.filter(c => c[0] === 'ws_activity').at(-1)![1] as (d: unknown) => void;
        const rand = vi.spyOn(Math, 'random').mockReturnValue(0);
        try {
            await act(async () => { for (let i = 0; i < 4; i++) ws(listing('d'.repeat(64), { id: `post-${i}` })); });
        } finally { rand.mockRestore(); }
        await act(async () => { await new Promise(r => setTimeout(r, 3_300)); });
        await settle();
        expect(homeReads().length).toBe(before + 1);
    });
});

// ── The community's own welcome on Home (scratch/fable-design/DESIGN-onboarding-home-landing-fable.md §4.1 item 2, §4.2,
// §4.3, §4.5; slice S7) at 320 x 569 dp with text at 1.3x, light and dark ──────────────────────────────────────────────
describe("S7: the community's welcome under BeanPool's tile (owner-written, members only, never translated)", () => {
    const WORDS = "G'day and welcome. Market day is Saturday at the hall.\nPost what you grow, make or can lend.";
    const ASHA = { key: 'aa'.repeat(32), name: 'Asha' };
    /** A newcomer of `days` in Riverside who never saved a Home, never ended the tour; `welcome` absent = a 1.4.7 server. */
    const newcomerIn = (over: { welcome?: string | null; invitedBy?: typeof ASHA | null; days?: number; members?: number } = {}): HomeAnswer => {
        const a = localMember();
        const { tour: _t, ...me } = a.me!;
        const community: Record<string, unknown> = { name: 'Riverside', members: over.members ?? 84, tradesThisMonth: 23 };
        if ('welcome' in over) community.welcome = over.welcome;
        return {
            ...a,
            me: { ...me, joinedAt: iso(Date.now() - (over.days ?? 3) * 24 * H), invitedBy: over.invitedBy === undefined ? ASHA : over.invitedBy },
            layout: null,
            cards: { ...a.cards, community: community as HomeAnswer['cards']['community'] },
        };
    };
    const prefsPosts = (from = 0) => node.requests.slice(from).filter(r => r.method === 'POST' && new URL(r.url).pathname === '/api/members/preferences');
    const roleReads = () => node.requests.filter(r => new URL(r.url).pathname === '/api/node-admin/me');
    const welcomeCard = () => document.querySelector('[data-testid="home-welcome-community"]');
    const testIdIn = (el: Element | null, id: string) => el?.querySelector(`[data-testid="${id}"]`) ?? null;
    /** The drawn slots in order, with the community's welcome where it sits among them. */
    const topOfHome = () => Array.from(document.querySelectorAll('[data-testid^="home-slot-"], [data-testid="home-welcome-community"]'))
        .filter(e => e.getAttribute('data-testid') === 'home-welcome-community' || e.querySelector('[data-testid^="home-card-"]') !== null)
        .map(e => e.getAttribute('data-testid')!.replace('home-slot-', ''));
    beforeEach(() => {
        tourStore.closeTour();
        mem.store.delete(homeLayoutStoreKey(who.identity.publicKey, NODE));
        mem.store.set(homeHintStoreKey(who.identity.publicKey), '1');
    });
    afterEach(() => { scheme.dark = false; });

    for (const dark of [false, true]) {
        const theme = dark ? 'dark' : 'light';

        it(`${theme}: a welcome written: "FROM RIVERSIDE" with its ×, the owners' words as written, the inviter's line and the count, under the tile`, async () => {
            scheme.dark = dark;
            node.answer = newcomerIn({ welcome: WORDS });
            await render();
            const card = welcomeCard()!;
            expect(card).not.toBeNull();
            expect(card.querySelector('[role="heading"]')!.textContent).toBe('From Riverside');
            expect(testIdIn(card, 'home-welcome-community-words')!.textContent).toBe(WORDS);
            expect(testIdIn(card, 'home-welcome-community-inviter')!.textContent).toBe('Asha invited you.');
            expect(testIdIn(card, 'home-welcome-community-members')!.textContent).toBe('84 members');
            expect(card.contains(byLabel('Put this welcome away'))).toBe(true);
            expect(testIdIn(card, 'home-welcome-community-write')).toBeNull();
            // Joined to the tile's foot, inside the tile's slot: the tile, then this card, then First steps (not a card of the list, no "…").
            expect(topOfHome().slice(0, 4)).toEqual(['start', 'home-welcome-community', 'steps', 'market']);
            expect(document.querySelector('[data-testid="home-slot-start"]')!.contains(card)).toBe(true);
            expect(cards()).toEqual(['start', 'steps', 'market', 'interests', 'events', 'pulse', 'beans', 'joined', 'tips', 'community']);
            expect(card.querySelector('[aria-label^="Card options"]')).toBeNull();
            // Never twice on Home: the community card has no "Riverside's welcome ›" while this card is up.
            expect(document.querySelector('[data-testid="home-community-welcome-again"]')).toBeNull();
        });

        it(`${theme}: no welcome written: the inviter's line and the count alone; a member who is no owner is never asked to write one`, async () => {
            scheme.dark = dark;
            node.answer = newcomerIn({ welcome: null });
            node.role = null;
            await render();
            await settle(5);
            const card = welcomeCard()!;
            expect(testIdIn(card, 'home-welcome-community-words')).toBeNull();
            expect(testIdIn(card, 'home-welcome-community-inviter')!.textContent).toBe('Asha invited you.');
            expect(testIdIn(card, 'home-welcome-community-members')!.textContent).toBe('84 members');
            expect(testIdIn(card, 'home-welcome-community-write')).toBeNull();
            expect(document.body.textContent).not.toContain("Write your community's welcome");
        });

        it(`${theme}: an owner of a community with none: "Write your community's welcome ›", which opens Settings as Manage does`, async () => {
            scheme.dark = dark;
            node.answer = newcomerIn({ welcome: null, invitedBy: null });
            node.role = 'owner';
            await render();
            await settle(5);
            const write = testIdIn(welcomeCard(), 'home-welcome-community-write') as HTMLElement;
            expect(write.getAttribute('aria-label')).toBe("Write your community's welcome ›");
            expect(write.getAttribute('role')).toBe('button');
            await act(async () => { write.click(); });
            expect(manage.start).toHaveBeenCalledWith('Riverside');
        });

        it(`${theme}: the ×: one layout write that keeps the member's Home and adds the community-welcome date; the card goes, and "Riverside's welcome ›" shows the words again`, async () => {
            scheme.dark = dark;
            node.answer = newcomerIn({ welcome: WORDS });
            await render();
            const from = node.requests.length;
            await act(async () => { byLabel('Put this welcome away')!.click(); });
            await settle(20);
            const writes = prefsPosts(from).map(r => JSON.parse(r.body).preferences).filter(p => 'home.layout' in p);
            expect(writes).toHaveLength(1);
            const layout = writes[0]['home.layout'];
            expect(Object.keys(layout.dismissed)).toEqual(['community-welcome']);
            expect(Number.isFinite(Date.parse(layout.dismissed['community-welcome']))).toBe(true);
            // Nothing else on Home changed: the newcomer's default list, BeanPool's tile included (it leaves by its own Got it).
            expect(layout.cards.map((c: { id: string }) => c.id)).toEqual(HOME_DEFAULT_LIST);
            expect(welcomeCard()).toBeNull();
            expect(cards()[0]).toBe('start');
            const again = document.querySelector('[data-testid="home-community-welcome-again"]') as HTMLElement;
            expect(again.getAttribute('aria-label')).toBe("Riverside's welcome ›");
            expect(document.querySelector('[data-testid="home-card-community"]')!.contains(again)).toBe(true);
            expect(document.querySelector('[data-testid="home-community-welcome-words"]')).toBeNull();
            const before = node.requests.length;
            await act(async () => { again.click(); });
            await settle(3);
            expect(document.querySelector('[data-testid="home-community-welcome-words"]')!.textContent).toBe(WORDS);
            // Read again in place: nothing is written by it.
            expect(prefsPosts(before)).toEqual([]);
        });
    }

    it("a second community on the same phone: no BeanPool tile (its once-per-phone mark is elsewhere), the community's own welcome still on top", async () => {
        mem.store.set(homeWelcomePartStoreKey(who.identity.publicKey), JSON.stringify({ v: 1, where: 'hilltop.example', at: iso(Date.now() - H) }));
        node.answer = newcomerIn({ welcome: WORDS });
        await render();
        await settle(5);
        expect(cards()).not.toContain('start');
        expect(welcomeCard()).not.toBeNull();
        expect(topOfHome()[0]).toBe('home-welcome-community');
        expect(testIdIn(welcomeCard(), 'home-welcome-community-words')!.textContent).toBe(WORDS);
    });

    it("after BeanPool's Got it the community's welcome stays, at the top, until its own ×", async () => {
        const a = newcomerIn({ welcome: WORDS });
        node.answer = { ...a, me: { ...a.me!, tour: { v: 1, state: 'skipped', at: iso(Date.now() - H) } } };
        await render();
        expect(cards()).not.toContain('start');
        expect(topOfHome()[0]).toBe('home-welcome-community');
    });

    it('a 1.4.7 community (no welcome field): no owners\' words and no prompt, even for an owner, and no role asked for it; the inviter\'s line stays', async () => {
        node.answer = newcomerIn({});
        node.role = 'owner';
        await render();
        await settle(5);
        const card = welcomeCard()!;
        expect(testIdIn(card, 'home-welcome-community-words')).toBeNull();
        expect(testIdIn(card, 'home-welcome-community-write')).toBeNull();
        expect(testIdIn(card, 'home-welcome-community-inviter')!.textContent).toBe('Asha invited you.');
        expect(roleReads()).toEqual([]);
        expect(document.querySelector('[data-testid="home-community-welcome-again"]')).toBeNull();
    });

    it('nothing to say (no words, no inviter, not an owner): no card at all', async () => {
        node.answer = newcomerIn({ welcome: null, invitedBy: null });
        node.role = null;
        await render();
        await settle(5);
        expect(welcomeCard()).toBeNull();
    });

    it("a member of months: no welcome card (the newcomer's 30 days are over), and the community card's line reads the words", async () => {
        node.answer = newcomerIn({ welcome: WORDS, days: 45 });
        await render();
        expect(welcomeCard()).toBeNull();
        expect(document.querySelector('[data-testid="home-community-welcome-again"]')!.getAttribute('aria-label')).toBe("Riverside's welcome ›");
    });

    it('the owners\' words are drawn as written whatever language the phone is in (never through t())', async () => {
        const arabic = 'مرحبا بكم في السوق يوم السبت';
        node.answer = newcomerIn({ welcome: arabic });
        setLanguage('fr');
        try {
            await render();
            expect(testIdIn(welcomeCard(), 'home-welcome-community-words')!.textContent).toBe(arabic);
        } finally {
            setLanguage('en');
        }
    });
});
