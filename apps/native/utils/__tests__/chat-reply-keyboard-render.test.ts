// @vitest-environment jsdom
/**
 * Reply and Edit give the keyboard back (components/chat/useMessageMenu.ts), in the two screens that have them, rendered for
 * real: app/chat/[id].tsx (one-to-one) and components/GroupChatView.tsx (a group), with the real composer, row and sheet. The
 * sheet closes the keyboard as it opens. If it was up, Reply or Edit puts the cursor back in the box, once the sheet's window
 * has gone; if it was down, the box is left alone. The harness is dm-requests-chat-render.test.ts's.
 *
 * Both kinds of Android, as walked on an emulator. A newer one takes the cursor out of the box as the keyboard closes.
 * Android 8 leaves it there, and then two things differ: focus() on the box does nothing, and a ScrollView that does not say
 * keyboardShouldPersistTaps takes the first tap on anything inside it for itself (react-native ScrollView.js).
 *
 * The thread follows the keyboard down to the newest message (ChatMessageList). The stand-in keyboard here moves that handler
 * and the stand-in list records where it is scrolled to: the closing and returning keyboard must not take the thread off
 * the line being answered, while a tap on the box or a send still shows the newest line. Nor may the sheet as it opens and
 * closes: on Android the library says a last movement and an end each time (keyboard.said), with the keyboard down already.
 * A keyboard that is only put away leaves the thread where it is too, on both phones.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// The shipped pictures' requires (utils/bundled-avatars.ts, through MemberAvatar and the picture sheet) load as a number.
vi.hoisted(() => {
    const Loader = (process as any).getBuiltinModule('node:module');
    Loader._extensions['.jpg'] = (m: { exports: unknown }) => { m.exports = 1; };
});
import Module from 'node:module';
import { act, createElement, Fragment, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const alerts = vi.hoisted(() => ({ said: [] as string[], opened: [] as string[] }));
/** The phone's keyboard: asked up or down. `keepsCursor` is Android 8, where closing it leaves the cursor in the box. */
type Said = { height: number; target?: number };
type Heard = { onStart(e: Said): void; onMove(e: Said): void; onEnd(e: Said): void };
const keyboard = vi.hoisted(() => ({
    up: false, keepsCursor: false,
    /** What useKeyboardState tells the screen: down unless a row says otherwise. */
    stateUp: false,
    /** What the library answers: it changes only as a slide ends. */
    shown: false,
    /** How long after a sheet has left the tree its window is gone: longer on a slow phone. */
    windowGoes: 30,
    /** Who waits for its "did show" and "did hide". */
    waiting: new Set<{ event: string; run(): void }>(),
    listen(event: string, run: () => void) { const one = { event, run }; this.waiting.add(one); return { remove: () => { this.waiting.delete(one); } }; },
    timers: [] as Array<ReturnType<typeof setTimeout>>,
    still() { this.timers.forEach(clearTimeout); this.timers = []; },
    /** What the thread's list asked to hear of the keyboard (useKeyboardHandler). */
    heard: null as null | Heard,
    /** How tall the main window's keyboard is as a slide of it ends. */
    tall() { return this.up ? 280 : 0; },
    /**
     * What the library says of itself on Android as a Modal opens (down, whatever it was) and once its window has gone (as it
     * is): one movement and one end, no start, and "did hide" or "did show" (ModalAttachedWatcher.kt, syncKeyboardPosition).
     */
    said(shown: boolean) {
        const e = { height: shown ? 280 : 0 };
        const event = shown ? 'keyboardDidShow' : 'keyboardDidHide';
        for (const one of [...this.waiting]) if (one.event === event) one.run();
        this.heard?.onMove(e);
        this.heard?.onEnd(e);
    },
    /**
     * The keyboard slides, at the slowest measured (an iPhone's, iOS 27 simulator): its last frame by 493 ms, its end by
     * 794 ms, and "did show" or "did hide" right after the end. A new slide takes over from one still running.
     */
    slides() {
        this.still();
        const event = this.up ? 'keyboardDidShow' : 'keyboardDidHide';
        const e = { height: this.tall() };
        this.heard?.onStart(e);
        this.heard?.onMove({ height: 140 });
        this.timers = [
            setTimeout(() => this.heard?.onMove(e), 490),
            setTimeout(() => { this.heard?.onEnd(e); this.shown = this.up; for (const one of [...this.waiting]) if (one.event === event) one.run(); }, 790),
        ];
    },
}));
const phone = vi.hoisted(() => ({ os: 'android' as 'android' | 'ios' }));
/** Each time the thread's list was scrolled. */
const scrolled = vi.hoisted(() => [] as number[]);
/** The thread's list as last drawn: whether it takes a drag, and what it asks to hear of the fingers on it. */
type Touch = (e: { nativeEvent: { touches: unknown[] } }) => void;
const thread = vi.hoisted(() => ({ props: {} as { scrollEnabled?: boolean; onTouchStart?: Touch; onTouchEnd?: Touch; onTouchCancel?: Touch } }));

vi.mock('react-native', async () => {
    const { useImperativeHandle } = await import('react');
    const roles: Record<string, string> = { header: 'heading', button: 'button', link: 'link', radio: 'radio', alert: 'alert', progressbar: 'progressbar' };
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(4).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, onLayout, accessibilityLabel, testID, placeholder, onChangeText, disabled, ref } = props;
        useEffect(() => { onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 288, height: 40 } } }); }, []);
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress && !disabled) attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {}, nativeEvent: {} }); };
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (placeholder) attrs.placeholder = placeholder;
        // The box is a real input, so the cursor is where the document says it is; React Native's two calls on it besides.
        if (onChangeText) {
            attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value);
            attrs.ref = (node: any) => {
                if (node && !node.isFocused) {
                    Object.assign(node, { clear: () => { node.value = ''; }, setNativeProps: (p: { text: string }) => { node.value = p.text; }, isFocused: () => document.activeElement === node });
                    // As on the phone, the keyboard comes up as the box takes the cursor, and only then: focus() on a box
                    // that has it already is no event, here as in React Native.
                    node.addEventListener('focus', () => { keyboard.up = true; keyboard.slides(); });
                }
                if (typeof ref === 'function') ref(node); else if (ref) ref.current = node;
            };
        }
        return createElement(tag, attrs, onChangeText ? undefined : children);
    };
    const listener = () => ({ remove() {} });
    const ScrollView = ({ children, keyboardShouldPersistTaps: persists, testID }: Record<string, any>) => createElement('div', {
        'data-testid': testID,
        onClickCapture: (e: { stopPropagation(): void }) => {
            const held = document.activeElement as HTMLElement | null;
            if (!keyboard.keepsCursor || (persists && persists !== 'never') || held?.tagName !== 'INPUT') return;
            e.stopPropagation();
            held.blur();
        },
    }, children);
    const FlatList = ({ ref, data, renderItem, keyExtractor, ListHeaderComponent, ListFooterComponent, ListEmptyComponent, inverted, scrollEnabled, onTouchStart, onTouchEnd, onTouchCancel }: Record<string, any>) => {
        if (inverted) thread.props = { scrollEnabled, onTouchStart, onTouchEnd, onTouchCancel };
        useImperativeHandle(ref, () => ({ scrollToOffset: ({ offset }: { offset: number }) => { scrolled.push(offset); }, scrollToIndex() {} }), []);
        return createElement('div', null,
            ListHeaderComponent,
            (data ?? []).length
                ? data.map((item: any, index: number) => createElement(Fragment, { key: keyExtractor ? keyExtractor(item, index) : index }, renderItem({ item, index })))
                : ListEmptyComponent,
            ListFooterComponent);
    };
    return {
        Platform: { get OS() { return phone.os; }, select: (o: Record<string, unknown>) => o[phone.os] ?? o.default },
        Image: el('img'),
        Dimensions: { get: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }) },
        FlatList,
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView, TextInput: el('input'),
        TouchableOpacity: el('button'), SafeAreaView: el('div'), RefreshControl: () => null, ActivityIndicator: () => createElement('span', { 'data-spinner': 'true' }),
        Modal: ({ visible, children }: { visible: boolean; children?: unknown }) => {
            // Its window comes and goes a little after the tree says so, and the library speaks each time.
            useEffect(() => {
                if (!visible || phone.os !== 'android') return;
                const came = setTimeout(() => keyboard.said(false), 20);
                return () => { clearTimeout(came); setTimeout(() => keyboard.said(keyboard.shown), keyboard.windowGoes); };
            }, [visible]);
            return visible ? createElement('div', { 'data-modal': 'true' }, children as any) : null;
        },
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {}, absoluteFillObject: {}, flatten: (s: unknown) => flat(s) },
        Alert: { alert: (title: string, body?: string, buttons?: Array<{ text?: string }>) => { alerts.said.push(title); if (body) alerts.said.push(body); for (const b of buttons ?? []) if (b.text) alerts.said.push(b.text); } },
        Share: { share: async () => ({}) },
        Linking: { openURL: async (url: string) => { alerts.opened.push(url); }, openSettings: async () => {} },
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
vi.mock('expo-router', async () => {
    const { useEffect: effect } = await import('react');
    return {
        router: { push() {}, navigate() {}, replace() {}, back() {}, setParams() {}, canGoBack: () => true },
        useFocusEffect: (cb: () => void | (() => void)) => effect(() => cb(), [cb]),
        useLocalSearchParams: () => params.now,
        Stack: { Screen: () => null },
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
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('expo-image-picker', () => ({ requestCameraPermissionsAsync: async () => ({ granted: false }), launchCameraAsync: async () => ({ canceled: true }), launchImageLibraryAsync: async () => ({ canceled: true }) }));
vi.mock('expo-image-manipulator', () => ({ manipulateAsync: async () => ({}), SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('expo-haptics', () => ({ impactAsync: async () => {}, notificationAsync: async () => {}, selectionAsync: async () => {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {}, WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1, WHEN_UNLOCKED: 2, AFTER_FIRST_UNLOCK: 3 }));
vi.mock('expo-crypto', async () => {
    const { randomBytes } = await import('node:crypto');
    return { getRandomBytes: (len: number) => new Uint8Array(randomBytes(len)), randomUUID: () => 'a-uuid' };
});
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn() }));
vi.mock('expo-file-system/legacy', () => ({ cacheDirectory: '/tmp/cache/', documentDirectory: '/tmp/doc/', getInfoAsync: async () => ({ exists: false }), deleteAsync: async () => {}, writeAsStringAsync: async () => {}, readAsStringAsync: async () => '', makeDirectoryAsync: async () => {} }));
vi.mock('expo-file-system', () => ({}));
vi.mock('expo-local-authentication', () => ({ SecurityLevel: { NONE: 0 }, hasHardwareAsync: async () => false, isEnrolledAsync: async () => false, authenticateAsync: async () => ({ success: false }) }));
vi.mock('expo-clipboard', () => ({ setStringAsync: async () => true }));
vi.mock('expo-linking', () => ({ createURL: (p: string) => `beanpool://${p}`, openURL: async () => {} }));
vi.mock('expo-web-browser', () => ({ openAuthSessionAsync: async () => ({}), maybeCompleteAuthSession: () => {} }));
vi.mock('expo-apple-authentication', () => ({}));
vi.mock('expo-image', () => ({ Image: () => createElement('img') }));
vi.mock('expo-notifications', () => ({}));
vi.mock('expo-device', () => ({}));
vi.mock('expo-location', () => ({ getForegroundPermissionsAsync: async () => ({ status: 'denied' }) }));
vi.mock('react-native-worklets', () => ({ scheduleOnRN: (fn: (...a: unknown[]) => void, ...a: unknown[]) => fn(...a) }));
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children?: unknown }) => createElement('div', null, children as any),
}));
vi.mock('react-native-keyboard-controller', () => {
    const pass = ({ children }: { children?: unknown }) => createElement('div', null, children as any);
    return {
        KeyboardAvoidingView: pass, KeyboardAwareScrollView: pass, KeyboardController: {
            isVisible: () => keyboard.shown,
            // As the library's: done once the keyboard has gone, at once if it was not there.
            dismiss: () => new Promise<void>((done) => {
                if (!keyboard.shown) return done();
                const gone = keyboard.listen('keyboardDidHide', () => { gone.remove(); done(); });
                const was = keyboard.up;
                keyboard.up = false;
                if (!keyboard.keepsCursor) (document.activeElement as HTMLElement | null)?.blur();
                if (was) keyboard.slides();
            }),
            setInputMode: () => {}, setDefaultMode: () => {},
        },
        KeyboardEvents: { addListener: (event: string, run: () => void) => keyboard.listen(event, run) },
        AndroidSoftInputModes: {}, useKeyboardState: (pick?: (s: { isVisible: boolean; height: number }) => unknown) => (pick ? pick({ isVisible: keyboard.stateUp, height: 0 }) : { isVisible: keyboard.stateUp, height: 0 }),
        useKeyboardHandler: (handler: Partial<Heard>) => { keyboard.heard = { onStart() {}, onMove() {}, onEnd() {}, ...handler }; },
    };
});
vi.mock('../../services/pillar-sync', () => ({ requestSync: async () => {}, isPillarSyncActive: () => false, syncLandedOnThisCopy: async () => false, PILLAR_SYNC_ENDED: 'pillar_sync_ended' }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return {
        useTheme: () => ({ theme: 'light', colors: lightColors }),
        useStyles: (make: (t: { theme: string; colors: unknown; patternEnabled: boolean }) => unknown) => make({ theme: 'light', colors: lightColors, patternEnabled: false }),
    };
});
const ME = { publicKey: 'me-key', privateKey: 'me-priv', callsign: 'Ana' };
// The group's page over its chat: what is on it does not matter here, only that the chat knows it is there.
vi.mock('../../components/GroupDetailModal', () => ({
    GroupDetailModal: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) => (isOpen ? createElement('button', { 'aria-label': 'Close group page', onClick: onClose }) : null),
}));
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: ME }) }));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => createElement('span', { 'data-avatar': 'true' }) }));
vi.mock('../node-post', () => ({
    signedGet: () => new Promise(() => {}), signedPost: () => new Promise(() => {}),
    anchorUrl: async () => store.map.get('beanpool_anchor_url') ?? null,
}));
const blocks = vi.hoisted(() => ({ made: [] as string[], reports: [] as unknown[][], list: [] as string[] }));
vi.mock('../blocklist', () => ({
    isUserBlocked: async () => false, getBlockedUsers: async () => blocks.list, BLOCKLIST_UPDATED_EVENT: 'blocklist_updated',
    blockUser: async (key: string, ...report: unknown[]) => { blocks.made.push(key); blocks.reports.push(report); return true; },
}));
// Which screen /chat/:id draws is utils/chat-route's call (tested there); here the test names it.
const route = vi.hoisted(() => ({ now: { view: 'dm', screenId: 'dm1' } as { view: string; screenId: string } }));
vi.mock('../chat-route', () => ({ routeChat: async () => route.now }));
// The move a chat that doesn't open in place offers (utils/push-notice-switch.ts openNoticeIn): recorded, nothing switches.
const moveTo = vi.hoisted(() => ({ run: null as null | ((...a: unknown[]) => Promise<unknown>) }));
vi.mock('../push-notice-switch', async (orig) => ({ ...(await orig<Record<string, unknown>>()), openNoticeIn: (...a: unknown[]) => moveTo.run?.(...a) ?? Promise.resolve('held') }));
// The group's key code (group-chat-keys.ts) is off the words layer; the screen's keyring answers "never held".
vi.mock('../group-chat-keys', async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), groupKeysLookUnopenable: () => false }));
const net = vi.hoisted(() => ({ calls: [] as string[], answer: null as null | ((name: string, args: unknown[]) => Promise<unknown> | undefined) }));
vi.mock('../db', async () => (await import('./net-spy-db')).dbStandIn(net.calls, (name, args) => net.answer?.(name, args)));


// The group screen's look for the account's key (utils/outside-chat-live.ts): none here.
vi.mock('../identity', async (orig) => ({ ...(await orig<Record<string, unknown>>()), loadIdentity: async () => null }));

import { LanguageProvider } from '../../components/LanguageProvider';
import { GroupChatView } from '../../components/GroupChatView';
import ChatRoute from '../../app/chat/[id]';
import { HOLD_CAP_MS, SHEET_GONE_MS, useMessageMenu } from '../../components/chat/useMessageMenu';

const NODE = 'https://riverside.example';
const iso = () => new Date(Date.now() - 60_000).toISOString();

function standIn(over: Record<string, unknown>): void {
    const answers: Record<string, unknown> = {
        getConversation: null, getMessages: [], getDealsBetween: [], getDmKeyChange: null, getDmKeyCodeInfo: null, getKnownChatMute: null, oldestUnreadAt: null,
        markConversationRead: undefined, markThreadReadOnNode: undefined,
        getDb: { getAllAsync: async () => [], getFirstAsync: async () => null, runAsync: async () => ({}) },
        heldChatIsDm: true, closeHeldCopies: undefined, syncSingleConversation: true,
        ...over,
    };
    net.answer = (name, args) => {
        if (!(name in answers)) return undefined;
        const answer = answers[name];
        return Promise.resolve(name === 'getMessages' || name === 'insertMessage' ? (typeof answer === 'function' ? answer(...args) : answer) : answer);
    };
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    keyboard.still();
    keyboard.up = keyboard.shown = false;
    keyboard.waiting.clear();
    keyboard.heard = null;
    keyboard.windowGoes = 30;
    phone.os = 'android';
    scrolled.length = 0;
    store.map.clear();
    store.map.set('beanpool_anchor_url', NODE);
    route.now = { view: 'dm', screenId: 'dm1' };
    params.now = { id: 'dm1' };
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 404 })) as typeof fetch;
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

/** Lets the machine's own work (reads, crypto) land; the clock the screens see does not move. */
const turn = () => new Promise((r) => setImmediate(r));
/** The clock is the test's own, so the waits are exact on a busy machine and cost no time. */
const wait = (ms: number) => act(async () => { await turn(); await vi.advanceTimersByTimeAsync(ms); await turn(); });
const settle = async (n = 12) => { for (let i = 0; i < n; i++) await wait(0); };
async function draw(screen: ReturnType<typeof createElement>): Promise<void> {
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: 'en' }, screen) as any); });
    await settle();
}
const openDm = () => {
    // What the phone's own database holds: a line sent is read back with the others.
    const held: Array<Record<string, unknown>> = [
        { id: 'theirs', senderId: 'kofi-key', authorPubkey: 'kofi-key', type: 'text', text: 'Is the ladder free?', rawTimestamp: iso(), timestamp: '10:00' },
        { id: 'mine', senderId: ME.publicKey, authorPubkey: ME.publicKey, type: 'text', text: 'Yes it is', rawTimestamp: iso(), timestamp: '10:01' },
    ];
    standIn({
        getConversation: { name: 'Kofi', otherPubkey: 'kofi-key', type: 'dm' },
        getMessages: () => [...held],
        insertMessage: (_chat: string, author: string, text: string) => {
            held.push({ id: 'sent-line', senderId: author, authorPubkey: author, type: 'text', text, rawTimestamp: new Date().toISOString(), timestamp: '10:02' });
            return 'sent-line';
        },
    });
    return draw(createElement(ChatRoute));
};
const openGroup = () => {
    const line = (id: string, author: string, words: string) => ({ id, type: 'text', authorPubkey: author, timestamp: iso(), metadata: {}, ciphertext: btoa(words), nonce: 'plaintext-v1' });
    standIn({
        getGroupChat: { messages: [line('theirs', 'kofi-key', 'Is the ladder free?'), line('mine', ME.publicKey, 'Yes it is')], canPost: true, isConvenor: false, readOnly: false },
        fetchGroupDetails: null,
        groupScreenKeyringFor: { seenLocked: async () => false, noteShownRoster: () => {}, serveMissing: async () => {}, sync: async () => null },
    });
    return draw(createElement(GroupChatView as any, { kind: 'group', id: 'g1', initialName: 'Bakers' }));
};

const box = () => host.querySelector<HTMLInputElement>('input[placeholder^="Message"]')!;
const sheet = () => host.querySelector('[data-testid="message-menu"]');
/** The member types (keyboard up, the cursor in the box), or has put the keyboard away. */
function setKeyboard(up: boolean) {
    act(() => { box().blur(); if (up) box().focus(); });
    if (!up) keyboard.still();
    keyboard.up = keyboard.shown = up;
}
/** The line's bubble, once the screen has read and drawn it (a busy machine takes longer than a fixed number of turns). */
async function bubbleOf(words: string): Promise<HTMLElement> {
    // By its words: a line of my own is also named aloud with its time and ticks, another's is not.
    const find = () => Array.from(host.querySelectorAll<HTMLElement>('button')).find((b) => b.textContent?.includes(words));
    for (let i = 0; i < 100 && !find(); i++) await wait(20);
    expect(find(), `a bubble reading "${words}"`).toBeTruthy();
    return find()!;
}
/** When the sheet's row was last pressed. */
let pressedAt = 0;
/** Taps a line's bubble (twice: a second tap can land before the sheet does), then a row of its sheet or the backdrop, `reads` ms later. */
async function pick(words: string, row: 'reply' | 'edit' | 'close', reads = 0): Promise<void> {
    const bubble = await bubbleOf(words);
    await act(async () => { bubble.click(); bubble.click(); });
    // The sheet waits for the keyboard to go, though not for all of an iPhone's slow end.
    for (let i = 0; i < 100 && !sheet(); i++) await wait(20);
    await settle(2);
    expect(sheet(), 'the sheet').not.toBeNull();
    if (reads) await wait(reads);
    // The sheet is up and the keyboard has gone from under it.
    expect(keyboard.up).toBe(false);
    const to = row === 'close' ? 'button[aria-label="Close menu"]' : `[data-testid="message-menu-${row}"]`;
    pressedAt = performance.now();
    await act(async () => { host.querySelector<HTMLElement>(to)!.click(); });
    await settle(2);
}

describe.each([['a newer Android', false], ['Android 8', true]] as const)('%s', (_phone, keepsCursor) => {
    beforeEach(() => { keyboard.keepsCursor = keepsCursor; });

    describe.each([['a one-to-one chat', openDm], ['a group chat', openGroup]] as const)('Reply and Edit in %s', (_name, openChat) => {
        it.each([['reply', 'Is the ladder free?'], ['edit', 'Yes it is']] as const)('%s: one tap on the row; the keyboard comes back if it was up, after the sheet has gone, and stays down otherwise', async (row, words) => {
            await openChat();

            setKeyboard(true);
            // Each time the box takes the cursor: how long after the press, and whether the sheet was still on the screen.
            const took: Array<{ after: number; sheetUp: boolean }> = [];
            box().addEventListener('focus', () => { took.push({ after: performance.now() - pressedAt, sheetUp: !!sheet() }); });
            await pick(words, row);
            expect(sheet(), 'one tap on the row closes the sheet').toBeNull();
            await wait(SHEET_GONE_MS + 50);
            expect(keyboard.up, 'the keyboard back').toBe(true);
            expect(document.activeElement, 'the cursor in the box').toBe(box());
            expect(took).toHaveLength(1);
            expect(took[0].sheetUp).toBe(false);
            expect(took[0].after, 'not while the sheet\'s window may still be there').toBeGreaterThanOrEqual(SHEET_GONE_MS - 5);
            if (row === 'edit') expect(box().value).toBe(words);

            setKeyboard(false);
            await pick(words, row);
            expect(sheet(), 'one tap on the row closes the sheet').toBeNull();
            await wait(SHEET_GONE_MS + 50);
            expect(keyboard.up, 'the keyboard was down: it stays down').toBe(false);

            setKeyboard(true);
            await pick(words, 'close');
            await wait(SHEET_GONE_MS + 50);
            expect(keyboard.up, 'closed with neither: down').toBe(false);
        }, 30_000);
    });
});

/** Longer than a slide of the keyboard, and than the hold on the thread's place after it. */
const SETTLED_MS = 1100;
/** Puts the keyboard away as a member does (the cursor goes with it on a newer Android), then lets the thread settle. */
async function putAway() {
    setKeyboard(false);
    await wait(SETTLED_MS);
}
/** The member taps the box: it takes the cursor and the keyboard slides up. */
async function tapBox() {
    act(() => { box().blur(); box().focus(); });
    await wait(SETTLED_MS);
}
/** Types a line and presses Send. */
async function send(words: string) {
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box(), words);
        box().dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { host.querySelector<HTMLElement>('button[aria-label="Send message"]')!.click(); });
    await wait(SETTLED_MS);
}

describe.each([['a newer Android', false], ['Android 8', true]] as const)('%s', (_phone, keepsCursor) => {
    beforeEach(() => { keyboard.keepsCursor = keepsCursor; });

    describe.each([['a one-to-one chat', openDm], ['a group chat', openGroup]] as const)('the thread\'s place after Reply and Edit in %s', (_name, openChat) => {
        it.each([['reply', 'Is the ladder free?'], ['edit', 'Yes it is']] as const)('%s: the thread stays on the line, keyboard up before or down; a tap on the box still shows the newest line', async (row, words) => {
            await openChat();

            for (const up of [true, false]) {
                const way = up ? 'keyboard up before' : 'keyboard down before';
                if (up) { setKeyboard(true); await wait(SETTLED_MS); } else await putAway();
                scrolled.length = 0;
                await pick(words, row);
                await wait(SHEET_GONE_MS + SETTLED_MS);
                expect(keyboard.up, way).toBe(up);
                expect(scrolled, `${way}: the thread stays on the line`).toEqual([]);

                await putAway();
                scrolled.length = 0;
                await tapBox();
                expect(scrolled, `${way}: a tap on the box shows the newest line`).toContain(0);
            }

            if (row !== 'reply') return;
            // A different line each time: the line sent first may still be on the fresh screen, quoting the one it answered.
            for (const [up, answered] of [[true, words], [false, 'Yes it is']] as const) {
                // A fresh screen for each: a group's line stays "sending" against this stand-in network, and Send waits for it.
                act(() => root.unmount());
                root = createRoot(host);
                await openChat();
                if (up) { setKeyboard(true); await wait(SETTLED_MS); } else await putAway();
                await pick(answered, row);
                // Sent as soon as the keyboard could be back, inside the hold on the thread's place.
                await wait(SHEET_GONE_MS + 20);
                scrolled.length = 0;
                await send('Yes, come by');
                expect(scrolled, `sent, keyboard ${up ? 'up' : 'down'} before: the newest line`).toContain(0);
            }
        }, 30_000); // four or more menus, each with its real waits
    });
});

/**
 * The sheet is read a while, longer than any hold on the thread's place lasts, and then closed (walk of 1.4.12, B1 and B2):
 * by Android's Back or a tap outside, which are the same onClose, or by Reply or Edit. The thread is scrolled up, so any
 * scroll the phone is asked for is the jump to the newest line.
 */
describe.each([['a one-to-one chat', openDm], ['a group chat', openGroup]] as const)('a sheet read a while and closed over %s that is scrolled up', (_name, openChat) => {
    describe.each([['closed', 'close', 'Is the ladder free?'], ['Reply', 'reply', 'Is the ladder free?'], ['Edit', 'edit', 'Yes it is']] as const)('%s', (_how, row, words) => {
        it.each([
            ['keyboard up before', true, 30], ['keyboard down before', false, 30],
            ['keyboard up before, a slow phone', true, 300], ['keyboard down before, a slow phone', false, 900],
        ] as const)('%s: the thread stays where it is; a tap on the box still shows the newest line', async (_way, up, windowGoes) => {
            keyboard.windowGoes = windowGoes;
            await openChat();
            if (up) { setKeyboard(true); await wait(SETTLED_MS); } else await putAway();
            // Twice: nothing of the first sheet is left to move the thread, or to hold it, at the second.
            for (const nth of ['first', 'second']) {
                if (up && !keyboard.shown) await tapBox();
                scrolled.length = 0;
                await pick(words, row, HOLD_CAP_MS + SETTLED_MS);
                await wait(windowGoes + SHEET_GONE_MS + SETTLED_MS);
                expect(sheet()).toBeNull();
                expect(keyboard.up).toBe(up && row !== 'close');
                expect(scrolled, `the ${nth} sheet`).toEqual([]);
            }

            await putAway();
            scrolled.length = 0;
            await tapBox();
            expect(scrolled, 'a tap on the box').toContain(0);
        }, 30_000);
    });

    it('a send still shows the newest line', async () => {
        await openChat();
        await putAway();
        await pick('Is the ladder free?', 'close', HOLD_CAP_MS + SETTLED_MS);
        await wait(SETTLED_MS);
        scrolled.length = 0;
        await send('Yes, come by');
        expect(scrolled).toContain(0);
    }, 30_000);
});

/**
 * The finger that holds a line is still down as its menu closes the keyboard. The list grows under it and Android's scroll
 * view takes that for a drag (measured on an emulator: the thread slid 807 px towards the newest line under a still finger).
 */
describe.each([['a one-to-one chat', openDm], ['a group chat', openGroup]] as const)('the finger that holds a line in %s', (_name, openChat) => {
    const fingers = (n: number) => ({ nativeEvent: { touches: Array.from({ length: n }, () => ({})) } });
    const touch = (how: 'onTouchStart' | 'onTouchEnd' | 'onTouchCancel', left: number) => act(() => thread.props[how]?.(fingers(left)));
    const drags = () => thread.props.scrollEnabled !== false;
    /** Holds the line until its sheet is up. `lifted`: the finger was gone as the menu was asked for (a tap). */
    const holdLine = async (lifted = false) => {
        const bubble = await bubbleOf('Is the ladder free?');
        await touch('onTouchStart', 1);
        if (lifted) await touch('onTouchEnd', 0);
        await act(async () => { bubble.click(); });
    };

    it.each([['lifted', 'onTouchEnd'], ['taken by the phone', 'onTouchCancel']] as const)('Android, keyboard up: no drag from the hold until the finger is %s', async (_how, end) => {
        await openChat();
        setKeyboard(true);
        await wait(SETTLED_MS);
        expect(drags()).toBe(true);
        await holdLine();
        expect(drags(), 'as the keyboard starts to close').toBe(false);
        await wait(SETTLED_MS);
        expect(sheet()).not.toBeNull();
        expect(drags(), 'the sheet up, the finger still down').toBe(false);
        // A second finger lifted leaves the first.
        await touch('onTouchEnd', 1);
        expect(drags()).toBe(false);
        await touch(end, 0);
        expect(drags(), 'let go').toBe(true);
    });

    it('a tap, the keyboard down, or an iPhone: the thread can be dragged throughout', async () => {
        await openChat();
        setKeyboard(true);
        await wait(SETTLED_MS);
        await holdLine(true);
        expect(drags(), 'a tap').toBe(true);
        await wait(SETTLED_MS);
        await act(async () => { host.querySelector<HTMLElement>('button[aria-label="Close menu"]')!.click(); });
        await wait(SETTLED_MS);
        await putAway();
        await holdLine();
        expect(drags(), 'the keyboard down').toBe(true);

        act(() => root.unmount());
        root = createRoot(host);
        phone.os = 'ios';
        await openChat();
        setKeyboard(true);
        await wait(SETTLED_MS);
        await holdLine();
        expect(drags(), 'an iPhone').toBe(true);
    });
});

describe('the thread and the keyboard', () => {
    const e = (height: number) => ({ height });
    /** What the thread was scrolled to, one run of the keyboard's words at a time. */
    const after = (say: (k: Heard) => void) => { scrolled.length = 0; act(() => say(keyboard.heard!)); return [...scrolled]; };

    it('Android: a keyboard that comes up is followed, start to end; one that goes, or a word that moves nothing, is not', async () => {
        await openDm();
        expect(after((k) => { k.onStart(e(280)); k.onMove(e(120)); k.onMove(e(280)); k.onEnd(e(280)); }), 'it slides up').toEqual([0, 0, 0]);
        expect(after((k) => { k.onMove(e(280)); k.onEnd(e(280)); }), 'said again, up').toEqual([]);
        expect(after((k) => { k.onStart(e(320)); k.onMove(e(320)); k.onEnd(e(320)); }), 'it grows').toEqual([0, 0]);
        expect(after((k) => { k.onStart(e(320)); k.onEnd(e(320)); }), 'the cursor moves to another box').toEqual([0]);
        expect(after((k) => { k.onMove(e(0)); k.onEnd(e(0)); }), 'a window over the chat took it down, with no start: the place is kept').toEqual([]);
        expect(after((k) => { k.onMove(e(0)); k.onEnd(e(0)); }), 'said again, down').toEqual([]);
    });

    it('an iPhone: a keyboard that comes up is followed; one that goes is not', async () => {
        phone.os = 'ios';
        await openDm();
        expect(after((k) => { k.onMove(e(0)); k.onEnd(e(0)); }), 'down already').toEqual([]);
        expect(after((k) => { k.onStart(e(300)); k.onMove(e(300)); k.onEnd(e(300)); })).toEqual([0, 0]);
        expect(after((k) => { k.onStart(e(0)); k.onMove(e(120)); k.onMove(e(0)); k.onEnd(e(0)); }), 'it goes').toEqual([]);
    });

    // Measured on an iPhone 17e, iOS 26.5: "start to 335" and "end 335" as the first letter is typed, the keyboard up at 335.
    it('an iPhone says the keyboard is coming again as a member starts to type: the thread stays; another box taking the cursor still shows the newest line', async () => {
        phone.os = 'ios';
        await openDm();
        const at = (height: number, target: number) => ({ height, target });
        expect(after((k) => { k.onStart(at(335, 7)); k.onMove(at(335, 7)); k.onEnd(at(335, 7)); }), 'a tap on the box').toEqual([0, 0]);
        expect(after((k) => { k.onStart(at(335, 7)); k.onEnd(at(335, 7)); }), 'typing').toEqual([]);
        expect(after((k) => { k.onStart(at(335, 9)); k.onEnd(at(335, 9)); }), 'another box').toEqual([0]);
        expect(after((k) => { k.onStart(at(335, 9)); k.onEnd(at(335, 9)); }), 'typing there').toEqual([]);
    });
});

/**
 * Hiding the keyboard while reading older lines (walk of 1.4.12, part F: Back on Android, a tap on empty space on an iPhone)
 * threw the thread to the newest line. It keeps its place; a tap on the box and a send still show the newest line.
 */
describe.each([['Android', 'android', false], ['Android 8', 'android', true], ['an iPhone', 'ios', false]] as const)('the keyboard put away on %s, the thread scrolled up', (_phone, os, keepsCursor) => {
    it.each([['a one-to-one chat', openDm], ['a group chat', openGroup]] as const)('%s: the thread stays; a tap on the box and a send show the newest line', async (_name, openChat) => {
        phone.os = os;
        keyboard.keepsCursor = keepsCursor;
        await openChat();
        for (const nth of ['first', 'second']) {
            await tapBox();
            expect(keyboard.shown).toBe(true);
            scrolled.length = 0;
            // It slides away: a start, its frames, an end.
            act(() => { keyboard.up = false; if (!keepsCursor) box().blur(); keyboard.slides(); });
            await wait(SETTLED_MS);
            expect(keyboard.shown).toBe(false);
            expect(scrolled, `the ${nth} time`).toEqual([]);
            await tapBox();
            expect(scrolled, 'a tap on the box').toContain(0);
        }
        scrolled.length = 0;
        await send('Yes, come by');
        expect(scrolled, 'a send').toContain(0);
    }, 30_000);
});

/**
 * The report box has a text box of its own, and the library tells the chat of that keyboard too (ModalAttachedWatcher.kt on
 * Android, the app-wide notices on an iPhone): typing a report's details took the thread behind it to the newest line.
 */
describe.each([['Android', 'android'], ['an iPhone', 'ios']] as const)('a report opened over a thread scrolled up, on %s', (_phone, os) => {
    /** What the library tells the chat as a window opens over it, then as the member taps a text box in that window. */
    const typesInTheWindow = () => {
        act(() => { const k = keyboard.heard!; k.onMove({ height: 0 }); k.onEnd({ height: 0 }); });
        // Another box than the chat's, so an iPhone names another.
        act(() => { const k = keyboard.heard!; k.onStart({ height: 280, target: 99 }); k.onMove({ height: 140, target: 99 }); k.onMove({ height: 280, target: 99 }); k.onEnd({ height: 280, target: 99 }); });
    };
    /** The window closed and the keyboard with it, then the chat as it was: a tap on its box shows the newest line. */
    async function closedThenTapped(close: string) {
        await act(async () => { host.querySelector<HTMLElement>(`button[aria-label="${close}"]`)!.click(); });
        await wait(SETTLED_MS);
        act(() => { const k = keyboard.heard!; k.onMove({ height: 0 }); k.onEnd({ height: 0 }); });
        expect(scrolled, 'closed').toEqual([]);
        await tapBox();
        expect(scrolled, 'a tap on the box').toContain(0);
    }

    it('a one-to-one chat: the report\'s own keyboard leaves the thread where it is; after it closes, a tap on the box shows the newest line', async () => {
        phone.os = os;
        await openDm();
        setKeyboard(true);
        await wait(SETTLED_MS);
        const bubble = await bubbleOf('Is the ladder free?');
        await act(async () => { bubble.click(); bubble.click(); });
        for (let i = 0; i < 100 && !sheet(); i++) await wait(20);
        await act(async () => { host.querySelector<HTMLElement>('[data-testid="message-menu-report"]')!.click(); });
        // An iPhone opens it once the menu has gone, on a fallback here (utils/screen-presented.ts).
        for (let i = 0; i < 100 && !host.textContent!.includes('Report this message'); i++) await wait(50);
        await wait(SETTLED_MS);
        expect(host.textContent, 'the report sheet').toContain('Report this message');

        scrolled.length = 0;
        typesInTheWindow();
        expect(scrolled, 'typing in the report').toEqual([]);
        await closedThenTapped('Close');
    }, 30_000);

    it('a group chat: the keyboard of the group\'s page over it leaves the thread where it is; after it closes, a tap on the box shows the newest line', async () => {
        phone.os = os;
        standIn({
            getGroupChat: { messages: [], canPost: true, isConvenor: false, readOnly: false },
            fetchGroupDetails: { group: { id: 'g1', name: 'Bakers' }, members: [] },
            groupScreenKeyringFor: { seenLocked: async () => false, noteShownRoster: () => {}, serveMissing: async () => {}, sync: async () => null },
        });
        await draw(createElement(GroupChatView as any, { kind: 'group', id: 'g1', initialName: 'Bakers', openInfo: true }));
        for (let i = 0; i < 100 && !host.querySelector('button[aria-label="Close group page"]'); i++) await wait(20);
        scrolled.length = 0;
        typesInTheWindow();
        expect(scrolled, 'typing on the group\'s page').toEqual([]);
        await closedThenTapped('Close group page');
    }, 30_000);
});

/**
 * Saving an edit (walk of 1.4.12, C: an iPhone's thread jumped to the newest line after it). The member is reading older
 * lines: opening Edit, typing the new words and saving them leave the thread where it is, on both phones.
 */
describe.each([['Android', 'android'], ['an iPhone', 'ios']] as const)('saving an edit on %s, the thread scrolled up', (_phone, os) => {
    it.each([['a one-to-one chat', openDm, 'db.editMessage'], ['a group chat', openGroup, 'db.editThreadMessage']] as const)('%s: the thread stays where it is', async (_name, openChat, saved) => {
        phone.os = os;
        await openChat();
        const answer = net.answer!;
        net.answer = (name, args) => {
            if (name === 'editMessage' || name === 'editThreadMessage') return Promise.resolve(undefined);
            if (name === 'whileChatInPlace') return (args[1] as () => Promise<unknown>)();
            return answer(name, args);
        };
        net.calls.length = 0;
        setKeyboard(true);
        await wait(SETTLED_MS);
        scrolled.length = 0;
        await pick('Yes it is', 'edit');
        await wait(SHEET_GONE_MS + SETTLED_MS);
        // An iPhone says the keyboard is coming again, at the height it has, as the first letter is typed and the box emptied.
        const again = () => { if (os === 'ios') act(() => { keyboard.heard!.onStart({ height: 280 }); keyboard.heard!.onEnd({ height: 280 }); }); };
        again();
        await send('Yes it is, both of them');
        again();
        await wait(SETTLED_MS);
        expect(net.calls, 'the edit was saved').toContain(saved);
        expect(scrolled).toEqual([]);
    }, 30_000);
});

/** Opens a menu on the hook alone: it opens once the keyboard has gone, or has had its time to. */
async function openMenu(open: () => Promise<void>) {
    let opened = false;
    act(() => { void open().then(() => { opened = true; }); });
    for (let i = 0; i < 100 && !opened; i++) await wait(20);
    expect(opened).toBe(true);
}

// A line removed under its open menu takes the sheet with it and leaves the menu's state behind. A row's own Reply (a screen
// reader's action, no sheet) asked then must not be kept for a later menu that was opened with the keyboard down.
describe('a Reply asked for with no sheet on the screen', () => {
    it('does not raise the keyboard when a later menu closes', async () => {
        let menu!: ReturnType<typeof useMessageMenu>;
        const Holder = () => { menu = useMessageMenu(); return null; };
        await act(async () => { root.render(createElement(Holder) as unknown as Parameters<Root['render']>[0]); });
        const focus = vi.fn();

        keyboard.up = keyboard.shown = true;
        await openMenu(() => menu.open('removed'));
        act(() => menu.backToBox(focus));
        await wait(SETTLED_MS);
        expect(keyboard.shown, 'the keyboard has gone').toBe(false);
        await openMenu(() => menu.open('next'));
        act(() => menu.close());
        await wait(SHEET_GONE_MS + 50);

        expect(focus).not.toHaveBeenCalled();
    });
});

describe('the hold on the thread\'s place', () => {
    const drawHook = async () => {
        const held: { menu: ReturnType<typeof useMessageMenu> } = { menu: undefined as never };
        const Holder = () => { held.menu = useMessageMenu(); return null; };
        await act(async () => { root.render(createElement(Holder) as unknown as Parameters<Root['render']>[0]); });
        return held;
    };
    /** Reply, from a menu opened with the keyboard up, up to the moment the box is asked to take the cursor. */
    const reply = async (held: { menu: ReturnType<typeof useMessageMenu> }, focus: () => void) => {
        keyboard.up = keyboard.shown = true;
        await openMenu(() => held.menu.open('line'));
        act(() => { held.menu.backToBox(focus); held.menu.close(); });
        await wait(SHEET_GONE_MS + 20);
    };

    it('ends by itself when the keyboard never comes back', async () => {
        const held = await drawHook();
        const focus = vi.fn();
        await reply(held, focus);
        expect(focus).toHaveBeenCalledTimes(1);
        expect(held.menu.keepPlaceRef.current).toBe(true);
        await wait(HOLD_CAP_MS);
        expect(held.menu.keepPlaceRef.current).toBe(false);
        expect(keyboard.waiting.size, 'nothing left listening').toBe(0);
    });

    it('leaves nothing listening to the keyboard when the chat is left', async () => {
        const held = await drawHook();
        await reply(held, () => {});
        expect([...keyboard.waiting].map((one) => one.event)).toContain('keyboardDidShow');
        await act(async () => { root.render(null as unknown as Parameters<Root['render']>[0]); });
        expect(keyboard.waiting.size).toBe(0);
    });
});

describe('a locked group chat\'s fixed encryption note (walk of 1.4.12, 320 dp at 1.3x)', () => {
    afterEach(() => { keyboard.stateUp = false; });
    const NOTE = 'End-to-end encrypted';

    it.each([['down', false], ['up', true]] as const)('with the keyboard %s', async (_way, up) => {
        keyboard.stateUp = up;
        standIn({
            getGroupChat: { messages: [], canPost: true, isConvenor: false, readOnly: false, encryption: {} },
            fetchGroupDetails: null,
            groupScreenKeyringFor: { seenLocked: async () => false, noteShownRoster: () => {}, serveMissing: async () => {}, sync: async () => null },
        });
        await draw(createElement(GroupChatView as any, { kind: 'group', id: 'g1', initialName: 'Bakers' }));
        for (let i = 0; i < 100 && !host.querySelector('input'); i++) await wait(20);
        expect(box()).toBeTruthy();
        for (let i = 0; i < 100 && !up && !host.textContent!.includes(NOTE); i++) await wait(20);
        expect(host.textContent!.includes(NOTE)).toBe(!up);
    });
});
