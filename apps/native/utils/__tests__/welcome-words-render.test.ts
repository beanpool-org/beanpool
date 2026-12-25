// @vitest-environment jsdom
/**
 * The welcome screen and onboarding in the member's language (words slice S3, sweep B9): app/welcome.tsx rendered for
 * real inside the real LanguageProvider, step by step, with the components welcome draws that this sweep took drawn for
 * real too (KeeperProtectionPanel, SsoEnrolSheet, RecoveryKitButtons, WordsOnScreen's notes, and the ones S1 and P4 took:
 * WelcomeDoors, LanguageSwitch, RestoreCommunityChips). React Native's host components are plain tags
 * carrying their accessibility props and placeholders; the node, the key vault, the sign-ins and the phone's key store
 * are stubbed: nothing here is contacted.
 *
 * In the pseudo-locale (`xx`: every sentence accented, padded ~35 % and bracketed) any text, screen-reader label, hint,
 * placeholder, alert or lock prompt with letters outside a bracket bypassed t(). What members and communities wrote is
 * shown as written (names, addresses), and so are the 12 words, the word a member types to confirm (WIPE: the code
 * compares it) and the sign-ins' brand names.
 *
 * Components welcome shares with screens not yet swept are stand-ins here (their sweeps are the screens they share):
 * WordsDoor's progress and Safety Backup note, LinkSignInSheet, AvatarPickerSheet, RecoveryWordsEntry, SavedNodePicker
 * (its stand-in draws the label, action and hint welcome hands it, so those are checked), MemberAvatar and the sign-in
 * buttons' logos (the buttons draw the title welcome hands them). The door's two ways in (WordsDoor's DoorChoices, swept
 * with the key components) are drawn for real, so what they say by the door's rule is read as the member reads it.
 *
 * Then 320 dp at 1.3×: on every step, no word of a button's words is wider than the card's line, in the pseudo-locale's
 * longer words. And a language picked while Safety Backup is open redraws it from the real French catalog.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { act, createElement } from 'react';
import * as ReactAll from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
// Some components don't import React (Metro's automatic JSX runtime); this runner compiles JSX the classic way.
(globalThis as any).React = ReactAll;

const alerts = vi.hoisted(() => ({ said: [] as string[], buttons: [] as Array<{ text?: string; onPress?: () => unknown }> }));
const prompts = vi.hoisted(() => ({ asked: [] as string[] }));

vi.mock('react-native', () => {
    const roles: Record<string, string> = { header: 'heading', button: 'button', link: 'link', radio: 'radio', alert: 'alert', checkbox: 'checkbox' };
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(4).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, accessibilityLabel, accessibilityHint, accessibilityRole, testID, placeholder, numberOfLines, value, onChangeText, disabled } = props;
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress && !disabled) attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {}, nativeEvent: {} }); };
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityHint) attrs['data-hint'] = accessibilityHint;
        if (accessibilityRole && roles[accessibilityRole]) attrs.role = roles[accessibilityRole];
        if (placeholder) attrs.placeholder = placeholder;
        if (numberOfLines) attrs['data-lines'] = String(numberOfLines);
        const s = flat(props.style);
        if (typeof s.fontSize === 'number') attrs['data-font'] = String(s.fontSize);
        if (s.textTransform) attrs['data-transform'] = s.textTransform;
        if (s.flexDirection === 'row') attrs['data-row'] = 'true';
        if (s.flexWrap === 'wrap') attrs['data-wrap'] = 'true';
        if ((typeof s.flexShrink === 'number' && s.flexShrink > 0) || (typeof s.flex === 'number' && s.flex > 0)) attrs['data-shrink'] = 'true';
        return createElement(tag, attrs, children);
    };
    const listener = () => ({ remove() {} });
    return {
        Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
        Image: el('img'),
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), TextInput: el('input'), FlatList: el('div'),
        TouchableOpacity: el('button'), SafeAreaView: el('div'), ActivityIndicator: () => createElement('span', { 'data-spinner': 'true' }),
        Modal: ({ visible, children }: { visible: boolean; children?: unknown }) => (visible ? createElement('div', { 'data-modal': 'true' }, children as any) : null),
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {}, absoluteFillObject: {}, flatten: (s: unknown) => flat(s) },
        Alert: {
            alert: (title: string, body?: string, buttons?: Array<{ text?: string; onPress?: () => unknown }>) => {
                alerts.said.push(title);
                if (body) alerts.said.push(body);
                for (const b of buttons ?? []) { if (b.text) alerts.said.push(b.text); alerts.buttons.push(b); }
            },
        },
        AppState: { currentState: 'active', addEventListener: listener },
        BackHandler: { addEventListener: listener },
        DeviceEventEmitter: { addListener: listener, emit() {} },
        Keyboard: { addListener: listener, dismiss() {} },
        AccessibilityInfo: { announceForAccessibility: () => {}, isScreenReaderEnabled: async () => false, addEventListener: listener },
        I18nManager: { getConstants: () => ({ localeIdentifier: 'en_US' }), allowRTL: () => {}, forceRTL: () => {} },
        NativeModules: {},
        Dimensions: { get: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }) },
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
const params = vi.hoisted(() => ({ now: {} as Record<string, string> }));
// Whether the screen is the one in view: every case's single welcome is; a case with two in the stack provides it.
const focus = vi.hoisted(() => ({ ctx: null as unknown as ReactAll.Context<boolean> }));
/** Where the screen sent the member with router.push, in order. */
const nav = vi.hoisted(() => ({ pushed: [] as unknown[] }));
vi.mock('expo-router', async () => {
    const { useEffect: effect, createContext, useContext } = await import('react');
    focus.ctx = createContext(true);
    return {
        router: { push(to: unknown) { nav.pushed.push(to); }, navigate() {}, replace() {}, back() {}, setParams() {}, canGoBack: () => true },
        useGlobalSearchParams: () => params.now,
        useLocalSearchParams: () => params.now,
        useFocusEffect: (cb: () => void | (() => void)) => {
            const focused = useContext(focus.ctx);
            effect(() => (focused ? cb() : undefined), [cb, focused]);
        },
        useIsFocused: () => useContext(focus.ctx),
        ErrorBoundary: () => null,
    };
});
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('expo-linking', () => ({ useURL: () => null, parse: () => ({ queryParams: {} }), openURL: async () => {}, addEventListener: () => ({ remove() {} }), createURL: (p: string) => `beanpool://${p}` }));
const clip = vi.hoisted(() => ({ has: false, text: '' }));
vi.mock('expo-clipboard', () => ({
    hasStringAsync: async () => clip.has, getStringAsync: async () => clip.text, setStringAsync: async () => true,
    isPasteButtonAvailable: false, ClipboardPasteButton: () => null,
}));
vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-application', () => ({ getInstallReferrerAsync: async () => null }));
vi.mock('expo-haptics', () => ({ impactAsync: async () => {}, notificationAsync: async () => {}, selectionAsync: async () => {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
vi.mock('expo-secure-store', () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6, getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} }));
vi.mock('expo-crypto', async () => {
    const { randomBytes } = await import('node:crypto');
    return { getRandomBytes: (len: number) => new Uint8Array(randomBytes(len)), randomUUID: () => 'a-uuid', digest: async () => new ArrayBuffer(32) };
});
vi.mock('expo-local-authentication', () => ({
    SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
    hasHardwareAsync: async () => false, isEnrolledAsync: async () => false, getEnrolledLevelAsync: async () => 0, authenticateAsync: async () => ({ success: true }),
}));
vi.mock('expo-web-browser', () => ({ openAuthSessionAsync: async () => ({ type: 'cancel' }), openBrowserAsync: async () => ({}), dismissAuthSession() {}, dismissBrowser: async () => undefined, maybeCompleteAuthSession: () => ({}) }));
vi.mock('expo-apple-authentication', () => ({ isAvailableAsync: async () => false, signInAsync: async () => ({}), AppleAuthenticationScope: { EMAIL: 0, FULL_NAME: 1 } }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: ({ name }: { name: string }) => createElement('i', { 'data-icon': name }) }));
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children?: unknown }) => createElement('div', null, children as any),
}));
vi.mock('react-native-keyboard-controller', () => {
    const pass = ({ children }: { children?: unknown }) => createElement('div', null, children as any);
    return { KeyboardAvoidingView: pass, KeyboardAwareScrollView: pass, KeyboardStickyView: pass, KeyboardController: { dismiss: async () => {} }, useKeyboardState: () => false };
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
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    const { onboardingColors } = await import('../onboarding-colors');
    const ctx = { theme: 'light', colors: lightColors, themePreference: 'light', setThemePreference() {}, patternEnabled: false, setPatternEnabled() {} };
    return { useTheme: () => ctx, useStyles: (make: (t: unknown) => unknown) => make(ctx), useOnboardingColors: () => onboardingColors('light') };
});
// The join's end (handleConfirmSeed): the account the app is handed, and which way Home's "Your way back in" card starts
// (slice S4: put away only when a way back is kept). `keptBefore`: what the phone already knew (utils/way-back-kept.ts).
const landing = vi.hoisted(() => ({ identity: null as unknown, reminder: null as null | 'putAway' | 'shown', keptBefore: false }));
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: null, setIdentity(i: unknown) { landing.identity = i; } }) }));
vi.mock('../../app/NodeStatusContext', () => ({ useNodeStatus: () => ({ recheck: async () => {} }) }));

// ── The phone's key store, the node, the key vault and the door, as each case sets them ─────────────────────────────
const ids = vi.hoisted(() => {
    const WORDS = 'apple banana cherry delta eagle fabric garden hollow island jungle kettle lemon'.split(' ');
    const OUT_WORDS = 'oven pepper quarter rabbit salad table umbrella valley window yellow zebra anchor'.split(' ');
    return {
        WORDS, OUT_WORDS,
        SALLY: { publicKey: 'a1'.repeat(32), privateKey: 'b2'.repeat(32), callsign: 'Sally', createdAt: '2026-01-01', mnemonic: WORDS },
        KIM: { publicKey: 'c3'.repeat(32), privateKey: 'd4'.repeat(32), callsign: 'Kim', createdAt: '2026-01-01', mnemonic: OUT_WORDS },
    };
});
const { WORDS, OUT_WORDS, SALLY, KIM } = ids;
const phone = vi.hoisted(() => ({
    stored: null as any,
    pending: null as any,
    enrolment: null as any,
    invite: { valid: true, inviterCallsign: 'Ana', communityName: 'Mullum' } as Record<string, unknown>,
    outgoing: null as any,
    redeemFails: null as string | null,
}));
const door = vi.hoisted(() => ({
    check: { ok: true, profile: { features: {} } } as any,
    answer: null as any,
    signIn: null as any,
    cachedFeatures: null as any,
    /** The community's rule for copies as this phone kept it just now (fresh), or null when it never heard one. */
    cachedRule: null as null | string,
    /** Where a case gives each community its own rule: by the address asked, over `cachedRule`. */
    rulesAt: {} as Record<string, string>,
    /** Each address whose kept answer was read, in order. */
    profilesAsked: [] as string[],
}));
/** The add-a-sign-in sheet as welcome last drew it (a stand-in: components/LinkSignInSheet is swept with the key components). */
const linkSheet = vi.hoisted(() => ({ props: null as null | Record<string, any> }));
/** The sign-in sheet's connect, when a case answers it (utils/sso-sheet-connect.ts); otherwise the real one. */
const sheetConnect = vi.hoisted(() => ({ answer: null as null | ((options: Record<string, unknown>) => Promise<unknown>) }));
const vaultState = vi.hoisted(() => ({ waiting: null as any, check: null as any, candidates: [] as any[] }));

vi.mock('../identity', async (importOriginal) => {
    const real = await importOriginal<typeof import('../identity')>();
    return {
        ...real,
        loadIdentity: async () => phone.stored,
        createIdentity: async (callsign: string) => ({ ...ids.SALLY, callsign }),
    };
});
vi.mock('../onboarding-state', async (importOriginal) => {
    const real = await importOriginal<typeof import('../onboarding-state')>();
    return {
        ...real,
        getPendingOnboarding: async () => phone.pending,
        setPendingOnboarding: async () => {}, updatePendingOnboarding: async () => {}, clearPendingOnboarding: async () => {},
        recordJoinKeyMade: async () => {},
    };
});
vi.mock('../db', () => ({
    checkInvite: async () => phone.invite,
    redeemInvite: async () => { if (phone.redeemFails) throw new Error(phone.redeemFails); return {}; },
    updateMemberProfile: async () => {},
    fetchNodeCallsign: async () => 'Sally',
    recordOnboardingEvent: async () => {},
    signedRequestWithMethod: async () => ({}),
    signedRequest: async () => ({}),
}));
vi.mock('../invite-next', async (importOriginal) => {
    const real = await importOriginal<typeof import('../invite-next')>();
    return { ...real, afterSpentInvite: async () => 'spent', redeemRefusalMeansIn: async () => false };
});
vi.mock('../callsign-suggest', () => ({ checkCallsignAvailable: async () => 'free', suggestCallsigns: async () => [] }));
vi.mock('../community-switch', () => ({ communitySwitched: () => {} }));
vi.mock('../rekey-slot-store', () => ({ rekeySlotStore: { get: async () => null, set: async () => {}, clear: async () => {} } }));
vi.mock('../install-referrer', () => ({ takeInstallReferrer: async () => null }));
vi.mock('../one-way-back', () => ({
    startOneWayBack: async () => {},
    startOneWayBackPutAway: async () => { landing.reminder = 'putAway'; },
    startOneWayBackShown: async () => { landing.reminder = 'shown'; },
}));
vi.mock('../way-back-kept', () => ({ wayBackKeptBefore: async () => landing.keptBefore }));
vi.mock('../nodes', async (importOriginal) => {
    const real = await importOriginal<typeof import('../nodes')>();
    return { ...real, getSavedNodes: async () => [], addSavedNode: async () => {}, clearGuestNode: async () => {} };
});
vi.mock('../crypto', async (importOriginal) => {
    const real = await importOriginal<typeof import('../crypto')>();
    return { ...real, validateMnemonic: () => true, buildSignedHeaders: async () => ({}) };
});
vi.mock('../LocalAuth', async (importOriginal) => {
    const real = await importOriginal<typeof import('../LocalAuth')>();
    return { ...real, authenticateUser: async (prompt: string) => { prompts.asked.push(prompt); return true; } };
});
vi.mock('../words-behind-lock', () => ({
    readWordsBehindLock: async (account: { mnemonic?: string[] } | null, prompt: string) => { prompts.asked.push(prompt); return account?.mnemonic ?? null; },
}));
vi.mock('../words-put-away', () => ({ usePutAwayAfterLeave: () => {} }));
const lock = vi.hoisted(() => ({ none: true }));
vi.mock('../words-on-screen', async (importOriginal) => {
    const real = await importOriginal<typeof import('../words-on-screen')>();
    return { ...real, holdNoScreenCapture: () => ({ answered: Promise.resolve(), release() {} }), useNoScreenLock: () => lock.none };
});
vi.mock('../words-clipboard', async (importOriginal) => {
    const real = await importOriginal<typeof import('../words-clipboard')>();
    return { ...real, copyWordsForAMinute: async () => {} };
});
vi.mock('../keeper-enrolment', async (importOriginal) => {
    const real = await importOriginal<typeof import('../keeper-enrolment')>();
    return { ...real, enrolKeepers: async () => phone.enrolment ?? { enrolled: [], generation: null, skipped: [], available: 0 } };
});
vi.mock('../restore-account', async (importOriginal) => {
    const real = await importOriginal<typeof import('../restore-account')>();
    return {
        ...real,
        // A different account on this phone: "Replace this phone's account?" is asked, and stays asked.
        restoreFromWords: async (_words: string[], _url: string, opts: { confirmReplace: (outgoing: unknown) => Promise<boolean> }) => {
            await opts.confirmReplace(phone.outgoing);
            return new Promise(() => {});
        },
    };
});
vi.mock('../node-profile', async (importOriginal) => {
    const real = await importOriginal<typeof import('../node-profile')>();
    return {
        ...real,
        checkGlobalDoor: async () => door.check,
        getCachedNodeProfile: async (url?: string | null) => {
            if (url) door.profilesAsked.push(url);
            const rule = (url ? door.rulesAt[url] : undefined) ?? door.cachedRule;
            return rule
                ? { features: door.cachedFeatures ?? {}, recoveryCopies: rule, checkedAt: new Date().toISOString() }
                : door.cachedFeatures ? { features: door.cachedFeatures } : null;
        },
    };
});
vi.mock('../sso-sheet-connect', async (importOriginal) => {
    const real = await importOriginal<typeof import('../sso-sheet-connect')>();
    return { ...real, connectAndDeposit: (options: any) => (sheetConnect.answer ? sheetConnect.answer(options) : real.connectAndDeposit(options)) };
});
vi.mock('../global-door-offer', async (importOriginal) => {
    const real = await importOriginal<typeof import('../global-door-offer')>();
    return { ...real, askGlobalDoorOffer: async () => real.globalDoorOffer(), rememberGlobalDoor: () => {} };
});
vi.mock('../global-join', async (importOriginal) => {
    const real = await importOriginal<typeof import('../global-join')>();
    const key = { identity: { ...ids.SALLY }, createdHere: true };
    return {
        ...real,
        joinKeyForThisPhone: async () => key,
        signInAtDoor: async () => door.signIn ?? { kind: 'signed_in', signin: { provider: 'google', idToken: 'x', nonce: 'n' } },
        checkNameAtDoor: async () => ({ kind: 'free' }),
        commitJoinKey: async (k: { identity: unknown }, name: string) => ({ ...(k.identity as object), callsign: name }),
        submitJoin: async () => door.answer,
        submitWordsJoin: async () => door.answer,
        adoptJoinKey: async () => {}, releaseJoinKey: async () => false, keepJoinedIdentity: async (i: unknown) => i,
        joinedUnderNodeName: async (_u: string, _a: unknown, i: unknown) => i,
    };
});
vi.mock('../use-door-work', () => ({
    useDoorWork: () => ({ start: () => ({ state: () => ({ phase: 'ready' }) }), stop() {}, state: () => null, busy: null, runFor: () => null }),
}));
vi.mock('../sso-signin', async (importOriginal) => {
    const real = await importOriginal<typeof import('../sso-signin')>();
    return { ...real, returnToApp: async () => {} };
});
vi.mock('../sso-recovery', async (importOriginal) => {
    const real = await importOriginal<typeof import('../sso-recovery')>();
    return {
        ...real,
        // The community's find (recovery S2): it names `candidates` for the sign-in, and with several the screen asks which.
        // Nothing is restored here: the test reads the screens up to the pick.
        recoverAccountWithSso: async (o: { pickAccount?: (accounts: unknown[]) => Promise<unknown> }) => {
            if (vaultState.candidates.length > 1) await o.pickAccount?.(vaultState.candidates);
            throw Object.assign(new Error('Sign-in was cancelled.'), { reason: 'cancelled' });
        },
        waitingSsoRestore: async () => vaultState.waiting,
        checkSsoRestore: async () => vaultState.check,
        startSsoRestore: async () => vaultState.waiting,
        stopSsoRestoreAfterWords: async () => {},
        vaultKeepsNoCopyFor: () => false,
    };
});
vi.mock('../bundled-avatars', () => ({ BUNDLED_AVATARS: [], resolveBundledAvatar: () => 1 }));

// Shared with screens not swept yet: stand-ins (see the note above). The two ways in (DoorChoices) are the real ones.
vi.mock('../../components/WordsDoor', async (importOriginal) => {
    const real = await importOriginal<typeof import('../../components/WordsDoor')>();
    return {
        ...real,
        DoorWorkProgress: () => null,
        WordsBackupNote: () => createElement('span', { 'data-later-sweep': 'WordsBackupNote' }),
    };
});
vi.mock('../../components/LinkSignInSheet', () => ({ LinkSignInSheet: (props: Record<string, any>) => { linkSheet.props = props; return null; } }));
vi.mock('../../components/AvatarPickerSheet', () => ({ AvatarPickerSheet: () => null }));
vi.mock('../../components/RecoveryWordsEntry', async () => {
    const { useEffect: effect } = await import('react');
    return {
        // Types the 12 words, as a member would.
        RecoveryWordsEntry: ({ onChange }: { onChange: (w: string[]) => void }) => {
            effect(() => { onChange('apple banana cherry delta eagle fabric garden hollow island jungle kettle lemon'.split(' ')); }, []);
            return createElement('span', { 'data-later-sweep': 'RecoveryWordsEntry' });
        },
    };
});
vi.mock('../../components/SavedNodePicker', () => ({
    SavedNodePicker: ({ label, actionLabel, hint }: { label: string; actionLabel: string; hint?: string }) => createElement('div', { 'data-later-sweep': 'SavedNodePicker' },
        createElement('span', null, label), createElement('span', null, actionLabel), hint ? createElement('span', null, hint) : null),
}));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => createElement('span', { 'data-avatar': 'true' }) }));
vi.mock('../../components/SsoButton', () => {
    const button = (name: string) => ({ title, onPress }: { title?: string; onPress: () => void }) => createElement('button', { role: 'button', 'aria-label': title, 'data-sso': name, onClick: onPress }, title);
    return { GoogleButton: button('google'), AppleButton: button('apple'), FacebookButton: button('facebook'), GoogleLogo: () => null, AppleLogo: () => null, FacebookLogo: () => null };
});

import { pseudoLocalise, setLanguage, type UiLang } from '@beanpool/core';
import { LanguageProvider } from '../../components/LanguageProvider';
import { LanguageSwitch } from '../../components/LanguagePicker';
import WelcomeScreen from '../../app/welcome';
import { noVault, useVault } from './fake-vault';
import { DOOR_MESSAGES } from '../global-join';
import { DOOR_CHOICE_TEXT, WORDS_BACKUP_TEXT } from '../../components/WordsDoor';
import { CONNECT_RULE_MESSAGES } from '../sso-sheet-connect';
import { restoreAtDoorHref } from '../open-door';

const NATIVE_WORDS = path.resolve(__dirname, '../../words');
const catalog = (lang: string): Record<string, unknown> => JSON.parse(fs.readFileSync(path.join(NATIVE_WORDS, `${lang}.json`), 'utf8'));

/** Written by members or communities, or never translated: shown as written in every language. */
const AS_WRITTEN = ['BeanPool', 'Riverside Commons', 'Sally', 'Kim', 'Ana', 'Mullum', 'mullum.beanpool.org', 'global.beanpool.org', 'Riverbend Open', 'open.riverbend.example', 'WIPE', 'Google', 'Apple', 'Facebook', ...WORDS, ...OUT_WORDS];

let root: Root | null = null;
let host: HTMLElement | null = null;
beforeEach(() => {
    store.map.clear();
    alerts.said.length = 0; alerts.buttons.length = 0; prompts.asked.length = 0;
    params.now = {};
    nav.pushed.length = 0;
    clip.has = false; clip.text = '';
    lock.none = true;
    phone.stored = null; phone.pending = null; phone.enrolment = null; phone.outgoing = null; phone.redeemFails = null;
    phone.invite = { valid: true, inviterCallsign: 'Ana', communityName: 'Mullum' };
    landing.identity = null; landing.reminder = null; landing.keptBefore = false;
    door.check = { ok: true, profile: { features: {} } }; door.answer = null; door.signIn = null; door.cachedFeatures = null; door.cachedRule = null;
    door.rulesAt = {}; door.profilesAsked.length = 0;
    linkSheet.props = null;
    sheetConnect.answer = null;
    vaultState.waiting = null; vaultState.check = null; vaultState.candidates = [];
    noVault();
    setLanguage('en');
});
afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    root = null; host = null;
    noVault();
    setLanguage('en');
});

const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function mount(lang: UiLang, extra: unknown[] = []): Promise<HTMLElement> {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
        root!.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: lang }, ...(extra as any[]), createElement(WelcomeScreen, { key: 'welcome' })) as any);
    });
    await settle();
    return host;
}

const all = (sel: string) => Array.from(host!.querySelectorAll(sel)) as HTMLElement[];
/** A button by its words (or spoken name), in the pseudo-locale or not. */
function button(words: string, lang: UiLang): HTMLElement {
    const want = lang === 'xx' ? pseudoLocalise(words) : words;
    const found = all('button, [role="button"]').find((b) => b.textContent === want || b.getAttribute('aria-label') === want || (b.textContent ?? '').includes(want));
    expect(found, `a button "${words}"`).toBeTruthy();
    return found!;
}
async function press(words: string, lang: UiLang) {
    const b = button(words, lang);
    await act(async () => { b.click(); });
    await settle();
}
/**
 * The first screen's Explore BeanPool worldwide, and the screen it opens. Before any door, it asks whether a phone with no
 * account may look around first (slice S12, welcome.tsx exploreWorldwide): the phone's key store, the wizard's record and the
 * door, through global-guest-visit.ts's own loads, which can outlast a settle on a busy machine (it did on main's tree under
 * load, 8 runs in 12). So until the screen stops saying "Connecting to the global community…", the home's line while it
 * asks and the door's own while it checks, never a fixed number of ticks.
 */
async function explore(lang: UiLang) {
    await press('No invite? Look around', lang);
    const connecting = lang === 'xx' ? pseudoLocalise('Connecting to the global community…') : 'Connecting to the global community…';
    for (const until = Date.now() + 5000; (host!.textContent ?? '').includes(connecting) && Date.now() < until;) {
        await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
    }
    expect(host!.textContent, 'the look-first ask and the door\'s check answered').not.toContain(connecting);
    await settle();
}
/** A button whose words are exactly these (a sentence with a name in it, as drawn). */
/** I have an invite (nothing copied: Your invite opens), the code in Your invite's box, and its Next: the name screen. */
async function enterInvite(code: string, lang: UiLang) {
    await press('I have an invite', lang);
    await type('Invite link or code', code, lang);
    await press('Next →', lang);
}
async function pressExactly(words: string) {
    const b = all('button, [role="button"]').find((x) => x.textContent === words);
    expect(b, `a button "${words}"`).toBeTruthy();
    await act(async () => { b!.click(); });
    await settle();
}
async function type(placeholder: string, text: string, lang: UiLang) {
    const want = lang === 'xx' ? pseudoLocalise(placeholder) : placeholder;
    const input = all('input').find((i) => i.getAttribute('placeholder') === want) as HTMLInputElement | undefined;
    expect(input, `a field "${placeholder}"`).toBeTruthy();
    await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(input, text);
        input!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle();
}

/** Letters left once every bracket, and what is shown as written, are taken out. */
function outsideBrackets(text: string): string {
    let rest = text;
    for (let was = ''; was !== rest;) { was = rest; rest = rest.replace(/\[[^[\]]*\]/g, ''); }
    for (const n of [...AS_WRITTEN].sort((a, b) => b.length - a.length)) rest = rest.split(n).join('');
    return rest.replace(/[^\p{L}]+/gu, ' ').trim();
}
/** Everything a member reads or hears on screen now, and every alert and lock prompt so far. */
function everything(): Array<[where: string, text: string]> {
    const out: Array<[string, string]> = [];
    for (const n of all('span, button, div, input, img, i')) {
        if (n.closest('[data-later-sweep]')?.getAttribute('data-later-sweep') !== 'SavedNodePicker' && n.closest('[data-later-sweep]')) continue;
        const own = Array.from(n.childNodes).filter((c) => c.nodeType === 3).map((c) => c.textContent).join('');
        // A name's first letter, in the avatar's place before a photo is picked: the name as written.
        const initial = /^\p{Lu}$/u.test(own.trim()) && AS_WRITTEN.some((name) => name.startsWith(own.trim()));
        if (own.trim() && !initial) out.push(['text', own]);
        for (const attr of ['aria-label', 'data-hint', 'placeholder']) {
            const v = n.getAttribute(attr);
            if (v) out.push([attr, v]);
        }
    }
    for (const said of alerts.said) out.push(['alert', said]);
    for (const asked of prompts.asked) out.push(['lock prompt', asked]);
    return out;
}
/** In the pseudo-locale: nothing on screen bypassed t(). Text is joined per element, so a sentence split into pieces still reads as one. */
function wholly(step: string) {
    const seen = everything();
    expect(seen.length, `${step}: something is on screen`).toBeGreaterThan(3);
    const leaks = seen.filter(([, text]) => outsideBrackets(text) !== '').map(([where, text]) => `${where}: ${text}`);
    expect(leaks, `${step}: English outside t()`).toEqual([]);
}

// ── 320 dp at 1.3× ────────────────────────────────────────────────────────────────────────────────────────────────
const FLOOR = 320;
const FONT_SCALE = 1.3;
/** As language-switch-render.test.ts: 0.62 em a letter, 1.25 an emoji, nothing for joiners and marks. */
const glyphEm = (c: string) => (/\p{M}/u.test(c) ? 0 : '\uFE0F\u200C\u200D\u200B'.includes(c) ? 0 : /\p{Extended_Pictographic}/u.test(c) ? 1.25 : 0.62);
const widthOf = (text: string, fontSize: number) => Array.from(text).reduce((w, c) => w + glyphEm(c) * fontSize * FONT_SCALE, 0);
/** The widest piece a line can't break inside: a word (the pseudo-locale's ~ padding breaks every five, so it is no word). */
const widestPiece = (text: string) => text.split(/[\s~[\]\u200B]+/).reduce((a, w) => (widthOf(w, 1) > widthOf(a, 1) ? w : a), '');
const fontOf = (el: Element | null): number => { for (let e = el; e; e = e.parentElement) { const f = e.getAttribute('data-font'); if (f) return Number(f); } return 16; };
/** The card's line: the scroll's 24 dp and the card's 24 dp a side. */
const CARD_LINE = FLOOR - 2 * 24 - 2 * 24;
function buttonsFit(step: string) {
    for (const b of all('button')) {
        for (const leaf of [b, ...Array.from(b.querySelectorAll('span'))].filter((e) => Array.from(e.childNodes).some((c) => c.nodeType === 3 && c.textContent!.trim()))) {
            const own = Array.from(leaf.childNodes).filter((c) => c.nodeType === 3).map((c) => c.textContent).join('');
            const piece = widestPiece(own);
            expect(widthOf(piece, fontOf(leaf)), `${step}: "${piece}" at ${fontOf(leaf)} on a 320 dp card`).toBeLessThanOrEqual(CARD_LINE);
        }
    }
}
/**
 * A row that doesn't wrap lays its children side by side at their own width: a Text in it longer than the line runs past
 * the edge unless it may shrink (React Native's flexShrink is 0 by default), and then it wraps.
 */
function rowsWrap(step: string) {
    for (const row of all('[data-row]:not([data-wrap])')) {
        for (const child of Array.from(row.children) as HTMLElement[]) {
            if (child.tagName !== 'SPAN' || !/\p{L}/u.test(child.textContent ?? '')) continue;
            if (widthOf(child.textContent!, fontOf(child)) <= CARD_LINE) continue;
            expect(child.getAttribute('data-shrink'), `${step}: "${child.textContent}" runs past its row`).toBe('true');
        }
    }
}
const check = (step: string) => { wholly(step); buttonsFit(step); rowsWrap(step); };

describe('the join wizard in the pseudo-locale: every sentence through t(), at 320 dp with 1.3× text', () => {
    it('the front door, Your invite (something else copied, then nothing typed), and a spent invite with its way to Recover', async () => {
        clip.has = true; clip.text = 'hello';
        await mount('xx');
        check('the front door');
        // Android: the tap reads what was copied; it isn't an invite, so it is dropped: Your invite, the text nowhere.
        await press('I have an invite', 'xx');
        expect(host!.textContent).not.toContain('hello');
        expect(all('input').some((i) => (i as HTMLInputElement).value === 'hello')).toBe(false);
        expect(alerts.said).toEqual([]);
        check('Your invite');
        await press('Next →', 'xx');
        expect(host!.textContent).toContain(pseudoLocalise("That isn't an invite. Type or scan it."));
        check('Your invite, not an invite');
        await type('Invite link or code', 'BP-ABCD-1234', 'xx');
        await press('Next →', 'xx');
        check('Your name, no answer from the check yet');
        await type('Community name or address (e.g. riverside)', 'mullum', 'xx');
        await type('Your name or nickname', 'Sally', 'xx');
        phone.invite = { valid: false, reason: 'used' };
        await press('Join', 'xx');
        expect(host!.textContent).toContain(pseudoLocalise('This invite has already been used — each one works exactly once. Ask whoever invited you to send a fresh one (it only takes them a minute).'));
        // The way to Recover still shows under the screen's own sentence, in any language (it read the English before).
        button('🔑 Recover an existing account with seed phrase →', 'xx');
        check('Join BeanPool, a spent invite');
    });

    it("Join BeanPool: the redeem's answer was lost, said alone (they may have joined, never \"Failed to\") in the member's language", async () => {
        // utils/db.ts REDEEM_NO_ANSWER, the failure a member on a slow link gets (PR #2206 review; welcome-lines.test.ts holds it to db.ts).
        const noAnswer = 'Your community’s server didn’t answer, so you may have joined already. Try again to find out: you are never joined twice.';
        phone.redeemFails = noAnswer;
        await mount('xx');
        await enterInvite('BP-ABCD-1234', 'xx');
        await type('Community name or address (e.g. riverside)', 'mullum', 'xx');
        await type('Your name or nickname', 'Sally', 'xx');
        await press('Join', 'xx');
        expect(host!.textContent).toContain(pseudoLocalise(noAnswer));
        expect(host!.textContent).not.toContain(pseudoLocalise('Failed to register identity: {reason}').replace('{reason}', ''));
        check('Join BeanPool, the redeem with no answer');
    });

    // How it Works left the path (slice S5, DESIGN-onboarding-home-landing-fable.md §3.1): the way back is the last step, its
    // main button into Home, where the WELCOME TO BEANPOOL! tile says what How it Works said. The way back (slice S4, §3.1 E):
    // one sentence and two tiles; the 12 words open at their tile; "Later" until one is kept, then "Let's go".
    it('Your photo, then the way back (two tiles, the words at their tile, and the Go back? alert from ‹) as the last step', async () => {
        await mount('xx');
        await enterInvite('BP-ABCD-1234', 'xx');
        await type('Community name or address (e.g. riverside)', 'mullum', 'xx');
        await type('Your name or nickname', 'Sally', 'xx');
        await press('Join', 'xx');
        // Your photo (slice S3): its title, the step bar's second dot, and no second greeting (the name screen's band said it).
        expect(host!.textContent).toContain(pseudoLocalise('Choose your look'));
        expect(all('[aria-label]').map((e) => e.getAttribute('aria-label'))).toContain(pseudoLocalise('Step {n} of {total}').replace('{n}', '2').replace('{total}', '3'));
        expect(host!.textContent).not.toContain('Ana');
        check('Your Photo');

        await press('Skip for now', 'xx');
        // The way back: its title, its one sentence, the third of three dots, two tiles, and no word of the 12 until asked.
        expect(host!.textContent).toContain(pseudoLocalise('Keep a way back in'));
        expect(host!.textContent).toContain(pseudoLocalise('If this phone is lost, this is how you get back in.'));
        expect(all('[aria-label]').map((e) => e.getAttribute('aria-label'))).toContain(pseudoLocalise('Step {n} of {total}').replace('{n}', '3').replace('{total}', '3'));
        expect(button('Link a sign-in', 'xx').textContent).toContain(pseudoLocalise('Google or Facebook'));
        expect(button('Write down 12 words', 'xx').textContent).toContain(pseudoLocalise('On paper, kept safe'));
        for (const w of WORDS) expect(host!.textContent).not.toContain(w);
        expect(button('Later', 'xx')).toBeTruthy();
        check('A way back, two tiles');

        await press('Write down 12 words', 'xx');
        expect(host!.textContent).toContain(pseudoLocalise('No pen handy? Carry on — you can come back to these any time under Settings → Recovery Phrase.'));
        // The 12 words as written: never looked up. Each cell's spoken name places the word in the sentence.
        for (const [i, w] of WORDS.entries()) expect(all('[aria-label]').map((e) => e.getAttribute('aria-label'))).toContain(pseudoLocalise('Word {n}: {word}').replace('{n}', String(i + 1)).replace('{word}', w));
        for (const w of WORDS) expect(host!.textContent).toContain(w);
        // Paper only (Marty's walk, 21 Nov): no Copy on the join's words.
        expect(all('button, [role="button"]').some((b) => (b.textContent ?? '').includes(pseudoLocalise('📋 Copy All Words')))).toBe(false);
        check('A way back, words shown');
        await press('Back', 'xx');
        expect(alerts.said).toEqual(expect.arrayContaining([pseudoLocalise('Have you saved your words?'), pseudoLocalise("If you go back now, you'll need to start over."), pseudoLocalise('Stay'), pseudoLocalise('Go Back')]));
        check('A way back, the Go back? alert');

        // The last step: "Later" until a way back is kept; the tick makes it "Let's go" into Home. No How it Works words.
        expect(button('Later', 'xx')).toBeTruthy();
        await press("I've saved these words", 'xx');
        expect(button("Let's go", 'xx')).toBeTruthy();
        expect(all('button, [role="button"]').map((b) => b.textContent)).not.toContain(pseudoLocalise('Later'));
        expect(all('button, [role="button"]').map((b) => b.textContent)).not.toContain(pseudoLocalise('Next →'));
        expect(host!.textContent).not.toContain(pseudoLocalise('The best place to be is zero (0 Beans).'));
        expect(host!.textContent).not.toContain(pseudoLocalise('How it Works'));
    });

    // Go Back on the way back (welcome.tsx handleSeedBackPress, review of #3330 round 2, finding 4): the tick, the opened
    // sign-in panel and the opened words are put away with the rest, so the next pass starts as new. Each goes red without
    // its reset: the tick as "Let's go" for "Later", the panel as no "Link a sign-in" tile, the words as words on screen.
    it('Go Back from the way back, then Join again: the tick off, both tiles back, no word on screen', async () => {
        await mount('en');
        await enterInvite('BP-ABCD-1234', 'en');
        await type('Community name or address (e.g. riverside)', 'riverside', 'en');
        await type('Your name or nickname', 'Sally', 'en');
        await press('Join', 'en');
        await press('Skip for now', 'en');
        // Everything opened: the sign-in tile's panel, the words, and the tick.
        await press('Link a sign-in', 'en');
        expect(all('button').some((b) => (b.textContent ?? '').includes('Google or Facebook')), 'the sign-in tile opened in place').toBe(false);
        await press('Write down 12 words', 'en');
        for (const w of WORDS) expect(host!.textContent).toContain(w);
        await press("I've saved these words", 'en');
        expect(button("Let's go", 'en')).toBeTruthy();

        await press('Back', 'en');
        const goBack = alerts.buttons.find((b) => b.text === 'Go Back');
        expect(goBack, 'the Go back? question offers Go Back').toBeTruthy();
        await act(async () => { await goBack!.onPress!(); });
        await settle();
        expect(host!.textContent, 'back at Your name').not.toContain('Keep a way back in');
        button('Join', 'en');

        await press('Join', 'en');
        await press('Skip for now', 'en');
        expect(host!.textContent).toContain('Keep a way back in');
        expect(button('Later', 'en')).toBeTruthy();
        expect(all('button, [role="button"]').map((b) => b.textContent), 'the tick is off').not.toContain("Let's go");
        expect(button('Link a sign-in', 'en').textContent, 'the sign-in tile is back').toContain('Google or Facebook');
        expect(button('Write down 12 words', 'en').textContent, 'the words tile is back').toContain('On paper, kept safe');
        for (const w of WORDS) expect(host!.textContent, 'no word of the 12 on screen').not.toContain(w);
    });

    it('the way back with a sign-in covering the account, one that used to protect another: the last step, with no Beans words', async () => {
        phone.stored = SALLY;
        phone.pending = { step: 'seedBackup', flow: 'global', inviteCode: '', anchorUrl: 'https://global.beanpool.org', callsign: 'Sally', redeemed: true, newKey: SALLY.publicKey,
            joinEnrolment: { enrolled: ['sso'], generation: 1, skipped: [], available: 1, enrolledSso: ['google'], threshold: 1, isSingleBlob: true, replaced: true } };
        door.cachedFeatures = { beans: false };
        await mount('xx');
        expect(host!.textContent).toContain(pseudoLocalise('This {provider} account used to protect a different BeanPool account. It protects this one now, and that one has only its 12 words.').replace('{provider}', 'Google'));
        // A join resumed on the way back with a sign-in's copy kept: the covered panel in the sign-in tile's place, and Let's go.
        expect(button("Let's go", 'xx')).toBeTruthy();
        check('A way back, covered');
        await press('Write down 12 words', 'xx');
        check('A way back, covered, words shown');
        // The global door's last step too (S5): Let's go into Home, no How it Works card.
        expect(button("Let's go", 'xx')).toBeTruthy();
        expect(host!.textContent).not.toContain(pseudoLocalise('🌍 A place to meet'));
        expect(host!.textContent).not.toContain(pseudoLocalise('🪙 The Mutual Credit Ledger'));
    });

    // Vault rethink VR8 (design §6 door 7): the owner a claim makes is told at Safety Backup that their key also unlocks
    // the community's backups, and to make a second owner; an invite's member never is.
    const OWNER_LINE = "Your key also unlocks this community's backups. Keep your words, and make a second owner, so one can bring the other back.";
    it("Safety Backup after a claim: the owner's line, in the member's language, at 320 dp; never after an invite", async () => {
        store.map.set('beanpool_anchor_url', 'https://mullum.beanpool.org');
        phone.stored = SALLY;
        phone.pending = { step: 'seedBackup', flow: 'claim', inviteCode: '', anchorUrl: 'https://mullum.beanpool.org', callsign: 'Sally', redeemed: true, newKey: SALLY.publicKey };
        await mount('xx');
        const line = host!.querySelector('[data-testid="owner-backup-line"]');
        expect(line?.textContent, 'the owner is told why their way back matters').toBe(pseudoLocalise(OWNER_LINE));
        check("Safety Backup after a claim, the owner's line");
    });
    it("Safety Backup after an invite: no owner's line", async () => {
        store.map.set('beanpool_anchor_url', 'https://mullum.beanpool.org');
        phone.stored = SALLY;
        phone.pending = { step: 'seedBackup', flow: 'invite', inviteCode: 'BP-ABCD-1234', anchorUrl: 'https://mullum.beanpool.org', callsign: 'Sally', redeemed: true, newKey: SALLY.publicKey };
        await mount('en');
        expect(host!.querySelector('[data-testid="owner-backup-line"]')).toBeNull();
        expect(host!.textContent).not.toContain(OWNER_LINE);
    });

    // Vault rethink VR2: Safety Backup read the community's rule as the key vault, and its owners set `none` since. The
    // connect links nothing (and keeps the fresh answer, as copies-rule.ts copiesRuleNow does); the sheet offers no Try
    // again, which could only say so again, and closing it has the step read the rule again: no sign-in is offered.
    it('Safety Backup, the rule moved to none since the step read it: no Try again, and closing the sheet puts the sign-ins away', async () => {
        useVault();
        store.map.set('beanpool_anchor_url', 'https://mullum.beanpool.org');
        door.cachedRule = 'vault';
        phone.stored = SALLY;
        phone.pending = { step: 'seedBackup', flow: 'invite', inviteCode: 'BP-ABCD-1234', anchorUrl: 'https://mullum.beanpool.org', callsign: 'Sally', redeemed: true, newKey: SALLY.publicKey };
        let shownAt: unknown;
        sheetConnect.answer = async (options) => {
            shownAt = options.shownAt;
            door.cachedRule = 'none';
            return { enrolled: [], generation: null, skipped: [], available: 0, error: CONNECT_RULE_MESSAGES.none };
        };
        await mount('xx');
        // The sentences and the Protect buttons open at the tile's tap (S4, design §3.1 E), still before any Protect button.
        expect(all('[data-sso]'), 'nothing offered before the tap').toEqual([]);
        await press('Link a sign-in', 'xx');
        expect(all('[data-sso]').length, 'a sign-in is offered where the key vault keeps the copy').toBeGreaterThan(0);
        await press('Protect with Google', 'xx');
        expect(shownAt).toBe('vault');
        expect(host!.textContent).toContain(pseudoLocalise(CONNECT_RULE_MESSAGES.none));
        expect(all('[data-modal] button').map((b) => b.textContent)).not.toContain(pseudoLocalise('Try again'));
        check('Safety Backup, the sheet, the rule moved to none');
        await press('Cancel', 'xx');
        expect(host!.querySelector('[data-modal]')).toBeNull();
        expect(host!.querySelector('[data-testid="no-copies-row"]'), 'the step says the community keeps none').toBeTruthy();
        expect(all('[data-sso]'), 'and offers no sign-in').toEqual([]);
        check('Safety Backup, the community keeps none now');
    });

    // In by 12 words at the global community's door, the way back offers a sign-in as a way back (the tile "Link a sign-in")
    // only where the community keeps a copy for it. Under `none` the tile's place says why no sign-in is a way back here, and a
    // quiet "Add a sign-in" says only what it adds, as the web's button does and as the sheet it opens (LinkSignInSheet) then
    // says; in the member's language whatever the rule.
    for (const rule of ['vault', 'server', 'none'] as const) {
        it(`the way back for a member in by 12 words, the global community's rule ${rule}: a sign-in is a way back only where a copy is kept`, async () => {
            useVault();
            store.map.set('beanpool_anchor_url', 'https://global.beanpool.org');
            door.cachedRule = rule;
            phone.stored = SALLY;
            phone.pending = { step: 'seedBackup', flow: 'global', inviteCode: '', anchorUrl: 'https://global.beanpool.org', callsign: 'Sally', redeemed: true, newKey: SALLY.publicKey, joinDoor: 'words' };
            await mount('xx');
            const buttons = all('button').map((b) => b.textContent ?? '');
            const has = (english: string) => buttons.some((b) => b === pseudoLocalise(english) || b.startsWith(pseudoLocalise(english)));
            if (rule === 'none') {
                expect(has('Add a sign-in'), 'what it adds, said plainly').toBe(true);
                expect(has('Link a sign-in'), 'never called a way back').toBe(false);
                // No row saying "no sign-in can be linked here" beside a button that adds one (it lifts the limits only).
                expect(host!.querySelector('[data-testid="no-copies-row"]')).toBeNull();
            } else {
                expect(has('Link a sign-in'), 'a way back where a copy is kept').toBe(true);
                expect(has('Add a sign-in'), 'one button for it').toBe(false);
            }
            expect(buttons.some((b) => b.includes(pseudoLocalise(WORDS_BACKUP_TEXT.addSignIn))), 'the old button is gone').toBe(false);
            check(`A way back, in by 12 words, ${rule}`);
        });
    }

    // The step read a rule that keeps copies, and the owners set `none` since: the link is made without a copy and says it
    // was the rule (utils/join-link.ts `noCopies`), having kept the community's fresh answer. The step reads the rule again,
    // so the panel under the notice says the community keeps none and offers no sign-in, as the notice does.
    it('Safety Backup, in by 12 words: the step read the key vault, the link says the community keeps none since, and the step reads it again', async () => {
        useVault();
        store.map.set('beanpool_anchor_url', 'https://global.beanpool.org');
        door.cachedRule = 'vault';
        phone.stored = SALLY;
        phone.pending = { step: 'seedBackup', flow: 'global', inviteCode: '', anchorUrl: 'https://global.beanpool.org', callsign: 'Sally', redeemed: true, newKey: SALLY.publicKey, joinDoor: 'words' };
        await mount('xx');
        // In by 12 words, the tile opens the door's own sheet (utils/join-link.ts), never the vault's panel.
        await press('Link a sign-in', 'xx');
        expect(linkSheet.props?.visible, 'the sheet is open').toBe(true);
        expect(all('[data-sso]'), 'no Protect buttons of the panel').toEqual([]);
        door.cachedRule = 'none';
        await act(async () => { linkSheet.props!.onLinked({ kind: 'linked', provider: 'google', enrolment: null, noCopies: true }); });
        await settle();
        const notice = (english: string) => pseudoLocalise(english).replace('{name}', 'Google');
        expect(host!.textContent).toContain(notice("Your {name} sign-in is added: your account now has the usual new-account limits. The global community keeps no copies of members' accounts, so your 12 words are still your way back."));
        expect(host!.querySelector('[data-testid="no-copies-row"]'), 'the step says the community keeps none').toBeTruthy();
        expect(all('[data-sso]'), 'and offers no sign-in').toEqual([]);
        check('Safety Backup, in by 12 words, linked where the community keeps none since');
    });

    // How it Works left the path (slice S5, DESIGN-onboarding-home-landing-fable.md §4.3): a join a 1.4.7 phone left at it
    // resumes on the step before, Safety Backup, by the community's rule as that step reads it, in the member's language.
    for (const rule of ['vault', 'none'] as const) {
        it(`a 1.4.7 join left at How it Works resumes on Safety Backup (the rule ${rule}), never on How it Works`, async () => {
            useVault();
            store.map.set('beanpool_anchor_url', 'https://mullum.beanpool.org');
            door.cachedRule = rule;
            phone.stored = SALLY;
            phone.pending = { step: 'onboardingGuide', flow: 'invite', inviteCode: 'BP-ABCD-1234', anchorUrl: 'https://mullum.beanpool.org', callsign: 'Sally', redeemed: true, newKey: SALLY.publicKey };
            await mount('xx');
            expect(host!.querySelector('[data-testid="step-footer-words"]'), 'Safety Backup is open').toBeTruthy();
            expect(host!.textContent).not.toContain(pseudoLocalise('🔑 Getting Back In'));
            if (rule === 'none') expect(host!.querySelector('[data-testid="no-copies-row"]'), 'the step says the community keeps none').toBeTruthy();
            // Nothing kept on this phone yet: the honest "Later" (S4), which brings Home's card from day one.
            expect(button('Later', 'xx')).toBeTruthy();
            check(`A way back, resumed from How it Works, ${rule}`);
        });
    }
});

/**
 * The way back is skipped only where one is already kept (slice S4, design §3.1 E), and "Later" is true to its word. Tier A:
 * the step bar counts the screens the member will see, nothing says a way back is kept that isn't, and a claim's step stays.
 */
describe('the way back: skipped where one is kept, and an honest Later (S4), in the pseudo-locale', () => {
    const COVERED = { enrolled: ['sso'], generation: 1, skipped: [], available: 1, enrolledSso: ['google'], threshold: 1, isSingleBlob: true };
    const spoken = () => all('[aria-label]').map((e) => e.getAttribute('aria-label'));
    const stepOf = (n: number, total: number) => pseudoLocalise('Step {n} of {total}').replace('{n}', String(n)).replace('{total}', String(total));

    it("an open door joined by a sign-in whose copy was kept: the photo is the last of two dots, and Skip for now lands past the way back", async () => {
        store.map.set('beanpool_anchor_url', 'https://open.riverbend.example');
        phone.stored = SALLY;
        phone.pending = { step: 'profileSetup', flow: 'global', inviteCode: '', anchorUrl: 'https://open.riverbend.example', callsign: 'Sally', redeemed: true, newKey: SALLY.publicKey, joinEnrolment: COVERED };
        await mount('xx');
        expect(host!.textContent).toContain(pseudoLocalise('Choose your look'));
        expect(spoken()).toContain(stepOf(2, 2));
        expect(spoken()).not.toContain(stepOf(2, 3));
        check('Your photo, the way back already kept');
        await press('Skip for now', 'xx');
        expect(host!.textContent, 'never the way-back screen').not.toContain(pseudoLocalise('Keep a way back in'));
        expect(landing.identity, 'in the app').toBe(SALLY);
        expect(landing.reminder, "Home's card starts put away: a way back is kept").toBe('putAway');
    });

    // Your name counts the same screens as Your photo: before the join holds the account, the one already on the phone (which
    // the invite joins with) is read. Nothing kept there: three dots.
    for (const kept of [true, false]) {
        it(`an invite link, the phone's account ${kept ? 'with' : 'without'} a way back already: Your name shows ${kept ? 'two' : 'three'} dots`, async () => {
            landing.keptBefore = kept;
            phone.stored = SALLY;
            params.now = { invite: 'https://riverside.example/?invite=BP-ABCD-1234' };
            await mount('xx');
            expect(host!.textContent).toContain(pseudoLocalise('What should we call you?'));
            expect(spoken()).toContain(kept ? stepOf(1, 2) : stepOf(1, 3));
        });
    }

    it("an invite join with the phone's own account, its words already noted as kept: two dots, and past the way back", async () => {
        landing.keptBefore = true;
        store.map.set('beanpool_anchor_url', 'https://riverside.example');
        phone.stored = SALLY;
        phone.pending = { step: 'profileSetup', flow: 'invite', inviteCode: 'BP-ABCD-1234', anchorUrl: 'https://riverside.example', callsign: 'Sally', redeemed: true };
        await mount('xx');
        expect(spoken()).toContain(stepOf(2, 2));
        await press('Skip for now', 'xx');
        expect(host!.textContent).not.toContain(pseudoLocalise('Keep a way back in'));
        expect(landing.identity).toBe(SALLY);
        expect(landing.reminder).toBe('putAway');
    });

    it('nothing kept: the way back shows, and Later lands with Home\'s card from the first landing', async () => {
        store.map.set('beanpool_anchor_url', 'https://riverside.example');
        phone.stored = SALLY;
        phone.pending = { step: 'profileSetup', flow: 'invite', inviteCode: 'BP-ABCD-1234', anchorUrl: 'https://riverside.example', callsign: 'Sally', redeemed: true, newKey: SALLY.publicKey };
        await mount('xx');
        expect(spoken()).toContain(stepOf(2, 3));
        await press('Skip for now', 'xx');
        expect(host!.textContent).toContain(pseudoLocalise('Keep a way back in'));
        expect(landing.identity, 'the way back is a step, not a gate: not in yet, and not stopped either').toBeNull();
        await press('Later', 'xx');
        expect(landing.identity).toBe(SALLY);
        expect(landing.reminder, "Later is true to its word: Home's card from day one").toBe('shown');
    });

    it('the tick on the way back: Let\'s go, and the card starts put away', async () => {
        store.map.set('beanpool_anchor_url', 'https://riverside.example');
        phone.stored = SALLY;
        phone.pending = { step: 'seedBackup', flow: 'invite', inviteCode: 'BP-ABCD-1234', anchorUrl: 'https://riverside.example', callsign: 'Sally', redeemed: true, newKey: SALLY.publicKey };
        await mount('xx');
        await press('Write down 12 words', 'xx');
        await press("I've saved these words", 'xx');
        await press("Let's go", 'xx');
        expect(landing.identity).toBe(SALLY);
        expect(landing.reminder).toBe('putAway');
    });

    it("a claim is never skipped, even with a way back kept: the owner's way back is the community's; Later goes on to the owner's card", async () => {
        landing.keptBefore = true;
        store.map.set('beanpool_anchor_url', 'https://beans.example.org');
        phone.stored = SALLY;
        phone.pending = { step: 'profileSetup', flow: 'claim', inviteCode: '', anchorUrl: 'https://beans.example.org', callsign: 'Sally', redeemed: true, newKey: SALLY.publicKey };
        await mount('xx');
        expect(spoken()).toContain(stepOf(1, 2));
        await press('Skip for now', 'xx');
        expect(host!.textContent).toContain(pseudoLocalise('Keep a way back in'));
        expect(spoken()).toContain(stepOf(2, 2));
        // Kept before (the phone's own record), so the button already says Next, to the owner's card.
        expect(button('Next', 'xx')).toBeTruthy();
        check("A way back after a claim, kept before");
        expect(landing.identity).toBeNull();
    });
});

/**
 * In by another community's open door (slice S2, utils/open-door-key.ts finishOpenDoorJoin): the phone's anchor is that
 * community's address, the wizard's record names it, and Safety Backup's copies follow THAT community's rule (VR2), never
 * the global community's: each case gives the two communities opposite rules. The add-a-sign-in sheet a 12-words member
 * opens there links at that community and names it, as does the notice once linked, never "the global community".
 */
describe("a known community's rule on Join BeanPool (Marty, 2 Nov: a sentence, nothing to tick)", () => {
    const HALF = "The admins also keep a list of confirmed members who owe more than half their credit line, or are in debit and haven't made a sale for 60 days.";
    // The node's known floor is whole hundredths of a Bean (GET /api/community/known-rule, M1): 100000 is 1,000 Beans.
    const KNOWN = { known: true, knownFloor: 100000, debtLinePct: 50, quietDays: 60, ruleFrom: '2026-11-16T04:00:00.000Z', debtLineFrom: null, quietDaysFrom: null };
    afterEach(() => vi.unstubAllGlobals());

    /** Answers the rule's route as a node would; `seen` is what was asked. */
    function node(rule: unknown, status = 200) {
        const seen: string[] = [];
        vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL) => {
            seen.push(String(url));
            return new Response(JSON.stringify(rule), { status });
        }));
        return seen;
    }
    async function atTheJoinStep(lang: UiLang, seen: string[]) {
        clip.has = true; clip.text = 'hello';
        await mount(lang);
        await enterInvite('BP-ABCD-1234', lang);
        await type('Community name or address (e.g. riverside)', 'https://mullum.example', lang);
        await vi.waitFor(() => expect(seen).toContain('https://mullum.example/api/community/known-rule'), { timeout: 3000 });
        await settle();
    }
    const box = () => host!.querySelector('[data-testid="join-rule"]');

    it('states it in the community\'s numbers, with nothing to tick and no button of its own', async () => {
        await atTheJoinStep('en', node(KNOWN));
        expect(box()?.textContent).toContain('Confirmed members can owe up to 1,000 Beans (the known floor)');
        expect(box()?.textContent).toContain(HALF);
        expect(box()?.querySelectorAll('[role="checkbox"], button').length).toBe(0);
    });

    it('in the pseudo-locale, every word through t(), and it holds at 320 dp with 1.3× text', async () => {
        await atTheJoinStep('xx', node({ ...KNOWN, debtLinePct: 30, quietDays: 90 }));
        // Read whole: a bold word is drawn in its own Text, its bracket in the sentence's.
        // The rule line's own words, mapped as the pseudo-locale maps them (its padding left off: the line is longer).
        expect(box()?.textContent).toContain(pseudoLocalise('keep a list of confirmed members').slice(1, -1).split('\u200b')[0]);
        expect(outsideBrackets(box()!.textContent!)).toBe('');
        buttonsFit('Join BeanPool, the rule');
        rowsWrap('Join BeanPool, the rule');
    });

    for (const [name, rule, status] of [['an older node (404)', { error: 'Not found' }, 404], ['a plain community', { known: false }, 200]] as const) {
        it(`${name}: no rule, and the step stands as it was`, async () => {
            await atTheJoinStep('en', node(rule, status));
            expect(box()).toBeNull();
            expect(host!.textContent).not.toContain('admins can see');
            expect(host!.querySelector('[data-testid="invite-greeting"]')).toBeTruthy();
        });
    }
});

describe("Safety Backup after another community's open door (S2), in the pseudo-locale", () => {
    const DOOR = 'https://open.riverbend.example';
    const GLOBAL = 'https://global.beanpool.org';
    const doorRecord = { step: 'seedBackup', flow: 'global', inviteCode: '', anchorUrl: DOOR, callsign: 'Sally', redeemed: true, newKey: SALLY.publicKey, communityName: 'Riverbend Open' };
    for (const [doorRule, globalRule] of [['none', 'vault'], ['vault', 'none']] as const) {
        it(`its rule ${doorRule} decides, never the global community's ${globalRule}`, async () => {
            useVault();
            store.map.set('beanpool_anchor_url', DOOR);
            door.rulesAt = { [DOOR]: doorRule, [GLOBAL]: globalRule };
            phone.stored = SALLY;
            phone.pending = doorRecord;
            await mount('xx');
            expect(door.profilesAsked, "the rule asked is the door community's").toContain(DOOR);
            if (doorRule === 'none') {
                expect(host!.querySelector('[data-testid="no-copies-row"]'), 'that community keeps none').toBeTruthy();
                expect(all('[data-sso]'), 'so no sign-in is offered').toEqual([]);
            } else {
                expect(host!.querySelector('[data-testid="no-copies-row"]'), "never the global community's none").toBeNull();
                await press('Link a sign-in', 'xx');
                expect(all('[data-sso]').length, 'a sign-in is offered where the key vault keeps the copy').toBeGreaterThan(0);
            }
            check(`Safety Backup after another community's door, its rule ${doorRule}`);
        });
    }

    it('a member in by 12 words there: the add-a-sign-in sheet links at that community and names it, and so does the notice', async () => {
        useVault();
        store.map.set('beanpool_anchor_url', DOOR);
        door.rulesAt = { [DOOR]: 'none', [GLOBAL]: 'vault' };
        phone.stored = SALLY;
        phone.pending = { ...doorRecord, joinDoor: 'words' };
        await mount('xx');
        await press('Add a sign-in', 'xx');
        expect(linkSheet.props?.visible, 'the sheet is open').toBe(true);
        expect(linkSheet.props?.url, "it links at the door's community").toBe(DOOR);
        expect(linkSheet.props?.community, 'and names it').toBe('Riverbend Open');
        await act(async () => { linkSheet.props!.onLinked({ kind: 'linked', provider: 'google', enrolment: null, noCopies: true }); });
        await settle();
        const notice = (english: string) => pseudoLocalise(english).replace('{name}', 'Google').replace('{community}', 'Riverbend Open');
        expect(host!.textContent).toContain(notice("Your {name} sign-in is added: your account now has the usual new-account limits. {community} keeps no copies of members' accounts, so your 12 words are still your way back."));
        expect(host!.textContent, 'never the global community').not.toContain(notice("Your {name} sign-in is added: your account now has the usual new-account limits. The global community keeps no copies of members' accounts, so your 12 words are still your way back."));
        check("Safety Backup after another community's door, in by 12 words, linked");
    });
});

describe("the global community's door in the pseudo-locale", () => {
    it('shut: the door\'s own sentence, Try again and Join with an invite', async () => {
        door.check = { ok: false, reason: 'door_closed' };
        await mount('xx');
        await explore('xx');
        expect(host!.textContent).toContain(pseudoLocalise(DOOR_MESSAGES.doorClosed));
        expect(button('Try again', 'xx')).toBeTruthy();
        expect(button('🎟️ Join with an invite', 'xx')).toBeTruthy();
        expect(host!.querySelector('[data-testid="front-door"]')).toBeNull();
        // The global community's own door, on this screen in place of the first one: never the first screen left showing,
        // and never another community's open door (app/join-open-door.tsx, slice S2), which is its own screen.
        expect(host!.textContent).not.toContain(pseudoLocalise('Welcome to BeanPool'));
        expect(nav.pushed).toEqual([]);
        check('the door, shut');
    });

    it('the sign-in, the name step, and an answer that sends the member to restore', async () => {
        useVault();
        await mount('xx');
        await explore('xx');
        check('the door, signing in');
        await press('Continue with Google', 'xx');
        expect(host!.textContent).toContain(pseudoLocalise('✅ Signed in with {provider}').replace('{provider}', 'Google'));
        check('the door, the name step');
        await type('Your name or nickname', 'Sally', 'xx');
        door.answer = { kind: 'already_joined', message: DOOR_MESSAGES.alreadyJoined };
        await press('Join →', 'xx');
        expect(host!.textContent).toContain(pseudoLocalise(DOOR_MESSAGES.alreadyJoined));
        check('the door, already joined');
    });

    it('a door with the 12-words way: the two ways side by side, drawn for real', async () => {
        door.check = { ok: true, profile: { features: { wordsDoor: true } } };
        await mount('xx');
        await explore('xx');
        expect(host!.textContent).toContain(pseudoLocalise(DOOR_CHOICE_TEXT.words));
        expect(host!.textContent).toContain(pseudoLocalise(DOOR_CHOICE_TEXT.signInHeading));
        check('the door, two ways');
    });

    // Who keeps a copy for the sign-in follows the global community's rule (vault rethink VR2), as the join does, in a
    // build with the key vault: above the sign-in alone, and beside the sign-in buttons where the door has both ways in.
    // There the line above the note calls the sign-in a way back only where a copy is kept: never under `none`.
    const NO_COPIES = "{name} keeps no copies of members' accounts, so the sign-in only lets you in: your 12 words are your way back. BeanPool never sees your password and never posts anything for you.";
    const KEEPER_LINES = {
        vault: {
            alone: 'To keep out fake accounts, sign in once with an account you already have. That sign-in also becomes a way back into BeanPool if you lose this phone: BeanPool keeps a locked copy of your account for it, and BeanPool can open that copy. BeanPool never sees your password and never posts anything for you.',
            beside: 'BeanPool keeps a locked copy of your account for that sign-in, and BeanPool can open that copy. BeanPool never sees your password and never posts anything for you.',
        },
        server: {
            alone: 'To keep out fake accounts, sign in once with an account you already have. That sign-in also becomes a way back into your account if you lose this phone: the global community keeps a locked copy of your account for it, and the people who run it can open that copy. BeanPool never sees your password and never posts anything for you.',
            beside: 'The global community keeps a locked copy of your account for that sign-in, and the people who run it can open that copy. BeanPool never sees your password and never posts anything for you.',
        },
        none: { alone: `To keep out fake accounts, sign in once with an account you already have. ${NO_COPIES}`, beside: NO_COPIES },
    } as const;
    const said = (english: string) => pseudoLocalise(english).replace('{name}', pseudoLocalise('The global community'));
    for (const rule of ['vault', 'server', 'none'] as const) {
        it(`a global community whose rule is ${rule}: the sign-in's sentence says who keeps a copy, alone and beside both ways in`, async () => {
            useVault();
            door.check = { ok: true, profile: { features: {}, recoveryCopies: rule } };
            await mount('xx');
            await explore('xx');
            expect(host!.textContent).toContain(said(KEEPER_LINES[rule].alone));
            for (const other of (['vault', 'server', 'none'] as const).filter((r) => r !== rule)) {
                expect(host!.textContent, `not ${other}'s words`).not.toContain(said(KEEPER_LINES[other].alone));
            }
            check(`the door, the sign-in alone, ${rule}`);
            act(() => root?.unmount());
            host?.remove();
            door.check = { ok: true, profile: { features: { wordsDoor: true }, recoveryCopies: rule } };
            await mount('xx');
            await explore('xx');
            const lines = all('span').map((s) => s.textContent);
            expect(lines, 'the note beside the sign-in buttons').toContain(said(KEEPER_LINES[rule].beside));
            for (const other of (['vault', 'server', 'none'] as const).filter((r) => r !== rule)) {
                expect(lines, `not ${other}'s note`).not.toContain(said(KEEPER_LINES[other].beside));
            }
            if (rule === 'none') expect(host!.textContent, 'no copy, so no way back').not.toContain(pseudoLocalise(DOOR_CHOICE_TEXT.signInLine));
            else expect(lines, 'a kept copy is a way back').toContain(pseudoLocalise(DOOR_CHOICE_TEXT.signInLine));
            check(`the door, two ways, ${rule}`);
        });
    }

    // The door's name screen counts the screens the way chosen leads to (review of #3330): on the sign-in, a door whose rule
    // keeps a copy goes past the way back, as Your photo then does (two dots); the 12 words, or a door that keeps no copies,
    // show it (three). The join holds no copy yet here: the photo's skip waits for the copy that landed.
    const stepOf = (n: number, total: number) => pseudoLocalise('Step {n} of {total}').replace('{n}', String(n)).replace('{total}', String(total));
    const spoken = () => all('[aria-label]').map((e) => e.getAttribute('aria-label'));
    for (const rule of ['vault', 'server', 'none'] as const) {
        it(`the door's dots, rule ${rule}: the sign-in ${rule === 'none' ? 'three' : 'two'}, the 12 words three`, async () => {
            useVault();
            door.check = { ok: true, profile: { features: { wordsDoor: true }, recoveryCopies: rule } };
            await mount('xx');
            await explore('xx');
            expect(spoken()).toContain(stepOf(1, rule === 'none' ? 3 : 2));
            await press(DOOR_CHOICE_TEXT.words, 'xx');
            expect(spoken()).toContain(stepOf(1, 3));
            expect(spoken()).not.toContain(stepOf(1, 2));
        });
    }
});

describe('restoring an account in the pseudo-locale', () => {
    it('Restore your account, Recover with 12 Words, and "Replace this phone\'s account?" with the outgoing words behind the lock', async () => {
        phone.outgoing = KIM;
        await mount('xx');
        await press("I've used BeanPool before", 'xx');
        check('Restore your account');
        await press('🔑 Recover with 12 Words', 'xx');
        check('Recover with 12 Words, empty');
        await type('Community name or address (e.g. riverside)', 'mullum', 'xx');
        expect(host!.textContent).toContain(pseudoLocalise('Will connect to {address} — if your community is hosted elsewhere, enter its full address instead.').replace('{address}', 'mullum.beanpool.org'));
        check('Recover with 12 Words, an address');
        await press('Recover Identity', 'xx');
        expect(host!.textContent).toContain(pseudoLocalise("⚠️ Replace this phone's account?"));
        check('Replace, before Show');
        await pressExactly(pseudoLocalise("🔑 Show {name}'s 12 words").replace('{name}', 'Kim'));
        expect(prompts.asked).toContain(pseudoLocalise("Confirm your security to view {name}'s recovery phrase.").replace('{name}', 'Kim'));
        for (const w of OUT_WORDS) expect(host!.textContent).toContain(w);
        check('Replace, the outgoing words shown');
    });

    it('a phone account restored with a sign-in, so it has no words: the warning by its name', async () => {
        phone.outgoing = { ...KIM, mnemonic: undefined };
        await mount('xx');
        await press("I've used BeanPool before", 'xx');
        await press('🔑 Recover with 12 Words', 'xx');
        await type('Community name or address (e.g. riverside)', 'mullum', 'xx');
        await press('Recover Identity', 'xx');
        expect(host!.textContent).toContain(pseudoLocalise('This phone was restored with a sign-in, so it has no 12 words for {name}. Without a connected sign-in, you cannot get {name} back.').replaceAll('{name}', 'Kim'));
        check('Replace, no words');
    });

    it('a sign-in restore at the community (a build without a key vault): the form, with nothing to type but the community, and the accounts the sign-in finds', async () => {
        vaultState.candidates = [{ publicKey: 'e5'.repeat(32), callsign: 'Sally' }, { publicKey: 'f6'.repeat(32), callsign: 'Kim' }];
        await mount('xx');
        await press("I've used BeanPool before", 'xx');
        await press('🌐 Recover with Social', 'xx');
        expect(host!.textContent).toContain(pseudoLocalise('Choose your community, then sign in with the account you linked. It finds your account, so there is nothing else to type.'));
        // The community's address is the only field (recovery S2): no name is asked.
        expect(all('input').map((i) => i.getAttribute('placeholder'))).toEqual([pseudoLocalise('Community name or address (e.g. riverside)')]);
        check('Recover with Social Sign-In, at the community');
        await type('Community name or address (e.g. riverside)', 'mullum', 'xx');
        await press('Recover with Google', 'xx');
        expect(host!.textContent).toContain(pseudoLocalise('Which account is yours?'));
        expect(all('button, [role="button"]').map((b) => b.getAttribute('aria-label'))).toEqual(expect.arrayContaining(['Sally', 'Kim']));
        check('Recover with Social Sign-In, Which account is yours?');
    });

    it('a sign-in restore at the key vault: waiting for it, and choosing its community once it is back', async () => {
        useVault();
        vaultState.waiting = { v: 1, provider: 'google', sub: 's', holdId: 'h1', until: Date.now() + 5 * 3_600_000 };
        vaultState.check = { status: 'held', until: Date.now() + 5 * 3_600_000 };
        params.now = { mode: 'ssoRecover' };
        await mount('xx');
        expect(host!.textContent).toContain(pseudoLocalise('Keep BeanPool on this phone: it checks by itself. Your 12 words work any time, with no wait.'));
        check('the key vault, waiting');
        act(() => root?.unmount()); host?.remove();

        vaultState.check = { status: 'released', restored: { identity: SALLY } };
        await mount('xx');
        expect(host!.textContent).toContain(pseudoLocalise('Your account is back. Which community do you want to open it in? You can add your other communities afterwards.'));
        check('the key vault, released');
    });

    it('a sign-in restore at the key vault, not started: the three ways back', async () => {
        useVault();
        params.now = { mode: 'ssoRecover' };
        await mount('xx');
        check('the key vault, sign in');
    });
});

describe('a language picked on an open step redraws it, live', () => {
    it('the way back in English, then French from the real catalog; a sentence the drafting pass has not reached yet shows its English', async () => {
        phone.stored = SALLY;
        phone.pending = { step: 'seedBackup', inviteCode: 'BP-1', anchorUrl: 'https://mullum.beanpool.org', callsign: 'Sally', redeemed: true, newKey: SALLY.publicKey };
        const page = await mount('en', [createElement(LanguageSwitch, { key: 'switch' })]);
        expect(page.textContent).toContain('Later');
        expect(page.textContent).toContain('If this phone is lost, this is how you get back in.');
        const fr = catalog('fr');
        await act(async () => { (page.querySelector('[data-testid="language-switch"]') as HTMLElement).click(); });
        await settle();
        await act(async () => { (page.querySelector('[data-testid="language-fr"]') as HTMLElement).click(); });
        await settle();
        // The step's main button ("Later", the last step since S5), its sentence and the step bar's spoken words are in the
        // catalog: French now, on the same open step.
        expect(page.textContent).toContain(fr['Later'] as string);
        expect(page.textContent).toContain(fr['If this phone is lost, this is how you get back in.'] as string);
        expect(page.textContent).not.toContain('If this phone is lost, this is how you get back in.');
        const spoken = Array.from(page.querySelectorAll('[aria-label]')).map((e) => e.getAttribute('aria-label'));
        expect(spoken).toContain((fr['Step {n} of {total}'] as string).replace('{n}', '3').replace('{total}', '3'));
        // A sentence of this sweep's the catalog doesn't have yet: its English, never a gap (the words open at their tile).
        await act(async () => { (page.querySelector('[data-testid="way-back-words"]') as HTMLElement).click(); });
        await settle();
        const pen = 'No pen handy? Carry on — you can come back to these any time under Settings → Recovery Phrase.';
        expect(page.textContent).toContain(typeof fr[pen] === 'string' ? fr[pen] as string : pen);
    });
});

/**
 * PR #2564's deciding review (not blocking, taken): another community's door's **🔑 Restore my account**
 * (app/join-open-door.tsx) opened this restore with an empty address field on a new phone, and the member had to type the
 * address shown under the door's title. The door hands it over in memory (utils/open-door.ts restoreAtDoorHref).
 */
describe("another community's door sent the member here to restore", () => {
    const SELF = 'https://open.riverbend.example';
    const field = () => all('input').find((i) => i.getAttribute('placeholder') === 'Community name or address (e.g. riverside)') as HTMLInputElement | undefined;

    it("with 12 words: the address field is that community's, over the phone's anchor", async () => {
        store.map.set('beanpool_anchor_url', 'https://mullum.beanpool.org');
        restoreAtDoorHref(SELF);
        params.now = { mode: 'member' };
        await mount('en');
        expect(host!.textContent).toContain('🔑 Restore your account');
        await press('🔑 Recover with 12 Words', 'en');
        expect(field()?.value).toBe(SELF);
    });

    it("with a sign-in, at the community: the same address", async () => {
        restoreAtDoorHref(SELF);
        params.now = { mode: 'member' };
        await mount('en');
        await press('🌐 Recover with Social', 'en');
        expect(field()?.value).toBe(SELF);
    });

    it("opened any other way, nothing is handed over: the phone's anchor, as before; and a hand-over is read once", async () => {
        store.map.set('beanpool_anchor_url', 'https://mullum.beanpool.org');
        params.now = { mode: 'member' };
        await mount('en');
        await press('🔑 Recover with 12 Words', 'en');
        expect(field()?.value).toBe('https://mullum.beanpool.org');
        act(() => root?.unmount()); host?.remove();

        restoreAtDoorHref(SELF);
        await mount('en');
        act(() => root?.unmount()); host?.remove();
        await mount('en');
        await press('🔑 Recover with 12 Words', 'en');
        expect(field()?.value).toBe('https://mullum.beanpool.org');
    });

    it("from a door the welcome screen pushed: the welcome in view takes the address, never the one under it", async () => {
        // welcome → the door (router.push) → its Restore (router.replace): the stack is [welcome, welcome], both mounted,
        // and the params are global, so both read mode=member. The one under it, earlier in the tree, took the hand-over
        // first, and the one in view showed the phone's anchor (PR #2564 review). The router runs the one in view's focus
        // effects once its navigation has loaded, after welcome has consumed the param (router.setParams({ mode: '' })).
        store.map.set('beanpool_anchor_url', 'https://mullum.beanpool.org');
        host = document.createElement('div');
        document.body.appendChild(host);
        root = createRoot(host);
        const screen = (name: string, focused: boolean) => createElement('div', { key: name, 'data-screen': name }, createElement(focus.ctx.Provider, { value: focused }, createElement(WelcomeScreen)));
        const stack = (...screens: unknown[]) => createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: 'en' }, ...(screens as any[]));
        await act(async () => { root!.render(stack(screen('under', true)) as any); });
        await settle();
        restoreAtDoorHref(SELF);
        params.now = { mode: 'member' };
        await act(async () => { root!.render(stack(screen('under', false), screen('in-view', false)) as any); });
        await settle();
        params.now = { mode: '' };
        await act(async () => { root!.render(stack(screen('under', false), screen('in-view', true)) as any); });
        await settle();
        const inView = host.querySelector('[data-screen="in-view"]') as HTMLElement;
        expect(inView.textContent).toContain('🔑 Restore your account');
        const recover = Array.from(inView.querySelectorAll('button, [role="button"]')).find((b) => (b.textContent ?? '').includes('🔑 Recover with 12 Words')) as HTMLElement;
        expect(recover, 'a button "🔑 Recover with 12 Words"').toBeTruthy();
        await act(async () => { recover.click(); });
        await settle();
        const address = Array.from(inView.querySelectorAll('input')).find((i) => i.getAttribute('placeholder') === 'Community name or address (e.g. riverside)');
        expect(address?.value).toBe(SELF);
    });

    // The door's record still on the phone at its Restore: welcome's resume pushed the door again over the restore it had
    // just opened, and the button read as doing nothing (PR #2564 review). The record stays: Back out of the restore, and
    // the next launch, still resume the door; a restore that lands clears it (utils/restore-account.ts).
    const doorRecord = { step: 'globalJoin', flow: 'global', inviteCode: '', anchorUrl: SELF, callsign: 'Sally', redeemed: false };
    for (const [kind, record] of [
        ['a key an invite join took over (its sign-in had an account there already)', { ...doorRecord, newKey: SALLY.publicKey }],
        ["a key the door made whose join's answer never came", { ...doorRecord, freshKey: SALLY.publicKey, joinsOut: 1 }],
    ] as const) {
        it(`the door's record still on the phone, ${kind}: the restore stays in view, never the door again over it`, async () => {
            phone.stored = SALLY;
            phone.pending = { ...record };
            restoreAtDoorHref(SELF);
            params.now = { mode: 'member' };
            await mount('en');
            expect(nav.pushed).toEqual([]);
            expect(host!.textContent).toContain('🔑 Restore your account');
            await press('🔑 Recover with 12 Words', 'en');
            expect(field()?.value).toBe(SELF);
        });
    }

    it("the door's record still on the phone, from a door the welcome screen pushed: the restore in view, its resume run before its focus, sends nobody back", async () => {
        // welcome (the door's record: back to the door, router.push) → the door's Restore (router.replace). The one in view
        // mounts before its navigation has loaded, so its resume can finish before its focus effect takes the hand-over:
        // it looks without taking it (utils/open-door.ts restoreAtWaiting).
        phone.stored = SALLY;
        phone.pending = { ...doorRecord, newKey: SALLY.publicKey };
        host = document.createElement('div');
        document.body.appendChild(host);
        root = createRoot(host);
        const screen = (name: string, focused: boolean) => createElement('div', { key: name, 'data-screen': name }, createElement(focus.ctx.Provider, { value: focused }, createElement(WelcomeScreen)));
        const stack = (...screens: unknown[]) => createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: 'en' }, ...(screens as any[]));
        await act(async () => { root!.render(stack(screen('under', true)) as any); });
        await settle();
        expect(nav.pushed).toEqual([{ pathname: '/join-open-door', params: { node: SELF } }]);
        restoreAtDoorHref(SELF);
        params.now = { mode: 'member' };
        await act(async () => { root!.render(stack(screen('under', false), screen('in-view', false)) as any); });
        await settle();
        params.now = { mode: '' };
        await act(async () => { root!.render(stack(screen('under', false), screen('in-view', true)) as any); });
        await settle();
        expect(nav.pushed).toHaveLength(1);
        const inView = host.querySelector('[data-screen="in-view"]') as HTMLElement;
        expect(inView.textContent).toContain('🔑 Restore your account');
        const recover = Array.from(inView.querySelectorAll('button, [role="button"]')).find((b) => (b.textContent ?? '').includes('🔑 Recover with 12 Words')) as HTMLElement;
        expect(recover, 'a button "🔑 Recover with 12 Words"').toBeTruthy();
        await act(async () => { recover.click(); });
        await settle();
        const address = Array.from(inView.querySelectorAll('input')).find((i) => i.getAttribute('placeholder') === 'Community name or address (e.g. riverside)');
        expect(address?.value).toBe(SELF);
    });

    it("the door's record still on the phone, and welcome opened any other way: back to the door, as before", async () => {
        phone.stored = SALLY;
        phone.pending = { ...doorRecord, freshKey: SALLY.publicKey, joinsOut: 1 };
        await mount('en');
        expect(nav.pushed).toEqual([{ pathname: '/join-open-door', params: { node: SELF } }]);
    });
});

/*
 * Every join screen says which community (join names N1, DESIGN-shared-listing-door-fable.md §2.5). The phone's name screen is
 * greeted (onboarding §3.1 C) "You're invited" until the node's invite check has answered, then "{inviter} invited you to
 * {community}", or "You're invited to {community}" for a code the node refused or that names no inviter; the global community's
 * door is headed "🌍 Join the global community" (the front door's "No invite? Look around" is a look first and keeps its words).
 */
describe('which community the join screens name (N1): the greeting', () => {
    const titles = () => all('[role="heading"]').map((h) => h.textContent);
    const fill = async (lang: UiLang, address = 'mullum') => {
        await enterInvite('BP-ABCD-1234', lang);
        await type('Community name or address (e.g. riverside)', address, lang);
        await type('Your name or nickname', 'Sally', lang);
    };

    it('the name screen: "You\'re invited" before the check answers, never "Join BeanPool"', async () => {
        await mount('en');
        await fill('en');
        expect(titles()).toContain("You're invited");
        expect(host!.textContent).not.toContain('Join BeanPool');
    });

    it('the check as soon as the invite is found (a link): "Ana invited you to Riverside Commons", a read with nothing redeemed', async () => {
        params.now = { invite: 'INV-ABCD-EFGH', server: 'https://riverside.example', t: '1' };
        phone.invite = { valid: true, inviterCallsign: 'Ana', communityName: 'Riverside Commons' };
        await mount('en');
        await vi.waitFor(() => expect(titles()).toContain('Ana invited you to Riverside Commons'), { timeout: 3000 });
        expect(all('input').some((i) => i.getAttribute('aria-label') === 'Invite link or code')).toBe(false);
    });

    it('no answer from the check (offline): "You\'re invited", and Join is there as before', async () => {
        params.now = { invite: 'INV-ABCD-EFGH', server: 'https://riverside.example', t: '1' };
        // No answer from the check (checkInvite gives null offline).
        (phone as { invite: unknown }).invite = null;
        await mount('en');
        await new Promise((r) => setTimeout(r, 700));
        await settle();
        expect(titles()).toContain("You're invited");
        expect(button('Join', 'en')).toBeTruthy();
    });

    it('once the node has checked the code and named its community: named, even when it refused the code', async () => {
        await mount('en');
        await fill('en');
        phone.invite = { valid: false, reason: 'used', communityName: 'Riverside Commons' };
        await press('Join', 'en');
        expect(titles()).toContain("You're invited to Riverside Commons");
    });

    it('a name read at one address is never claimed for another: the address changes, the greeting goes back to the plain one', async () => {
        await mount('en');
        await fill('en');
        phone.invite = { valid: false, reason: 'used', communityName: 'Riverside Commons' };
        await press('Join', 'en');
        expect(titles()).toContain("You're invited to Riverside Commons");
        await type('Community name or address (e.g. riverside)', 'castlemaine', 'en');
        expect(titles()).toContain("You're invited");
        expect(titles()).not.toContain("You're invited to Riverside Commons");
        // And back at the address it was read for, the name is true again.
        await type('Community name or address (e.g. riverside)', 'mullum', 'en');
        expect(titles()).toContain("You're invited to Riverside Commons");
    });

    it('a node that names no community (an older one): the plain greeting stays', async () => {
        await mount('en');
        await fill('en');
        phone.invite = { valid: false, reason: 'used' };
        await press('Join', 'en');
        expect(titles()).toContain("You're invited");
    });

    it('in the pseudo-locale the greetings go through t(), and hold at 320 dp with 1.3× text', async () => {
        await mount('xx');
        await fill('xx');
        expect(titles()).toContain(pseudoLocalise("You're invited"));
        check('the name screen, before the check');
        phone.invite = { valid: false, reason: 'used', communityName: 'Riverside Commons' };
        await press('Join', 'xx');
        expect(titles()).toContain(pseudoLocalise("You're invited to {community}").replace('{community}', 'Riverside Commons'));
        check('the name screen, named');
    });

    it("the global community's door: \"🌍 Join the global community\", while the front door's row still says No invite? Look around", async () => {
        await mount('en');
        expect(button('No invite? Look around', 'en')).toBeTruthy();
        await explore('en');
        expect(titles()).toContain('🌍 Join the global community');
        expect(titles()).not.toContain('No invite? Look around');
    });

    it("the global community's door in the pseudo-locale: the title through t()", async () => {
        await mount('xx');
        await explore('xx');
        expect(titles()).toContain(pseudoLocalise('🌍 Join the global community'));
        check('the global door, titled');
    });
});
