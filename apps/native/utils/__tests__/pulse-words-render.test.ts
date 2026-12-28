// @vitest-environment jsdom
/**
 * Channels and the Pulse in the member's language (words slice S3, sweep B5): app/channels.tsx, app/(tabs)/pulse.tsx
 * and app/pulse-intake.tsx rendered for real inside the real LanguageProvider, with what only they draw drawn for real
 * too: the clipboard and new-posts nudges, the feed card with its report box and its YouTube player, and the preview
 * card. React Native's host components are plain tags carrying their accessibility props, placeholders and the few
 * layout props the 320 dp checks read; the node, the platforms' sign-in (utils/pulse-oauth) and the feed's reads are
 * stand-ins answering a small community.
 *
 * In the pseudo-locale (`xx`: every sentence accented, padded ~35 % and bracketed) any text, screen-reader label, hint,
 * placeholder or alert with letters outside a bracket bypassed t(). What members and platforms wrote is shown as
 * written: names, handles, links, post titles, and a platform's brand name (YouTube, TikTok …). The 320 dp × 1.3 checks
 * model widths as talk-words-render.test.ts does (a generous 0.62 em a letter).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { phoneCatalog } from './phone-catalog';
import Module from 'node:module';
import { act, createElement, Fragment, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const alerts = vi.hoisted(() => ({ said: [] as string[], buttons: [] as Array<{ text?: string; onPress?: () => void }> }));
/** The feed list's onEndReached and its pull-to-refresh as last drawn: a test scrolls to the end or pulls by calling them. */
const list = vi.hoisted(() => ({ onEndReached: null as null | (() => unknown), onRefresh: null as null | (() => unknown) }));

vi.mock('react-native', () => {
    const roles: Record<string, string> = { header: 'heading', button: 'button', link: 'link', radio: 'radio', alert: 'alert', switch: 'switch' };
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(4).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, accessibilityLabel, accessibilityHint, accessibilityRole, testID, placeholder, numberOfLines, adjustsFontSizeToFit, minimumFontScale, horizontal, onLayout, value, onChangeText, disabled } = props;
        useEffect(() => { onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 288, height: 40 } } }); }, []);
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress && !disabled) attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {}, nativeEvent: {} }); };
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityHint) attrs['data-hint'] = accessibilityHint;
        if (accessibilityRole && roles[accessibilityRole]) attrs.role = roles[accessibilityRole];
        if (props.accessibilityState?.expanded !== undefined) attrs['aria-expanded'] = String(props.accessibilityState.expanded);
        if (placeholder) attrs.placeholder = placeholder;
        if (numberOfLines) attrs['data-lines'] = String(numberOfLines);
        if (adjustsFontSizeToFit) attrs['data-shrinks'] = 'true';
        if (minimumFontScale !== undefined) attrs['data-min-scale'] = String(minimumFontScale);
        if (horizontal) attrs['data-horizontal'] = 'true';
        const s = flat(props.style);
        if (s.flexDirection) attrs['data-flex-direction'] = s.flexDirection;
        if (s.flexWrap) attrs['data-wrap'] = s.flexWrap;
        if (s.flexShrink || s.flex) attrs['data-flex-shrink'] = String(s.flexShrink ?? s.flex);
        if (typeof s.fontSize === 'number') attrs['data-font'] = String(s.fontSize);
        return createElement(tag, attrs, children);
    };
    const listener = () => ({ remove() {} });
    const FlatList = ({ data, renderItem, keyExtractor, ListHeaderComponent, ListFooterComponent, ListEmptyComponent, onEndReached, refreshControl }: Record<string, any>) => (list.onEndReached = onEndReached ?? null, list.onRefresh = refreshControl?.props?.onRefresh ?? null, createElement('div', null,
        ListHeaderComponent,
        (data ?? []).length
            ? data.map((item: any, index: number) => createElement(Fragment, { key: keyExtractor ? keyExtractor(item, index) : index }, renderItem({ item, index })))
            : (typeof ListEmptyComponent === 'function' ? createElement(ListEmptyComponent) : ListEmptyComponent),
        typeof ListFooterComponent === 'function' ? createElement(ListFooterComponent) : ListFooterComponent));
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
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), TextInput: el('input'), Switch: el('div'),
        TouchableOpacity: el('button'), SafeAreaView: el('div'), RefreshControl: () => null, ActivityIndicator: () => createElement('span', { 'data-spinner': 'true' }),
        Modal: ({ visible, children }: { visible: boolean; children?: unknown }) => (visible ? createElement('div', { 'data-modal': 'true' }, children as any) : null),
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {}, absoluteFillObject: {}, flatten: (s: unknown) => flat(s) },
        Alert: {
            alert: (title: string, body?: string, buttons?: Array<{ text?: string; onPress?: () => void }>) => {
                alerts.said.push(title);
                if (body) alerts.said.push(body);
                for (const b of buttons ?? []) { if (b.text) alerts.said.push(b.text); alerts.buttons.push(b); }
            },
        },
        Linking: { openURL: async () => {}, openSettings: async () => {} },
        DeviceEventEmitter: { addListener: listener, emit() {} },
        AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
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
/** Where the screen sent the member (router.push), and which community it is on (utils/use-node-profile). */
const nav = vi.hoisted(() => ({ pushed: [] as unknown[] }));
const community = vi.hoisted(() => ({ profile: 'local' as string | null }));
vi.mock('../use-node-profile', () => ({ useNodeProfile: () => (community.profile ? { profile: community.profile, features: {} } : null) }));
vi.mock('expo-router', async () => {
    const { useEffect: effect } = await import('react');
    return {
        router: { push: (to: unknown) => { nav.pushed.push(to); }, navigate() {}, replace() {}, back() {}, setParams() {}, canGoBack: () => true },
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
vi.mock('expo-image', () => ({ Image: () => createElement('img') }));
vi.mock('expo-haptics', () => ({
    impactAsync: async () => {}, notificationAsync: async () => {}, selectionAsync: async () => {},
    ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' }, NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));
const clip = vi.hoisted(() => ({ text: '' }));
vi.mock('expo-clipboard', () => ({ hasStringAsync: async () => clip.text.length > 0, getStringAsync: async () => clip.text, setStringAsync: async () => true }));
/** The YouTube player's WebView: its props, so a test can say what the player sent. */
const webview = vi.hoisted(() => ({ props: null as null | Record<string, any> }));
vi.mock('react-native-webview', () => ({ WebView: (props: Record<string, any>) => { webview.props = props; return createElement('div', { 'data-webview': 'true' }); } }));
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children?: unknown }) => createElement('div', null, children as any),
}));
vi.mock('react-native-keyboard-controller', () => {
    const pass = ({ children }: { children?: unknown }) => createElement('div', null, children as any);
    return { KeyboardAvoidingView: pass, KeyboardAwareScrollView: pass, KeyboardController: { dismiss: async () => {} }, useKeyboardState: () => false };
});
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

/** The node: what each signed read and write answers, by path. `unsafe`: the paths the phone won't sign for, as
 *  utils/crypto.ts buildSignedHeaders refuses an address that isn't plain, before anything is sent (node-url.ts's
 *  UnsafeNodeAddressError, in its English). */
const node = vi.hoisted(() => ({ answers: new Map<string, { status: number; body: unknown }>(), sent: [] as Array<{ path: string; body: unknown }>, unsafe: new Set<string>() }));
vi.mock('../node-post', async () => {
    const { UnsafeNodeAddressError } = await import('../node-url');
    return {
        anchorUrl: async () => 'https://mullum.example',
        getCachedAnchorUrl: () => 'https://mullum.example',
        signedPost: async (_url: string, p: string, body: unknown) => {
            if (node.unsafe.has(p)) throw new UnsafeNodeAddressError();
            node.sent.push({ path: p, body });
            const a = node.answers.get(p) ?? { status: 200, body: {} };
            return { ok: a.status < 400, status: a.status, json: async () => a.body, text: async () => JSON.stringify(a.body) };
        },
    };
});
/** The platforms' sign-in, as utils/pulse-oauth.ts gives it: its refusals are English, as it writes them. */
const oauth = vi.hoisted(() => ({ refusal: null as null | string }));
vi.mock('../pulse-oauth', () => {
    class PulseOAuthError extends Error {
        constructor(readonly reason: string, message: string) { super(message); this.name = 'PulseOAuthError'; }
    }
    const refuse = async () => { throw new PulseOAuthError('account-mismatch', oauth.refusal ?? 'Connection was cancelled.'); };
    return {
        PulseOAuthError,
        fetchPulseOAuthConfig: async () => ({ tiktok: { enabled: true, clientKey: 'tk' }, instagram: { enabled: true, appId: 'ig' } }),
        getStoredOAuthToken: async (id: string) => (id === 'ch-ig' ? { channelId: id, platform: 'instagram', accessToken: 'x' } : null),
        restoreVerifiedBadge: async () => null,
        connectTikTokChannel: refuse,
        connectInstagramChannel: refuse,
        syncChannelVideos: async () => ({ synced: 0, deduplicated: 0 }),
        disconnectOAuthChannel: async () => ({}),
    };
});
/** The feed's reads and the card's report, as utils/pulse.ts gives them: its own English when they fail. */
/** `pages`: when set, the feed under All answers by cursor (the first page under ''), so a test can scroll it. `reads`: each
 *  read's cursor ('' for the first page), so a test can count what the screen asked for. `holding`: each read waits in
 *  `held` until the test answers it, so a test can choose the order answers come back in. */
type HeldRead = { category: string | undefined; answer: (page: { items: any[]; nextCursor: string | null }) => void };
const feed = vi.hoisted(() => ({ items: [] as any[], byCategory: new Map<string, any[]>(), fail: null as null | string, reportFails: null as null | string, pages: null as null | Map<string, { items: any[]; nextCursor: string | null }>, reads: [] as string[], holding: false, held: [] as HeldRead[] }));
vi.mock('../pulse', async (importOriginal) => {
    const real = await importOriginal<Record<string, any>>();
    return {
        ...real,
        fetchPulseFeed: async ({ category, cursor }: { category?: string; cursor?: string | null } = {}) => {
            feed.reads.push(cursor ?? '');
            if (feed.holding) return new Promise((answer) => { feed.held.push({ category, answer }); });
            if (feed.fail) throw new Error(feed.fail);
            if (!category && feed.pages) return feed.pages.get(cursor ?? '') ?? { items: [], nextCursor: null };
            return { items: category ? feed.byCategory.get(category) ?? [] : feed.items, nextCursor: null };
        },
        mutePulseItem: async () => {},
        reportPulseItem: async () => { if (feed.reportFails) throw new Error(feed.reportFails); },
    };
});

import { pseudoLocalise, setLanguage, type UiLang } from '@beanpool/core';
import { DrawnInLanguage, LanguageProvider } from '../../components/LanguageProvider';
import { LanguageRow } from '../../components/LanguagePicker';
import { resetPulseVideoPlayer } from '../pulse-video-player';
import { youtubePlayerErrorMessage } from '../youtube-embed';
import { UNSAFE_NODE_ADDRESS_MESSAGE } from '../node-url';
import ChannelsScreen from '../../app/channels';
import PulseScreen from '../../app/(tabs)/pulse';
import PulseIntakeScreen from '../../app/pulse-intake';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();

const CHANNELS = [
    { id: 'ch-yt', platform: 'youtube', url: 'https://youtube.com/@kofi.makes', handle: '@kofi.makes', category: 'food', isPrimaryVideo: true, supportsAutolist: true, oauthVerifiedAt: null, syndicateToNode: true },
    { id: 'ch-tt', platform: 'tiktok', url: 'https://tiktok.com/@kofi', handle: '@kofi', category: 'craft', isPrimaryVideo: false, supportsAutolist: false, oauthVerifiedAt: '2026-10-01T00:00:00.000Z', syndicateToNode: true },
    { id: 'ch-ig', platform: 'instagram', url: null, handle: '@kofi.pots', category: 'art', isPrimaryVideo: false, supportsAutolist: false, oauthVerifiedAt: null, syndicateToNode: false },
    { id: 'ch-web', platform: 'website', url: 'https://kofi.example', handle: null, category: 'other', isPrimaryVideo: false, supportsAutolist: false, oauthVerifiedAt: null, syndicateToNode: true },
    { id: 'ch-rss', platform: 'rss', url: 'https://kofi.example/feed', handle: null, category: 'learn', isPrimaryVideo: false, supportsAutolist: true, oauthVerifiedAt: null, syndicateToNode: true },
];
const NUDGES = [{ channelId: 'ch-yt', platform: 'youtube', handle: '@kofi.makes', newPostsCount: 3, currentCount: 12 }];
const CLIPPED = 'https://www.tiktok.com/@kofi/video/7';
const FEED = [
    { id: 'p1', ownerPubkey: ME.publicKey, callsign: 'Ana', avatarUrl: null, platform: 'youtube', category: 'food', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Planting garlic by the moon', thumbnailUrl: null, publishedAt: iso(now - 5 * 60_000), source: 'member', isVerified: true },
    { id: 'p2', ownerPubkey: 'kofi-key', callsign: 'Kofi', avatarUrl: null, platform: 'instagram', category: 'art', url: 'https://www.instagram.com/p/abc/', title: null, thumbnailUrl: null, publishedAt: iso(now - 9 * DAY), source: 'member', isVerified: false },
    { id: 'p3', ownerPubkey: 'echo-key', callsign: 'Valley Echo', avatarUrl: null, platform: 'rss', category: 'community', url: 'https://echo.example/story', title: 'Hall roof fixed', thumbnailUrl: null, publishedAt: iso(now - 3 * 3600_000), source: 'official', isVerified: false },
    { id: 'p4', ownerPubkey: 'daily-key', callsign: 'Daily Pulse', avatarUrl: null, platform: 'website', category: 'learn', url: null, title: 'On giving', thumbnailUrl: null, publishedAt: iso(now - 2 * DAY), source: 'member', isVerified: false },
];
const PREVIEW = { url: 'https://www.instagram.com/p/kiln/', title: 'Kiln firing at dawn', thumbnailUrl: null, platform: 'instagram', category: 'craft', isDuplicate: true, channelId: 'ch-ig' };
/** Local knowledge's card as the node sends it on a read with with=knowledge (core PulseKnowledgeCard; slice KP). */
const knowCard = (day: string, at: number, count: number, posts: Array<{ id: string; title: string; topic: string; line: string; by?: string | null }>) => ({
    id: `know_${day}`, ownerPubkey: '', callsign: '', avatarUrl: null, platform: 'beanpool', category: 'knowledge', url: null, title: posts[0].title,
    thumbnailUrl: null, publishedAt: iso(at), source: 'knowledge', isVerified: false,
    knowledge: { count, posts: posts.map((p) => ({ photo: null, gathered: false, ...p, by: p.by ?? null })) },
});
const KNOW_ONE = knowCard('2026-11-15', now - 2 * 3600_000, 1, [
    { id: 'kp-tip', title: 'How recycling works at the tip', topic: 'local-services', line: 'Open Saturdays from eight; bring your own bags.', by: 'Mira' },
]);
const KNOW_MANY = knowCard('2026-11-14', now - 26 * 3600_000, 8, [
    { id: 'kp-hours', title: 'Tip hours over the holidays', topic: 'local-services', line: 'Closed on the public holiday itself.' },
    { id: 'kp-creek', title: 'Water quality at the creek', topic: 'emergencies', line: 'After heavy rain, stay out for two days.' },
    { id: 'kp-tree', title: 'Who to call about a fallen tree', topic: 'good-to-know', line: 'On a road: the council line, any hour.' },
]);

/** A platform's brand: written as it is in every language. */
const BRANDS = ['YouTube', 'Instagram', 'TikTok', 'SoundCloud', 'Facebook'];
/** Everything members, platforms and the community wrote: shown as written, in every language. And one icon that
 *  Unicode counts as a letter (ℹ, the information sign). */
const OTHERS = [
    ...BRANDS, ...CHANNELS.flatMap((c) => [c.handle, c.url]), CLIPPED, ...FEED.flatMap((i) => [i.callsign, i.title, i.url]),
    PREVIEW.url, PREVIEW.title, ME.callsign, 'https://mullum.example', 'ℹ️',
    // What members wrote on Learn's pages, and the writer's name: shown as written.
    ...[KNOW_ONE, KNOW_MANY].flatMap((c) => c.knowledge.posts.flatMap((p) => [p.title, p.line, p.by])),
].filter((s): s is string => typeof s === 'string' && /\p{L}/u.test(s)).sort((a, b) => b.length - a.length);

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    alerts.said.length = 0;
    alerts.buttons.length = 0;
    params.now = {};
    nav.pushed.length = 0;
    community.profile = 'local';
    store.map.clear();
    clip.text = '';
    oauth.refusal = null;
    node.sent.length = 0;
    node.unsafe = new Set();
    node.answers = new Map([
        ['/api/channels/mine', { status: 200, body: { channels: CHANNELS } }],
        ['/api/member/pulse/nudges', { status: 200, body: { nudges: [] } }],
        ['/api/member/pulse/preview', { status: 200, body: { preview: PREVIEW } }],
    ]);
    feed.items = FEED;
    feed.byCategory = new Map();
    feed.pages = null;
    feed.reads = [];
    feed.holding = false;
    feed.held = [];
    list.onEndReached = null;
    list.onRefresh = null;
    feed.fail = null;
    feed.reportFails = null;
    webview.props = null;
    resetPulseVideoPlayer();
});
afterEach(() => { act(() => root.unmount()); host.remove(); setLanguage('en'); });

const settle = async (n = 8) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function renderIn(lang: UiLang, screen: unknown) {
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: lang }, screen as any) as any); });
    await settle();
}
const again = async (lang: UiLang, screen: unknown) => {
    act(() => root.unmount());
    root = createRoot(host);
    alerts.said.length = 0;
    await renderIn(lang, screen);
};
const click = async (el: Element | null | undefined, what: string) => {
    expect(el, what).toBeTruthy();
    await act(async () => { (el as HTMLElement).click(); });
    await settle(4);
};
const byLabel = (label: string) => host.querySelector(`[aria-label="${CSS.escape(label)}"]`);
const type = async (el: Element | null | undefined, text: string, what: string) => {
    expect(el, what).toBeTruthy();
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setValue.call(el, text); el!.dispatchEvent(new Event('input', { bubbles: true })); });
    await settle(2);
};
const buttonWithText = (text: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === text) ?? null;
const xx = pseudoLocalise;

/** Text with letters outside a pseudo-locale bracket, once what others wrote is taken out. */
function outsideBrackets(text: string | null | undefined): boolean {
    if (!text) return false;
    let rest = text;
    // Innermost first: a translated sentence can hold another as a value.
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
/** The nudges wait 1.2 s after the screen draws, so they never hold up the app's start. */
const nudgesAppear = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 1300)); }); await settle(); };

describe('Channels & Showcase in the pseudo-locale: every word on it came through t() (words S3f)', () => {
    it('the cards: how each keeps current, the local-feed switch, the category, connect / sync / share / make main / remove; the cross-post line', async () => {
        await renderIn('xx', createElement(ChannelsScreen));
        expect(host.textContent).toContain('@kofi.makes');
        expect(host.textContent).toContain(xx('You post video in more than one place. The feed uses your {platform} as the main one.').replace('{platform}', 'YouTube'));
        expect(host.textContent).toContain(xx('{listing} · main video channel').replace('{listing}', xx('Updates itself')));
        expect(host.textContent).toContain(xx('a tap per post'));
        expect(host.textContent).toContain(xx('shows as a card'));
        expect(host.textContent).toContain(xx('Reconnect to restore your verified badge'));
        expect(host.textContent).toContain(xx('Reconnect {platform}').replace('{platform}', 'Instagram'));
        expect(host.textContent).toContain(xx('Website'));
        expect(host.textContent).toContain(xx('Blog / RSS'));
        expect(byLabel(xx('Show {platform} on the local feed').replace('{platform}', 'TikTok'))).not.toBeNull();
        expect(bracketed()).toBeGreaterThan(20);
        expect(bypassing()).toEqual([]);
    });

    it('the category picker, the add form (its tiles, the example handle, the categories) and the bottom buttons', async () => {
        await renderIn('xx', createElement(ChannelsScreen));
        await click(byLabel(xx('Change the category for {platform}').replace('{platform}', 'YouTube')), 'Change');
        expect(byLabel(xx('Stop changing the category for {platform}').replace('{platform}', 'YouTube'))).not.toBeNull();
        expect(host.textContent).toContain(xx('{emoji} {label}').replace('{emoji}', '🔧').replace('{label}', xx('Repair & reuse')));
        expect(bypassing(), 'the picker').toEqual([]);
        await click(byLabel(xx('Add a channel')), 'Add a channel');
        expect(host.textContent).toContain(xx('Where do you post?'));
        expect(host.querySelector('input')!.getAttribute('placeholder')).toBe(xx('youtube.com/@you'));
        expect(byLabel(xx('{platform}, {listing}').replace('{platform}', 'Facebook').replace('{listing}', xx('a tap per post')))).not.toBeNull();
        expect(bypassing(), 'the add form').toEqual([]);
    });

    it('the alerts: remove, disconnect; a refused connect from utils/pulse-oauth.ts, in the member\'s language with the platform and handle as written', async () => {
        oauth.refusal = 'The Instagram account you signed in to is not @kofi.pots. Sign in to that account and connect again.';
        await renderIn('xx', createElement(ChannelsScreen));
        await click(byLabel(xx('Remove {platform}').replace('{platform}', xx('Website'))), 'Remove');
        expect(alerts.said).toContain(xx('{channel} will no longer appear on your profile.').replace('{channel}', xx('Website')));
        await click(byLabel(xx('Disconnect {platform} account').replace('{platform}', 'TikTok')), 'Disconnect');
        expect(alerts.said).toContain(xx('Disconnect {platform}?').replace('{platform}', 'TikTok'));
        await click(buttonWithText(xx('Reconnect {platform}').replace('{platform}', 'Instagram')), 'Reconnect Instagram');
        expect(host.textContent).toContain(xx('The {platform} account you signed in to is not {handle}. Sign in to that account and connect again.')
            .replace('{platform}', 'Instagram').replace('{handle}', '@kofi.pots'));
        expect(bypassing()).toEqual([]);
    });

    it('the clipboard and new-posts nudges', async () => {
        clip.text = CLIPPED;
        node.answers.set('/api/member/pulse/nudges', { status: 200, body: { nudges: NUDGES } });
        await renderIn('xx', createElement(ChannelsScreen));
        await nudgesAppear();
        expect(host.textContent).toContain(xx('Link from Clipboard'));
        expect(host.textContent).toContain(xx('Found a link to your {platform} channel. Would you like to share it to The Pulse?').replace('{platform}', 'TikTok'));
        expect(host.textContent).toContain(xx("You've posted {n} new things on {platform} since your last visit.").replace('{n}', '3').replace('{platform}', 'YouTube'));
        expect(bypassing()).toEqual([]);
    });

    it('an address the phone won\'t sign for (node-url.ts), in the member\'s language wherever the screen says so: the list, adding, a change, a removal', async () => {
        const refused = xx(UNSAFE_NODE_ADDRESS_MESSAGE);
        node.unsafe = new Set(['/api/channels/mine']);
        await renderIn('xx', createElement(ChannelsScreen));
        expect(host.textContent, 'the list').toContain(refused);
        expect(bypassing(), 'the list').toEqual([]);

        node.unsafe = new Set(['/api/member/channels']);
        await again('xx', createElement(ChannelsScreen));
        await click(byLabel(xx('Add a channel')), 'Add a channel');
        await type(byLabel(xx('Your link or handle')), 'youtube.com/@kofi.sings', 'the link');
        await click(byLabel(xx('Food & growing')), 'Food & growing');
        expect(host.textContent).not.toContain(refused);
        await click(byLabel(xx('Add channel')), 'Add channel');
        expect(host.textContent, 'adding').toContain(refused);
        expect(bypassing(), 'adding').toEqual([]);

        node.unsafe = new Set(['/api/member/channels/ch-yt']);
        await again('xx', createElement(ChannelsScreen));
        await click(byLabel(xx('Change the category for {platform}').replace('{platform}', 'YouTube')), 'Change');
        expect(host.textContent).not.toContain(refused);
        await click(byLabel(xx('Art & music')), 'Art & music');
        expect(host.textContent, 'a change').toContain(refused);
        expect(bypassing(), 'a change').toEqual([]);

        node.unsafe = new Set(['/api/member/channels/ch-web/delete']);
        await again('xx', createElement(ChannelsScreen));
        alerts.buttons.length = 0;
        await click(byLabel(xx('Remove {platform}').replace('{platform}', xx('Website'))), 'Remove');
        expect(host.textContent).not.toContain(refused);
        const confirm = alerts.buttons.find((b) => b.text === xx('Remove'));
        expect(confirm?.onPress, 'the alert\'s Remove').toBeTruthy();
        await act(async () => { await confirm!.onPress!(); });
        await settle(4);
        expect(host.textContent, 'a removal').toContain(refused);
        expect(bypassing(), 'a removal').toEqual([]);
    });

    it('no channels yet, and a list the node would not give', async () => {
        node.answers.set('/api/channels/mine', { status: 200, body: { channels: [] } });
        await renderIn('xx', createElement(ChannelsScreen));
        expect(host.textContent).toContain(xx('Already posting your work somewhere?'));
        expect(bypassing(), 'empty').toEqual([]);
        node.answers.set('/api/channels/mine', { status: 500, body: {} });
        await again('xx', createElement(ChannelsScreen));
        expect(host.textContent).toContain(xx('Could not load your channels.'));
        expect(bypassing(), 'error').toEqual([]);
    });
});

describe('the Pulse tab in the pseudo-locale (words S3f)', () => {
    it('the switch, the subtitle, the chips; each card\'s source, age, category and links; a post\'s title and its author as written', async () => {
        await renderIn('xx', createElement(PulseScreen));
        expect(host.textContent).toContain('Planting garlic by the moon');
        expect(host.textContent).toContain(xx('What your neighbours are creating and sharing'));
        expect(host.textContent).toContain(xx('{n}m ago').replace('{n}', '5'));
        expect(host.textContent).toContain(xx('View post on {platform}').replace('{platform}', 'Instagram'));
        // A post with no link: its title as written, and no footer under it (the Daily Pulse's "Daily Reflection" line is gone).
        expect(host.textContent).toContain('On giving');
        expect(host.textContent).not.toContain(xx('🌱 Daily Reflection'));
        expect(byLabel(xx('Neighbours feed, {n} items').replace('{n}', '3'))).not.toBeNull();
        expect(byLabel(xx('Category: {category}').replace('{category}', xx('Food & growing')))).not.toBeNull();
        expect(bracketed()).toBeGreaterThan(15);
        expect(bypassing()).toEqual([]);
    });

    it('the Local lane, the report box and a refused report, hiding your own post', async () => {
        await renderIn('xx', createElement(PulseScreen));
        await click(byLabel(xx('Local feed, {n} item').replace('{n}', '1')), 'Local');
        expect(host.textContent).toContain(xx('\u{1F4F0} Local source'));
        expect(host.textContent).toContain(xx('News and notices from around the shire'));
        expect(bypassing(), 'local').toEqual([]);
        await click(byLabel(xx('Neighbours feed')) ?? byLabel(xx('Neighbours feed, {n} items').replace('{n}', '3')), 'Neighbours');
        feed.reportFails = 'Failed to report item (429)';
        await click(byLabel(xx('Report this post')), 'Report this post');
        expect(host.textContent).toContain(xx('Report this post — why?'));
        expect(host.textContent).toContain(xx('Spam or scam'));
        await click(buttonWithText(xx('Spam or scam')), 'Spam or scam');
        expect(host.textContent).toContain(xx('✓ {reason}').replace('{reason}', xx('Spam or scam')));
        await click(buttonWithText(xx('Submit report')), 'Submit report');
        expect(alerts.said).toContain(xx('Failed to report item ({status})').replace('{status}', '429'));
        await click(byLabel(xx('Hide this item from feed')), 'Hide');
        expect(alerts.said).toContain(xx('"{title}" will no longer be visible to your neighbours on the community feed.').replace('{title}', 'Planting garlic by the moon'));
        expect(bypassing()).toEqual([]);
    });

    // Sweep B17 (P38): Delete on your own post, as the web has it, through the real utils/pulse deletePulseItem.
    it('deleting your own post: the web\'s words, one Delete sent for two quick taps, the post leaves; refused, it comes back', async () => {
        const title = 'Planting garlic by the moon';
        const deletes = () => node.sent.filter((s) => s.path.endsWith('/delete'));
        await renderIn('xx', createElement(PulseScreen));
        expect(host.querySelectorAll(`[aria-label="${CSS.escape(xx('Delete this post'))}"]`)).toHaveLength(1);
        alerts.said.length = 0;
        alerts.buttons.length = 0;
        await click(byLabel(xx('Delete this post')), 'Delete');
        await click(byLabel(xx('Delete this post')), 'Delete, again before answering');
        expect(alerts.said).toEqual([
            xx('Delete this post?'), xx('"{title}" will be permanently removed from The Pulse.').replace('{title}', title), xx('Cancel'), xx('Delete permanently'),
        ]);
        expect(bypassing()).toEqual([]);
        await act(async () => { alerts.buttons.find((b) => b.text === xx('Delete permanently'))!.onPress!(); });
        await settle();
        expect(deletes()).toEqual([{ path: '/api/member/pulse/items/p1/delete', body: {} }]);
        expect(host.textContent).not.toContain(title);

        // Refused by the node with no words of its own: back in its place, and the phone's line in the member's language.
        node.answers.set('/api/member/pulse/items/p1/delete', { status: 500, body: {} });
        await again('xx', createElement(PulseScreen));
        alerts.buttons.length = 0;
        await click(byLabel(xx('Delete this post')), 'Delete');
        await act(async () => { alerts.buttons.find((b) => b.text === xx('Delete permanently'))!.onPress!(); });
        await settle();
        expect(deletes()).toHaveLength(2);
        expect(host.textContent).toContain(title);
        expect(host.textContent).toContain(xx('Failed to delete item ({status})').replace('{status}', '500'));
        expect(bypassing()).toEqual([]);
    });

    it('a YouTube card playing here: starting, and the player\'s error with the way out to YouTube', async () => {
        await renderIn('xx', createElement(PulseScreen));
        await click(host.querySelector(`[aria-label^="${CSS.escape(xx('Play {post}').slice(0, 4))}"]`), 'Play');
        expect(host.textContent).toContain(xx('Starting video…'));
        expect(webview.props).not.toBeNull();
        await act(async () => { webview.props!.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'error', code: 100 }) } }); });
        await settle();
        expect(host.textContent).toContain(xx('This video is private, or it has been taken down.'));
        expect(host.textContent).toContain(xx('Open on {platform} ↗').replace('{platform}', 'YouTube'));
        expect(bypassing()).toEqual([]);
        // Every line the player can say, translated.
        setLanguage('xx');
        for (const code of [-1, 2, 5, 100, 101, 150, 153, 999]) expect(youtubePlayerErrorMessage(code)).toMatch(/^\[.*\]$/su);
    });

    it('the empty lanes and categories, and a feed that would not load', async () => {
        await renderIn('xx', createElement(PulseScreen));
        await click(byLabel(xx('How it works feed')), 'How it works');
        expect(host.textContent).toContain(xx('No videos here yet'));
        expect(bypassing(), 'learn').toEqual([]);

        await again('xx', createElement(PulseScreen));
        await click(byLabel(xx('Art & music')), 'Art & music');
        expect(host.textContent).toContain(xx('No posts in this category yet'));
        expect(bypassing(), 'a category').toEqual([]);

        feed.items = [];
        await again('xx', createElement(PulseScreen));
        expect(host.textContent).toContain(xx('Nothing new this week.'));
        expect(bypassing(), 'quiet').toEqual([]);

        feed.fail = 'Failed to load feed page (503)';
        await again('xx', createElement(PulseScreen));
        expect(host.textContent).toContain(xx('Failed to load feed page ({status})').replace('{status}', '503'));
        expect(host.textContent).toContain(xx('Retry'));
        expect(bypassing(), 'error').toEqual([]);
    });

    // Sweep S14, as the web's: a page that did not come back is said at the foot of the list with Retry, never only logged.
    it('scrolling on when the next page does not come back: said with Retry, and Retry reads it', async () => {
        feed.pages = new Map([
            ['', { items: FEED, nextCursor: 'c1' }],
            ['c1', { items: [], nextCursor: null }],
        ]);
        await renderIn('xx', createElement(PulseScreen));
        expect(list.onEndReached, 'the list scrolls on').toBeTruthy();
        feed.fail = 'Network request failed';
        await act(async () => { await list.onEndReached!(); });
        await settle();
        const said = host.querySelector('[data-testid="pulse-more-failed"]');
        expect(said?.textContent).toContain(xx("Couldn't load more posts."));
        expect(bypassing(), 'the foot of the list').toEqual([]);
        feed.fail = null;
        await click(Array.from(said!.querySelectorAll('button')).find((b) => b.textContent === xx('Retry')), 'Retry');
        expect(host.querySelector('[data-testid="pulse-more-failed"]')).toBeNull();
    });

    // Review of #3462: the footer's height changes when the line shows, and the list calls onEndReached again at once. The
    // end of the list doesn't ask again after a failure, so the line stays to be read and Retry is the one way to ask.
    it('after a next page that did not come back, the end of the list asks no more: the line stays until Retry', async () => {
        feed.pages = new Map([
            ['', { items: FEED, nextCursor: 'c1' }],
            ['c1', { items: [], nextCursor: null }],
        ]);
        await renderIn('xx', createElement(PulseScreen));
        feed.fail = 'Network request failed';
        await act(async () => { await list.onEndReached!(); });
        await settle();
        const asked = feed.reads.length;
        for (let i = 0; i < 3; i++) { await act(async () => { await list.onEndReached!(); }); await settle(2); }
        expect(feed.reads.length, 'reads after the failure line showed').toBe(asked);
        expect(host.querySelector('[data-testid="pulse-more-failed"]')?.textContent).toContain(xx("Couldn't load more posts."));
        expect(host.querySelector('[data-spinner]'), 'no spinner in its place').toBeNull();
    });

    // Sonnet on #3462, as the web's: a check on the chip alone let an old read through when the member went to chip B and back
    // to A while A's pull-to-refresh was still reading. Each read now carries its number, and only the newest one is shown.
    it('chip B, then back to All while All\'s pull-to-refresh still reads: only the newest read shows', async () => {
        await renderIn('en', createElement(PulseScreen));
        expect(host.textContent).toContain('Planting garlic by the moon');
        feed.holding = true;
        await act(async () => { void list.onRefresh!(); });
        await click(byLabel('Art & music'), 'Art & music');
        await click(byLabel('All categories'), 'All categories');
        expect(feed.held.map((r) => r.category ?? 'all'), 'the refresh, chip B, All again').toEqual(['all', 'art', 'all']);
        const post = (id: string, title: string) => ({ ...FEED[0], id, title });
        await act(async () => { feed.held[0].answer({ items: [post('old', 'The old refresh, late')], nextCursor: null }); });
        await settle();
        expect(host.textContent).not.toContain('The old refresh, late');
        await act(async () => { feed.held[1].answer({ items: [post('b', 'From chip B')], nextCursor: null }); });
        await settle();
        expect(host.textContent).not.toContain('From chip B');
        await act(async () => { feed.held[2].answer({ items: [post('fresh', 'All, read again')], nextCursor: null }); });
        await settle();
        expect(host.textContent).toContain('All, read again');
        expect(host.textContent).not.toContain('The old refresh, late');
    });

    // Review of #3462: a pull-to-refresh that came back is the list now, so an earlier Load more's failure is not said under
    // it. Offline, the first page comes back empty with no cursor (utils/pulse offlineFeed), where Retry could do nothing.
    it.each([
        { name: 'offline: the first page comes back empty, with no next page', first: { items: [] as any[], nextCursor: null } },
        { name: 'back online: the first page comes back with its posts and a next page', first: { items: FEED, nextCursor: 'c1' } },
    ])('a pull-to-refresh that comes back clears an earlier "Couldn\'t load more posts." ($name)', async ({ first }) => {
        feed.pages = new Map([
            ['', { items: FEED, nextCursor: 'c1' }],
            ['c1', { items: [], nextCursor: null }],
        ]);
        await renderIn('xx', createElement(PulseScreen));
        feed.fail = 'Network request failed';
        await act(async () => { await list.onEndReached!(); });
        await settle();
        expect(host.querySelector('[data-testid="pulse-more-failed"]'), 'the line shows first').toBeTruthy();
        feed.fail = null;
        feed.pages.set('', first);
        expect(list.onRefresh, 'the list pulls to refresh').toBeTruthy();
        await act(async () => { await list.onRefresh!(); });
        await settle();
        expect(host.querySelector('[data-testid="pulse-more-failed"]')).toBeNull();
    });
});

describe('Add to Pulse in the pseudo-locale (words S3f)', () => {
    it('with no channels yet', async () => {
        node.answers.set('/api/channels/mine', { status: 200, body: { channels: [] } });
        await renderIn('xx', createElement(PulseIntakeScreen));
        expect(host.textContent).toContain(xx('No Channels Connected'));
        expect(host.querySelector('input')!.getAttribute('placeholder')).toBe(xx('https://instagram.com/p/... or tiktok.com/...'));
        expect(bypassing()).toEqual([]);
    });

    it('a shared link: the pickers, the preview card of a post already on Pulse, and the check before sending', async () => {
        params.now = { url: encodeURIComponent(PREVIEW.url) };
        await renderIn('xx', createElement(PulseIntakeScreen));
        expect(host.textContent).toContain(PREVIEW.title);
        expect(host.textContent).toContain(xx('Already published to Pulse. Submitting will update the title or category.'));
        expect(host.textContent).toContain(xx('Update on Pulse'));
        expect(byLabel(xx('Preview of {platform} post: {title}').replace('{platform}', 'Instagram').replace('{title}', PREVIEW.title))).not.toBeNull();
        expect(bypassing(), 'the preview').toEqual([]);
        await click(byLabel(xx('Publish to Pulse')), 'Publish to Pulse');
        expect(host.textContent).toContain(xx('Excluded from this publish'));
        await click(byLabel(xx('Share to Pulse')), 'Share to Pulse');
        expect(host.textContent).toContain(xx('Review toggle is currently opted out. Toggle "Publish to Pulse" to submit.'));
        expect(bypassing(), 'opted out').toEqual([]);
    });

    it('an address the phone won\'t sign for (node-url.ts), in the member\'s language: loading the channels, the preview, sending', async () => {
        const refused = xx(UNSAFE_NODE_ADDRESS_MESSAGE);
        node.unsafe = new Set(['/api/channels/mine']);
        await renderIn('xx', createElement(PulseIntakeScreen));
        expect(host.textContent, 'the channels').toContain(refused);
        expect(bypassing(), 'the channels').toEqual([]);

        node.unsafe = new Set(['/api/member/pulse/preview']);
        params.now = { url: encodeURIComponent(PREVIEW.url) };
        await again('xx', createElement(PulseIntakeScreen));
        expect(host.textContent, 'the preview').toContain(refused);
        expect(bypassing(), 'the preview').toEqual([]);

        node.unsafe = new Set(['/api/member/pulse/submit']);
        await again('xx', createElement(PulseIntakeScreen));
        expect(host.textContent).toContain(PREVIEW.title);
        expect(host.textContent).not.toContain(refused);
        await click(byLabel(xx('Share to Pulse')), 'Share to Pulse');
        expect(host.textContent, 'sending').toContain(refused);
        expect(bypassing(), 'sending').toEqual([]);
    });
});

describe('in English nothing is bracketed, and the words are as they were', () => {
    it('Channels', async () => {
        clip.text = CLIPPED;
        node.answers.set('/api/member/pulse/nudges', { status: 200, body: { nudges: NUDGES } });
        await renderIn('en', createElement(ChannelsScreen));
        await nudgesAppear();
        expect(bracketed()).toBe(0);
        expect(host.textContent).toContain('You post video in more than one place. The feed uses your YouTube as the main one.');
        expect(host.textContent).toContain('Updates itself · main video channel');
        expect(host.textContent).toContain('a tap per post');
        expect(host.textContent).toContain('🌐 Website');
        expect(host.textContent).toContain('Reconnect Instagram');
        expect(host.textContent).toContain("You've posted 3 new things on YouTube since your last visit.");
        expect(host.textContent).toContain('Found a link to your TikTok channel. Would you like to share it to The Pulse?');
        expect(byLabel('Show TikTok on the local feed')).not.toBeNull();
        await click(byLabel('Remove Blog / RSS'), 'Remove');
        expect(alerts.said).toEqual(['Remove this channel?', 'Blog / RSS will no longer appear on your profile.', 'Keep it', 'Remove']);
    });

    it('the Pulse tab', async () => {
        await renderIn('en', createElement(PulseScreen));
        expect(bracketed()).toBe(0);
        expect(host.textContent).toContain('5m ago');
        expect(host.textContent).toContain('View post on Instagram');
        expect(host.textContent).toContain('Open on YouTube ↗');
        expect(byLabel('Neighbours feed, 3 items')).not.toBeNull();
        expect(byLabel('Local feed, 1 item')).not.toBeNull();
        expect(byLabel('Play Planting garlic by the moon by Ana on YouTube, verified creator')).not.toBeNull();
        // "on YouTube" once (sweep A22): this line pinned the label that said it twice.
        expect(byLabel('Open Planting garlic by the moon on YouTube')).not.toBeNull();
        expect(byLabel('Category: Food & growing')).not.toBeNull();
        expect(host.textContent).toContain('🌱 Food & growing');
    });

    it('Add to Pulse', async () => {
        params.now = { url: encodeURIComponent(PREVIEW.url) };
        await renderIn('en', createElement(PulseIntakeScreen));
        expect(bracketed()).toBe(0);
        expect(host.textContent).toContain('Share a single post or video from your external channels to your local community feed.');
        expect(host.textContent).toContain('Instagram · @kofi.pots');
        expect(host.textContent).toContain('Making & craft');
        expect(host.textContent).toContain('Update on Pulse');
    });
});

// ── 320 dp with text at 1.3×: longer languages never push words past an edge (checked with the pseudo-locale) ─────────
const FLOOR = 320;
const SCALE = 1.3;
const glyphEm = (c: string) => (/\p{M}/u.test(c) || /[\uFE0F\u200B\u200C\u200D]/.test(c) ? 0 : /\p{Extended_Pictographic}/u.test(c) ? 1.25 : 0.62);
const widthOf = (text: string, px: number) => Array.from(text).reduce((w, c) => w + glyphEm(c) * px, 0);

describe('Channels and the Pulse at 320 dp with 1.3× text, in the pseudo-locale', () => {
    it('the Pulse lane switch: each name in its third on one line or two, shrinking 15 % at most; its count on the corner, not beside it', async () => {
        await renderIn('xx', createElement(PulseScreen));
        const labels = Array.from(host.querySelectorAll('[role="radio"] > span[data-shrinks]'));
        expect(labels.length).toBe(3);
        // 16 dp gutters, 3 dp padding and gaps, 4 dp padding in each tab.
        const third = (FLOOR - 32 - 6 - 6) / 3 - 8;
        for (const label of labels) {
            const lines = label.textContent!.trim().includes(' ') ? 2 : 1;
            expect(label.getAttribute('data-lines'), label.textContent!).toBe(String(lines));
            const min = Number(label.getAttribute('data-min-scale'));
            expect(min).toBe(0.85);
            // Narrow and text-scaled: the emoji gives the name its room.
            expect(label.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
        }
    });

    it('the rows that hold words and buttons wrap or give way: the Channels header, each card\'s buttons, the nudges\' buttons; a label beside a switch shrinks', async () => {
        node.answers.set('/api/member/pulse/nudges', { status: 200, body: { nudges: NUDGES } });
        await renderIn('xx', createElement(ChannelsScreen));
        await nudgesAppear();
        expect(byLabel(xx('Go back'))!.parentElement!.getAttribute('data-wrap')).toBe('wrap');
        const rows = (label: string) => Array.from(host.querySelectorAll(`[aria-label="${CSS.escape(label)}"]`)).map((b) => b.parentElement!);
        for (const row of rows(xx('Remove {platform}').replace('{platform}', 'YouTube'))) expect(row.getAttribute('data-wrap')).toBe('wrap');
        for (const row of rows(xx('Share to Pulse'))) expect(row.getAttribute('data-wrap')).toBe('wrap');
        const switchRow = byLabel(xx('Show {platform} on the local feed').replace('{platform}', 'YouTube'))!.parentElement!;
        expect(switchRow.querySelector('span')!.getAttribute('data-flex-shrink')).toBe('1');
    });

    it('Add to Pulse\'s title shrinks between Back and the spacer rather than pushing past the edge', async () => {
        await renderIn('xx', createElement(PulseIntakeScreen));
        const title = Array.from(host.querySelectorAll('span')).find((s) => s.textContent === xx('Add to Pulse'))!;
        expect(title.getAttribute('data-lines')).toBe('1');
        expect(title.getAttribute('data-shrinks')).toBe('true');
        expect(title.getAttribute('data-flex-shrink')).toBe('1');
    });
});

// DESIGN-pulse-home-fable.md §3.2, §3.4, §3.8 (P2; Marty's picks of 14 Nov 2026): one obvious add button, Your channels in the
// title row, a quiet week that asks nothing and points at the Learn lane, and no Add to Pulse on the worldwide community.
describe('the Pulse page: one add button, Your channels, a quiet week (P2)', () => {
    const adds = () => Array.from(host.querySelectorAll('[aria-label="Add to Pulse"]'));

    it('the page draws one add button, bottom right, opening the add screen; the title row says Your channels', async () => {
        await renderIn('en', createElement(PulseScreen));
        expect(adds()).toHaveLength(1);
        expect(adds()[0].getAttribute('data-testid')).toBe('pulse-add');
        expect(host.textContent).not.toContain('+ Channels');
        await click(adds()[0], 'Add to Pulse');
        expect(nav.pushed.at(-1)).toBe('/pulse-intake');
        await click(buttonWithText('Your channels'), 'Your channels');
        expect(nav.pushed.at(-1)).toBe('/channels');
    });

    it('a quiet week: two plain sentences, the add button in the middle (still the only one), and the Learn line', async () => {
        feed.items = [];
        await renderIn('en', createElement(PulseScreen));
        expect(host.textContent).toContain('Nothing new this week.');
        expect(host.textContent).toContain('Have a video, a song, a blog or photos of your own? Add a link and your neighbours see it here.');
        // The lane is How it works now (amended §2.1, Marty's Question 3): the line names it as its tab reads, as the web's does.
        expect(host.textContent).toContain('Nothing to add? Tap How it works for short videos about BeanPool.');
        expect(host.textContent).not.toContain('Learn lane');
        expect(host.textContent).not.toContain('The Pulse is quiet right now');
        expect(host.textContent).not.toContain('once syndicated');
        expect(adds()).toHaveLength(1);
        expect(adds()[0].getAttribute('data-testid')).toBe('pulse-add-quiet');
        await click(adds()[0], 'Add to Pulse');
        expect(nav.pushed.at(-1)).toBe('/pulse-intake');
    });

    it('on the worldwide community: no Add to Pulse at all, and a quiet week leads to the Learn lane', async () => {
        community.profile = 'global';
        await renderIn('en', createElement(PulseScreen));
        expect(adds()).toHaveLength(0);
        expect(buttonWithText('Your channels')).not.toBeNull();

        feed.items = [];
        await again('en', createElement(PulseScreen));
        expect(adds()).toHaveLength(0);
        expect(host.textContent).toContain('Nothing new this week.');
        expect(host.textContent).toContain('Tap How it works for short videos about BeanPool.');
        expect(host.textContent).not.toContain('Learn lane');
        expect(host.textContent).not.toContain('Add a link');
    });

    it('a feed that would not load says so and Retry, never "Nothing new this week": that would be a guess', async () => {
        feed.items = [];
        feed.fail = 'Failed to load feed page (503)';
        await renderIn('en', createElement(PulseScreen));
        expect(host.textContent).toContain('Failed to load feed page (503)');
        expect(host.textContent).not.toContain('Nothing new this week.');
        // The add button stays where it always is: adding does not need the feed.
        expect(adds()).toHaveLength(1);
        expect(adds()[0].getAttribute('data-testid')).toBe('pulse-add');
    });

    it('in the pseudo-locale every new word came through t(), on a local community and the worldwide one', async () => {
        await renderIn('xx', createElement(PulseScreen));
        expect(host.textContent).toContain(xx('Your channels'));
        expect(byLabel(xx('Add to Pulse'))).not.toBeNull();
        expect(bypassing(), 'local').toEqual([]);
        feed.items = [];
        await again('xx', createElement(PulseScreen));
        expect(host.textContent).toContain(xx('Nothing new this week.'));
        expect(bypassing(), 'quiet').toEqual([]);
        community.profile = 'global';
        await again('xx', createElement(PulseScreen));
        expect(host.textContent).toContain(xx('Tap {chip} for short videos about BeanPool.').replace('{chip}', xx('How it works')));
        expect(bypassing(), 'global quiet').toEqual([]);
    });
});

// DESIGN-local-knowledge-amend-fable.md §2.12, §3.8 (slice KP): the node's knowledge card is drawn by PulseKnowledgeCard, never
// by the creator's card: a 📖 head, no face, no ⚑, no Hide, rows that open the page in the app, and "Open Learn ›".
describe("the Pulse: Local knowledge's card (KP)", () => {
    const cardOf = (item: { id: string }) => host.querySelector(`[data-testid="pulse-knowledge-${item.id}"]`);
    const POST = (id: string) => ({ pathname: '/post/[id]', params: { id, kind: 'knowledge' } });

    it('one page, between two creators\' cards: its own card, no face, no ⚑, no Hide, no link out; the card opens the page and the foot opens Learn', async () => {
        feed.items = [FEED[0], KNOW_ONE, FEED[1]];
        await renderIn('en', createElement(PulseScreen));
        const card = cardOf(KNOW_ONE)!;
        expect(card, 'the knowledge card').not.toBeNull();
        // Between the two creators' cards, in the order the node sent.
        const text = host.textContent!;
        expect(text.indexOf('Planting garlic by the moon')).toBeLessThan(text.indexOf('How recycling works at the tip'));
        expect(text.indexOf('How recycling works at the tip')).toBeLessThan(text.indexOf('View post on Instagram'));
        expect(card.textContent).toContain('New local knowledge');
        expect(card.textContent).toContain('2h ago');
        expect(card.textContent).toContain('How recycling works at the tip');
        expect(card.textContent).toContain('Open Saturdays from eight; bring your own bags.');
        expect(card.textContent).toContain('by Mira');
        expect(card.textContent).toContain('Open Learn ›');
        // Nothing of the creator's card: no face, no report, no hide, no platform, no way out of the app.
        expect(card.querySelector('[data-avatar]')).toBeNull();
        expect(card.textContent).not.toMatch(/⚑|Hide|Open on|YouTube|beanpool/);
        expect(card.querySelector('[aria-label="Report this post"]')).toBeNull();
        expect(host.querySelectorAll('[aria-label="Report this post"]')).toHaveLength(1);
        expect(host.querySelectorAll('[aria-label="Hide this item from feed"]')).toHaveLength(1);
        await click(byLabel('New local knowledge: How recycling works at the tip. Opens it in Learn.'), 'the card');
        expect(nav.pushed.at(-1)).toEqual(POST('kp-tip'));
        await click(card.querySelector('[aria-label="Open Learn"]'), 'Open Learn');
        expect(nav.pushed.at(-1)).toBe('/learn');
    });

    it('a single page gathered with the assistant names nobody, even with a name on the wire', async () => {
        const gathered = knowCard('2026-11-15', now - 2 * 3600_000, 1, KNOW_ONE.knowledge.posts.map((p) => ({ ...p })));
        gathered.knowledge.posts[0].gathered = true;
        feed.items = [gathered];
        await renderIn('en', createElement(PulseScreen));
        expect(cardOf(gathered)!.textContent).toContain('How recycling works at the tip');
        expect(cardOf(gathered)!.textContent).not.toContain('Mira');
    });

    it('several the same day: "{n} new in Local knowledge", the first three titles each opening its page, "and {n} more ›" and the foot to Learn; nobody named', async () => {
        feed.items = [FEED[0], KNOW_MANY, FEED[1]];
        await renderIn('en', createElement(PulseScreen));
        const card = cardOf(KNOW_MANY)!;
        expect(card).not.toBeNull();
        expect(card.textContent).toContain('8 new in Local knowledge');
        expect(card.textContent).toContain('1d ago');
        for (const p of KNOW_MANY.knowledge.posts) expect(card.textContent).toContain(p.title);
        expect(card.textContent).toContain('and 5 more ›');
        expect(card.textContent).not.toContain('by ');
        expect(card.textContent).not.toContain('New local knowledge');
        await click(byLabel('8 new in Local knowledge. Opens Learn.'), 'the head');
        expect(nav.pushed.at(-1)).toBe('/learn');
        await click(byLabel('Local knowledge: Water quality at the creek'), 'a row');
        expect(nav.pushed.at(-1)).toEqual(POST('kp-creek'));
        await click(byLabel('5 more in Learn'), 'and 5 more');
        expect(nav.pushed.at(-1)).toBe('/learn');
        await click(card.querySelector('[aria-label="Open Learn"]'), 'Open Learn');
        expect(nav.pushed.at(-1)).toBe('/learn');
    });

    it('in the pseudo-locale every word on the card came through t(), one page and several', async () => {
        feed.items = [FEED[0], KNOW_ONE, FEED[1], KNOW_MANY];
        await renderIn('xx', createElement(PulseScreen));
        expect(cardOf(KNOW_ONE)!.textContent).toContain(xx('New local knowledge'));
        expect(cardOf(KNOW_ONE)!.textContent).toContain(xx('by {name}').replace('{name}', 'Mira'));
        expect(cardOf(KNOW_ONE)!.textContent).toContain(xx('Open Learn ›'));
        expect(byLabel(xx('New local knowledge: {title}. Opens it in Learn.').replace('{title}', 'How recycling works at the tip'))).not.toBeNull();
        expect(cardOf(KNOW_MANY)!.textContent).toContain(xx('{n} new in Local knowledge').replace('{n}', '8'));
        expect(cardOf(KNOW_MANY)!.textContent).toContain(xx('and {n} more ›').replace('{n}', '5'));
        expect(byLabel(xx('{n} new in Local knowledge. Opens Learn.').replace('{n}', '8'))).not.toBeNull();
        expect(byLabel(xx('Local knowledge: {title}').replace('{title}', 'Tip hours over the holidays'))).not.toBeNull();
        expect(byLabel(xx('{n} more in Learn').replace('{n}', '5'))).not.toBeNull();
        expect(byLabel(xx('Open Learn'))).not.toBeNull();
        expect(bypassing()).toEqual([]);
    });

    it("scrolling on: a day's card that comes again on a later page (its newest page taken down) is one card, the newest copy", async () => {
        const before = knowCard('2026-11-14', now - 26 * 3600_000, 2, KNOW_MANY.knowledge.posts.slice(0, 2));
        const after = knowCard('2026-11-14', now - 30 * 3600_000, 1, KNOW_MANY.knowledge.posts.slice(1, 2));
        feed.pages = new Map([
            ['', { items: [FEED[0], before, FEED[1]], nextCursor: 'c1' }],
            ['c1', { items: [after, FEED[3]], nextCursor: null }],
        ]);
        await renderIn('en', createElement(PulseScreen));
        expect(cardOf(before)!.textContent).toContain('Tip hours over the holidays');
        expect(list.onEndReached, 'the list scrolls on').toBeTruthy();
        await act(async () => { await list.onEndReached!(); });
        await settle();
        expect(host.textContent).toContain('On giving');
        expect(host.querySelectorAll('[data-testid="pulse-knowledge-know_2026-11-14"]')).toHaveLength(1);
        const card = cardOf(before)!;
        expect(card.textContent).toContain('Water quality at the creek');
        expect(card.textContent).not.toContain('Tip hours over the holidays');
        expect(card.textContent).toContain('New local knowledge');
    });

    it('at 320 dp with 1.3× text: the head\'s words wrap beside the 📖 tile and the topic chip gives way to its picture', async () => {
        feed.items = [KNOW_ONE];
        await renderIn('xx', createElement(PulseScreen));
        const card = cardOf(KNOW_ONE)!;
        const head = Array.from(card.querySelectorAll('span')).find((s) => s.textContent === xx('New local knowledge'))!;
        expect(head, 'the head').toBeTruthy();
        expect(head.getAttribute('data-lines')).toBe('2');
        expect(head.parentElement!.getAttribute('data-flex-shrink')).toBe('1');
        expect(card.querySelector('[data-testid="pulse-knowledge-topic"]')!.textContent).toBe('🚰');
    });
});

describe('the Pulse lane How it works (amended §2.1, Question 3: the phone\'s "Learn" lane takes the web\'s name)', () => {
    it('its name and its spoken lines say How it works; "Learn" now means only the Local knowledge place', async () => {
        feed.byCategory = new Map([['learn', [FEED[3]]]]);
        await renderIn('en', createElement(PulseScreen));
        expect(byLabel('How it works feed')).not.toBeNull();
        expect(Array.from(host.querySelectorAll('[role="radio"] > span[data-shrinks]')).map((s) => s.textContent)).toEqual(['Neighbours', 'Local', 'How it works']);
        expect(host.textContent).not.toMatch(/Learn feed|📚 {2}Learn/);
        await click(byLabel('How it works feed'), 'How it works');
        expect(byLabel('How it works feed, 1 item')).not.toBeNull();
        expect(host.textContent).toContain('Short videos on how BeanPool works');
        expect(host.textContent).not.toMatch(/reflection/i);
        feed.byCategory = new Map();
        await again('en', createElement(PulseScreen));
        await click(byLabel('How it works feed'), 'How it works');
        expect(host.textContent).toContain('No videos here yet');
        expect(host.textContent).not.toMatch(/reflection/i);
    });
});

describe('the Pulse follows a language picked in Settings', () => {
    const fr = phoneCatalog('fr') as Record<string, string>;
    const MENU = { menuBtn: {}, menuIconWrap: {}, menuIcon: {}, menuText: {}, menuSub: {}, menuChevron: {} };

    it('a pick redraws the tab in the new language: Back\'s spoken name and a category, with nothing by hand', async () => {
        await act(async () => {
            root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'] },
                createElement(DrawnInLanguage, null, createElement(LanguageRow as any, { styles: MENU }), createElement(PulseScreen))) as any);
        });
        await settle();
        expect(byLabel('Go back')).not.toBeNull();
        expect(byLabel('Community')).not.toBeNull();
        await click(host.querySelector('[data-testid="settings-language"]'), 'Settings → Language');
        await click(host.querySelector('[data-testid="language-fr"]'), 'Français');
        expect(fr['Go back']).toBeTruthy();
        expect(fr['Community']).toBeTruthy();
        expect(byLabel(fr['Go back'])).not.toBeNull();
        expect(byLabel(fr['Community'])).not.toBeNull();
        expect(byLabel('Go back')).toBeNull();
        expect(host.textContent).toContain('Planting garlic by the moon');
    });
});

describe('the Pulse: three in a row from one person, then folded (core pulse-fold.ts)', () => {
    const post = (who: string, n: number) => ({ id: `${who}${n}`, ownerPubkey: `${who}-key`, callsign: who === 'd' ? 'Damo' : 'Ana', avatarUrl: null, platform: 'website', category: 'food', url: `https://example.org/${who}/${n}`, title: `${who} post ${n}.`, thumbnailUrl: null, publishedAt: iso(now - n * 60_000), source: 'member', isVerified: false });
    const damo = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => post('d', from + i));
    /** Which of Damo's posts are drawn, by number. */
    const damoDrawn = () => Array.from((host.textContent ?? '').matchAll(/d post (\d+)\./g), (m) => Number(m[1])).filter((n, i, all) => all.indexOf(n) === i);
    const foldRow = () => host.querySelector<HTMLElement>('[data-testid^="pulse-fold-"]');
    const answer = async (n: number, items: unknown[], nextCursor: string | null) => {
        await act(async () => { feed.held[n].answer({ items, nextCursor }); });
        await settle(4);
    };

    it('three posts, then one row that opens the rest in place and closes them again; it says open or closed', async () => {
        feed.items = [...damo(1, 15), post('a', 1)];
        await renderIn('en', createElement(PulseScreen));
        expect(damoDrawn()).toEqual([1, 2, 3]);
        expect(host.textContent).toContain('a post 1.');
        expect(foldRow()?.getAttribute('aria-label')).toBe('12 more from Damo');
        expect(foldRow()?.getAttribute('aria-expanded')).toBe('false');
        await click(foldRow(), 'the fold row');
        expect(damoDrawn()).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
        expect(foldRow()?.getAttribute('aria-expanded')).toBe('true');
        await click(foldRow(), 'the fold row again');
        expect(damoDrawn()).toEqual([1, 2, 3]);
    });

    it('in Urdu the pieces of the row run from the right, so a name in that script lands where the sentence puts it', async () => {
        // The words' own box: the one that holds the name's piece.
        const box = () => Array.from(foldRow()!.querySelectorAll<HTMLElement>('*')).find((e) => e.textContent === 'Damo' && !e.children.length)!.parentElement!;
        feed.items = damo(1, 9);
        await renderIn('en', createElement(PulseScreen));
        expect(box().getAttribute('data-flex-direction')).toBe('row');
        await again('ur', createElement(PulseScreen));
        expect(box().getAttribute('data-flex-direction')).toBe('row-reverse');
    });

    it('a run over three pages: each page the list cannot show is followed by the next with no scroll; the number only once it is true; open stays open', async () => {
        feed.holding = true;
        await renderIn('en', createElement(PulseScreen));
        await answer(0, damo(1, 5), 'c1');
        expect(foldRow()?.getAttribute('aria-label')).toBe('More from Damo');
        // Page two is asked for although nothing scrolled: the list's end is the fold.
        expect(feed.reads).toEqual(['', 'c1']);
        await click(foldRow(), 'the fold row');
        await click(foldRow(), 'the fold row again');
        await answer(1, damo(6, 10), 'c2');
        expect(foldRow()?.getAttribute('aria-label')).toBe('More from Damo');
        expect(feed.reads).toEqual(['', 'c1', 'c2']);
        await answer(2, [...damo(11, 12), post('a', 1)], null);
        expect(foldRow()?.getAttribute('aria-label')).toBe('9 more from Damo');
        expect(damoDrawn()).toEqual([1, 2, 3]);
        expect(host.textContent).toContain('a post 1.');
        expect(feed.reads).toEqual(['', 'c1', 'c2']);

        // Open, then pulled to refresh with a newer post on top of the run: still open.
        await click(foldRow(), 'the fold row');
        await act(async () => { void list.onRefresh!(); });
        await answer(3, [post('d', 99), ...damo(1, 12), post('a', 1)], null);
        expect(foldRow()?.getAttribute('aria-expanded')).toBe('true');
        expect(damoDrawn()).toContain(12);
    });

    it('a page that did not come is not asked for again by itself', async () => {
        feed.holding = true;
        await renderIn('en', createElement(PulseScreen));
        feed.holding = false;
        feed.fail = 'Feed request failed';
        await answer(0, damo(1, 5), 'c1');
        await settle();
        expect(feed.reads).toEqual(['', 'c1']);
        expect(host.querySelector('[data-testid="pulse-more-failed"]')).not.toBeNull();
    });

    it('a post Home sent the member for opens the row it is folded in', async () => {
        feed.items = [...damo(1, 8), post('a', 1)];
        params.now = { open: 'd6' };
        await renderIn('en', createElement(PulseScreen));
        expect(foldRow()?.getAttribute('aria-expanded')).toBe('true');
        expect(damoDrawn()).toContain(6);
    });

    it('at 320 dp with 1.3x text the row is one line: the name gives way, the number does not', async () => {
        feed.items = damo(1, 9).map((p) => ({ ...p, callsign: 'Damo of the very long valley name' }));
        await renderIn('en', createElement(PulseScreen));
        const pieces = Array.from(foldRow()!.querySelectorAll('span[data-lines="1"]')).map((e) => [e.textContent, e.getAttribute('data-flex-shrink')]);
        // The host records only a shrink that isn't nought: the number's piece has none.
        expect(pieces).toEqual([['6 more from\u00a0', null], ['Damo of the very long valley name', '1']]);
    });
});
