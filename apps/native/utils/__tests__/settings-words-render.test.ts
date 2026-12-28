// @vitest-environment jsdom
/**
 * The Settings tab in the member's language (words slice S3, sweep B3): app/(tabs)/settings.tsx rendered for real inside
 * the real LanguageProvider, with what only Settings draws drawn for real too: the consent card, the recovery alert
 * banner (a community's sessions and a restore waiting at the key vault), the move-to-the-key-vault card, Community
 * Admin, Community Keys, My key code, Chat memory, Manage Blocked Members' "Also remove from friends", and the Language
 * row. React Native's host components are plain tags carrying their accessibility props, placeholders and the few
 * layout props the 320 dp checks read; the node answers a small community.
 *
 * In the pseudo-locale (`xx`: every sentence accented, padded ~35 % and bracketed) any text, screen-reader label, hint,
 * placeholder or alert with letters outside a bracket bypassed t(). What members, the community and the vault wrote is
 * shown as written: names, a bio, an address, a node's refusal, the 12 words. Also as written: the words a member types
 * to confirm (CONFIRM, DELETE: the code compares them) and beanpool.org.
 *
 * Components Settings shares with other screens are drawn as stand-ins here (their sweeps are the screens they share):
 * AvatarPickerSheet, KeeperProtectionPanel, AddWordsForm, RecoveryKitButtons, SsoEnrolSheet, PricingGuideModal,
 * OneWayBackCard, WordsOnScreen's notes, MemberAvatar, useManageNode's dialog. NoWordsNotice's stand-in draws the action
 * label Settings hands it, so that label is checked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { phoneCatalog } from './phone-catalog';
import Module from 'node:module';
import { act, createElement, Fragment, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const alerts = vi.hoisted(() => ({ said: [] as string[], buttons: [] as Array<{ text?: string; onPress?: () => unknown }> }));
// What the share sheet was given and what the clipboard was told to hold ("Use BeanPool on a computer"'s Share and Copy).
const sent = vi.hoisted(() => ({ shared: [] as unknown[], copied: [] as string[] }));

vi.mock('react-native', () => {
    const roles: Record<string, string> = { header: 'heading', button: 'button', link: 'link', radio: 'radio', alert: 'alert', switch: 'switch', checkbox: 'checkbox' };
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(4).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, accessibilityLabel, accessibilityHint, accessibilityRole, testID, placeholder, numberOfLines, adjustsFontSizeToFit, minimumFontScale, onLayout, value, onChangeText, disabled, accessibilityState } = props;
        useEffect(() => { onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 288, height: 40 } } }); }, []);
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress && !disabled) attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {}, nativeEvent: {} }); };
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityHint) attrs['data-hint'] = accessibilityHint;
        if (accessibilityRole && roles[accessibilityRole]) attrs.role = roles[accessibilityRole];
        if (accessibilityState?.disabled !== undefined) attrs['aria-disabled'] = String(accessibilityState.disabled);
        if (accessibilityState?.checked !== undefined) attrs['aria-checked'] = String(accessibilityState.checked);
        if (accessibilityState?.busy !== undefined) attrs['aria-busy'] = String(accessibilityState.busy);
        if (placeholder) attrs.placeholder = placeholder;
        if (numberOfLines) attrs['data-lines'] = String(numberOfLines);
        if (adjustsFontSizeToFit) attrs['data-shrinks'] = 'true';
        if (minimumFontScale !== undefined) attrs['data-min-scale'] = String(minimumFontScale);
        const s = flat(props.style);
        if (s.flexWrap) attrs['data-wrap'] = s.flexWrap;
        if (s.flex !== undefined) attrs['data-flex'] = String(s.flex);
        if (s.position) attrs['data-position'] = s.position;
        if (typeof s.minHeight === 'number') attrs['data-min-height'] = String(s.minHeight);
        if (typeof s.fontSize === 'number') attrs['data-font'] = String(s.fontSize);
        if (s.textTransform) attrs['data-transform'] = s.textTransform;
        // The colours a row is drawn in, so a case can check a row in light and in dark against its neighbours (NEb).
        if (typeof s.color === 'string') attrs['data-color'] = s.color;
        if (typeof s.backgroundColor === 'string') attrs['data-bg'] = s.backgroundColor;
        return createElement(tag, attrs, children);
    };
    const listener = () => ({ remove() {} });
    return {
        Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
        Image: el('img'),
        Dimensions: { get: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }) },
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), TextInput: el('input'),
        TouchableOpacity: el('button'), SafeAreaView: el('div'), ActivityIndicator: () => createElement('span', { 'data-spinner': 'true' }),
        RefreshControl: () => null,
        Modal: ({ visible, children }: { visible: boolean; children?: unknown }) => (visible ? createElement('div', { 'data-modal': 'true' }, children as any) : null),
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {}, absoluteFillObject: {}, flatten: (s: unknown) => flat(s) },
        Alert: {
            alert: (title: string, body?: string, buttons?: Array<{ text?: string; onPress?: () => unknown }>) => {
                alerts.said.push(title);
                if (body) alerts.said.push(body);
                for (const b of buttons ?? []) { if (b.text) alerts.said.push(b.text); alerts.buttons.push(b); }
            },
        },
        Share: { share: async (content: unknown) => { sent.shared.push(content); return {}; } },
        Linking: { openURL: async () => {}, openSettings: async () => {} },
        DeviceEventEmitter: { addListener: listener, emit() {} },
        AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
        // Android's Back: an open Settings or Chat page listens for it (utils/use-in-screen-back.ts).
        BackHandler: { addEventListener: (_: string, on: () => boolean) => { androidBack.asks.push(on); return { remove() { androidBack.asks = androidBack.asks.filter((a) => a !== on); } }; } },
        AccessibilityInfo: { announceForAccessibility: () => {}, isScreenReaderEnabled: async () => false, addEventListener: () => ({ remove() {} }) },
        Keyboard: { addListener: listener, dismiss() {} },
        I18nManager: { getConstants: () => ({ localeIdentifier: 'en_US' }), allowRTL: () => {}, forceRTL: () => {} },
        NativeModules: {},
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
const androidBack = vi.hoisted(() => ({ asks: [] as Array<() => boolean> }));
const params = vi.hoisted(() => ({ now: {} as Record<string, string> }));
/** The app's two real navigators (real-navigator.ts), where a case is about how Settings is reached; else a stand-in that keeps it in front. */
const nav = vi.hoisted(() => ({ real: null as any }));
vi.mock('expo-router', async () => {
    const { useEffect: effect } = await import('react');
    const { useFocusEffect: onFocus, useRoute } = await import('@react-navigation/core');
    const standIn: Record<string, unknown> = { push: (to: unknown) => { visits.pushed.push(to); }, navigate() {}, replace: (to: unknown) => { visits.replaced.push(to); }, back() {}, setParams() {}, canGoBack: () => true };
    return {
        router: new Proxy({}, { get: (_t, call: string) => (nav.real?.router ?? standIn)[call] }),
        useFocusEffect: (cb: () => void | (() => void)) => (nav.real ? onFocus(cb as () => void) : effect(() => cb(), [cb])),
        useLocalSearchParams: () => (nav.real ? useRoute().params ?? {} : params.now),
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
vi.mock('expo-image', () => ({ Image: () => createElement('img') }));
vi.mock('expo-haptics', () => ({ impactAsync: async () => {}, notificationAsync: async () => {}, selectionAsync: async () => {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {}, WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1, WHEN_UNLOCKED: 2, AFTER_FIRST_UNLOCK: 3 }));
vi.mock('expo-clipboard', () => ({ setStringAsync: async (text: string) => { sent.copied.push(text); return true; } }));
vi.mock('expo-web-browser', () => ({ openBrowserAsync: async () => ({}), openAuthSessionAsync: async () => ({ type: 'cancel' }), maybeCompleteAuthSession: () => ({}) }));
vi.mock('react-native-qrcode-svg', () => ({ default: () => createElement('div', { 'data-qr': 'true' }) }));
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children?: unknown }) => createElement('div', null, children as any),
}));
vi.mock('react-native-keyboard-controller', () => {
    const pass = ({ children }: { children?: unknown }) => createElement('div', null, children as any);
    const aware = ({ children, bottomOffset }: { children?: unknown; bottomOffset?: number }) => createElement('div', { 'data-bottom-offset': bottomOffset }, children as any);
    return { KeyboardAvoidingView: pass, KeyboardAwareScrollView: aware, KeyboardController: { dismiss: async () => {} }, useKeyboardState: () => false };
});
vi.mock('expo-crypto', async () => {
    const { randomBytes } = await import('node:crypto');
    return { getRandomBytes: (len: number) => new Uint8Array(randomBytes(len)), randomUUID: () => 'a-uuid' };
});
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));
vi.mock('expo-local-authentication', () => ({
    SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
    hasHardwareAsync: async () => false, isEnrolledAsync: async () => false, getEnrolledLevelAsync: async () => 0, authenticateAsync: async () => ({ success: true }),
}));
vi.mock('expo-file-system/legacy', () => ({
    documentDirectory: 'file:///data/user/0/app/files/',
    // A community's copy is its database file and the write-ahead log beside it (utils/database-file-size.ts, sweep A21):
    // each its own size, so Database Health's figure is the two together (5 MB + 123,456 bytes, and 1 MB: 6.12 MB).
    getInfoAsync: async (uri: string) => ({ exists: true, size: uri.endsWith('-wal') ? 1024 * 1024 : 5 * 1024 * 1024 + 123_456 }),
    readDirectoryAsync: async () => [],
    deleteAsync: async () => {},
}));
vi.mock('expo-location', () => ({
    getForegroundPermissionsAsync: async () => ({ status: 'granted', canAskAgain: true }),
    requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
}));
const chosen = vi.hoisted(() => ({ now: '' }));
/** The theme the screen is drawn in: light, unless a case draws it dark (the preference the menu shows stays Light). */
const look = vi.hoisted(() => ({ theme: 'light' as 'light' | 'dark' }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors, darkColors } = await import('../../constants/colors');
    const colours = () => (look.theme === 'dark' ? darkColors : lightColors);
    return {
        useTheme: () => ({ theme: look.theme, colors: colours(), themePreference: 'light', setThemePreference(v: string) { chosen.now = v; }, patternEnabled: false, setPatternEnabled() {} }),
        useStyles: (make: (t: { theme: string; colors: unknown; patternEnabled: boolean }) => unknown) => make({ theme: look.theme, colors: colours(), patternEnabled: false }),
    };
});

const WORDS = 'apple banana cherry delta eagle fabric garden hollow island jungle kettle lemon';
const KEY = 'ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12';
const who = vi.hoisted(() => ({ identity: null as any, set: [] as unknown[] }));
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: who.identity, setIdentity: (to: unknown) => { who.set.push(to); } }) }));

// Shared with other screens: drawn as stand-ins (see the note above). NoWordsNotice's draws the label Settings hands it.
vi.mock('../../components/AvatarPickerSheet', () => ({ AvatarPickerSheet: () => null }));
// The panel's stand-in carries where Settings says a copy goes (its `copiesAt`); the sheet's keeps what Settings hands it.
vi.mock('../../components/KeeperProtectionPanel', () => ({
    KeeperProtectionPanel: ({ copiesAt, protection, rowAlone, onProtectSso }: { copiesAt?: string; protection: { state: string }; rowAlone?: boolean; onProtectSso?: (provider: string, listCommunities: boolean) => void }) => createElement('span', { onClick: () => onProtectSso?.('google', false), 'data-later-sweep': 'KeeperProtectionPanel', 'data-copies-at': copiesAt, 'data-protection': protection.state, 'data-row-alone': String(!!rowAlone) }),
}));
vi.mock('../../components/AddWordsForm', () => ({
    AddWordsForm: ({ onAdded }: { onAdded: (to: unknown) => void }) => createElement('button', { 'data-later-sweep': 'AddWordsForm', onClick: () => { who.identity = { ...who.identity, mnemonic: WORDS }; onAdded(who.identity); } }),
}));
vi.mock('../../components/RecoveryKitButtons', () => ({ RecoveryKitButtons: ({ onKept }: { onKept?: () => void }) => createElement('button', { 'data-later-sweep': 'RecoveryKitButtons', onClick: onKept }) }));
const sheet = vi.hoisted(() => ({ props: null as null | { copiesAt?: string; onCopiesChanged?: () => void } }));
vi.mock('../../components/SsoEnrolSheet', () => ({ SsoEnrolSheet: (props: { copiesAt?: string; onCopiesChanged?: () => void }) => { sheet.props = props; return null; } }));
vi.mock('../../components/PricingGuideModal', () => ({ PricingGuideModal: () => null }));
// The card: its place, and what Settings hands it to do (its own words are rest-words-render.test.ts's and one-way-back-card.test.ts's).
// `card.real`: the card itself, with its sign-in sheet, where a case is about the two together.
const card = vi.hoisted(() => ({ real: false }));
vi.mock('../../components/OneWayBackCard', async (importOriginal) => {
    const { OneWayBackCard: Real } = await importOriginal<typeof import('../../components/OneWayBackCard')>();
    return {
        OneWayBackCard: (props: { place: 'settings' | 'screen'; onShowWords?: () => void; onStillHave?: () => void }) => (card.real ? createElement(Real, props) : createElement('div', { 'data-later-sweep': 'OneWayBackCard', 'data-place': props.place },
            createElement('button', { 'data-testid': `card-${props.place}-show`, onClick: props.onShowWords }), createElement('button', { 'data-testid': `card-${props.place}-still-have`, onClick: () => props.onStillHave?.() }))),
    };
});
vi.mock('../../components/SsoButton', () => {
    const button = ({ title, onPress }: { title: string; onPress: () => void }) => createElement('button', { onClick: onPress }, title);
    return { GoogleButton: button, AppleButton: button, FacebookButton: button };
});
vi.mock('../sso-signin', () => ({
    SsoSignInError: class extends Error { constructor(public reason: string, message: string) { super(message); } },
    returnToApp: async () => {}, readNonceResponse: async () => null, signInWithProvider: async () => null,
}));
/** What adding a sign-in ends in, as utils/join-link.ts answers it. */
const linking = vi.hoisted(() => ({ answer: null as unknown, at: [] as string[] }));
vi.mock('../join-link', async (importOriginal) => ({ ...(await importOriginal<object>()), linkSignIn: async ({ url }: { url: string }) => { linking.at.push(url); return linking.answer; }, doorCopiesAt: async () => 'community' }));
vi.mock('../../components/WordsOnScreen', () => ({
    NoScreenCapture: ({ children }: { children?: unknown }) => createElement(Fragment, null, children as any),
    CopyClearsNote: () => null, NoScreenLockNote: () => null,
}));
vi.mock('../../components/NoWordsNotice', () => ({
    NoWordsNotice: ({ action }: { action?: { label: string } }) => createElement('button', { 'data-later-sweep': 'NoWordsNotice' }, action?.label ?? null),
}));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => createElement('span', { 'data-avatar': 'true' }) }));
vi.mock('../../components/useManageNode', () => ({ useManageNode: () => ({ busy: false, start() {}, dialog: null }) }));

// The node, the key vault and the phone's lock, as the cases set them.
const node = vi.hoisted(() => ({
    sessions: [] as Array<{ collectionId: string; startedAt: string }>,
    role: null as null | 'owner' | 'admin' | 'moderator',
    /** What the node says of the core settings to an owner or admin (GET /api/node-admin/me `coreSettings`); undefined: it says nothing. */
    core: undefined as undefined | { locked: boolean; at?: string },
    /** Communities that answer for themselves, by address: their own role, name and time. Any other answers as this node does. */
    at: {} as Record<string, { role: null | 'owner' | 'admin' | 'moderator'; name: string; hold?: Promise<void> }>,
    /** Whether `GET /api/node-admin/me` answered at all (false: offline, a timeout, a 5xx). */
    heard: true,
    /** While set, the node's role answer waits for it: the screen between asking and being told. */
    hold: null as null | Promise<void>,
    ownerChecked: null as number | null,
    blocked: [] as string[],
    lastPlan: false,
    /** The community's rule for copies, as its info says it (vault rethink VR2); undefined: it says none, the default. */
    rule: undefined as undefined | 'vault' | 'server' | 'none',
    /** `features` on GET /api/community/me; null: the reader's own read goes unanswered. */
    me: null as null | Record<string, unknown>,
    /** What GET /api/community/me says beside `features` (removal jury J3: who decides a removal, to a member). */
    meBeside: {} as Record<string, unknown>,
    /** GET /api/community/known-rule's answer; null: a 404, as an older node. */
    knownRule: null as null | Record<string, unknown>,
    /** The preferences the screen saved (signedRequest to /api/members/preferences), in order. */
    prefsSaved: [] as Record<string, unknown>[],
    /** What GET /api/members/preferences answers beside holiday mode. */
    prefsServed: {} as Record<string, unknown>,
    /** The community refuses every preferences save (offline, a 5xx): signedRequest throws, as it does then. */
    prefsSaveFails: false,
    /** When set, each preferences save waits here until the test refuses it (a slow answer that then times out). */
    prefsSaveHeld: null as null | Array<() => void>,
    /** Whether GET /api/community/info carries the counts: false, Share Member Count off and this reader not a member's (#3292). */
    shareCounts: true,
}));
const vault = vi.hoisted(() => ({ on: false, holds: [] as any[], offer: null as any, note: null as null | string }));
/**
 * What is kept as a way back, as each keeper answers (utils/way-back-answer.ts, the real one, reads them): null is no answer.
 * `there`: the community in use. `away`: any other. `asked`: whose copies were asked for.
 */
const kept = vi.hoisted(() => ({ words: null as null | boolean, there: null as null | string[], away: [] as null | string[], asked: [] as string[], vault: [] as string[], vaultAsked: 0, saved: [] as unknown[], knows: 'known' as string, hold: null as null | Promise<void>,
    /** The communities that heard `words_kept`, in order; `hears`: the one in use then says so, as a node does. */
    told: [] as string[], hears: false,
    /** `unreachable`: nothing arrives and nothing is answered. `lost`: a write arrives, and its answer doesn't. */
    net: 'online' as 'online' | 'unreachable' | 'lost',
    /** While set, no write is answered: what the screen says meanwhile is the phone's own. */
    gate: null as null | Promise<void> }));
vi.mock('../db', () => ({
    refreshOwnProfileFromNode: async () => false,
    getMemberProfile: async (pk: string) => (pk === 'mia-key' ? { callsign: 'Mia' } : { callsign: 'Ana', bio: 'Grows beans by the river', contact_value: '0400 000 000', contact_visibility: 'friends' }),
    updateMemberProfile: async () => {},
    signedRequest: async (route: string, body?: { preferences?: Record<string, unknown> }) => {
        if (route === '/api/members/preferences' && body?.preferences) {
            const held = node.prefsSaveHeld;
            if (held) return new Promise((_, reject) => { held.push(() => reject(new Error('Network request failed. You must be connected to a node.'))); });
            if (node.prefsSaveFails) throw new Error('Network request failed. You must be connected to a node.');
            node.prefsSaved.push(body.preferences);
        }
        return route === '/api/recovery/collect/mine' ? { collections: node.sessions, count: node.sessions.length } : {};
    },
    signedGet: async (route: string) => {
        return new Response(JSON.stringify({ show_as_connection_in_common: 'true' }), { status: 200 });
    },
    signedRequestWithMethod: async () => ({}),
    resetDmChatMemory: async () => ({ ok: true }),
    getDatabaseStats: async () => ({ members: 12, posts: 30, transactions: 4, messages: 51, integrity: 'ok' }),
    isFriendLocal: async () => true,
    removeFriendOnNode: async () => {},
    closeDB: async () => {}, initDB: async () => {}, clearDB: async () => {}, redeemInvite: async () => {}, syncMessages: async () => {},
}));
vi.mock('../blocklist', () => ({ getBlockedUsers: async () => node.blocked, getBlockedPeople: async () => node.blocked, unblockUser: async () => {}, clearBlocklist: async () => {}, BLOCKLIST_UPDATED_EVENT: 'blocklist_updated' }));
vi.mock('../crypto', () => ({ buildSignedHeaders: async () => ({}) }));
// The community's answer about a typed name (Edit Profile's line, sweep B20): each case sets it.
const nameCheck = vi.hoisted(() => ({ answer: vi.fn(async (_name: string, _url?: string, _opts?: unknown): Promise<string> => 'unknown') }));
vi.mock('../callsign-suggest', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../callsign-suggest')>()),
    checkCallsignAvailable: (name: string, url?: string, opts?: unknown) => nameCheck.answer(name, url, opts),
}));
vi.mock('../node-post', async (importOriginal) => {
    const { PURGE_TIMEOUT_MS } = await importOriginal<typeof import('../node-post')>();
    return {
        signedPost: async (url: string, route: string, body: { preferences?: { words_kept?: boolean } }) => {
            if (body?.preferences?.words_kept !== undefined) {
                if (kept.net !== 'unreachable') {
                    kept.saved.push([route, body.preferences]);
                    kept.told.push(url);
                    if (kept.hears && url === store.map.get('beanpool_anchor_url')) kept.words = true;
                }
                await kept.gate;
                if (kept.net !== 'online') throw new TypeError('Network request failed');
            }
            const there = kept.there ?? [];
            return new Response(JSON.stringify({ keepers: there.length ? [{ holderType: 'sso', count: there.length }] : [], enrolledSso: there, threshold: 1, recoverable: there.length > 0, total: there.length }), { status: 200 });
        },
        signedGet: async (_url: string, route: string) => (kept.net === 'unreachable' ? Promise.reject(new TypeError('Network request failed')) : route === '/api/community/me' && node.me
            ? new Response(JSON.stringify({ features: node.me, ...node.meBeside }), { status: 200 })
            : route === '/api/home?cards=safety' && kept.words !== null
                ? new Response(JSON.stringify({ profile: 'local', features: {}, cards: {}, me: { standing: 'member', wayBack: 'words', wordsKept: kept.words } }), { status: 200 })
                : new Response('{}', { status: 404 })),
        anchorUrl: async () => store.map.get('beanpool_anchor_url') ?? null,
        purgeAccountOnNode: async () => { deleting.asked += 1; return deleting.answer; },
        PURGE_TIMEOUT_MS,
    };
});
/** The community the phone is on, by name. */
const HERE_NAME = vi.hoisted(() => 'Mullum Commons');
/** Deleting: what the community's answer means (utils/node-post.ts purgeAccountOnNode), and how often it was asked. */
const deleting = vi.hoisted(() => ({ answer: { kind: 'no-answer' } as DeleteAnswer | DeleteNotDone, asked: 0 }));
vi.mock('../membership-probe', () => ({ fetchMembership: async () => ({ ok: true, json: async () => ({ isMember: true }) }) }));
vi.mock('../node-admin', () => {
    // As the real pair: askNodeRole is null when the node gave no answer, and fetchMyNodeRole makes that "no role".
    const askNodeRole = async (url: string) => {
        const own = node.at[url];
        if (own) { await own.hold; return { role: own.role, communityName: own.name }; }
        if (node.hold) await node.hold;
        return node.heard ? { role: node.role, communityName: HERE_NAME, ...(node.core ? { coreSettings: node.core } : {}) } : null;
    };
    return {
        askNodeRole,
        fetchMyNodeRole: async (url: string) => (await askNodeRole(url)) ?? { role: null, communityName: null },
        rememberNodeRole: () => {},
        canManageNode: (role: string | null) => role === 'owner' || role === 'admin' || role === 'moderator',
    };
});
vi.mock('../owner-words', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    fetchOwnerWordsStatus: async () => (node.role === 'owner' ? { owner: true, wordsCheckedAt: node.ownerChecked } : { owner: false, wordsCheckedAt: null }),
}));
vi.mock('../takeover-unlock', () => ({ readLockPin: async () => null, runLockOpenCheck: async () => {} }));
vi.mock('../LocalAuth', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    authenticateUser: async () => { leaving.asked += 1; return leaving.lock(); },
    getAppLockEnabled: async () => false,
    getScreenLock: async () => 'none',
    setAppLockEnabled: async () => {},
    turnAppLockOnForRole: async () => 'already-on',
}));
vi.mock('../words-behind-lock', () => ({ readWordsBehindLock: async () => ((await leaving.lock()) ? WORDS.split(' ') : null) }));
/** Signing out: the lock's answer, how often it was asked, the names list's copies the server didn't confirm, and what left the phone. */
const leaving = vi.hoisted(() => ({ lock: async (): Promise<boolean> => true, asked: 0, unconfirmed: [] as unknown[], left: 0 }));
vi.mock('../account-leaves-phone', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    namesCopiesBeforeSignOut: async () => leaving.unconfirmed,
    signOutOfThisPhone: async () => { leaving.left += 1; },
}));
vi.mock('../vault', async (importOriginal) => {
    const real = await importOriginal<Record<string, any>>();
    return {
        ...real,
        hasVault: () => vault.on,
        // Where a copy goes (vault-config.ts signInCopiesAt, with a community's rule since vault rethink VR2): from the same switch.
        signInCopiesAt: (rule?: string | null) => (rule === 'none' ? 'none' : rule === 'server' ? 'community' : vault.on ? 'vault' : 'community'),
        vaultCopyKnowledge: async () => kept.knows,
        vaultStatus: async () => { kept.vaultAsked++; return { holds: vault.holds, providers: kept.vault }; },
        approvedHolds: async () => [],
        forgetEndedApprovals: async () => {},
    };
});
vi.mock('../keeper-enrolment', async () => {
    const { VaultError, VAULT_MESSAGES } = await import('../vault');
    return {
        vaultProtection: async () => { if (vault.note) throw new VaultError('locked', VAULT_MESSAGES.paused); return { enrolled: kept.vault.map(() => 'sso'), generation: 1, skipped: [], available: kept.vault.length, enrolledSso: kept.vault, threshold: 1, isSingleBlob: true }; },
        enrolmentFromVault: () => ({ enrolled: [], generation: 1, skipped: [], available: 0, enrolledSso: [], threshold: 1, isSingleBlob: true }),
        disconnectSsoKeeper: async () => ({ success: true }),
        findableFrom: () => ({}),
    };
});
vi.mock('../vault-move', () => ({
    vaultMoveOffer: async () => vault.offer, finishMove: async () => {}, moveLater: async () => {}, removeInstead: async () => true,
    communityCopyStatus: async (_who: unknown, url: string) => {
        kept.asked.push(url);
        const says = url === store.map.get('beanpool_anchor_url') ? 'there' : 'away';
        await kept.hold;
        return kept[says] && kept.net !== 'unreachable' ? { providers: kept[says], generation: 1 } : null;
    },
    pendingCommunityRemovals: async () => [],
}));
vi.mock('../delete-here', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    planDelete: async () => (node.lastPlan
        ? { kind: 'last', here: NODE, hereName: HERE_NAME }
        : { kind: 'this-one', here: NODE, hereName: HERE_NAME, keeps: [{ url: 'https://castle.example', name: 'Castlemaine', membership: 'member' }, { url: 'https://hills.example', name: 'Hills', membership: 'unreachable' }], next: { url: 'https://castle.example', name: 'Castlemaine', membership: 'member' } }),
}));
vi.mock('../../services/pillar-sync', () => ({
    requestSync: async () => {}, isPillarSyncActive: () => false, syncLandedOnThisCopy: async () => false, PILLAR_SYNC_ENDED: 'pillar_sync_ended',
    performSyncWhenFree: async () => ({ success: true }), forceResyncNotice: () => ({ title: 'Success', message: '' }), syncCursorKeysOf: () => [],
}));
vi.mock('../use-global-entry', () => ({ useGlobalEntry: () => 'join' }));
// The saved list and the guest mark, real but watched: "Add a community by address" on a server with no owner must write
// neither (DESIGN-new-operator-path-fable.md, decision 1).
vi.mock('../nodes', async (importOriginal) => {
    const real = await importOriginal<typeof import('../nodes')>();
    return { ...real, addSavedNode: vi.fn(real.addSavedNode), markGuestNode: vi.fn(real.markGuestNode), clearGuestNode: vi.fn(real.clearGuestNode) };
});
// The guest visit (utils/use-global-guest-visit.ts): what Saved communities' global button starts, recorded.
const visits = vi.hoisted(() => ({ n: 0, pushed: [] as unknown[], replaced: [] as unknown[], visiting: false }));
vi.mock('../use-global-guest-visit', () => ({
    useGlobalGuestVisit: () => ({ visit: async () => { visits.n++; return { kind: 'guest' }; }, get visiting() { return visits.visiting; } }),
}));

import { BEANS_SIGN_WORDS, SIGN_OUT_WORDS, pseudoLocalise, setLanguage, t, type DeleteAnswer, type DeleteNotDone, type UiLang } from '@beanpool/core';
import { resetUnclearAsksForTest } from '../delete-here';
import { LanguageProvider, DrawnInLanguage } from '../../components/LanguageProvider';
import { ownerRowWords } from '../../components/OwnerWordsCard';
import { holdEndsWords } from '../../components/RecoveryAlertBanner';
import { OWNER_WORDS_COPY } from '../owner-words';
import { holdEndsText } from '../vault';
import { copiesRuleNow } from '../copies-rule';
import { SETTINGS_SECTIONS, type SettingsSection } from '../in-screen-back';
import { PUSH_REGISTERED_AT_STORE_KEY } from '../storage-keys';
import { readerFeaturesHeld } from '../reads-own';
import { communitySwitched } from '../community-switch';
import { openPlace, openTab } from '../open-tab';
import { readRootStackFrom } from '../root-stack';
import { createRealNavigator } from './real-navigator';
import { redirectSystemPath } from '../../app/+native-intent';
import SettingsScreen from '../../app/(tabs)/settings';
import { lightColors, darkColors } from '../../constants/colors';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { addSavedNode, clearGuestNode, markGuestNode } from '../nodes';
import { transferTarget } from '../pair-device-target';
import { oneWayBackStoreKey, SAVED_NODES_STORE_KEY, wordsWrittenDownStoreKey } from '../storage-keys';
import { resendWordsKept } from '../words-kept';

const NODE = 'https://mullum.example';

/** Everything members, the community and the vault wrote, and what is typed or named as it is: shown as written. */
const OTHERS = [
    'Ana', 'Mia', 'Grows beans by the river', '0400 000 000', 'Mullum Commons', 'Castlemaine', 'Hills', NODE, 'https://castle.example',
    'beanpool.org', 'DELETE', 'Google', 'mia-key', `${KEY.slice(0, 6)}...${KEY.slice(-6)}`, KEY.slice(0, 16),
    // "Use BeanPool on a computer" draws the address a piece to each dotted part ("mullum." "example"), without its https://.
    'yourtown.beanpool.org', 'INV-', 'mullum.example', 'mullum.', 'example', ...WORDS.split(' '),
].sort((a, b) => b.length - a.length);

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    resetUnclearAsksForTest();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    params.now = {};
    alerts.said.length = 0;
    alerts.buttons.length = 0;
    sent.shared.length = 0;
    sent.copied.length = 0;
    visits.n = 0;
    visits.pushed.length = 0;
    visits.replaced.length = 0;
    visits.visiting = false;
    store.map.clear();
    store.map.set('beanpool_anchor_url', NODE);
    store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile: 'local', features: { beans: true, escrow: true, nearbyListings: { radiusKm: 10, max: 500 } }, checkedAt: new Date().toISOString() } }));
    who.identity = { publicKey: KEY, privateKey: 'me-priv', callsign: 'Ana', mnemonic: WORDS };
    node.sessions = [];
    node.role = null;
    node.core = undefined;
    node.at = {};
    node.heard = true;
    node.hold = null;
    node.ownerChecked = null;
    node.blocked = [];
    node.lastPlan = false;
    node.rule = undefined;
    node.me = null;
    node.meBeside = {};
    node.knownRule = null;
    node.prefsSaved = [];
    node.prefsServed = {};
    node.prefsSaveFails = false;
    node.prefsSaveHeld = null;
    node.shareCounts = true;
    Object.assign(leaving, { lock: async () => true, asked: 0, unconfirmed: [], left: 0 });
    Object.assign(deleting, { answer: { kind: 'no-answer' }, asked: 0 });
    who.set.length = 0;
    look.theme = 'light';
    readerFeaturesHeld.clear();
    sheet.props = null;
    vault.on = false;
    vault.holds = [];
    vault.offer = null;
    vault.note = null;
    Object.assign(kept, { words: null, there: null, away: [], asked: [], vault: [], vaultAsked: 0, saved: [], knows: 'known', hold: null, told: [], hears: false, net: 'online', gate: null });
    card.real = false;
    Object.assign(linking, { answer: null, at: [] });
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
        const u = String(url);
        if (u.includes('/api/members/preferences')) return new Response(JSON.stringify({ holiday_mode: 'false', ...node.prefsServed }), { status: 200 });
        if (u.includes('/api/community/known-rule') && node.knownRule) return new Response(JSON.stringify(node.knownRule), { status: 200 });
        if (u.includes('/api/community/info')) return new Response(JSON.stringify({ ...(node.shareCounts ? { memberCount: 14, postCount: 30, transactionCount: 9 } : {}), commonsBalance_c: 0, ...(node.rule ? { recoveryCopies: node.rule } : {}) }), { status: 200 });
        return new Response('{}', { status: 404 });
    }) as typeof fetch;
});
afterEach(() => { act(() => root.unmount()); host.remove(); setLanguage('en'); });

const settle = async (n = 10) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function renderIn(lang: UiLang) {
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: lang }, createElement(SettingsScreen)) as any); });
    await settle();
}
const click = async (el: Element | null | undefined, what: string) => {
    expect(el, what).toBeTruthy();
    await act(async () => { (el as HTMLElement).click(); });
    await settle(6);
};
/** Settings at one of its sections, as a member gets there: Back to the index, then the section's row. */
const toIndex = async () => { for (let i = 0; i < 5 && host.querySelector('[data-testid="settings-back"]'); i++) await click(host.querySelector('[data-testid="settings-back"]'), 'Back'); };
const goTo = async (section: SettingsSection) => {
    await toIndex();
    await click(host.querySelector(`[data-testid="settings-index-${section}"]`), `the index's row for ${section}`);
};
/** The sign-out sheet once it has checked what is kept (utils/sign-out-facts.ts asks the community first). */
const openSignOut = async () => {
    await goTo('leaving'); await click(row('Sign out of this phone'), 'Sign out of this phone');
    await checked();
};
const checked = async () => { await vi.waitFor(async () => { await settle(2); expect(host.querySelector('[data-spinner]')).toBeNull(); }, { timeout: 10_000 }); };
const type = async (el: Element | null | undefined, text: string) => {
    expect(el).toBeTruthy();
    const input = el as HTMLInputElement;
    await act(async () => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        set.call(input, text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle(2);
};
/** The button whose own words are `english` in the language drawn now (xx: bracketed). */
const row = (english: string, lang: UiLang = 'xx') => {
    const shown = lang === 'xx' ? pseudoLocalise(english) : english;
    return Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes(shown)) ?? null;
};
const byLabel = (label: string) => host.querySelector(`[aria-label="${label.replace(/"/g, '\\"')}"]`);
/** A button's visible words: its text without the emoji or arrow drawn beside them. */
const visibleWords = (b: Element | null) => (b?.textContent ?? '').replace(/^[^\p{L}\p{N}[]+|[^\p{L}\p{N}\]]+$/gu, '');
/** Each button is named by its visible words, one key for both, in the language drawn (WCAG 2.5.3). */
function namedByItsWords(...words: string[]) {
    for (const english of words) {
        const b = row(english);
        expect(b, english).toBeTruthy();
        expect(visibleWords(b), english).toBe(pseudoLocalise(english));
        expect(b!.getAttribute('aria-label'), english).toBe(visibleWords(b));
    }
}

/** Text with letters outside a pseudo-locale bracket, once what others wrote is taken out. */
function outsideBrackets(text: string | null | undefined): boolean {
    if (!text) return false;
    let rest = text;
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
const bracketed = () => Array.from(host.querySelectorAll('span')).filter((s) => /^\[.*\]$/su.test(s.textContent ?? '')).length;

describe('Settings in the pseudo-locale: every word on it came through t() (words S3d)', () => {
    it('the index and every section: the header row, every group and row, the toggles, Appearance, the Language row, the version', async () => {
        await renderIn('xx');
        expect(host.textContent).toContain(pseudoLocalise('ACCOUNT & IDENTITY'));
        expect(host.textContent).toContain(pseudoLocalise('BEANPOOL OS {version} (Build {build})').split('{version}')[0]);
        expect(bypassing(), 'the index').toEqual([]);
        let words = bracketed();
        for (const section of SETTINGS_SECTIONS.filter((x) => x !== 'admin')) {
            await goTo(section);
            words += bracketed();
            expect(bypassing(), section).toEqual([]);
            if (section !== 'app') continue;
            expect(host.textContent).toContain(pseudoLocalise('Holiday Mode'));
            expect(host.textContent).toContain(pseudoLocalise('Same as phone'));
            expect(host.querySelector('[data-testid="settings-your-area"]')).not.toBeNull();
        }
        expect(words).toBeGreaterThan(60);
    });

    it('a phone without the 12 words: "Your way back in" says there is no copy, and its button opens the form', async () => {
        who.identity = { publicKey: KEY, privateKey: 'me-priv', callsign: 'Ana' };
        await renderIn('xx');
        await goTo('account'); await click(host.querySelector('[data-testid="settings-way-back"]'), 'Your way back in');
        expect(host.textContent).toContain(pseudoLocalise('This phone has no copy of your 12 words.'));
        expect(row('Show my 12 words')).toBeNull();
        namedByItsWords('Add my 12 words');
        expect(bypassing(), 'the screen').toEqual([]);
        await click(row('Add my 12 words'), 'Add my 12 words');
        expect(host.querySelector('[data-later-sweep="AddWordsForm"]')).not.toBeNull();
        expect(host.textContent).toContain(pseudoLocalise('Connect a sign-in'));
        expect(bypassing(), 'the form').toEqual([]);
    });

    it('what only Settings draws: a recovery underway, a restore at the key vault, the move card, Community Admin and Community Keys', async () => {
        node.sessions = [{ collectionId: 'c1', startedAt: new Date(Date.now() - 3600_000).toISOString() }, { collectionId: 'c2', startedAt: new Date().toISOString() }];
        node.role = 'owner';
        node.ownerChecked = Date.UTC(2026, 9, 3);
        vault.on = true;
        vault.holds = [{ holdId: 'h1', provider: 'google', openedAt: Date.now() - 3600_000, releaseAt: Date.now() + 5 * 3600_000 }];
        vault.offer = { kind: 'move', provider: 'google', communityUrl: NODE };
        await renderIn('xx');
        expect(host.textContent).toContain(pseudoLocalise('Someone is recovering your account'));
        expect(host.textContent).toContain(pseudoLocalise('Someone is getting back into your account'));
        expect(host.textContent).toContain(pseudoLocalise('COMMUNITY ADMIN'));
        expect(host.textContent).toContain(pseudoLocalise('COMMUNITY KEYS'));
        expect(host.textContent).toContain(pseudoLocalise('{n} active sessions • Started {when}').split('{n}')[0]);
        expect(bypassing()).toEqual([]);
        // The emergency Stop buttons are named by their visible words, one key each, in any language (WCAG 2.5.3).
        for (const words of ['Stop It Now', 'Stop']) expect(row(words)?.getAttribute('aria-label'), words).toBe(pseudoLocalise(words));
        // Their questions and answers.
        await click(row('Stop It Now'), 'Stop It Now');
        await click(row('Stop'), 'Stop (the vault)');
        await click(row("Yes, it's me"), "Yes, it's me");
        await click(row('Remove it instead'), 'Remove it instead');
        await goTo('admin');
        await click(row('Sign out everywhere'), 'Sign out everywhere');
        expect(alerts.said.length).toBeGreaterThan(8);
        expect(bypassing()).toEqual([]);
    });

    it('Your way back in: the vault\'s word when it can\'t say, the 12 words shown, copied and put away; My key code on its own page', async () => {
        vault.on = true;
        vault.note = 'paused';
        params.now = { section: 'protection' };
        await renderIn('xx');
        expect(host.textContent).toContain(pseudoLocalise('Your way back in'));
        expect(host.textContent).toContain(pseudoLocalise('If this phone is lost, this is how you get back in.'));
        expect(host.textContent).toContain(pseudoLocalise('Getting back in with a sign-in is paused for a little while. Your 12 words work any time.'));
        expect(bypassing(), 'before Show').toEqual([]);
        namedByItsWords('Show my 12 words');
        await click(row('Show my 12 words'), 'Show');
        expect(host.textContent).toContain('apple');
        expect(byLabel(pseudoLocalise('Word {n}: {word}').replace('{n}', '1').replace('{word}', 'apple'))).not.toBeNull();
        namedByItsWords('Copy', 'Hide');
        await click(row('Copy'), 'Copy');
        expect(sent.copied).toEqual([WORDS]);
        expect(host.textContent).toContain(pseudoLocalise('Copied'));
        expect(bypassing(), 'shown').toEqual([]);
        await click(row('Hide'), 'Hide');
        expect(host.textContent).not.toContain('apple');
        await click(row('← Back'), 'Back');
        await goTo('account'); await click(row('My key code'), 'My key code');
        expect(host.textContent).toContain(pseudoLocalise("If a chat with you ever says your key changed, the other person can check this code against the one their phone shows. It isn't secret: it's safe to read out."));
        expect(bypassing(), 'My key code').toEqual([]);
    });

    // One order in every build (AS4, design §2.2): the 12 words, the sign-in block, the admins' row, then the way to every copy.
    // Before, a build without a key vault drew the sign-in panel above the words, and each build had its own sentences.
    it.each([true, false])('the 12 words first and the sign-in after, in the same words (key vault in the build: %s)', async (on) => {
        const at = (what: string) => { const i = host.innerHTML.indexOf(what); expect(i, what).toBeGreaterThan(-1); return i; };
        params.now = { section: 'protection' };
        vault.on = on;
        await renderIn('xx');
        const order = [pseudoLocalise('If this phone is lost, this is how you get back in.'), pseudoLocalise('Your 12 words'), pseudoLocalise('Show my 12 words'), pseudoLocalise('A sign-in'),
            'data-later-sweep="KeeperProtectionPanel"', pseudoLocalise('Where your account can be brought back from')].map(at);
        expect(order).toEqual([...order].sort((a, b) => a - b));
        expect(host.textContent).toContain(pseudoLocalise('They open your account on any phone or computer.'));
        expect(host.textContent).toContain(pseudoLocalise('Keep them private. Nobody from BeanPool or your community will ever ask for them.'));
        expect(host.textContent).not.toContain('Recovery');
        expect(bypassing()).toEqual([]);
    });

    // Vault rethink VR2: "Your way back in" read the rule as the key vault, and the owners set `none` since. The sheet's
    // connect asked the rule afresh (copies-rule.ts copiesRuleNow, which keeps the answer) and linked nothing, and tells the
    // screen as it closes (components/SsoEnrolSheet.tsx onCopiesChanged): the screen reads the rule again, and its panel is
    // the community's no-copies row, which offers no sign-in.
    it('Your way back in, told the rule moved to none as the sheet closes: reads it again, and offers no sign-in', async () => {
        const panelSays = () => host.querySelector('[data-later-sweep="KeeperProtectionPanel"]')?.getAttribute('data-copies-at');
        vault.on = true;
        node.rule = 'vault';
        params.now = { section: 'protection' };
        await renderIn('xx');
        expect(panelSays()).toBe('vault');
        expect(sheet.props?.copiesAt).toBe('vault');
        node.rule = 'none';
        expect(await copiesRuleNow(NODE)).toBe('none');
        await settle();
        expect(panelSays(), 'not told yet: the screen still says the key vault').toBe('vault');
        await act(async () => { sheet.props!.onCopiesChanged!(); });
        await settle();
        expect(panelSays()).toBe('none');
        expect(sheet.props?.copiesAt).toBe('none');
        expect(bypassing(), 'keeps none').toEqual([]);
    });

    it('Edit Profile, Notification Preferences with the event reminders, Chat memory', async () => {
        await renderIn('xx');
        await click(byLabel(pseudoLocalise('Edit profile')), 'Edit profile');
        expect(host.textContent).toContain(pseudoLocalise('Who can see this?'));
        expect(host.textContent).toContain(pseudoLocalise('People you have added as friends'));
        expect(bypassing(), 'profile').toEqual([]);
        await click(row('Cancel'), 'Cancel');
        await goTo('app'); await click(row('Notification Preferences'), 'Notification Preferences');
        expect(host.textContent).toContain(pseudoLocalise('1 day before'));
        expect(host.textContent).toContain(pseudoLocalise('Reminders arrive with your Marketplace alerts, so they stop if you switch those off. You can change the reminder on any one event.'));
        expect(bypassing(), 'notifications').toEqual([]);
        await click(row('← Back'), 'Back');
        await goTo('account'); await click(row('Chat memory'), 'Chat memory');
        expect(host.textContent).toContain(pseudoLocalise('Reset'));
        expect(bypassing(), 'chat memory').toEqual([]);
    });

    it('Advanced: saved communities, the global door, Add Manual Node; Database Health with its numbers', async () => {
        await renderIn('xx');
        await goTo('system'); await click(row('Saved communities'), 'Saved communities');
        await settle();
        expect(host.textContent).toContain(pseudoLocalise('Saved communities'));
        expect(host.textContent).toContain(pseudoLocalise('The communities this phone has joined. Your key and 12 words are the same in each; switch to one to use it.'));
        expect(host.textContent).toContain(pseudoLocalise('Have an invite code for this community?'));
        expect(host.textContent).toContain(pseudoLocalise('Run this community? Owners and admins see a Manage row at the top of Settings.'));
        expect(host.textContent).toContain(pseudoLocalise('Add a community by address'));
        expect(host.textContent).toContain(pseudoLocalise('Connect to a community by typing its address. Your phone will save it to this list and switch to it.'));
        // Guest view first (utils/global-guest-visit.ts): on another community, the global community opens as a guest.
        expect(host.textContent).toContain(pseudoLocalise('Join the global community'));
        expect(host.textContent).toContain(pseudoLocalise('Meet people from everywhere and find communities near you. Look around first as a guest, then tap Join at the top to join as the account on this phone: your key and your 12 words stay the same, and nothing changes in your other communities.'));
        expect(host.textContent).toContain(pseudoLocalise('🌍 Look around the global community'));
        expect(host.textContent).toContain(pseudoLocalise('Active Node'));
        expect(bypassing(), 'advanced').toEqual([]);
        await click(row("Clear this phone's copy and download again"), "Clear this phone's copy and download again");
        expect(bypassing(), 'resync question').toEqual([]);
        await click(row('← Back'), 'Back');
        await goTo('system'); await click(row('Database Health & Stats'), 'Database Health');
        await settle();
        expect(host.textContent).toContain(pseudoLocalise('Cached Members'));
        expect(host.textContent).toContain(pseudoLocalise('⚠️ Node has {n}').replace('{n}', '14'));
        expect(host.textContent).toContain(pseudoLocalise('{size} MB').replace('{size}', '6.12'));
        expect(bypassing(), 'diagnostics').toEqual([]);
    });

    it('Sign out of this phone: the rows, each sheet and the question, with no word to type and no pop-up before the lock', async () => {
        await renderIn('xx');
        await goTo('leaving');
        expect(host.textContent).toContain(pseudoLocalise('Leaving'));
        expect(host.textContent).toContain(pseudoLocalise('In {community}, for good').replace('{community}', new URL(NODE).host));
        await openSignOut();
        expect(host.textContent).toContain(pseudoLocalise('Keep your 12 words first'));
        namedByItsWords('Show my 12 words', 'I still have my 12 words', 'Sign out without them', 'Cancel');
        expect(host.querySelector('input')).toBeNull();
        expect(bypassing(), 'keep your 12 words first').toEqual([]);
        await click(row('Sign out without them'), 'Sign out without them');
        expect(host.textContent).toContain(pseudoLocalise('Sign out with no way back?'));
        namedByItsWords('Go back', 'Sign out anyway');
        expect(bypassing(), 'the question').toEqual([]);
        await click(row('Go back'), 'Go back');
        // Show my 12 words, then the page's own Back: the sheet again, read afresh.
        await click(row('Show my 12 words'), 'Show my 12 words');
        expect(host.textContent).toContain('apple');
        await click(row('← Back'), 'Back');
        await checked();
        expect(host.textContent).toContain(pseudoLocalise('Keep your 12 words first'));
        expect(host.textContent).not.toContain('apple');
        await click(row('I still have my 12 words'), 'I still have my 12 words');
        expect(host.textContent).toContain(pseudoLocalise('To come back, you will need your 12 words.'));
        namedByItsWords('Sign out', 'Cancel');
        expect(bypassing(), 'ready').toEqual([]);
        expect(alerts.said).toEqual([]);
    });

    // The header row is over the index alone, so its Edit and photo can't leave the sheet without its Cancel (deciding review of #3499).
    it.each([
        ['Edit', 'the sheet', 'Cancel'], ['Edit', 'the question', 'Cancel'], ['the photo', 'the sheet', 'Cancel'], ['Edit', 'the sheet', 'Save Profile'],
    ])('no %s over %s; tapped from the index, then %s: Back from the next page is its section, never the sheet', async (by, over, out) => {
        // The community takes the profile, so Save goes back to the list.
        const answered = globalThis.fetch;
        globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => (String(url).includes('/api/profile/update')
            ? new Response(JSON.stringify({ success: true, profile: {} }), { status: 200 }) : answered(url, init))) as typeof fetch;
        await renderIn('en');
        await goTo('leaving'); await click(row('Sign out of this phone', 'en'), 'Sign out of this phone');
        await checked();
        if (over === 'the question') await click(row('Sign out without them', 'en'), 'Sign out without them');
        const edit = () => (by === 'Edit' ? row('✏️ Edit', 'en') : byLabel('Edit profile'));
        expect(edit()).toBeNull();
        await toIndex();
        await click(edit(), by);
        expect(row('Save Profile', 'en')).toBeTruthy();
        await click(row(out, 'en'), out);
        const list = (has: string) => { expect(row(has, 'en')).toBeTruthy(); expect(host.textContent).not.toContain('Keep your 12 words first'); };
        list('ACCOUNT & IDENTITY');
        await goTo('account'); await click(row('Your way back in', 'en'), 'Your way back in');
        await click(row('← Back', 'en'), 'Back');
        list('Link a device');
    });

    it('a phone without the 12 words: Keep a way back in first', async () => {
        who.identity = { publicKey: KEY, privateKey: 'me-priv', callsign: 'Ana' };
        await renderIn('xx');
        await openSignOut();
        expect(host.textContent).toContain(pseudoLocalise('Keep a way back in first'));
        expect(host.textContent).not.toContain(pseudoLocalise('Show my 12 words'));
        expect(bypassing()).toEqual([]);
    });

    describe('signing out asks the lock first, on every path', () => {
        const ready = async () => { await renderIn('en'); await goTo('leaving'); await click(row('Sign out of this phone', 'en'), 'the row'); await checked(); await click(row('I still have my 12 words', 'en'), 'said kept'); };
        /** The sheet's own Sign out: the row with these words is behind it. */
        const signOut = () => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Sign out');

        it('a check that does not pass signs nobody out, and shows no words', async () => {
            await ready();
            leaving.lock = async () => false;
            await click(signOut(), 'Sign out');
            expect(leaving).toMatchObject({ asked: 1, left: 0 });
            expect(host.textContent).toContain('Sign out of this phone?');
            await click(row('Cancel', 'en'), 'Cancel');
            who.identity = { ...who.identity };
            store.map.clear();
            store.map.set('beanpool_anchor_url', NODE);
            await goTo('leaving'); await click(row('Sign out of this phone', 'en'), 'the row');
            await checked();
            await click(row('Show my 12 words', 'en'), 'Show my 12 words');
            expect(host.textContent).toContain('Keep your 12 words first');
            expect(host.textContent).not.toContain('apple');
        });

        it('a pass signs out once, however often it is tapped, and says so', async () => {
            await ready();
            let pass = (_: boolean) => {};
            leaving.lock = () => new Promise((r) => { pass = r; });
            await click(signOut(), 'Sign out');
            await click(signOut(), 'Sign out again');
            expect(leaving).toMatchObject({ asked: 1, left: 0 });
            await act(async () => pass(true));
            await settle();
            expect(leaving.left).toBe(1);
            expect(alerts.said).toEqual(['Signed out', 'Your account is still in your community.']);
        });

        it('a pass that lands after the member closed the sheet signs nobody out', async () => {
            await ready();
            let pass = (_: boolean) => {};
            leaving.lock = () => new Promise((r) => { pass = r; });
            await click(signOut(), 'Sign out');
            await click(row('Cancel', 'en'), 'Cancel');
            await act(async () => pass(true));
            await settle();
            expect(leaving.left).toBe(0);
        });

        it('a pass that lands after Go back signs nobody out: the member is on the sheet that warns', async () => {
            await renderIn('en');
            await goTo('leaving'); await click(row('Sign out of this phone', 'en'), 'the row');
            await checked();
            await click(row('Sign out without them', 'en'), 'Sign out without them');
            let pass = (_: boolean) => {};
            leaving.lock = () => new Promise((r) => { pass = r; });
            await click(row('Sign out anyway', 'en'), 'Sign out anyway');
            await click(row('Go back', 'en'), 'Go back');
            await act(async () => pass(true));
            await settle();
            expect(leaving).toMatchObject({ asked: 1, left: 0 });
            expect(host.textContent).toContain('Keep your 12 words first');
            // And the way out still works: asked again, it signs out.
            leaving.lock = async () => true;
            await click(row('Sign out without them', 'en'), 'Sign out without them');
            await click(row('Sign out anyway', 'en'), 'Sign out anyway');
            expect(leaving).toMatchObject({ asked: 2, left: 1 });
        });

        it.each([['confirmed', []], ['not confirmed', [{ anchor: NODE, onlyKey: 2 }]]])("Android's Back while the names list's copies are saved (%s): nobody is signed out, and the sheet that warns gets no Sign out of its own", async (_, unconfirmed) => {
            await renderIn('en');
            await goTo('leaving'); await click(row('Sign out of this phone', 'en'), 'the row');
            await checked();
            await click(row('Sign out without them', 'en'), 'Sign out without them');
            let saved = (_: unknown[]) => {};
            leaving.unconfirmed = new Promise<unknown[]>((r) => { saved = r; }) as never;
            await click(row('Sign out anyway', 'en'), 'Sign out anyway');
            await act(async () => { androidBack.asks.at(-1)!(); });
            await act(async () => saved(unconfirmed));
            await settle();
            expect(leaving).toMatchObject({ asked: 1, left: 0 });
            expect(host.textContent).toContain('Keep your 12 words first');
            expect(row('Sign out anyway', 'en')).toBeFalsy();
        });

        it("the names list's words stay in the sheet; Try again and Sign out anyway each ask the lock again", async () => {
            await ready();
            leaving.unconfirmed = [{ anchor: NODE, onlyKey: 2 }];
            await click(signOut(), 'Sign out');
            expect(host.textContent).toContain('This phone holds the only copy of the names list’s key 2');
            expect(leaving).toMatchObject({ asked: 1, left: 0 });
            await click(row('Save the names as a PDF', 'en'), 'the PDF');
            expect(visits.pushed).toEqual(['/names-list']);
            await click(row('Try again', 'en'), 'Try again');
            expect(leaving).toMatchObject({ asked: 2, left: 0 });
            await click(row('Sign out anyway', 'en'), 'Sign out anyway');
            expect(leaving).toMatchObject({ asked: 3, left: 1 });
        });
    });

    /** The page, once the other communities have answered. */
    const openDelete = async (lang: UiLang = 'en') => {
        await renderIn(lang);
        await goTo('leaving'); await click(row('Delete my account', lang), 'Delete my account');
        await settle();
    };
    /** The page's own red button: the list's row has more words than these. */
    const deleteButton = () => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Delete my account')!;

    it('Delete my account: with the keyboard up, the form keeps the button under the name box above it (walk of 1.4.12)', async () => {
        const offset = () => Number(host.querySelector('[data-bottom-offset]')!.getAttribute('data-bottom-offset'));
        await renderIn('en');
        expect(offset()).toBe(16);
        await goTo('leaving'); await click(row('Delete my account', 'en'), 'Delete my account');
        await settle();
        // The block under the name box as this harness lays it out (40), the stack's gap (12) and a little air (8).
        expect(offset()).toBe(60);
    });

    it('Delete my account: one screen, section 2.5, with what this phone keeps; every word through t()', async () => {
        await openDelete('xx');
        for (const [english, values] of [
            ['Delete your account in {community}?', { community: HERE_NAME }],
            ['Your name, photo, posts and messages there are deleted.', {}],
            ["Your Beans there go to the community's Commons.", {}],
            ["It can't be undone. Your 12 words won't bring it back.", {}],
            ["You can't join {community} again with this account.", { community: HERE_NAME }],
            ["{names} couldn't be reached, so it counts as one you are still in.", { names: 'Hills' }],
            ['Type your name, {name}, to delete your account', { name: 'Ana' }],
            ['Or type {word}.', { word: 'DELETE' }],
        ] as Array<[string, Record<string, string>]>) {
            const drawn = Object.entries(values).reduce((text, [k, v]) => text.replace(`{${k}}`, v), pseudoLocalise(english));
            expect(host.textContent, english).toContain(drawn);
        }
        expect(host.textContent).not.toContain(pseudoLocalise('Show my 12 words'));
        namedByItsWords('Delete my account', 'Back to Settings');
        expect(bypassing()).toEqual([]);
        await type(host.querySelector('input'), 'ana');
        await click(row('Delete my account'), 'Delete my account');
        expect(alerts.said).toContain(pseudoLocalise('No clear answer'));
        expect(bypassing(), 'no answer').toEqual([]);
    });

    it('Delete my account at the last community: the app signs out too, and Show my 12 words comes back to the page', async () => {
        node.lastPlan = true;
        await openDelete('xx');
        expect(host.textContent).toContain(pseudoLocalise('This is your only community on this phone, so the app signs out too.'));
        expect(host.textContent).toContain(pseudoLocalise('If you use this account anywhere else, keep your 12 words first.'));
        // A build without the key vault says nothing of one.
        expect(host.textContent).not.toContain(pseudoLocalise("If BeanPool's key vault"));
        namedByItsWords('Show my 12 words', 'Delete my account', 'Back to Settings');
        expect(bypassing()).toEqual([]);
        await type(host.querySelector('input'), 'Ana');
        await click(row('Show my 12 words'), 'Show my 12 words');
        expect(host.textContent).toContain('apple');
        // Android's Back twice: the delete page with what was typed, then the list.
        await act(async () => { androidBack.asks.at(-1)!(); });
        await settle();
        expect(host.textContent).not.toContain('apple');
        expect((host.querySelector('input') as HTMLInputElement).value).toBe('Ana');
        await act(async () => { androidBack.asks.at(-1)!(); });
        await settle();
        expect(row('Sign out of this phone')).toBeTruthy();
        expect(deleting.asked).toBe(0);
    });

    it('at the last community in a build with the key vault: its line is there, and with no 12 words here the way to "Your way back in"', async () => {
        node.lastPlan = true;
        vault.on = true;
        who.identity = { publicKey: KEY, privateKey: 'me-priv', callsign: 'Ana' };
        await openDelete('xx');
        expect(host.textContent).toContain(pseudoLocalise("If BeanPool's key vault keeps half of a locked copy of your key for your community's admins, or a copy from a sign-in you linked, it is removed first."));
        expect(host.textContent).not.toContain(pseudoLocalise('Show my 12 words'));
        expect(host.querySelector('[data-later-sweep="NoWordsNotice"]')?.textContent).toBe(pseudoLocalise('Check your way back in first'));
        expect(bypassing()).toEqual([]);
    });

    it('Sign out instead opens the sign-out sheet; Holiday Mode goes to the list', async () => {
        await openDelete();
        await click(row('Sign out instead', 'en'), 'Sign out instead');
        await checked();
        expect(host.textContent).toContain('Keep your 12 words first');
        await click(row('Cancel', 'en'), 'Cancel');
        await goTo('leaving'); await click(row('Delete my account', 'en'), 'the row');
        await click(row('Holiday Mode', 'en'), 'Holiday Mode');
        expect(byLabel('Toggle Holiday Mode')).not.toBeNull();
        expect(deleting.asked + leaving.asked).toBe(0);
    });

    it('a community without Beans says nothing of them', async () => {
        store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile: 'local', features: { beans: false }, checkedAt: new Date().toISOString() } }));
        await openDelete();
        expect(host.textContent).toContain('Your name, photo, posts and messages there are deleted.');
        expect(host.textContent).not.toContain('Your Beans there');
    });

    // The anchor (AS3): the community first, and the phone's own copy only after its yes. Over every answer it can give, at the
    // last community and at one of several: what the phone says, and what is still on it. Which answer is which:
    // delete-leaves-one-community.test.ts.
    describe('Delete my account, over every answer the community can give', () => {
        const NOTHING = 'Nothing on this phone changed.';
        const AGAIN = 'Try again. If it was deleted, that finishes it on this phone.';
        const DEAL = 'You have a deal under way. Finish or cancel it first.';
        const TOO_OLD = "This community's server runs BeanPool 1.3.0. This app needs 1.4.0 or newer. Its operator must update.";
        const NOT_YES: Array<[string, DeleteNotDone, title: string, said: string]> = [
            ['refused', { kind: 'refused', reason: DEAL }, 'Not deleted', `${DEAL}\n\n${NOTHING}`],
            ['nothing sent', { kind: 'not-sent', reason: TOO_OLD }, 'Not deleted', `${TOO_OLD}\n\n${NOTHING}`],
            ['the phone moved', { kind: 'moved' }, 'Not deleted', `This phone is on a different community now. Open Delete my account again.\n\n${NOTHING}`],
            ['no answer', { kind: 'no-answer' }, 'No clear answer', `${HERE_NAME} didn't answer, so we can't tell whether your account there was deleted.\n\n${NOTHING}\n\n${AGAIN}`],
            ['unreadable', { kind: 'unreadable' }, 'No clear answer', `We couldn't read the answer from ${HERE_NAME}, so we can't tell whether your account there was deleted.\n\n${NOTHING}\n\n${AGAIN}`],
        ];
        const run = async (answer: typeof deleting.answer, last: boolean) => {
            node.lastPlan = last;
            deleting.answer = answer;
            await openDelete();
            await type(host.querySelector('input'), 'Ana');
            await click(deleteButton(), 'Delete my account');
            await settle();
        };
        for (const last of [true, false]) {
            it.each(NOT_YES)(`%s, at ${last ? 'the last community' : 'one of several'}: what is known is said, and the account stays on the phone`, async (_, answer, title, said) => {
                await run(answer, last);
                expect(deleting.asked).toBe(1);
                expect(alerts.said).toEqual([title, said]);
                expect(leaving.left).toBe(0);
                expect(who.set).toEqual([]);
                expect(visits.replaced).toEqual([]);
                expect(store.map.get('beanpool_anchor_url')).toBe(NODE);
                // Still on the page, ready to try again.
                expect(deleteButton().getAttribute('aria-disabled')).toBe('false');
            });
        }

        // Review of #3520: the rule is core's (delete-account.ts afterEarlierAsk), over every answer in delete-leaves-one-community.test.ts.
        it("Delete my account tapped again after No clear answer: one that never reached the community's delete settles nothing", async () => {
            const BUSY = 'Busy right now. Try again in a moment.';
            const STILL = `An earlier try had no clear answer, so we still can't tell whether your account in ${HERE_NAME} was deleted.`;
            const again = async (answer: typeof deleting.answer) => {
                alerts.said.length = 0;
                deleting.answer = answer;
                await click(deleteButton(), 'Delete my account');
                await settle();
                return [...alerts.said];
            };
            await run({ kind: 'no-answer' }, true);
            expect(await again({ kind: 'turned-away', reason: BUSY })).toEqual(['No clear answer', `${BUSY}\n\n${STILL}\n\n${NOTHING}\n\n${AGAIN}`]);
            expect(await again({ kind: 'not-sent', reason: TOO_OLD })).toEqual(['No clear answer', `${TOO_OLD}\n\n${STILL}\n\n${NOTHING}\n\n${AGAIN}`]);
            expect(await again({ kind: 'refused', reason: DEAL })).toEqual(['Not deleted', `${DEAL}\n\n${NOTHING}`]);
            expect(await again({ kind: 'turned-away', reason: BUSY })).toEqual(['Not deleted', `${BUSY}\n\n${NOTHING}`]);
            expect(leaving.left).toBe(0);
        });

        it('yes, at the last community: the account comes off the phone, and it says so', async () => {
            await run({ kind: 'deleted' }, true);
            expect(alerts.said).toEqual(['Account deleted', `Your account in ${HERE_NAME} is deleted.`]);
            expect(leaving.left).toBe(1);
            expect(who.set).toEqual([null]);
        });

        it('yes, at one of several: the phone goes to the next, still signed in, and it says which', async () => {
            await run({ kind: 'deleted' }, false);
            await vi.waitFor(() => expect(alerts.said).not.toEqual([]));
            expect(alerts.said).toEqual(['Account deleted', `Your account in ${HERE_NAME} is deleted. You are still signed in for Castlemaine and Hills.`]);
            expect(leaving.left).toBe(0);
            expect(who.set).toEqual([]);
            expect(store.map.get('beanpool_anchor_url')).toBe('https://castle.example');
            expect(visits.replaced).toEqual(['/welcome']);
        });
    });

    describe("Delete my account asks the typed name, then the phone's lock, and nothing after it", () => {
        it('the button waits for the name or DELETE; an almost name asks nothing', async () => {
            await openDelete();
            for (const typed of ['An', 'DELET', 'Anna', ' ']) {
                await type(host.querySelector('input'), typed);
                expect(deleteButton().getAttribute('aria-disabled'), typed).toBe('true');
                await click(deleteButton(), 'Delete my account');
            }
            expect(leaving.asked + deleting.asked).toBe(0);
            for (const typed of ['Ana', ' ana ', 'DELETE']) {
                await type(host.querySelector('input'), typed);
                expect(deleteButton().getAttribute('aria-disabled'), typed).toBe('false');
            }
        });

        it('a check that does not pass asks the community nothing', async () => {
            leaving.lock = async () => false;
            await openDelete();
            await type(host.querySelector('input'), 'DELETE');
            await click(deleteButton(), 'Delete my account');
            expect(leaving.asked).toBe(1);
            expect(deleting.asked).toBe(0);
            expect(alerts.said).toEqual([]);
        });

        it('a pass deletes once, however often it is tapped, with no pop-up between', async () => {
            let pass = (_: boolean) => {};
            leaving.lock = () => new Promise((r) => { pass = r; });
            await openDelete();
            await type(host.querySelector('input'), 'Ana');
            await click(deleteButton(), 'Delete my account');
            await click(deleteButton(), 'Delete my account again');
            expect(leaving.asked).toBe(1);
            expect(alerts.said).toEqual([]);
            await act(async () => pass(true));
            await settle();
            expect(deleting.asked).toBe(1);
        });

        it.each([['Back', 'Back to Settings'], ["Android's Back", null], ['Sign out instead', 'Sign out instead']])('a pass that lands after %s deletes nothing', async (_, button) => {
            let pass = (_: boolean) => {};
            leaving.lock = () => new Promise((r) => { pass = r; });
            await openDelete();
            await type(host.querySelector('input'), 'Ana');
            await click(deleteButton(), 'Delete my account');
            if (button) await click(row(button, 'en'), button);
            else await act(async () => { androidBack.asks.at(-1)!(); });
            await act(async () => pass(true));
            await settle();
            expect(deleting.asked).toBe(0);
            expect(leaving.left).toBe(0);
        });
    });

    it('Manage Blocked Members: a blocked friend, "Also remove from friends" and its question', async () => {
        node.blocked = ['mia-key'];
        await renderIn('xx');
        await goTo('legal'); await click(row('Manage Blocked Members'), 'Manage Blocked Members');
        expect(host.textContent).toContain('Mia');
        expect(host.textContent).toContain(pseudoLocalise('Still your friend. They can notice a removal.'));
        await click(row('Also remove from friends'), 'Also remove from friends');
        await click(row('Unblock All'), 'Unblock All');
        expect(bypassing()).toEqual([]);
    });

    it('in English nothing is bracketed, and the words are as they were', async () => {
        node.role = 'owner';
        await renderIn('en');
        expect(byLabel('Edit profile')).not.toBeNull();
        expect(host.textContent).toMatch(/BEANPOOL OS \S+ \(Build \d+\)/);
        let all = '';
        for (const section of SETTINGS_SECTIONS) { await goTo(section); expect(bracketed(), section).toBe(0); all += host.textContent; }
        for (const english of ['ACCOUNT & IDENTITY', 'Re-run Setup', 'Your way back in', 'My key code', 'APP SETTINGS', 'Holiday Mode', 'Going away? Hide your offers and pause requests',
            'LEGAL & PRIVACY', 'Leaving', 'Sign out of this phone', 'Your account stays in your community', 'Delete my account', 'COMMUNITY ADMIN', 'Manage Mullum Commons', "You're an owner · opens the node's settings, signed in as you",
            'Sign out everywhere', 'Same as phone']) {
            expect(all, english).toContain(english);
        }
    });
});

// AS4 (DESIGN-account-safety-words-2612-fable.md §2.2 and §2.3): one row with its state line, one screen, one Show. The facts are
// read by the real utils/sign-out-facts.ts from what each keeper answers (`kept`), so the row can't disagree with the sheet.
describe('"Your way back in": the row, the card above the list, and the screen', () => {
    const wayBackRow = () => host.querySelector('[data-testid="settings-way-back"]') as HTMLElement;
    const cardUp = () => host.querySelector('[data-place="settings"]') !== null;
    const open = async (lang: UiLang = 'en') => { await renderIn(lang); await goTo('account'); await click(wayBackRow(), 'Your way back in'); };
    const back = async () => { await act(async () => { androidBack.asks.at(-1)!(); }); await settle(); };
    const showButton = () => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Show my 12 words');
    const tick = () => host.querySelector('[data-testid="way-back-written-down"]') as HTMLElement;
    const title = () => Array.from(host.querySelectorAll('[role="heading"]')).map((h) => h.textContent);
    const shown = () => WORDS.split(' ').filter((w) => host.textContent!.includes(w)).length;

    it.each([
        ['said kept', { words: true, there: [] }, '12 words kept safe', false],
        ['a sign-in', { words: false, there: ['google'] }, 'Google sign-in', false],
        ['both', { words: true, there: ['google', 'apple'] }, '12 words kept safe · Google sign-in · Apple sign-in', false],
        ['nothing', { words: false, there: [] }, '● Not kept safe yet', true],
        ['the community not heard', { words: null, there: null }, '', false],
        ['said not kept, and its copies not heard', { words: false, there: null }, '', false],
    ] as const)('%s: the row says so, and Home\'s card is above the list only when nothing is kept', async (_, says, line, card) => {
        Object.assign(kept, says);
        await renderIn('en');
        expect(cardUp()).toBe(card);
        await goTo('account');
        expect(wayBackRow().textContent).toBe(`🔑Your way back in${line}›`);
        // Read aloud, the row says the same, without the dot.
        expect(wayBackRow().getAttribute('aria-label')).toBe(['Your way back in', line.replace('● ', '')].filter(Boolean).join('. '));
    });

    it('while the first answer is out the row says Checking…, and no card warns', async () => {
        Object.assign(kept, { words: false, there: [] });
        let answered = () => {};
        kept.hold = new Promise((r) => { answered = r; });
        await renderIn('en');
        expect(cardUp()).toBe(false);
        await goTo('account');
        expect(wayBackRow().textContent).toBe('🔑Your way back inChecking…›');
        await act(async () => answered());
        await settle();
        expect(wayBackRow().textContent).toBe('🔑Your way back in● Not kept safe yet›');
        await back();
        expect(cardUp()).toBe(true);
    });

    // The key vault is off the everyday path: Settings asks it only where the phone knows, or can't say, that it keeps a copy.
    it.each([['none', 0], ['known', 1], ['unknown', 1]] as const)('a phone whose note of the key vault is "%s": the row asks it %s times', async (knows, asks) => {
        Object.assign(kept, { words: false, there: [], vault: knows === 'none' ? [] : ['google'], knows });
        vault.on = true;
        await renderIn('en');
        const byRow = kept.vaultAsked;
        expect(byRow > 0).toBe(asks > 0);
        await goTo('account');
        expect(wayBackRow().textContent).toContain(asks ? 'Google sign-in' : 'Not kept safe yet');
    });

    it('the card: Show my 12 words opens the screen with nothing shown; I still have my 12 words is kept, and the card goes', async () => {
        Object.assign(kept, { words: false, there: [] });
        await renderIn('en');
        await click(host.querySelector('[data-testid="card-settings-show"]'), 'the card: Show my 12 words');
        expect(title()).toContain('Your way back in');
        expect(shown()).toBe(0);
        await back();
        await click(host.querySelector('[data-testid="card-settings-still-have"]'), 'the card: I still have my 12 words');
        expect(cardUp()).toBe(false);
        await goTo('account');
        expect(wayBackRow().textContent).toContain('12 words kept safe');
        expect(kept.saved).toEqual([['/api/members/preferences', { words_kept: true }]]);
    });

    it('the screen: Show asks the lock once and shows the 12 words, with no word to type; Hide and Back each put them away', async () => {
        let asked = 0;
        leaving.lock = async () => { asked++; return true; };
        await open();
        expect(title()).toEqual(expect.arrayContaining(['Your way back in', 'Your 12 words', 'A sign-in']));
        expect(shown()).toBe(0);
        expect(asked, 'opening the screen asks nothing').toBe(0);
        expect(host.querySelector('input')).toBeNull();
        await click(showButton(), 'Show my 12 words');
        expect(asked).toBe(1);
        expect(shown()).toBe(12);
        await click(row('Hide', 'en'), 'Hide');
        expect(shown()).toBe(0);
        await click(showButton(), 'Show again');
        expect(asked, 'each Show asks the lock').toBe(2);
        expect(shown()).toBe(12);
        await back();
        expect(shown()).toBe(0);
        expect(row('Link a device', 'en'), 'Back is the section it was opened from').toBeTruthy();
        await click(wayBackRow(), 'Your way back in');
        expect(shown(), 'opened again: put away').toBe(0);
    });

    it('a lock that is refused shows nothing; one that passes after the member left shows nothing', async () => {
        leaving.lock = async () => false;
        await open();
        await click(showButton(), 'Show my 12 words');
        expect(shown()).toBe(0);
        let pass = (_: boolean) => {};
        leaving.lock = () => new Promise((r) => { pass = r; });
        await click(showButton(), 'Show my 12 words');
        await back();
        await act(async () => pass(true));
        await settle();
        expect(shown()).toBe(0);
        expect(row('Link a device', 'en'), 'still on the list').toBeTruthy();
    });

    it("I've written them down: on is kept on the account, off is kept on this phone, and the row and the heading follow", async () => {
        Object.assign(kept, { words: false, there: [] });
        await open();
        expect(tick(), 'only under the words').toBeNull();
        await click(showButton(), 'Show my 12 words');
        expect(tick().textContent).toBe("I've written them down");
        expect(host.textContent).not.toContain('✓ Kept safe');
        await click(tick(), 'the tick');
        expect(host.textContent).toContain('✓ Kept safe');
        expect(kept.saved).toEqual([['/api/members/preferences', { words_kept: true }]]);
        await click(tick(), 'the tick, off');
        expect(host.textContent).not.toContain('✓ Kept safe');
        expect(kept.saved, 'nothing more is sent').toHaveLength(1);
        // The kit alone never counts: its Yes does.
        await click(host.querySelector('[data-later-sweep="RecoveryKitButtons"]'), 'the kit, then Yes');
        expect(host.textContent).toContain('✓ Kept safe');
        await back();
        expect(wayBackRow().textContent).toContain('12 words kept safe');
    });

    it.each([[['google'], '✓ Connected'], [[], 'Not connected'], [null, '']] as const)('the sign-in heading with %j connected says "%s"', async (there, says) => {
        Object.assign(kept, { words: false, there });
        await open();
        const heading = host.querySelector('[data-testid="way-back-sign-in"]')!.firstElementChild!;
        expect(heading.textContent).toBe(`A sign-in${says}`);
    });

    it('a phone without the words: added, the screen says so once and can show them; Back from the form is the screen', async () => {
        who.identity = { publicKey: KEY, privateKey: 'me-priv', callsign: 'Ana' };
        await open();
        await click(row('Add my 12 words', 'en'), 'Add my 12 words');
        await back();
        expect(title()).toContain('Your way back in');
        await click(row('Add my 12 words', 'en'), 'Add my 12 words');
        await click(host.querySelector('[data-later-sweep="AddWordsForm"]'), 'the form: saved');
        const DONE = 'Your 12 words are on this phone again.';
        expect(host.textContent).toContain(DONE);
        expect(shown(), 'saved is not shown').toBe(0);
        await click(showButton(), 'Show my 12 words');
        expect(shown()).toBe(12);
        await back();
        await click(wayBackRow(), 'Your way back in');
        expect(host.textContent, 'said once').not.toContain(DONE);
    });

    it('from the sign-out sheet: the lock, then the words; Back is the sheet, with nothing shown', async () => {
        Object.assign(kept, { words: false, there: [] });
        await renderIn('en');
        await goTo('leaving'); await click(row('Sign out of this phone', 'en'), 'Sign out of this phone');
        await checked();
        await click(showButton(), 'Show my 12 words');
        expect(shown()).toBe(12);
        expect(title()).toContain('Your way back in');
        await back();
        await checked();
        expect(host.textContent).toContain('Keep your 12 words first');
        expect(shown()).toBe(0);
    });

    it('My key code is its own page, one tap from its section, with nothing of the account\'s way back on it', async () => {
        await renderIn('en');
        await goTo('account');
        await click(host.querySelector('[data-testid="settings-my-key-code"]'), 'My key code');
        expect(host.textContent).toContain('My key code');
        expect(row('Show my 12 words', 'en')).toBeNull();
        await back();
        expect(wayBackRow()).not.toBeNull();
    });
});

/**
 * The member's own word on their 12 words, wherever it is said in Settings (review of #3537, blocking): the real screen with the
 * real card, over every record the phone may hold, every way the community may answer, and every way to say it. "I still have
 * my 12 words" once did nothing where the record said `linked`: "Not kept safe yet" and the card came back after every tap.
 */
describe('the 12 words: what the member said holds, whatever the record and the network', () => {
    const OTHER = 'https://castle.example';
    const RECORDS = {
        'no record': null,
        'linked here': { url: NODE, done: 'linked' },
        'linked at another community': { url: OTHER, done: 'linked' },
        // Said once, then taken back.
        checked: { url: NODE, done: 'checked' },
        'not done, at another community': { url: OTHER, dismissedAt: 2 },
    } as const;
    const wayBackRow = () => host.querySelector('[data-testid="settings-way-back"]') as HTMLElement;
    const card_ = () => host.querySelector('[data-testid="one-way-back-still-have"]');
    const theTick = () => host.querySelector('[data-testid="way-back-written-down"]') as HTMLElement;
    const back = async () => { await act(async () => { androidBack.asks.at(-1)!(); }); await settle(3); };
    const openWords = async () => {
        await goTo('account');
        await click(wayBackRow(), 'Your way back in');
        await click(row('Show my 12 words', 'en'), 'Show my 12 words');
    };
    /** The row, the card and the tick, from the list and back to it: opening the screen reads everything again. */
    const says = async () => {
        await openWords();
        const ticked = theTick().getAttribute('aria-checked') === 'true';
        expect(host.textContent!.includes('✓ Kept safe'), 'the heading and the tick say one thing').toBe(ticked);
        await back();
        const line = wayBackRow().textContent!.replace('🔑Your way back in', '').replace('›', '');
        await back();
        return `${line} | ${card_() ? 'card' : 'no card'} | ${ticked ? 'ticked' : 'not ticked'}`;
    };
    const restart = async () => {
        act(() => root.unmount());
        root = createRoot(host);
        await renderIn('en');
    };
    const KEPT = '12 words kept safe | no card | ticked';
    const NOT_KEPT = '● Not kept safe yet | card | not ticked';
    // A copy at the community may be a way back, so with no answer from it nothing is warned of: the row's own rule (core).
    const NOT_HEARD = ' | no card | not ticked';

    const rows = (Object.keys(RECORDS) as (keyof typeof RECORDS)[]).flatMap((record) => (['online', 'unreachable', 'lost'] as const).flatMap((net) =>
        (['the card', 'the tick', 'the tick, on then off'] as const).map((way) => ({ record, net, way }))));

    it.each(rows)('$record, $net, $way', async ({ record, net, way }) => {
        card.real = true;
        Object.assign(kept, { words: false, there: [], hears: true });
        if (RECORDS[record]) store.map.set(oneWayBackStoreKey(KEY), JSON.stringify({ joinedAt: 1, ...RECORDS[record] }));
        if (record === 'checked') store.map.set(wordsWrittenDownStoreKey(KEY), '0');
        await renderIn('en');
        await vi.waitFor(async () => { await settle(2); expect(card_()).not.toBeNull(); }, { timeout: 10_000 });
        expect(await says()).toBe(NOT_KEPT);

        // Said, with the community's answer still out.
        let answered = () => {};
        kept.gate = new Promise((r) => { answered = r; });
        kept.net = net;
        if (way === 'the card') await click(card_(), 'I still have my 12 words');
        else {
            await openWords();
            await click(theTick(), 'the tick');
            expect(theTick().getAttribute('aria-checked')).toBe('true');
            if (way !== 'the tick') await click(theTick(), 'the tick, off');
            await back();
        }
        const off = way === 'the tick, on then off';
        const now = !off ? KEPT : net === 'unreachable' ? NOT_HEARD : NOT_KEPT;
        expect(await says(), 'at once').toBe(now);
        await act(async () => answered());
        await settle(3);
        expect(await says(), 'read again').toBe(now);
        await restart();
        expect(await says(), 'after a restart').toBe(now);

        // Told: the community in use, and the record's where that is another. Then Home's landing at each, once they answer:
        // what they are known to have heard is not sent again, and a word taken back is never sent.
        const elsewhere = RECORDS[record]?.url === OTHER;
        const told = () => [NODE, OTHER].map((url) => kept.told.filter((t) => t === url).length);
        const first = net === 'unreachable' ? 0 : 1;
        expect(told(), 'heard, here and there').toEqual([first, elsewhere ? first : 0]);
        kept.net = 'online';
        for (const url of [NODE, OTHER]) await resendWordsKept(url, who.identity);
        const second = first + (net === 'online' || off ? 0 : 1);
        expect(told(), 'after a landing on Home at each').toEqual([second, elsewhere ? second : 0]);
        await restart();
        expect(await says(), 'the community answering again').toBe(off ? NOT_KEPT : KEPT);
    });

    it("said kept on another device: the community's own record of it turns the warning off here, unless it was taken back here", async () => {
        card.real = true;
        Object.assign(kept, { words: true, there: [] });
        await renderIn('en');
        await goTo('account');
        await vi.waitFor(async () => { await settle(2); expect(wayBackRow().textContent).toContain('12 words kept safe'); }, { timeout: 10_000 });
        expect(await says()).toBe(KEPT);
        await openWords();
        await click(theTick(), 'the tick, off');
        await back();
        expect(await says()).toBe(NOT_KEPT);
        expect(kept.told).toEqual([]);
    });
});

/** Review of #3537, the minor: the heading said "✓ Connected" over a panel that still said no sign-in is connected. */
describe('"Add a sign-in" on "Your way back in": the heading and the panel under it say the same, and the sheet stays while it is up', () => {
    const block = () => host.querySelector('[data-testid="way-back-sign-in"]')!;
    const heading = () => block().firstElementChild!.textContent!.replace('A sign-in', '');
    const panel = () => block().querySelector('[data-protection]')?.getAttribute('data-protection');
    const button = (label: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === label);
    const start = async (at: 'vault' | 'community') => {
        card.real = true;
        vault.on = at === 'vault';
        Object.assign(kept, { words: true, there: [] });
        store.map.set(oneWayBackStoreKey(KEY), JSON.stringify({ url: NODE, joinedAt: 1, done: 'checked' }));
        await renderIn('en');
        await goTo('account');
        await click(host.querySelector('[data-testid="settings-way-back"]'), 'Your way back in');
        await vi.waitFor(async () => { await settle(2); expect([heading(), panel()]).toEqual(['Not connected', 'words-only']); }, { timeout: 10_000 });
        await click(button('Add a sign-in'), 'Add a sign-in');
    };
    const landed = (at: 'vault' | 'community') => { if (at === 'vault') kept.vault = ['google']; else kept.there = ['google']; };

    it.each(['vault', 'community'] as const)('added, its copy at the %s: both turn as the sheet is done', async (at) => {
        await start(at);
        linking.answer = { kind: 'linked', provider: 'google', enrolment: null };
        landed(at);
        await click(button('Continue with Google'), 'Continue with Google');
        expect(host.textContent).toContain('✅ Sign-in added');
        await click(button('Done'), 'Done');
        expect([heading(), panel()]).toEqual(['✓ Connected', 'covered']);
        expect(host.querySelector('[data-modal]')).toBeNull();
    });

    it.each(['vault', 'community'] as const)('already added elsewhere, its copy at the %s: the sheet says so until it is closed, then both turn', async (at) => {
        await start(at);
        linking.answer = { kind: 'refused', reason: 'already_linked', message: 'as it came' };
        landed(at);
        await click(button('Continue with Google'), 'Continue with Google');
        await settle(20);
        expect(host.querySelector('[data-modal]')!.textContent).toContain('as it came');
        await click(button('Close'), 'Close');
        expect([heading(), panel()]).toEqual(['✓ Connected', 'covered']);
        expect(host.querySelector('[data-modal]')).toBeNull();
    });
});

/**
 * One answer to "what gets this account back, and where" (second review of #3537): the real screen, card, sign-in sheet and
 * sign-out sheet, with each community answering for its own copies. "Add a sign-in" on the card adds it at the community the
 * record is about; where that was another one than the one in use, the copy was never looked for, and "Not kept safe yet" stayed.
 *
 * What is expected is worked out from what each keeper keeps and whether it answers, by the rules alone:
 * a copy at the key vault or here is a plain sign-in; one at the record's other community is a way back said with its name; a
 * community that doesn't answer is not known: no warning, and nothing said to be kept.
 */
describe('one answer, wherever a sign-in is kept: the row, the card, the heading and the sign-out sheet', () => {
    const OTHER = 'https://castle.example';
    const RECORDS = {
        'no record': null,
        here: { url: NODE, joinedAt: 1 },
        elsewhere: { url: OTHER, joinedAt: 1 },
        // Linked there before this update, or on another phone: the note alone never counts.
        'linked elsewhere': { url: OTHER, joinedAt: 1, done: 'linked' },
    } as const;
    type Says = 'a copy' | 'none' | 'no answer';
    type Act = 'nothing' | 'Add a sign-in, the card' | 'Add a sign-in, the screen' | 'my 12 words' | 'the tick, on then off';
    interface Row { record: keyof typeof RECORDS; build: 'vault' | 'no vault'; here: Says; there: Says | 'not asked'; act: Act }
    const SAYS: Says[] = ['a copy', 'none', 'no answer'];
    const ACTS: Act[] = ['nothing', 'Add a sign-in, the card', 'Add a sign-in, the screen', 'my 12 words', 'the tick, on then off'];
    const rows: Row[] = (Object.keys(RECORDS) as Row['record'][]).flatMap((record) => (['no vault', 'vault'] as const).flatMap((build) => SAYS.flatMap((here) =>
        (RECORDS[record]?.url === OTHER ? SAYS : ['not asked' as const]).flatMap((there) => (record === 'linked elsewhere' ? ACTS.slice(0, 1) : ACTS).map((act) => ({ record, build, here, there, act }))))));

    const wayBackRow = () => host.querySelector('[data-testid="settings-way-back"]') as HTMLElement;
    const cardButton = (label: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === label) ?? null;
    const cardUp = () => host.querySelector('[data-testid="one-way-back-still-have"]') !== null;
    const theTick = () => host.querySelector('[data-testid="way-back-written-down"]');
    const back = async () => { await act(async () => { androidBack.asks.at(-1)!(); }); await settle(3); };
    const openScreen = async () => {
        await goTo('account');
        await click(wayBackRow(), 'Your way back in');
        await vi.waitFor(async () => { await settle(1); expect(host.querySelector('[data-protection]')).not.toBeNull(); }, { timeout: 10_000 });
    };

    /** What a member can read: the row, the card, the heading with what is under it, and the sign-out sheet's lines. */
    const says = async () => {
        await toIndex();
        const card = cardUp();
        await goTo('account');
        const list = { row: wayBackRow().textContent!.replace('🔑Your way back in', '').replace('›', ''), card };
        await openScreen();
        const block = host.querySelector('[data-testid="way-back-sign-in"]')!;
        const heading = block.firstElementChild!.textContent!.replace('A sign-in', '');
        const under = block.children[1]?.textContent!.startsWith('To get back into') ? block.children[1].textContent : null;
        const panelAlone = block.querySelector('[data-row-alone]')!.getAttribute('data-row-alone') === 'true';
        await back();
        await goTo('leaving'); await click(row('Sign out of this phone', 'en'), 'Sign out of this phone');
        await checked();
        const text = host.textContent!;
        const sheet = ['Keep your 12 words first', "Your 12 words are the only way back into your account, and you haven't said you've kept them.", "Your 12 words may be the only way back into your account. We can't check right now.",
            'To come back, you will need your 12 words.', 'To come back, sign in with Google.', 'To come back, use your 12 words or sign in with Google.', 'To get back into castle.example, sign in with Google.'].filter((l) => text.includes(l));
        await back();
        return { ...list, heading, under, panelAlone, sheet };
    };
    const expected = (r: Row, s: { said: boolean | null; vault: boolean; here: boolean; there: boolean }) => {
        const away = RECORDS[r.record]?.url === OTHER;
        const plain = s.vault || (s.here && r.here !== 'no answer');
        const named = !plain && away && s.there && r.there !== 'no answer';
        const allHeard = r.here !== 'no answer' && r.there !== 'no answer';
        const signIn = plain || named;
        const line = [s.said ? '12 words kept safe' : '', signIn ? 'Google sign-in' : ''].filter(Boolean).join(' · ');
        const nothing = !line && allHeard && s.said === false;
        const NAMED = 'To get back into castle.example, sign in with Google.';
        return {
            row: line || (nothing ? '● Not kept safe yet' : ''),
            card: nothing,
            heading: signIn ? '✓ Connected' : allHeard ? 'Not connected' : '',
            under: named ? NAMED : null,
            panelAlone: named,
            sheet: plain ? [s.said ? 'To come back, use your 12 words or sign in with Google.' : 'To come back, sign in with Google.']
                : s.said || named ? [...(s.said ? ['To come back, you will need your 12 words.'] : []), ...(named ? [NAMED] : [])]
                    : ['Keep your 12 words first', nothing ? "Your 12 words are the only way back into your account, and you haven't said you've kept them." : "Your 12 words may be the only way back into your account. We can't check right now."],
        };
    };

    it.each(rows)('record $record, $build, here $here, there $there: $act', async (r) => {
        card.real = true;
        vault.on = r.build === 'vault';
        const copies = (is: Says | 'not asked') => (is === 'a copy' ? ['google'] : is === 'none' ? [] : null);
        Object.assign(kept, { words: r.here === 'no answer' ? null : false, there: copies(r.here), away: copies(r.there) });
        if (RECORDS[r.record]) store.map.set(oneWayBackStoreKey(KEY), JSON.stringify(RECORDS[r.record]));
        const state = { said: r.here === 'no answer' ? null : false as boolean | null, vault: false, here: r.here === 'a copy', there: r.there === 'a copy' };
        const heard = async () => {
            await goTo('account');
            await vi.waitFor(async () => { await settle(2); expect(wayBackRow().textContent).not.toContain('Checking…'); }, { timeout: 10_000 });
            await toIndex();
            await settle(4);
        };
        await renderIn('en');
        await heard();
        expect(await says(), 'before').toEqual(expected(r, state));

        if (r.act.startsWith('Add a sign-in')) {
            const onCard = r.act.endsWith('the card');
            if (onCard) await toIndex(); else await openScreen();
            await settle(3);
            const add = cardButton('Add a sign-in');
            // Offered where there is a record to add it for, and on the card only while the card is up.
            expect(add !== null).toBe(r.record !== 'no record' && (!onCard || expected(r, state).card));
            if (!add) return;
            const at = r.build === 'vault' ? 'vault' : r.record === 'here' ? 'here' : 'there';
            linking.answer = { kind: 'linked', provider: 'google', enrolment: { keptAt: at === 'vault' ? 'vault' : 'community' } };
            await click(add, 'Add a sign-in');
            // Kept where it goes; a community that doesn't answer keeps it too, and still doesn't say so.
            if (at === 'vault') kept.vault = ['google'];
            else if (at === 'here') kept.there = kept.there && ['google'];
            else kept.away = kept.away && ['google'];
            await click(cardButton('Continue with Google'), 'Continue with Google');
            expect(linking.at).toEqual([RECORDS[r.record]!.url]);
            expect(host.textContent).toContain('✅ Sign-in added');
            await click(cardButton('Done'), 'Done');
            expect(host.querySelector('[data-modal]')).toBeNull();
            state[at] = true;
            if (!onCard) await back();
        } else if (r.act === 'my 12 words') {
            await toIndex();
            if (cardUp()) await click(cardButton('✓ I still have my 12 words'), 'I still have my 12 words');
            else { await openScreen(); await click(row('Show my 12 words', 'en'), 'Show my 12 words'); await click(theTick(), 'the tick'); await back(); }
            state.said = true;
        } else if (r.act === 'the tick, on then off') {
            await openScreen();
            await click(row('Show my 12 words', 'en'), 'Show my 12 words');
            await click(theTick(), 'the tick');
            await click(theTick(), 'the tick, off');
            await back();
            state.said = false;
        }
        await heard();
        expect(await says(), 'at once').toEqual(expected(r, state));
        act(() => root.unmount());
        root = createRoot(host);
        await renderIn('en');
        await heard();
        expect(await says(), 'after a restart').toEqual(expected(r, state));
        // Only the community in use and the record's are asked about a copy.
        expect([...new Set(kept.asked)].sort()).toEqual(RECORDS[r.record]?.url === OTHER ? [OTHER, NODE] : [NODE]);
    });
});

describe('Settings → Database Health on a community that shares no counts with this reader (#3292)', () => {
    // A suspended member or a visitor's row reads the node's info without its counts when the owners turned Share Member
    // Count off. The compare is drawn only for a count the node gave: never "Node has 0", and no false "Out of Sync".
    async function openHealth() {
        await renderIn('en');
        await goTo('system'); await click(row('Database Health & Stats', 'en'), 'Database Health');
        await settle();
    }
    for (const theme of ['light', 'dark'] as const) {
        it(`counts left out, in ${theme} at 320 dp and 1.3x text: no compare line for them, and the status is not Out of Sync`, async () => {
            look.theme = theme;
            node.shareCounts = false;
            await openHealth();
            const text = host.textContent ?? '';
            expect(text).toContain('Cached Members');
            expect(text).toContain('✅ Healthy & Synced');
            expect(text).not.toContain('Out of Sync');
            expect(text).not.toContain('Node has');
            expect(text).not.toContain('Node In Sync');
            expect(text).not.toContain('Node History');
            // The phone's own cache is still drawn, as it was.
            expect(text).toContain('✅ Local First Offline');
        });

        it(`a member's counts, in ${theme}: the compare as before (the node has 14 members, this phone 12)`, async () => {
            look.theme = theme;
            await openHealth();
            const text = host.textContent ?? '';
            expect(text).toContain('⚠️ Node has 14');
            expect(text).toContain('✅ Node In Sync');
            expect(text).toContain('Out of Sync');
        });
    }
});

describe('Notification Preferences: "Requests to join" only where it changes something (front doors S1)', () => {
    const knockSwitch = () => byLabel('Requests to join notifications');
    const openPreferences = async () => {
        await renderIn('en');
        await goTo('app'); await click(row('Notification Preferences', 'en'), 'Notification Preferences');
        expect(host.textContent).toContain('1 day before');
    };

    it('a member, on a community where any member can invite: shown', async () => {
        await openPreferences();
        expect(knockSwitch()).not.toBeNull();
    });

    it('an owner, who is always told: not shown', async () => {
        node.role = 'owner';
        await openPreferences();
        expect(knockSwitch()).toBeNull();
    });

    it('the community gave no answer about the role (offline, a timeout, a 5xx): not shown, since it may be an owner\'s', async () => {
        node.role = 'owner';
        node.heard = false;
        await openPreferences();
        expect(knockSwitch()).toBeNull();
    });
});

describe('Notification Preferences: "When a neighbour asks for something I\'m into" only where the community sends it (cold start N3)', () => {
    const SWITCH = "When a neighbour asks for something I'm into";
    const askedSwitch = () => byLabel(SWITCH);
    const sayAskedPush = (on: boolean) => store.map.set('beanpool_node_profiles', JSON.stringify({
        [NODE]: { profile: 'local', features: { beans: true, escrow: true, ...(on ? { askedPush: true } : {}) }, checkedAt: new Date().toISOString() },
    }));
    const openPreferences = async () => {
        await renderIn('en');
        await goTo('app'); await click(row('Notification Preferences', 'en'), 'Notification Preferences');
        expect(host.textContent).toContain('1 day before');
    };

    it('a community that says askedPush: the switch and its line, on until turned off; a tap saves notify_asked off, a second on', async () => {
        sayAskedPush(true);
        await openPreferences();
        expect(askedSwitch()).not.toBeNull();
        expect(host.textContent).toContain(SWITCH);
        expect(host.textContent).toContain("At most once a day, and only for what you've starred");
        await click(askedSwitch(), SWITCH);
        await click(askedSwitch(), SWITCH);
        expect(node.prefsSaved).toEqual([{ notify_asked: false }, { notify_asked: true }]);
    });

    it('a member who turned it off reads it off: the first tap turns it back on', async () => {
        sayAskedPush(true);
        node.prefsServed = { notify_asked: 'false' };
        await openPreferences();
        await click(askedSwitch(), SWITCH);
        expect(node.prefsSaved).toEqual([{ notify_asked: true }]);
    });

    it('a community that says nothing of it (the global one, Beans off, a node from before N3): no switch, nothing saved', async () => {
        sayAskedPush(false);
        await openPreferences();
        expect(askedSwitch()).toBeNull();
        expect(host.textContent).not.toContain(SWITCH);
        expect(node.prefsSaved).toEqual([]);
    });
});

describe('Notification Preferences: the Forum switch only where the community sends the forum\'s notices (slice F5)', () => {
    const SWITCH = 'Forum';
    const forumSwitch = () => host.querySelector('[data-testid="settings-notify-forum-toggle"]') as HTMLElement | null;
    const sayForumNotices = (on: boolean) => store.map.set('beanpool_node_profiles', JSON.stringify({
        [NODE]: { profile: 'local', features: { beans: true, escrow: true, ...(on ? { forumNotices: true } : {}) }, checkedAt: new Date().toISOString() },
    }));
    const openPreferences = async () => {
        await renderIn('en');
        await goTo('app'); await click(row('Notification Preferences', 'en'), 'Notification Preferences');
        expect(host.textContent).toContain('1 day before');
    };

    it('a community that says forumNotices: the switch and its line, on until turned off; a tap saves notify_forum off, a second on', async () => {
        sayForumNotices(true);
        await openPreferences();
        expect(forumSwitch()).not.toBeNull();
        expect(forumSwitch()?.getAttribute('aria-label')).toBe(SWITCH);
        expect(host.textContent).toContain('Replies in topics you follow, mentions, and first topics');
        await click(forumSwitch(), SWITCH);
        await click(forumSwitch(), SWITCH);
        expect(node.prefsSaved).toEqual([{ notify_forum: false }, { notify_forum: true }]);
    });

    it('a member who turned it off reads it off: the first tap turns it back on', async () => {
        sayForumNotices(true);
        node.prefsServed = { notify_forum: 'false' };
        await openPreferences();
        await click(forumSwitch(), SWITCH);
        expect(node.prefsSaved).toEqual([{ notify_forum: true }]);
    });

    it('a community that says nothing of it (no forum, or a node from before F5): no switch, nothing saved', async () => {
        sayForumNotices(false);
        await openPreferences();
        expect(forumSwitch()).toBeNull();
        expect(host.textContent).not.toContain('Replies in topics you follow');
        expect(node.prefsSaved).toEqual([]);
    });
});

const READ_FAILED_LINE = "Couldn't load your notification settings. Check your connection and try again.";

describe('Notification Preferences: "When someone posts a new event" only where the community sends it (notifications NEb)', () => {
    // Its own switch for `event.new` (amend2 §12.3 row 15): on until the member turns it off, saved as notify_new_events alone,
    // and shown only where the node says newEventPush (core newEventPushOn): not the global community, not a node from before
    // NEa. Drawn at 320 dp with 1.3x text (this file's screen), in light and in dark.
    const SWITCH = 'When someone posts a new event';
    const LINE = 'At most once a day, and only for events open to everyone here';
    const newEventsRow = () => host.querySelector('[data-testid="settings-notify-new-events"]');
    const newEventsSwitch = () => host.querySelector('[data-testid="settings-notify-new-events-toggle"]') as HTMLElement | null;
    type Said = 'on' | 'off' | 'older';
    // askedPush too, so the row beside it is drawn to compare colours with.
    const sayNewEventPush = (said: Said) => store.map.set('beanpool_node_profiles', JSON.stringify({
        [NODE]: { profile: 'local', features: { beans: true, escrow: true, askedPush: true, ...(said === 'on' ? { newEventPush: true } : said === 'off' ? { newEventPush: false } : {}) }, checkedAt: new Date().toISOString() },
    }));
    const openPreferences = async (lang: UiLang = 'en') => {
        await renderIn(lang);
        await goTo('app'); await click(row('Notification Preferences', lang), 'Notification Preferences');
        expect(host.textContent).toContain(lang === 'xx' ? pseudoLocalise('1 day before') : '1 day before');
    };
    /** What the node keeps of what was saved, served back as the server serves it: each value a string. */
    const keepSaved = () => {
        for (const saved of node.prefsSaved) for (const [k, v] of Object.entries(saved)) node.prefsServed[k] = String(v);
    };
    /** Opened afresh: the screen unmounted and drawn again, reading the preferences from the node. */
    const reopen = async () => {
        act(() => root.unmount());
        root = createRoot(host);
        await openPreferences();
    };

    // One row per state; each is red without its line in settings.tsx (the gate, the read, or the state's default).
    const rows: Array<{ name: string; said: Said; served: Record<string, string>; shown: boolean; on?: boolean; readFails?: boolean }> = [
        { name: 'the node says newEventPush, the member never chose: shown, on', said: 'on', served: {}, shown: true, on: true },
        // Sweep B1 (S2 on the phone): it was drawn on, the default shown as if read, and a tick then saved the default list.
        { name: "the node says newEventPush, the preferences read fails: no switch, \"Couldn't load\" with Try again", said: 'on', served: {}, shown: false, readFails: true },
        { name: "the node says newEventPush, the member left it on ('true'): shown, on", said: 'on', served: { notify_new_events: 'true' }, shown: true, on: true },
        { name: "the node says newEventPush, the member turned it off ('false'): shown, off", said: 'on', served: { notify_new_events: 'false' }, shown: true, on: false },
        { name: 'the node says newEventPush is off (the global community): no switch', said: 'off', served: {}, shown: false },
        { name: 'an older node, without the field: no switch', said: 'older', served: {}, shown: false },
    ];
    for (const theme of ['light', 'dark'] as const) {
        for (const r of rows) {
            it(`${theme}, 320 dp at 1.3x: ${r.name}`, async () => {
                look.theme = theme;
                sayNewEventPush(r.said);
                node.prefsServed = { ...r.served };
                if (r.readFails) {
                    const answered = globalThis.fetch;
                    globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => (String(url).includes('/api/members/preferences')
                        ? new Response('', { status: 503 })
                        : answered(url, init))) as typeof fetch;
                    await renderIn('en');
                    await goTo('app'); await click(row('Notification Preferences', 'en'), 'Notification Preferences');
                    expect(host.textContent).toContain(READ_FAILED_LINE);
                    expect(host.querySelector('[data-testid="settings-notif-read-failed"]')).not.toBeNull();
                    expect(host.textContent).not.toContain('1 day before');
                    expect(newEventsRow()).toBeNull();
                    expect(byLabel("When a neighbour asks for something I'm into")).toBeNull();
                    expect(node.prefsSaved).toEqual([]);
                    return;
                }
                await openPreferences();
                // The asked switch's row beside it is drawn in every case: the screen is the notifications screen.
                expect(byLabel("When a neighbour asks for something I'm into")).not.toBeNull();
                if (!r.shown) {
                    expect(newEventsRow()).toBeNull();
                    expect(host.textContent).not.toContain(SWITCH);
                    expect(host.textContent).not.toContain(LINE);
                    expect(node.prefsSaved).toEqual([]);
                    return;
                }
                expect(newEventsRow()?.textContent).toContain(SWITCH);
                expect(newEventsRow()?.textContent).toContain(LINE);
                const toggle = newEventsSwitch()!;
                expect(toggle.getAttribute('aria-label')).toBe(SWITCH);
                expect(toggle.getAttribute('aria-checked')).toBe(String(r.on));
                // Its colours are the shared tokens, the same as the asked row's beside it, in this theme.
                const palette = theme === 'dark' ? darkColors : lightColors;
                const asked = host.querySelector('[data-testid="settings-notify-asked"]')!;
                const title = (el: Element) => el.querySelector('span[data-font="15"]')!;
                const sub = (el: Element) => el.querySelector('span[data-font="12"]')!;
                expect(title(newEventsRow()!).getAttribute('data-color')).toBe(palette.text.body);
                expect(sub(newEventsRow()!).getAttribute('data-color')).toBe(palette.text.muted);
                expect(title(newEventsRow()!).getAttribute('data-color')).toBe(title(asked).getAttribute('data-color'));
                expect(sub(newEventsRow()!).getAttribute('data-color')).toBe(sub(asked).getAttribute('data-color'));
                expect(toggle.getAttribute('data-bg')).toBe(r.on ? palette.brand.fill : palette.border.default);
                // At 320 dp its words wrap beside the switch (flex: 1), never held to a line or shrunk.
                const words = title(newEventsRow()!).parentElement!;
                expect(words.getAttribute('data-flex')).toBe('1');
                for (const span of [title(newEventsRow()!), sub(newEventsRow()!)]) {
                    expect(span.getAttribute('data-lines')).toBeNull();
                    expect(span.getAttribute('data-shrinks')).toBeNull();
                }
            });
        }
    }

    it('a tap saves notify_new_events off, alone; a reload reads it back off; a second tap saves it on, and a reload reads that', async () => {
        sayNewEventPush('on');
        await openPreferences();
        await click(newEventsSwitch(), SWITCH);
        expect(node.prefsSaved).toEqual([{ notify_new_events: false }]);
        expect(newEventsSwitch()?.getAttribute('aria-checked')).toBe('false');
        keepSaved();
        await reopen();
        expect(newEventsSwitch()?.getAttribute('aria-checked')).toBe('false');
        await click(newEventsSwitch(), SWITCH);
        expect(node.prefsSaved).toEqual([{ notify_new_events: false }, { notify_new_events: true }]);
        keepSaved();
        await reopen();
        expect(newEventsSwitch()?.getAttribute('aria-checked')).toBe('true');
    });

    it('in the pseudo-locale: the switch, its line and its label all came through t()', async () => {
        sayNewEventPush('on');
        await openPreferences('xx');
        expect(newEventsRow()?.textContent).toContain(pseudoLocalise(SWITCH));
        expect(newEventsRow()?.textContent).toContain(pseudoLocalise(LINE));
        expect(newEventsSwitch()?.getAttribute('aria-label')).toBe(pseudoLocalise(SWITCH));
        expect(bypassing()).toEqual([]);
    });
});

describe('Settings → "Use BeanPool on a computer: open <address>": every member, with this community\'s address (computer-line)', () => {
    // What Share sends and a screen reader reads: the whole line, https:// and all. What is drawn leaves the https:// off the address.
    const LINE = `Use BeanPool on a computer: open ${NODE}`;
    const SHOWN = 'Use BeanPool on a computer: open mullum.example';
    const lineRow = () => host.querySelector('[data-testid="settings-use-on-computer"]') as HTMLElement | null;
    /** The address as drawn: one piece per dotted part (it may break after a dot), put back together. */
    const addressShown = () => lineRow()?.querySelector('[data-testid="settings-use-on-computer-address"]')?.textContent ?? '';
    /** The line as drawn: the lead-in, then the address on the line under it (separate blocks, so a space is put between). */
    const lineShown = () => {
        const lead = Array.from(lineRow()?.querySelectorAll('span') ?? []).find((e) => e.getAttribute('data-font') === '15');
        return lead ? `${lead.textContent} ${addressShown()}` : '';
    };
    /** What this phone kept of what its community last said of its own names (the tab strip keeps it at each start and switch). */
    const keepNames = (url: string, names: { primaryAddress?: string; addresses?: string[] }) => store.map.set('beanpool_node_profiles', JSON.stringify({
        [url]: { profile: 'local', features: { beans: true }, checkedAt: new Date().toISOString(), ...names },
    }));
    const copyButton = () => host.querySelector('[data-testid="settings-use-on-computer-copy"]') as HTMLElement | null;
    const shareButton = () => host.querySelector('[data-testid="settings-use-on-computer-share"]') as HTMLElement | null;
    /** The rows under a section's header, as the phone draws them: the header, then its group. */
    const groupUnder = (header: string) => Array.from(host.querySelectorAll('span')).find((e) => e.textContent === header)?.nextElementSibling ?? null;
    const openAccount = async (lang: UiLang = 'en') => { await renderIn(lang); await goTo('account'); };
    const holdTheAnswer = () => {
        let release = () => {};
        node.hold = new Promise<void>((resolve) => { release = resolve; });
        return release;
    };

    it('a member with no role sees the line with this community\'s address, and not the owners\' row', async () => {
        await openAccount();
        expect(lineRow(), 'the row').toBeTruthy();
        expect(lineShown()).toBe(SHOWN);
        expect(host.textContent).not.toContain('Manage this community from a computer');
        expect(host.textContent).not.toContain('Moderate this community from a computer');
    });

    it('it sits in Account & identity, right above Link a device, where a member looks for a computer', async () => {
        await openAccount();
        const group = groupUnder('ACCOUNT & IDENTITY');
        expect(group, 'the group').toBeTruthy();
        expect(group!.contains(lineRow())).toBe(true);
        expect(lineRow()!.nextElementSibling?.getAttribute('aria-label')).toBe('Link a device');
    });

    it('it does not wait for the node: shown while the role is still being asked', async () => {
        const release = holdTheAnswer();
        await openAccount();
        expect(lineShown()).toBe(SHOWN);
        release();
        await settle();
        expect(lineShown()).toBe(SHOWN);
    });

    it('an owner sees both rows: Manage this community from a computer in the admin group, and this line outside it', async () => {
        node.role = 'owner';
        await openAccount();
        expect(lineShown()).toBe(SHOWN);
        expect(groupUnder('ACCOUNT & IDENTITY')!.contains(lineRow())).toBe(true);
        expect(byLabel('Manage this community from a computer'), 'the owners\' row is in their own group').toBeNull();
        await goTo('admin');
        const manage = byLabel('Manage this community from a computer');
        expect(manage, 'the owners\' row').toBeTruthy();
        expect(groupUnder('COMMUNITY ADMIN')!.contains(manage!)).toBe(true);
        expect(lineRow()).toBeNull();
    });

    it.each([['admin', 'Manage this community from a computer'], ['moderator', 'Moderate this community from a computer']] as const)('%s: keeps %s and sees the line too', async (role, label) => {
        node.role = role;
        await openAccount();
        expect(lineShown()).toBe(SHOWN);
        await goTo('admin');
        expect(byLabel(label)).toBeTruthy();
    });

    it('Copy puts this community\'s address on the clipboard, and says Copied', async () => {
        await openAccount();
        expect(copyButton()!.textContent).toBe('Copy');
        await click(copyButton(), 'Copy');
        expect(sent.copied).toEqual([NODE]);
        expect(copyButton()!.textContent).toBe('Copied');
    });

    it('Share hands the share sheet the same line', async () => {
        await openAccount();
        await click(shareButton(), 'Share');
        expect(sent.shared).toEqual([{ message: LINE }]);
    });

    it('the address is the one the phone uses now: another community\'s, with a path or a slash on it, is shown as an origin', async () => {
        store.map.set('beanpool_anchor_url', 'https://byron.beanpool.org/');
        await openAccount();
        expect(lineShown()).toBe('Use BeanPool on a computer: open byron.beanpool.org');
        await click(copyButton(), 'Copy');
        expect(sent.copied).toEqual(['https://byron.beanpool.org']);
    });

    // Rounds 3 and 4: a phone still on mullum, in a community whose main name is byron (measured: GET /api/community/info on either
    // host answers primaryAddress byron, addresses [byron, mullum]). The row says the main name ONLY when Link a device (the row under
    // it) would take a code from it: the phone's own community or a saved one. Else the phone's own address. Display only: the
    // phone's own address is never changed.
    describe('the community\'s main address, only where Link a device would take its code (rounds 3 and 4)', () => {
        const MULLUM = 'https://mullum.beanpool.org';
        const BYRON = 'https://byron.beanpool.org';
        const BYRON_NAMES = { primaryAddress: 'byron.beanpool.org', addresses: ['byron.beanpool.org', 'mullum.beanpool.org'] };
        const BYRON_LINE = 'Use BeanPool on a computer: open https://byron.beanpool.org';
        const MULLUM_LINE = 'Use BeanPool on a computer: open https://mullum.beanpool.org';
        /** What Link a device (app/pair-device.tsx) asks of the code a computer's page at `address` shows: the same inputs it reads. */
        const linkADeviceTakesTheCodeAt = (address: string) => {
            const saved = (JSON.parse(store.map.get('beanpool_saved_nodes') ?? '[]') as Array<{ url: string }>).map((n) => n.url);
            return transferTarget(address, store.map.get('beanpool_anchor_url') ?? null, saved).kind === 'ok';
        };

        it('anchor mullum + primary byron, byron not saved: shows mullum (Link a device would refuse byron\'s code), Copy and Share give the full https://mullum.beanpool.org', async () => {
            store.map.set('beanpool_anchor_url', MULLUM);
            keepNames(MULLUM, BYRON_NAMES);
            await openAccount();
            expect(lineShown()).toBe('Use BeanPool on a computer: open mullum.beanpool.org');
            expect(lineRow()!.textContent).not.toContain('https://');
            expect(byLabel(MULLUM_LINE), 'a screen reader gets the whole line, https:// and all').toBeTruthy();
            await click(copyButton(), 'Copy');
            expect(sent.copied).toEqual([MULLUM]);
            await click(shareButton(), 'Share');
            expect(sent.shared).toEqual([{ message: MULLUM_LINE }]);
            expect(store.map.get('beanpool_anchor_url'), 'display only: the phone talks to the node it did').toBe(MULLUM);
            // The row and Link a device agree: the address shown is one Link a device takes a code from; byron's is not.
            expect(linkADeviceTakesTheCodeAt(MULLUM)).toBe(true);
            expect(linkADeviceTakesTheCodeAt(BYRON)).toBe(false);
        });

        it('anchor byron + primary byron: shows byron.beanpool.org (no https://), Copy and Share give the full https://byron.beanpool.org', async () => {
            store.map.set('beanpool_anchor_url', BYRON);
            keepNames(BYRON, BYRON_NAMES);
            await openAccount();
            expect(lineShown()).toBe('Use BeanPool on a computer: open byron.beanpool.org');
            expect(lineRow()!.textContent).not.toContain('https://');
            expect(byLabel(BYRON_LINE)).toBeTruthy();
            await click(copyButton(), 'Copy');
            expect(sent.copied).toEqual([BYRON]);
            await click(shareButton(), 'Share');
            expect(sent.shared).toEqual([{ message: BYRON_LINE }]);
            expect(linkADeviceTakesTheCodeAt(BYRON)).toBe(true);
        });

        it('anchor mullum + primary byron, byron saved on this phone: shows byron (Link a device takes its code), and the phone stays on mullum', async () => {
            store.map.set('beanpool_anchor_url', MULLUM);
            store.map.set('beanpool_saved_nodes', JSON.stringify([{ url: MULLUM }, { url: BYRON }]));
            keepNames(MULLUM, BYRON_NAMES);
            await openAccount();
            expect(lineShown()).toBe('Use BeanPool on a computer: open byron.beanpool.org');
            await click(copyButton(), 'Copy');
            expect(sent.copied).toEqual([BYRON]);
            expect(linkADeviceTakesTheCodeAt(BYRON)).toBe(true);
            expect(store.map.get('beanpool_anchor_url'), 'display only: the phone talks to the node it did').toBe(MULLUM);
        });

        it('a main name that is not one of the community\'s own addresses is never shown: the phone\'s own address', async () => {
            store.map.set('beanpool_anchor_url', MULLUM);
            keepNames(MULLUM, { primaryAddress: 'evil.example', addresses: ['mullum.beanpool.org'] });
            await openAccount();
            expect(lineShown()).toBe('Use BeanPool on a computer: open mullum.beanpool.org');
            await click(copyButton(), 'Copy');
            expect(sent.copied).toEqual([MULLUM]);
        });

        it('no answer kept from the community: the phone\'s own address, as before', async () => {
            store.map.set('beanpool_anchor_url', MULLUM);
            store.map.delete('beanpool_node_profiles');
            await openAccount();
            expect(lineShown()).toBe('Use BeanPool on a computer: open mullum.beanpool.org');
        });

        it('a plain-http address (a home network\'s) keeps itself, with its http://', async () => {
            store.map.set('beanpool_anchor_url', 'http://192.168.1.20:3000');
            keepNames('http://192.168.1.20:3000', BYRON_NAMES);
            await openAccount();
            expect(lineShown()).toBe('Use BeanPool on a computer: open http://192.168.1.20:3000');
            await click(copyButton(), 'Copy');
            expect(sent.copied).toEqual(['http://192.168.1.20:3000']);
        });
    });

    it('a phone with no community address has no row: never a line with a blank in it', async () => {
        store.map.delete('beanpool_anchor_url');
        await openAccount();
        expect(lineRow()).toBeNull();
        expect(host.textContent).not.toContain('Use BeanPool on a computer');
    });

    it('at 320 dp and 1.3x text: the sentence and the address wrap (no line count, no shrinking), read as one line, the buttons are 48 dp and wrap beside them', async () => {
        await openAccount();
        const words = Array.from(lineRow()!.querySelectorAll('span')).filter((e) => e.getAttribute('data-font') === '15');
        expect(lineShown()).toBe(SHOWN);
        // The address on its own line under the lead-in: ONE text holding a nested piece for each dotted part ("mullum." "example").
        expect(words.map((e) => e.textContent)).toEqual(['Use BeanPool on a computer: open', 'mullum.example']);
        const address = lineRow()!.querySelector('[data-testid="settings-use-on-computer-address"]')!;
        expect(Array.from(address.querySelectorAll('span')).map((e) => e.textContent)).toEqual(['mullum.', 'example']);
        for (const e of words) {
            expect(e.getAttribute('data-lines'), e.textContent!).toBeNull();
            expect(e.getAttribute('data-shrinks'), e.textContent!).toBeNull();
        }
        expect(byLabel(LINE), 'a screen reader gets the whole line at once').toBeTruthy();
        for (const b of [copyButton()!, shareButton()!]) expect(Number(b.getAttribute('data-min-height'))).toBeGreaterThanOrEqual(48);
        expect(copyButton()!.parentElement!.getAttribute('data-wrap')).toBe('wrap');
    });

    it('in the pseudo-locale every word of it came through t(), the address as written', async () => {
        await openAccount('xx');
        expect(lineShown()).toBe(`${pseudoLocalise('Use BeanPool on a computer: open')} mullum.example`);
        expect(copyButton()!.textContent).toBe(pseudoLocalise('Copy'));
        expect(shareButton()!.textContent).toBe(pseudoLocalise('Share'));
        expect(bypassing()).toEqual([]);
    });
});

describe('Settings → COMMUNITY: "How this community works" for a member, and in the admin group for a role holder (review of #2584)', () => {
    const shapeRows = () => host.querySelectorAll('[data-testid="settings-how-this-community-works"]').length;
    const communitySection = () => Array.from(host.querySelectorAll('span')).filter((s) => s.textContent === 'COMMUNITY').length;
    const holdTheAnswer = () => {
        let release = () => {};
        node.hold = new Promise<void>((resolve) => { release = resolve; });
        return release;
    };

    it('a member with no role: the section and its one row, once the node has said so', async () => {
        const release = holdTheAnswer();
        await renderIn('en');
        expect(communitySection(), 'nothing is drawn while the node has not answered').toBe(0);
        expect(shapeRows()).toBe(0);
        release();
        await settle();
        expect(communitySection()).toBe(1);
        expect(shapeRows()).toBe(1);
    });

    it('an owner: the section is never drawn, not even before the node answers; the one row is in the admin group', async () => {
        node.role = 'owner';
        const release = holdTheAnswer();
        await renderIn('en');
        expect(communitySection(), 'while the role is still being asked').toBe(0);
        expect(shapeRows()).toBe(0);
        release();
        await settle();
        expect(communitySection()).toBe(0);
        expect(shapeRows()).toBe(0);
        await goTo('admin');
        expect(host.textContent).toContain('COMMUNITY ADMIN');
        expect(shapeRows(), 'one row, not the admin group\'s and the section\'s').toBe(1);
    });

    it('the node gave no answer (offline, a timeout, a 5xx): the section, since no role is known', async () => {
        node.role = 'owner';
        node.heard = false;
        await renderIn('en');
        expect(communitySection()).toBe(1);
        expect(shapeRows()).toBe(1);
    });
});

describe('Settings → Community admin: an owner\'s and admin\'s row is "Core settings", a moderator\'s and a member\'s stays "How this community works" (core settings C3)', () => {
    const rowText = () => host.querySelector('[data-testid="settings-how-this-community-works"]')?.textContent ?? '';
    const LIST = 'Who can join, Beans, votes, sharing outside, where copies go';

    it.each(['owner', 'admin'] as const)('%s, locked: the row says Core settings and when', async (role) => {
        node.role = role;
        node.core = { locked: true, at: '2026-11-03T10:00:00.000Z' };
        await renderIn('en');
        await goTo('admin');
        expect(rowText()).toBe(`📜Core settings${LIST} · Locked since 3 Nov›`);
        expect(host.textContent).not.toContain('How this community works');
    });

    it('an owner, not confirmed yet: says so', async () => {
        node.role = 'owner';
        node.core = { locked: false };
        await renderIn('en');
        await goTo('admin');
        expect(rowText()).toContain(`${LIST} · Not confirmed yet`);
    });

    it('an owner of a node that says nothing of the lock: the list alone, never "Not confirmed yet"', async () => {
        node.role = 'owner';
        await renderIn('en');
        await goTo('admin');
        expect(rowText()).toContain('Core settings');
        expect(rowText()).toContain(LIST);
        expect(rowText()).not.toContain('Not confirmed');
        expect(rowText()).not.toContain('Locked');
    });

    it('a moderator keeps the members\' row and its words', async () => {
        node.role = 'moderator';
        node.core = { locked: true, at: '2026-11-03T10:00:00.000Z' };
        await renderIn('en');
        await goTo('admin');
        expect(rowText()).toContain('How this community works');
        expect(rowText()).not.toContain('Core settings');
        expect(rowText()).not.toContain('Locked');
    });

    it('a member keeps the members\' row and its words', async () => {
        await renderIn('en');
        expect(rowText()).toContain('How this community works');
        expect(rowText()).not.toContain('Core settings');
    });

    it('in the pseudo-language the row\'s words are translated whole, date and all', async () => {
        node.role = 'owner';
        node.core = { locked: true, at: '2026-11-03T10:00:00.000Z' };
        await renderIn('xx');
        await goTo('admin');
        expect(rowText()).toContain(pseudoLocalise('Core settings'));
        expect(rowText()).not.toContain('Who can join');
    });

    it('an owner\'s sheet: the members\' title, the lock line naming the core settings, the facts, the way to change them', async () => {
        node.role = 'owner';
        node.core = { locked: true, at: '2026-11-03T10:00:00.000Z' };
        node.me = { beans: true, escrow: true, door: 'members' };
        await renderIn('en');
        await goTo('admin');
        await click(host.querySelector('[data-testid="settings-how-this-community-works"]'), 'the row');
        const sheet = host.querySelector('[data-testid="community-shape-sheet"]')?.textContent ?? '';
        // Only the row is "Core settings": the sheet also lists everyday settings, so its lock line names what it covers (review of #2809).
        expect(sheet).toContain('📜 How this community works');
        expect(sheet).toContain('🔒 Core settings (who can join, Beans, votes, sharing outside, where copies go) locked since 3 Nov.');
        expect(sheet).toContain('Beans: people here trade in Beans. There is credit, and a Commons.');
        expect(sheet).toContain('Change them on a computer, or press Manage: Settings opens there.');
    });

    it('a member\'s sheet has no lock line and no footer', async () => {
        node.me = { beans: true, escrow: true, door: 'members' };
        await renderIn('en');
        await click(host.querySelector('[data-testid="settings-how-this-community-works"]'), 'the row');
        const sheet = host.querySelector('[data-testid="community-shape-sheet"]')?.textContent ?? '';
        expect(sheet).toContain('How this community works');
        expect(sheet).not.toContain('Core settings');
        expect(sheet).not.toContain('Change them on a computer');
    });
});

describe('Settings → "How this community works": the floor and the rule through both rows, from what the node sends (review of #2746)', () => {
    // What GET /api/community/me says to a member of a known community (apps/server config/features-for.ts), through the
    // screen's real reader read, profile and sheet: nothing of the path is stubbed but the node.
    const WIRE = { beans: true, escrow: true, door: 'members', knownFloor: 1000, debtLinePct: 50, quietDays: 60 };
    // Beans on: who sees each balance, then the admins' list (credit sight C1, core knownRuleLine).
    const RULE = "People who give credit here (the owners, admins and vouchers) can see your balance and your credit line, and each look is recorded. The admins also keep a list of confirmed members who owe more than half their credit line, or are in debit and haven't made a sale for 60 days.";
    const shapeSheet = () => host.querySelector('[data-testid="community-shape-sheet"]')?.textContent ?? '';
    const open = () => click(host.querySelector('[data-testid="settings-how-this-community-works"]'), 'the row');

    it('a member, from the COMMUNITY section: the floor, then the rule', async () => {
        node.me = WIRE;
        await renderIn('en');
        expect(host.textContent).toContain('COMMUNITY');
        expect(host.textContent).not.toContain('COMMUNITY ADMIN');
        await open();
        expect(shapeSheet()).toContain(`get a credit line of 10 Beans.${RULE}`);
    });

    it.each([['owner', 'COMMUNITY ADMIN'], ['admin', 'COMMUNITY ADMIN'], ['moderator', 'COMMUNITY MODERATION']] as const)('a role holder (%s), from the group NodeAdminEntry draws: the floor, then the rule', async (role, group) => {
        node.role = role;
        node.me = WIRE;
        await renderIn('en');
        expect(host.textContent, "the index's first row").toContain(group);
        await goTo('admin');
        expect(host.textContent).toContain(group);
        await open();
        expect(shapeSheet()).toContain(`get a credit line of 10 Beans.${RULE}`);
    });

    it.each([['member', null], ['role holder', 'admin']] as const)('a line of its own and a tightened date reach the %s too', async (_who, role) => {
        node.role = role;
        node.me = { ...WIRE, debtLinePct: 30, quietDays: 90 };
        node.knownRule = { known: true, knownFloor: 1000, debtLinePct: 30, quietDays: 90, ruleFrom: '2026-11-01T04:00:00.000Z', debtLineFrom: '2026-11-16T04:00:00.000Z', quietDaysFrom: null };
        await renderIn('en');
        if (role) await goTo('admin');
        await open();
        expect(shapeSheet()).toContain("more than 30% of their credit line, or are in debit and haven't made a sale for 90 days");
        expect(shapeSheet()).toContain('The line of 30% applies from 16 November.');
    });

    it('a node older than the rule: the floor alone, and the sheet still opens', async () => {
        node.me = { beans: true, escrow: true, door: 'members', knownFloor: 1000 };
        await renderIn('en');
        await open();
        expect(shapeSheet()).toContain('get a credit line of 10 Beans.');
        expect(shapeSheet()).not.toContain('admins can see');
    });

    it('a community that doesn\'t confirm its members says none of it, and draws no floor or rule', async () => {
        node.me = { beans: true, escrow: true, door: 'members' };
        await renderIn('en');
        await open();
        expect(shapeSheet()).toContain('How this community works');
        expect(shapeSheet()).not.toContain('get a credit line of 10 Beans.');
        expect(shapeSheet()).not.toContain('admins can see');
    });

    it('who decides a removal, from beside the features a member\'s answer says (removal jury J3)', async () => {
        node.me = WIRE;
        node.meBeside = { removalDecider: 'jury' };
        await renderIn('en');
        await open();
        expect(shapeSheet()).toContain('decided by a jury drawn at random; while fewer than 36 members could serve on one, by everyone who can vote');
    });
});

describe('the lower layers\' lines the cards translate where they show them, held to their sources', () => {
    it('owner-words.ts\'s row lines; vault.ts holdEndsText\'s shape', async () => {
        for (const line of [OWNER_WORDS_COPY.title, OWNER_WORDS_COPY.notChecked, OWNER_WORDS_COPY.unlockTitle, OWNER_WORDS_COPY.unlockSub]) {
            expect(ownerRowWords(line)).toBe(line);
            setLanguage('xx');
            expect(ownerRowWords(line)).toBe(pseudoLocalise(line));
            setLanguage('en');
        }
        expect(OWNER_WORDS_COPY.checked(Date.UTC(2026, 9, 3))).toMatch(/^12 words checked /);
        const now = Date.UTC(2026, 9, 19, 2);
        expect(holdEndsWords(now + 30_000, now)).toBe(holdEndsText(now + 30_000, now));
        expect(holdEndsWords(now + 20 * 60_000, now)).toBe(holdEndsText(now + 20 * 60_000, now));
        expect(holdEndsWords(now + 24 * 3600_000, now)).toMatch(/^in about 24 hours \(/);
        expect(holdEndsText(now + 24 * 3600_000, now)).toMatch(/^in about 24 hours \(/);
        expect(holdEndsWords(now + 3600_000, now)).toMatch(/^in about 1 hour \(/);
    });
});

// ── 320 dp with text at 1.3×: longer languages never push words past an edge (checked with the pseudo-locale) ─────────
const SCALE = 1.3;
const glyphEm = (c: string) => (/\p{M}/u.test(c) || /[\uFE0F\u200B\u200C\u200D]/.test(c) ? 0 : /\p{Extended_Pictographic}/u.test(c) ? 1.25 : 0.62);
const widthOf = (text: string, px: number) => Array.from(text).reduce((w, c) => w + glyphEm(c) * px, 0);
/** The longest word, without the pseudo-locale's brackets: they mark a sentence; its ~35 % pad models a longer language. */
const longestWord = (text: string) => text.split(/[\s\u200B]+/).map((w) => w.replace(/^\[+|\]+$/g, '')).reduce((a, b) => (widthOf(b, 1) > widthOf(a, 1) ? b : a), '');

describe('Settings at 320 dp with 1.3× text, in the pseudo-locale', () => {
    // 320 - 2 × 20 (the page's padding) - 2 × 14 (a row's) - 48 (its icon) = 204; a switch takes 50 more, a chevron ~22.
    const ROW_TEXT = 204;

    /**
     * The text column of an Appearance row (components/AppearanceChoice.tsx): 320 - 2 × 20 (the page) - 2 × 14 (the block)
     * - 2 × 2 (the row's border) - 2 × 12 (its padding) - the dots (30 wide for every row, 10 before the words) - the tick (18 + 6).
     */
    const appearanceColumn = (radio: Element): number => {
        expect(radio.children[0].children.length).toBeLessThanOrEqual(3);
        return 320 - 40 - 28 - 4 - 24 - (30 + 10) - 24;
    };

    /** A menu row's text column: beside a switch, a chevron, or nothing. */
    const columnOf = (span: Element): number => {
        const radio = span.closest('[role="radio"]');
        if (radio) return appearanceColumn(radio);
        const rowEl = span.getAttribute('data-flex') === '1' ? span.parentElement! : span.parentElement!.parentElement!;
        const kids = Array.from(rowEl.children);
        if (kids.some((k) => k.tagName === 'BUTTON' && !(k.textContent ?? '').trim())) return ROW_TEXT - 50;
        if (kids.some((k) => (k.textContent ?? '').trim() === '›')) return ROW_TEXT - 22;
        return ROW_TEXT;
    };
    /** Each menu row's title (15) and line under it (12): the longest word, at the size it is drawn at its smallest. */
    const tooWide = (): string[] => {
        const out: string[] = [];
        for (const span of Array.from(host.querySelectorAll('span[data-font="15"], span[data-font="12"]'))) {
            const text = span.textContent ?? '';
            if (!/^\[/.test(text) || span.closest('[data-modal]')) continue;
            const min = Number(span.getAttribute('data-min-scale') ?? 1);
            const px = Number(span.getAttribute('data-font')) * SCALE * min;
            const word = longestWord(text);
            if (widthOf(word, px) > columnOf(span)) out.push(`${word} (${Math.round(widthOf(word, px))} > ${columnOf(span)})`);
            // A title held to a few lines must fit them whole at its smallest, never cut short.
            const lines = Number(span.getAttribute('data-lines') ?? 0);
            if (lines && widthOf(text, px) > lines * columnOf(span) * 0.9) out.push(`${text}: more than ${lines} lines`);
        }
        return out;
    };

    it('every menu row\'s words fit their column: no word is wider than the column beside a switch or a chevron', async () => {
        node.role = 'owner';
        await renderIn('xx');
        let rows = 0;
        for (const section of SETTINGS_SECTIONS) {
            await goTo(section);
            rows += host.querySelectorAll('span[data-font="15"]').length;
            expect(tooWide(), section).toEqual([]);
        }
        expect(rows).toBeGreaterThan(20);
    });

    it.each([['nothing kept', { words: false, there: [] }], ['everything kept', { words: true, there: ['google', 'apple', 'facebook'] }]])(
        'Your way back in and My key code, with %s: their names and lines fit beside the chevron', async (_, says) => {
            Object.assign(kept, says);
            await renderIn('xx');
            await goTo('account');
            expect(tooWide()).toEqual([]);
            for (const id of ['settings-way-back', 'settings-my-key-code']) {
                expect(host.querySelectorAll(`[data-testid="${id}"] span[data-font="12"]`).length, id).toBeGreaterThan(0);
            }
        });

    it('Notification Preferences\' "When someone posts a new event" (NEb): its name and line fit the column beside its switch, in light and dark', async () => {
        store.map.set('beanpool_node_profiles', JSON.stringify({
            [NODE]: { profile: 'local', features: { beans: true, escrow: true, newEventPush: true }, checkedAt: new Date().toISOString() },
        }));
        for (const theme of ['light', 'dark'] as const) {
            look.theme = theme;
            act(() => root.unmount());
            root = createRoot(host);
            await renderIn('xx');
            await goTo('app'); await click(row('Notification Preferences'), 'Notification Preferences');
            const newEvents = host.querySelector('[data-testid="settings-notify-new-events"]');
            expect(newEvents, theme).not.toBeNull();
            const spans = Array.from(newEvents!.querySelectorAll('span[data-font="15"], span[data-font="12"]'));
            expect(spans).toHaveLength(2);
            for (const span of spans) {
                // Beside a switch: 204 - 50. Its longest word, at 1.3x the size it is drawn, fits that column.
                expect(columnOf(span)).toBe(ROW_TEXT - 50);
                const px = Number(span.getAttribute('data-font')) * SCALE;
                const word = longestWord(span.textContent ?? '');
                expect(widthOf(word, px), `${theme}: ${word}`).toBeLessThanOrEqual(ROW_TEXT - 50);
            }
        }
    });

    it('section headers carry their own capitals: none is upper-cased by the phone', async () => {
        node.role = 'moderator';
        await renderIn('xx');
        const words = () => Array.from(host.querySelectorAll('[data-testid="settings-index"] span, [data-testid="settings-index-admin"] span, [role="heading"], span[data-font="11"]'));
        const headers = words();
        for (const section of SETTINGS_SECTIONS) { await goTo(section); headers.push(...words()); }
        expect(headers.length).toBeGreaterThan(20);
        for (const h of headers) expect(h.getAttribute('data-transform'), h.textContent ?? '').toBeNull();
    });

    it('Appearance\'s four choices: a full-width row each, 48 dp tall, its name and line wrapping whole in the row, none cut short or shrunk', async () => {
        await renderIn('xx');
        await goTo('app');
        const radios = Array.from(host.querySelectorAll('[role="radio"]'));
        expect(radios).toHaveLength(4);
        expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual(
            ['Same as phone', 'Classic', 'Light', 'Dark'].map((name) => pseudoLocalise(name)),
        );
        for (const radio of radios) {
            const name = radio.querySelector('span[data-font="15"]')!;
            const line = radio.querySelector('span[data-font="12"]')!;
            // The row is at least 48 dp, and what it says to a screen reader is its name, then its line as the hint.
            expect(radio.getAttribute('data-min-height'), name.textContent ?? '').toBe('48');
            expect(radio.getAttribute('aria-label')).toBe(name.textContent);
            expect(radio.getAttribute('data-hint')).toBe(line.textContent);
            for (const span of [name, line]) {
                const text = span.textContent ?? '';
                // Wrapped, never cut short or shrunk: no line count, no fit-to-width.
                expect(span.getAttribute('data-lines'), text).toBeNull();
                expect(span.getAttribute('data-shrinks'), text).toBeNull();
                // In the pseudo-locale every word is bracketed, so one that bypassed t() shows.
                expect(text, text).toMatch(/^\[/);
                // Its longest word, at 1.3×, fits the column the row leaves for words (the dots and the tick take the rest).
                const px = Number(span.getAttribute('data-font')) * SCALE;
                expect(widthOf(longestWord(text), px), longestWord(text)).toBeLessThanOrEqual(appearanceColumn(radio));
            }
        }
    });

    it('Appearance: the chosen row is the one the phone holds, and a tap on another chooses it at once', async () => {
        await renderIn('en');
        await goTo('app');
        const checked = () => Array.from(host.querySelectorAll('[role="radio"]')).filter((r) => r.getAttribute('aria-checked') === 'true').map((r) => r.getAttribute('aria-label'));
        // The test's ThemeContext holds Light (its mock, above).
        expect(checked()).toEqual(['Light']);
        const dark = Array.from(host.querySelectorAll('[role="radio"]')).find((r) => r.getAttribute('aria-label') === 'Dark')!;
        await click(dark, 'Dark');
        expect(chosen.now).toBe('night');
    });
});

describe('Settings follows a language picked on it', () => {
    const fr = phoneCatalog('fr') as Record<string, unknown>;

    it('a pick redraws the tab in the new language, the Language row with it, with nothing by hand', async () => {
        await act(async () => {
            root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'] }, createElement(DrawnInLanguage, null, createElement(SettingsScreen))) as any);
        });
        await settle();
        const languageRow = () => host.querySelector('[data-testid="settings-language"]');
        expect(host.textContent).toContain('Link a device');
        await goTo('app');
        const before = languageRow()?.textContent ?? '';
        await click(languageRow(), 'Settings → Language');
        await click(host.querySelector('[data-testid="language-fr"]'), 'Français');
        await settle();
        expect(typeof fr['Link a device']).toBe('string');
        expect(host.textContent).toContain(fr['Link a device'] as string);
        expect(host.textContent).not.toContain('Link a device');
        expect(host.querySelector('[data-testid="settings-identity"]')!.textContent, "the member's own name, as it is").toContain('Ana');
        await goTo('app');
        expect(languageRow()?.textContent).not.toBe(before);
        expect(languageRow()?.textContent).toContain('Français');
    });
});

describe('Saved communities: Forget goes by the community, not by how its address is spelled (#2701)', () => {
    const CASTLE = 'https://castle.example';
    const savedUrls = () => (JSON.parse(store.map.get('beanpool_saved_nodes') ?? '[]') as Array<{ url: string }>).map((n) => n.url);
    const forgetButtons = () => Array.from(host.querySelectorAll('[data-hint="Removes this community and deletes its local data from this device"]'));
    /** Saved communities open, and Forget tapped on the first row that has one: the row spelled as the phone is set draws none. */
    async function forgetFirstRow(): Promise<void> {
        await renderIn('en');
        await goTo('system'); await click(row('Saved communities', 'en'), 'Saved communities');
        await settle();
        await click(forgetButtons()[0], 'Forget');
    }

    it('a second spelling of the community in use is the community in use: the phone says so, moves on, and no row of it stays', async () => {
        store.map.set('beanpool_saved_nodes', JSON.stringify([{ url: NODE }, { url: `${NODE}/` }, { url: CASTLE }]));
        await forgetFirstRow();
        expect(alerts.said).toContain('Forget Active Node');
        expect(alerts.said).not.toContain('Forget Community?');

        const forgetAndSwitch = alerts.buttons.find((b) => b.text === 'Forget & Switch');
        await act(async () => { await forgetAndSwitch?.onPress?.(); });
        await settle();
        expect(store.map.get('beanpool_anchor_url')).toBe(CASTLE);
        expect(savedUrls()).toEqual([CASTLE]);
    });

    it('with nothing else saved, a second spelling is the only community: it can\'t be forgotten, and its copy stays', async () => {
        store.map.set('beanpool_saved_nodes', JSON.stringify([{ url: NODE }, { url: `${NODE}/` }]));
        await forgetFirstRow();
        expect(alerts.said).toContain('Action Denied');
        expect(alerts.said).not.toContain('Forget Community?');
    });

    describe.each([
        ['a capital letter', 'https://Mullum.example'],
        ['a default port', `${NODE}:443`],
    ])('a second spelling with %s', (_how, spelled) => {
        it('is the community in use: the phone says so, moves on, and no row of it stays', async () => {
            store.map.set('beanpool_saved_nodes', JSON.stringify([{ url: NODE }, { url: spelled }, { url: CASTLE }]));
            await forgetFirstRow();
            expect(alerts.said).toContain('Forget Active Node');
            expect(alerts.said).not.toContain('Forget Community?');

            const forgetAndSwitch = alerts.buttons.find((b) => b.text === 'Forget & Switch');
            await act(async () => { await forgetAndSwitch?.onPress?.(); });
            await settle();
            expect(store.map.get('beanpool_anchor_url')).toBe(CASTLE);
            expect(savedUrls()).toEqual([CASTLE]);
        });

        it('is let go under the spelling the phone registered with, the one it is set to: the row\'s own is on no record', async () => {
            store.map.set('beanpool_saved_nodes', JSON.stringify([{ url: NODE }, { url: spelled }, { url: CASTLE }]));
            store.map.set(PUSH_REGISTERED_AT_STORE_KEY, JSON.stringify([NODE]));
            await forgetFirstRow();

            const forgetAndSwitch = alerts.buttons.find((b) => b.text === 'Forget & Switch');
            await act(async () => { await forgetAndSwitch?.onPress?.(); });
            await settle();
            expect(JSON.parse(store.map.get(PUSH_REGISTERED_AT_STORE_KEY) ?? '[]')).toEqual([]);
        });

        it('with nothing else saved, is the only community: it can\'t be forgotten', async () => {
            store.map.set('beanpool_saved_nodes', JSON.stringify([{ url: NODE }, { url: spelled }]));
            await forgetFirstRow();
            expect(alerts.said).toContain('Action Denied');
            expect(alerts.said).not.toContain('Forget Community?');
        });
    });

    it('another community is forgotten as ever', async () => {
        store.map.set('beanpool_saved_nodes', JSON.stringify([{ url: NODE }, { url: CASTLE }]));
        await forgetFirstRow();
        expect(alerts.said).toContain('Forget Community?');
        expect(alerts.said).not.toContain('Forget Active Node');
    });
});

describe('Saved communities: the global community, guest view first (Marty, 21 Oct 2026)', () => {
    it('on another community: Look around opens the global community as a guest, never the door (fails on origin/main: the door)', async () => {
        await renderIn('en');
        await goTo('system'); await click(row('Saved communities', 'en'), 'Saved communities');
        await settle();
        expect(row('🌍 Join the global community', 'en')).toBeNull();
        await click(host.querySelector('[data-testid="settings-global-visit"]'), 'Look around the global community');
        expect(visits.n).toBe(1);
        expect(visits.pushed).not.toContain('/join-global');
    });

    it('on the global community already, as a guest: the door itself, as before (the next step is joining)', async () => {
        store.map.set('beanpool_anchor_url', 'https://global.beanpool.org');
        await renderIn('en');
        await goTo('system'); await click(row('Saved communities', 'en'), 'Saved communities');
        await settle();
        expect(host.querySelector('[data-testid="settings-global-visit"]')).toBeNull();
        await click(row('🌍 Join the global community', 'en'), 'Join the global community');
        expect(visits.pushed).toEqual(['/join-global']);
        expect(visits.n).toBe(0);
    });

    it('while visiting: has an accessible name, busy and disabled in accessibilityState', async () => {
        visits.visiting = true;
        await renderIn('en');
        await goTo('system'); await click(row('Saved communities', 'en'), 'Saved communities');
        await settle();
        const button = host.querySelector('[data-testid="settings-global-visit"]');
        expect(button).not.toBeNull();
        expect(button?.getAttribute('aria-label')).toBe('Loading');
        expect(button?.getAttribute('aria-busy')).toBe('true');
        expect(button?.getAttribute('aria-disabled')).toBe('true');
    });
});

/**
 * "Add a community by address" (Settings → Saved communities) on a server that has no owner yet and its one-time code
 * waiting: GET /api/local/claim is asked BEFORE anything is saved; nothing is saved, nothing switches and no guest mark is
 * written, and a card offers Claim ‹name›, which opens the claim screen on that server with the code's id
 * (DESIGN-new-operator-path-fable.md S2, decision 1). Before it, the phone saved the server, marked itself its guest,
 * switched to it ("Node Added") and left a dead "Join this community" (Marty's claim of apollobay, 9 Nov: four tries).
 * Any other answer adds the community as before.
 */
describe('Add a community by address: a server with no owner yet is claimed, not saved', () => {
    const TYPED = 'apollobay.example.org';
    const SERVER = 'https://apollobay.example.org';
    const CODE_ID = '0a1b2c3d';
    const claimAsks: string[] = [];
    /** GET /api/local/claim at the typed server answers `claim`; everything else as the node above. */
    function serverAnswers(claim: Record<string, unknown>) {
        const node = globalThis.fetch;
        globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
            const u = String(url);
            if (u === `${SERVER}/api/local/claim`) { claimAsks.push(u); return new Response(JSON.stringify(claim), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
            return node(url, init);
        }) as typeof fetch;
    }
    const watched = ['beanpool_anchor_url', SAVED_NODES_STORE_KEY, 'beanpool_guest_nodes'];
    const snapshot = () => watched.map((k) => store.map.get(k) ?? null);
    /** Types the address and presses Add & Connect; what the watched keys held just before the press. */
    async function addAndConnect(lang: UiLang): Promise<Array<string | null>> {
        await renderIn(lang);
        await goTo('system'); await click(row('Saved communities', lang), 'Saved communities');
        await settle();
        await type(host.querySelector('[data-testid="settings-add-address"]'), TYPED);
        vi.mocked(AsyncStorage.setItem).mockClear();
        vi.mocked(addSavedNode).mockClear();
        vi.mocked(markGuestNode).mockClear();
        vi.mocked(clearGuestNode).mockClear();
        const before = snapshot();
        await click(host.querySelector('[data-testid="settings-add-connect"]'), 'Add & Connect');
        // The press is over when its spinner goes (settings.tsx handleUpdateAnchor's finally), not after a fixed number
        // of ticks: its first step loads utils/node-claim.ts for the first time, which on a loaded runner took longer
        // than the ticks did (CI, 4df1a0b5: the claim not yet asked when checked).
        await vi.waitFor(async () => {
            await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
            if (host.querySelector('[data-testid="settings-add-connect"] [data-spinner]')) throw new Error('Add & Connect still running');
        }, { timeout: 5_000, interval: 10 });
        await settle();
        return before;
    }
    beforeEach(() => { claimAsks.length = 0; });

    it('no owner, a code waiting: the card, in its words; nothing saved, switched or marked; Claim opens the claim screen', async () => {
        serverAnswers({ unclaimed: true, codeId: CODE_ID, salt: 'ab'.repeat(16), communityName: 'Apollo Bay' });
        const before = await addAndConnect('en');
        expect(claimAsks).toEqual([`${SERVER}/api/local/claim`]);
        const card = host.querySelector('[data-testid="settings-no-owner"]');
        expect(card, 'the no-owner card').not.toBeNull();
        expect(card!.textContent).toContain('Apollo Bay has no owner yet');
        expect(card!.textContent).toContain(SERVER);
        expect(card!.textContent).toContain('If you installed it, claim it with the one-time code on the server.');
        // Nothing saved, nothing switched, no guest mark, no "Node Added".
        expect(addSavedNode).not.toHaveBeenCalled();
        expect(markGuestNode).not.toHaveBeenCalled();
        expect(clearGuestNode).not.toHaveBeenCalled();
        expect(vi.mocked(AsyncStorage.setItem).mock.calls.map(([k]) => k).filter((k) => watched.includes(k))).toEqual([]);
        expect(snapshot()).toEqual(before);
        expect(store.map.get('beanpool_anchor_url')).toBe(NODE);
        expect(alerts.said).not.toContain('Node Added');
        // Claim ‹name›: the claim screen on that server, with the code's id and no code.
        const claim = Array.from(card!.querySelectorAll('button')).find((b) => b.textContent === 'Claim Apollo Bay');
        expect(claim, 'Claim Apollo Bay').toBeTruthy();
        visits.pushed.length = 0;
        await click(claim, 'Claim Apollo Bay');
        expect(visits.pushed).toEqual([`/claim-community?node=${encodeURIComponent(SERVER)}&id=${CODE_ID}`]);
        // Typing another address takes the card away.
        await type(host.querySelector('[data-testid="settings-add-address"]'), 'riverside.example.org');
        expect(host.querySelector('[data-testid="settings-no-owner"]')).toBeNull();
    });

    it('the card and the field in the pseudo-locale: every word through t(); the example address as written', async () => {
        serverAnswers({ unclaimed: true, codeId: CODE_ID, salt: 'ab'.repeat(16), communityName: 'Apollo Bay' });
        await addAndConnect('xx');
        const card = host.querySelector('[data-testid="settings-no-owner"]');
        expect(card).not.toBeNull();
        expect(card!.textContent).toContain(pseudoLocalise('{name} has no owner yet').replace('{name}', 'Apollo Bay'));
        expect(card!.textContent).toContain(pseudoLocalise('Claim {name}').replace('{name}', 'Apollo Bay'));
        // The example is a name under beanpool.org, as most communities' are, not a LAN number (was http://192.168.1.55).
        expect(host.querySelector('[data-testid="settings-add-address"]')!.getAttribute('placeholder')).toBe(pseudoLocalise('e.g. {address}').replace('{address}', 'yourtown.beanpool.org'));
        const before = OTHERS.length;
        OTHERS.push(SERVER, TYPED, 'Apollo Bay');
        OTHERS.sort((a, b) => b.length - a.length);
        try { expect(bypassing(), 'the no-owner card').toEqual([]); } finally { for (const o of [SERVER, TYPED, 'Apollo Bay']) OTHERS.splice(OTHERS.indexOf(o), 1); expect(OTHERS.length).toBe(before); }
    });

    it('an empty address: the alert says what to type', async () => {
        await renderIn('en');
        await goTo('system'); await click(row('Saved communities', 'en'), 'Saved communities');
        await settle();
        // The field starts with the address in use; emptied, Add & Connect says what to type.
        await type(host.querySelector('[data-testid="settings-add-address"]'), '');
        await click(host.querySelector('[data-testid="settings-add-connect"]'), 'Add & Connect');
        expect(alerts.said).toContain("Type the community's address, like yourtown.beanpool.org.");
        expect(claimAsks).toEqual([]);
    });

    it.each([
        ['has an owner', { unclaimed: false }],
        ['has no owner and no code waiting', { unclaimed: true, communityName: 'Apollo Bay' }],
    ])('a server that %s: added and switched to, as before', async (_what, claim) => {
        serverAnswers(claim);
        await addAndConnect('en');
        expect(claimAsks).toEqual([`${SERVER}/api/local/claim`]);
        expect(host.querySelector('[data-testid="settings-no-owner"]')).toBeNull();
        expect(addSavedNode).toHaveBeenCalledWith(SERVER, undefined);
        expect(store.map.get('beanpool_anchor_url')).toBe(SERVER);
        // The membership probe (stood in for above) says member: the guest mark is cleared, as before.
        expect(clearGuestNode).toHaveBeenCalledWith(SERVER);
        expect(alerts.said).toContain('Node Added');
    });

    it('a server that does not answer the question: added as before', async () => {
        // The node above answers 404 to anything it doesn't know, /api/local/claim included.
        await addAndConnect('en');
        expect(host.querySelector('[data-testid="settings-no-owner"]')).toBeNull();
        expect(addSavedNode).toHaveBeenCalledWith(SERVER, undefined);
        expect(store.map.get('beanpool_anchor_url')).toBe(SERVER);
        expect(alerts.said).toContain('Node Added');
    });
});

const HEADING: Record<SettingsSection, string> = {
    admin: 'COMMUNITY ADMIN', account: 'ACCOUNT & IDENTITY', app: 'APP SETTINGS', signs: BEANS_SIGN_WORDS.heading, beanpool: 'BEANPOOL', legal: 'LEGAL & PRIVACY', system: 'SYSTEM', leaving: SIGN_OUT_WORDS.leaving,
};
/** Where Settings is: its index, or the section or page open, by its heading (an alert's heading is over any of them). */
const where = () => {
    if (host.querySelector('[data-testid="settings-index"]')) return 'index';
    return Array.from(host.querySelectorAll('[role="heading"]'), (h) => h.textContent ?? '').find((h) => !h.startsWith('Someone is')) ?? 'nothing';
};

describe('The phone moves to another community with Settings open: the admin row is that community\'s, or none', () => {
    const NEXT = 'https://riverside.example';
    const LEFT_NAME = HERE_NAME;
    const adminRow = () => host.querySelector('[data-testid="settings-index-admin"]')?.textContent ?? null;
    const memberRow = () => host.querySelector('[data-testid="settings-how-this-community-works"]')?.textContent ?? null;
    /** Settings → System → Saved communities → Add & Connect → Back to the index. */
    async function addAndConnectThenBack() {
        await goTo('system');
        await click(row('Saved communities', 'en'), 'Saved communities');
        await type(host.querySelector('[data-testid="settings-add-address"]'), NEXT);
        await click(host.querySelector('[data-testid="settings-add-connect"]'), 'Add & Connect');
        await vi.waitFor(async () => { await settle(1); expect(host.querySelector('[data-testid="settings-add-connect"] [data-spinner]')).toBeNull(); }, { timeout: 5_000, interval: 10 });
        expect(store.map.get('beanpool_anchor_url'), 'the phone moved').toBe(NEXT);
        await toIndex();
    }
    const ROLES = [null, 'owner', 'admin', 'moderator'] as const;
    const rowOf = (role: typeof ROLES[number], name: string) => (role === null ? null : role === 'moderator' ? `Moderate ${name}` : `Manage ${name}`);

    it.each(ROLES.flatMap((here) => ROLES.map((there) => [here ?? 'a member', there ?? 'a member', here, there] as const)))('%s here, %s there', async (_h, _t, here, there) => {
        node.role = here;
        node.at[NEXT] = { role: there, name: 'Riverside' };
        await renderIn('en');
        if (here) expect(adminRow()).toContain(rowOf(here, LEFT_NAME)); else expect(adminRow()).toBeNull();
        await addAndConnectThenBack();
        if (there) expect(adminRow()).toContain(rowOf(there, 'Riverside')); else expect(adminRow()).toBeNull();
        expect(Boolean(memberRow()), 'a member\'s own row, where there is no role').toBe(!there);
        expect(host.textContent).not.toContain(LEFT_NAME);
        if (!there) return;
        await goTo('admin');
        expect(host.textContent).toContain(rowOf(there, 'Riverside'));
        expect(host.textContent).not.toContain(LEFT_NAME);
    });

    it('while the next community\'s answer is out there is no admin row, and none of the old one\'s settings state is on the new row', async () => {
        node.role = 'owner';
        node.core = { locked: true, at: '2026-11-03T10:00:00.000Z' };
        let say = () => {};
        node.at[NEXT] = { role: 'admin', name: 'Riverside', hold: new Promise<void>((r) => { say = r; }) };
        await renderIn('en');
        await addAndConnectThenBack();
        expect(where()).toBe('index');
        expect(adminRow()).toBeNull();
        expect(memberRow(), 'not said to be a member either').toBeNull();
        await act(async () => { say(); });
        await settle();
        expect(adminRow()).toContain('Manage Riverside');
        await goTo('admin');
        expect(host.textContent).not.toContain('Locked since');
    });

    it.each([['owner', null], [null, 'owner']] as const)('the community left (%s there) answers after the next one (%s): its answer is dropped', async (here, there) => {
        node.role = here;
        let say = () => {};
        node.hold = new Promise<void>((r) => { say = r; });
        node.at[NEXT] = { role: there, name: 'Riverside' };
        await renderIn('en');
        await addAndConnectThenBack();
        const drawn = () => [adminRow(), Boolean(memberRow())];
        const next = drawn();
        expect(next).toEqual([there ? expect.stringContaining('Manage Riverside') : null, !there]);
        await act(async () => { say(); });
        await settle();
        expect(drawn()).toEqual(next);
    });

    it('moved by something else (a followed address) with the admin group open: the index, and only the next community\'s row', async () => {
        node.role = 'owner';
        node.at[NEXT] = { role: null, name: 'Riverside' };
        await renderIn('en');
        await goTo('admin');
        store.map.set('beanpool_anchor_url', NEXT);
        await act(async () => { communitySwitched(); });
        await settle();
        expect(where()).toBe('index');
        expect(adminRow()).toBeNull();
        expect(memberRow()).not.toBeNull();
    });
});

describe('Someone is recovering this account: said, with its Stop, on the index and in every section', () => {
    it.each(['index', ...SETTINGS_SECTIONS] as const)('%s', async (at) => {
        node.sessions = [{ collectionId: 'c1', startedAt: new Date(Date.now() - 3600_000).toISOString() }];
        node.role = 'owner';
        await renderIn('en');
        if (at !== 'index') await goTo(at);
        expect(where()).toBe(at === 'index' ? 'index' : HEADING[at]);
        expect(host.textContent).toContain('Someone is recovering your account');
        expect(row('Stop It Now', 'en'), 'Stop').not.toBeNull();
    });
});

/**
 * How Settings is reached, in the app's two real navigators (real-navigator.ts): Back from a screen one of its rows opened is that
 * row's section; every other way in is the index (or the page the way in names, over the index).
 */
describe('Settings opened again is its index; Back from the screen a row opened is that row\'s section', () => {
    let stop = () => {};
    const go = async (move: () => void) => { await act(async () => { move(); }); await settle(4); };
    const back = () => go(() => nav.real.router.back());
    const cog = () => go(() => nav.real.router.push('/(tabs)/settings'));
    const home = () => go(() => openTab('/(tabs)'));
    const front = () => nav.real.names().at(-1);
    async function openApp(...start: string[]) {
        node.role = 'owner';
        const kept = JSON.parse(store.map.get('beanpool_node_profiles')!);
        kept[NODE].features.outsideMessages = true; // My address card's row
        store.map.set('beanpool_node_profiles', JSON.stringify(kept));
        nav.real = createRealNavigator(start, { '(tabs)/settings': SettingsScreen });
        await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: 'en' }, nav.real.element) as any); });
        stop = readRootStackFrom(nav.real.containerRef);
        await settle();
    }
    beforeEach(() => openApp('/(tabs)'));
    afterEach(() => { stop(); act(() => root.unmount()); nav.real = null; root = createRoot(host); });

    /** For each section with one, a row that opens another screen, and that screen. "On your street" has none, nor has "Leaving". */
    const OPENS: Partial<Record<SettingsSection, [rows: string[], screen: string]>> = {
        admin: [['Manage this community from a computer'], 'settings-signin'], account: [['Link a device'], 'pair-device'], app: [['Your area'], 'your-area'],
        beanpool: [['Help & how it works'], 'beanpool'], legal: [['My address card'], 'address-card'], system: [['Saved communities', "In the hall? Enter the laptop's address"], 'hall'],
    };
    /** Settings opened with its cog, the section, and its row's screen if it has one. */
    const intoSection = async (section: SettingsSection) => {
        await cog();
        expect(where()).toBe('index');
        await goTo(section);
        expect(where()).toBe(HEADING[section]);
    };
    const pressRow = async (section: SettingsSection) => {
        const opens = OPENS[section];
        if (!opens) return;
        for (const words of opens[0]) await click(row(words, 'en'), words);
        expect(front()).toBe(opens[1]);
    };

    it.each(Object.keys(OPENS) as SettingsSection[])('%s: Back from its row\'s screen, twice over', async (section) => {
        await intoSection(section);
        for (let i = 0; i < 2; i++) {
            await pressRow(section);
            await back();
            expect(front()).toBe('(tabs)');
            expect(where()).toBe(HEADING[section]);
        }
    });

    /** The Pulse is a tab itself: Back from it is a step in the tabs' own list. */
    const PULSE: Array<[string, () => Promise<void>, string]> = [
        ['Back', back, HEADING.account],
        ['Home from there, then Back and Back', async () => { await go(() => nav.real.router.navigate('/(tabs)')); await back(); expect(nav.real.tab().name).toBe('pulse'); await back(); }, HEADING.account],
        ['a notice\'s chats from there, then Back and Back', async () => { await go(() => openPlace('/(tabs)/chats')); await back(); expect(nav.real.tab().name).toBe('pulse'); await back(); }, HEADING.account],
        ['the cog from there', cog, 'index'],
        ['Home from there, then the cog', async () => { await go(() => nav.real.router.navigate('/(tabs)')); await cog(); }, 'index'],
        ['an alert\'s Review there', () => go(() => openTab('/(tabs)/settings')), 'index'],
    ];
    it.each(PULSE)('Account → The Pulse, then %s', async (_way, by, to) => {
        await intoSection('account');
        await click(byLabel('The Pulse community feed'), 'The Pulse');
        expect(nav.real.tab().name).toBe('pulse');
        await by();
        expect(nav.real.tab().name).toBe('settings');
        expect(where()).toBe(to);
    });

    it('opened at a page by a link, then a section and its row\'s screen: Back is that section, not the link\'s page again', async () => {
        await go(() => nav.real.router.push({ pathname: '/(tabs)/settings', params: { section: 'protection' } }));
        expect(where()).toBe('Your way back in');
        await goTo('account');
        await pressRow('account');
        await back();
        expect(where()).toBe(HEADING.account);
    });

    /** Account → Your way back in → its panel's "Protect with". */
    const protectWith = async () => {
        await intoSection('account');
        await click(host.querySelector('[data-testid="settings-way-back"]'), 'Your way back in');
        await click(host.querySelector('[data-later-sweep="KeeperProtectionPanel"]'), 'Protect with');
    };
    it('a sign-in that leaves the app and comes back finds "Your way back in" as it was', async () => {
        await protectWith();
        await go(() => nav.real.router.push('/pair-device')); // what takes the screen, as the sign-in's own page does
        await back();
        expect(where()).toBe('Your way back in');
    });
    it('a sign-in sheet closed with nothing done, Back, Home, then the cog: the index', async () => {
        await protectWith();
        await click(host.querySelector('[data-testid="settings-back"]'), 'Back');
        expect(where()).toBe(HEADING.account);
        await go(() => nav.real.router.navigate('/(tabs)'));
        await cog();
        expect(where()).toBe('index');
    });

    const WAYS_IN: Array<[string, () => Promise<void>, string]> = [
        ['an alert\'s Review, or a tapped notice', () => go(() => openTab('/(tabs)/settings')), 'index'],
        ['a tapped notice\'s own way in', () => go(() => openPlace('/(tabs)/settings')), 'index'],
        ['a link to Settings (beanpool://settings)', async () => { expect(await redirectSystemPath({ path: 'beanpool://settings', initial: false })).toBeTruthy(); await go(() => nav.real.router.navigate('/(tabs)/settings')); }, 'index'],
        ['Home, then the cog', async () => { await home(); await cog(); }, 'index'],
        ['the Pulse, then the cog', async () => { await go(() => openTab('/pulse')); await cog(); }, 'index'],
        ['Home and back again by Android\'s Back', async () => { await home(); await back(); }, 'index'],
        ['Home\'s "Your way back in", and its Back', async () => { await home(); await go(() => nav.real.router.push({ pathname: '/(tabs)/settings', params: { section: 'protection' } })); expect(where()).toBe('Your way back in'); await click(host.querySelector('[data-testid="settings-back"]'), 'Back'); }, 'index'],
        ['Review of a sign-in, twice, and its Back', async () => { for (let i = 0; i < 2; i++) { await go(() => openTab({ pathname: '/(tabs)/settings', params: { section: 'protection' } })); expect(where()).toBe('Your way back in'); await click(host.querySelector('[data-testid="settings-back"]'), 'Back'); } }, 'index'],
    ];
    it.each(WAYS_IN.flatMap(([way, by, to]) => SETTINGS_SECTIONS.flatMap((section) => (OPENS[section] ? [false, true] : [false]).map((over) => [way, over ? `the screen ${section} opened` : section, by, to, section, over] as const))))(
        '%s, from %s', async (_way, _from, by, to, section, over) => {
            await intoSection(section);
            if (over) await pressRow(section);
            await by();
            expect(front()).toBe('(tabs)');
            expect(nav.real.tab().name).toBe('settings');
            expect(where()).toBe(to);
        });
});

describe('A value the phone did not read is never saved back (bug + UX sweep B1: S1, S2, S3 on the phone; core no-blind-save.ts)', () => {
    const openPreferences = async () => {
        await renderIn('en');
        await goTo('app'); await click(row('Notification Preferences', 'en'), 'Notification Preferences');
    };
    const chat = () => byLabel('Direct messages notifications') as HTMLElement | null;

    it('the read fails: "Couldn\'t load" with Try again, no switch or tick drawn, nothing saved; Try again reads them', async () => {
        const answered = globalThis.fetch;
        let fails = true;
        globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => (fails && String(url).includes('/api/members/preferences')
            ? new Response('', { status: 502 })
            : answered(url, init))) as typeof fetch;
        await openPreferences();
        expect(host.textContent).toContain(READ_FAILED_LINE);
        expect(chat()).toBeNull();
        expect(host.textContent).not.toContain('1 day before');
        fails = false;
        node.prefsServed = { notify_chat: 'false' };
        await click(row('Try again', 'en'), 'Try again');
        expect(host.textContent).not.toContain(READ_FAILED_LINE);
        expect(chat()?.getAttribute('aria-checked')).toBe('false');
        expect(node.prefsSaved).toEqual([]);
    });

    it('a switch whose save fails goes back, and says "Not saved" (S3)', async () => {
        await openPreferences();
        expect(chat()?.getAttribute('aria-checked')).toBe('true');
        node.prefsSaveFails = true;
        await click(chat(), 'Direct messages');
        expect(chat()?.getAttribute('aria-checked')).toBe('true');
        expect(alerts.said).toContain('Not saved');
    });

    it('a switch that saves sends its own key alone', async () => {
        await openPreferences();
        await click(chat(), 'Direct messages');
        expect(chat()?.getAttribute('aria-checked')).toBe('false');
        expect(node.prefsSaved).toEqual([{ notify_chat: false }]);
        expect(alerts.said).not.toContain('Not saved');
    });

    // Review of #3448: the privacy switch beside them saves through the same saver, and two taps whose saves both fail go
    // back to what the community holds, never to the first tap's unsaved value.
    const connection = () => byLabel('Show me as a connection in common') as HTMLElement | null;

    it('"Show me as a connection in common": a save that fails goes back, and says "Not saved"', async () => {
        await renderIn('en');
        await goTo('legal');
        expect(connection()?.getAttribute('aria-checked')).toBe('true');
        node.prefsSaveFails = true;
        await click(connection(), 'Show me as a connection in common');
        expect(connection()?.getAttribute('aria-checked')).toBe('true');
        expect(alerts.said).toContain('Not saved');
    });

    it('"Show me as a connection in common": two taps whose saves both fail end on, as the community holds', async () => {
        await renderIn('en');
        await goTo('legal');
        const held: Array<() => void> = [];
        node.prefsSaveHeld = held;
        await click(connection(), 'Show me as a connection in common');
        expect(connection()?.getAttribute('aria-checked')).toBe('false');
        await click(connection(), 'Show me as a connection in common');
        expect(connection()?.getAttribute('aria-checked')).toBe('true');
        expect(held).toHaveLength(2);
        await act(async () => { held[0](); });
        await settle(4);
        await act(async () => { held[1](); });
        await settle(4);
        expect(connection()?.getAttribute('aria-checked')).toBe('true');
        expect(alerts.said).toContain('Not saved');
    });

    it('a reminder tick whose save fails goes back, and says "Not saved"', async () => {
        await openPreferences();
        const tick = () => byLabel('2 hours before') as HTMLElement | null;
        expect(tick()?.getAttribute('aria-checked')).toBe('false');
        node.prefsSaveFails = true;
        await click(tick(), '2 hours before');
        expect(tick()?.getAttribute('aria-checked')).toBe('false');
        expect(alerts.said).toContain('Not saved');
    });

    it('Edit profile, only the name changed: the bio and contact are not sent (the phone\'s row may be missing or older)', async () => {
        const sentProfiles: Record<string, unknown>[] = [];
        const answered = globalThis.fetch;
        globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
            if (String(url).includes('/api/profile/update')) {
                sentProfiles.push(JSON.parse(String(init?.body ?? '{}')));
                return new Response(JSON.stringify({ success: true, profile: {} }), { status: 200 });
            }
            return answered(url, init);
        }) as typeof fetch;
        await renderIn('en');
        await click(byLabel('Edit profile'), 'Edit profile');
        await type(byLabel('Callsign'), 'Ana B');
        await click(byLabel('Save Profile'), 'Save Profile');
        expect(sentProfiles).toHaveLength(1);
        expect(sentProfiles[0]).not.toHaveProperty('bio');
        expect(sentProfiles[0]).not.toHaveProperty('contact');
        expect(sentProfiles[0]).not.toHaveProperty('avatar');
        expect(sentProfiles[0].callsign).toBe('Ana B');
    });
});

describe("Edit Profile's name: the node's length, and whether it is free as the member types (sweep B20, P28)", () => {
    const N25 = 'Alexandra Riverbank Smith';
    const N33 = 'Alexandra Riverbank-Smithson Leee';
    const FREE = '✓ Available on this community';
    const TAKEN = 'That name is already taken on this community. Try another.';
    const TOO_LONG = 'Please keep your name to 32 characters.';
    const line = () => host.querySelector('[data-testid="name-line"]')?.textContent ?? null;
    let sentProfiles: Record<string, unknown>[];
    beforeEach(() => {
        nameCheck.answer.mockReset().mockResolvedValue('available');
        sentProfiles = [];
        const answered = globalThis.fetch;
        globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
            if (String(url).includes('/api/profile/update')) {
                sentProfiles.push(JSON.parse(String(init?.body ?? '{}')));
                return new Response(JSON.stringify({ success: true, profile: {} }), { status: 200 });
            }
            return answered(url, init);
        }) as typeof fetch;
    });
    /** Edit Profile open, `name` typed, and the field left to rest until the community has answered. */
    async function typeName(name: string) {
        await renderIn('en');
        await click(byLabel('Edit profile'), 'Edit profile');
        await type(byLabel('Callsign'), name);
        await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
        await settle(4);
    }

    it('the name held, untouched: no line, and the community is not asked', async () => {
        await renderIn('en');
        await click(byLabel('Edit profile'), 'Edit profile');
        await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
        expect(line()).toBeNull();
        expect(nameCheck.answer).not.toHaveBeenCalled();
    });

    it('a 25-character name: the community, asked signed by the member, says it is free, and Save sends it whole', async () => {
        await typeName(N25);
        expect(line()).toBe(FREE);
        expect(nameCheck.answer).toHaveBeenCalledWith(N25, undefined, { signer: expect.objectContaining({ publicKey: KEY }) });
        await click(byLabel('Save Profile'), 'Save Profile');
        expect(sentProfiles.map((p) => p.callsign)).toEqual([N25]);
    });

    it('a name someone holds: said under the box, and Save says it and sends nothing', async () => {
        nameCheck.answer.mockResolvedValue('taken');
        await typeName('Sam');
        expect(line()).toBe(TAKEN);
        await click(byLabel('Save Profile'), 'Save Profile');
        expect(alerts.said).toContain(TAKEN);
        expect(sentProfiles).toEqual([]);
    });

    it('a name over the limit: refused in a plain line, the community is not asked, and Save sends nothing', async () => {
        await typeName(N33);
        expect(line()).toBe(TOO_LONG);
        expect(nameCheck.answer).not.toHaveBeenCalled();
        await click(byLabel('Save Profile'), 'Save Profile');
        expect(alerts.said).toContain(TOO_LONG);
        expect(sentProfiles).toEqual([]);
    });

    it('a check still out says so quietly and holds nothing back', async () => {
        nameCheck.answer.mockImplementation(() => new Promise(() => {}));
        await typeName('Sam');
        expect(line()).toBe('Checking availability…');
        await click(byLabel('Save Profile'), 'Save Profile');
        expect(sentProfiles.map((p) => p.callsign)).toEqual(['Sam']);
    });

    // Review of #3460, as the web's: the check said free, someone took the name before Save, and the node said 409. The
    // "✓ Available" said before stayed under the box and Save stayed ready.
    it.each([
        { again: 'taken', after: TAKEN, sends: false },
        { again: 'unknown', after: TAKEN, sends: false },
        { again: 'available', after: FREE, sends: true },
    ])('a name taken between the check and Save (409): taken under the box until a check asked since says otherwise ($again)', async ({ again, after, sends }) => {
        let answerAgain: (a: string) => void = () => {};
        nameCheck.answer.mockReset()
            .mockResolvedValueOnce('available')
            .mockImplementationOnce(() => new Promise((r) => { answerAgain = r; }));
        const answered = globalThis.fetch;
        let refusals = 1;
        globalThis.fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
            if (String(url).includes('/api/profile/update') && refusals > 0) {
                refusals -= 1;
                sentProfiles.push(JSON.parse(String(init?.body ?? '{}')));
                return new Response(JSON.stringify({ error: 'callsign_taken', message: TAKEN }), { status: 409 });
            }
            return answered(url, init);
        }) as typeof fetch;
        await typeName('Sam');
        expect(line()).toBe(FREE);
        await click(byLabel('Save Profile'), 'Save Profile');
        expect(sentProfiles.map((p) => p.callsign)).toEqual(['Sam']);
        expect(line(), 'not the answer from before the save').toBe(TAKEN);
        await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
        expect(nameCheck.answer, 'asked again after the refusal').toHaveBeenCalledTimes(2);
        await act(async () => { answerAgain(again); });
        await settle(4);
        expect(line()).toBe(after);
        alerts.said.length = 0;
        await click(byLabel('Save Profile'), 'Save Profile');
        if (sends) {
            expect(sentProfiles.map((p) => p.callsign)).toEqual(['Sam', 'Sam']);
        } else {
            expect(alerts.said).toContain(TAKEN);
            expect(sentProfiles.map((p) => p.callsign)).toEqual(['Sam']);
        }
    });
});

describe("the profile card's Edit button at 320 dp × 1.3 (walk of 1.4.11)", () => {
    // German "✏️ Bearbeiten" and Hindi "✏️ संपादित करें" are long: drawn absolutely in the card's corner it covered the avatar. In the
    // header row's own flow it takes its place after the picture and the name, and can't overlap them.
    it.each(['de', 'hi'] as const)('%s: takes its own place in the row, after the picture, never floating over it', async (lang) => {
        await renderIn(lang);
        const edit = Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('✏️'));
        expect(edit, 'the Edit button').toBeTruthy();
        expect(edit!.getAttribute('data-position')).toBeNull();
        const picture = byLabel(t('Edit profile'))!;
        expect(picture.compareDocumentPosition(edit!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
});
