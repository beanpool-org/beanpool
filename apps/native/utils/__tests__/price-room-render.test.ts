// @vitest-environment jsdom
/**
 * Wherever the phone draws a price, the whole price and the whole OFFER / NEED chip can be read; a price that cannot share the
 * row takes its own line (money words §2.2; the deciding review of #3519, items 1 to 3: a price is a number and words now, so it
 * is longer than the figure and the picture it replaced, and three places had no room for it).
 *
 * One table: every place that draws a listing's price x how it is priced x 320 and 360 dp x text 1.2 (the app's cap) and 1.3 (the
 * repo's floor) x English, German, Spanish, French, Russian, Malayalam and Arabic. Each place is the real component, laid out with
 * Yoga (yoga-dom-layout.ts, `words`). The letter widths are an estimate, so a cell says a row has or has not the room by its shape,
 * not what a phone's pixels are.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Module from 'node:module';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

/** The phone being drawn: every screen that asks for its window hears this. */
const phone = vi.hoisted(() => ({ width: 320, fontScale: 1.3 }));
vi.mock('react-native', async () => {
    const { nativeMock } = await import('./profile-events-words-harness');
    const { createElement: h, useEffect } = await import('react');
    const base = nativeMock({ said: [], buttons: [] }, { styles: true }) as Record<string, any>;
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(8).filter((x) => x && typeof x === 'object'));
    const box = (style: unknown, children: unknown, attrs: Record<string, unknown> = {}) => h('div', { ...attrs, 'data-style': JSON.stringify(flat(style)) }, children as any);
    const node = (c: any) => (typeof c === 'function' ? h(c) : c);
    // A scroller as React Native builds one: its frame, and its content inside it.
    const ScrollView = ({ children, style, contentContainerStyle, horizontal }: Record<string, any>) =>
        box([{ overflow: 'scroll' }, style], box([horizontal && { flexDirection: 'row' }, contentContainerStyle], children));
    const FlatList = ({ data, renderItem, keyExtractor, ListHeaderComponent, ListFooterComponent, ListEmptyComponent, contentContainerStyle }: Record<string, any>) =>
        box({ flexGrow: 1, flexShrink: 1, overflow: 'scroll' }, box(contentContainerStyle, [
            h('div', { key: 'head', 'data-style': '{}' }, node(ListHeaderComponent)),
            ...((data ?? []).length ? data.map((item: any, index: number) => h('div', { key: keyExtractor(item, index), 'data-style': '{}' }, renderItem({ item, index }))) : [h('div', { key: 'none', 'data-style': '{}' }, node(ListEmptyComponent))]),
            h('div', { key: 'foot', 'data-style': '{}' }, node(ListFooterComponent)),
        ]), { 'data-testid': 'a-list' });
    // A view that measures itself hears the width inside a screen's 16 dp gutters.
    const View = (props: Record<string, any>) => {
        useEffect(() => { props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: phone.width - 32, height: 40 } } }); }, []);
        return h(base.View, { ...props, onLayout: undefined });
    };
    const Modal = ({ visible, children }: { visible: boolean; children?: unknown }) => (visible ? box({ flex: 1 }, children, { 'data-modal': 'true' }) : null);
    const animation = () => ({ start(cb?: () => void) { cb?.(); }, stop() {} });
    class Value { constructor(public v = 0) {} setValue() {} setOffset() {} stopAnimation() {} interpolate() { return this; } addListener() { return ''; } removeListener() {} removeAllListeners() {} }
    const on = () => new Value();
    return {
        ...base, View, FlatList, SectionList: FlatList, ScrollView, Modal, RefreshControl: () => null,
        Animated: { ...base.Animated, View, FlatList, Value, decay: animation, timing: animation, spring: animation, diffClamp: on, add: on, multiply: on, subtract: on, modulo: on },
        LayoutAnimation: { configureNext() {}, create: () => ({}), Presets: { easeInEaseOut: {} } },
        Dimensions: { get: () => ({ width: phone.width, height: 640, scale: 1.5, fontScale: phone.fontScale }), addEventListener: () => ({ remove() {} }) },
        useWindowDimensions: () => ({ width: phone.width, height: 640, scale: 1.5, fontScale: phone.fontScale }),
    };
});
const route = vi.hoisted(() => ({ params: {} as Record<string, string> }));
vi.mock('expo-router', async () => {
    const { useEffect } = await import('react');
    return {
        router: { push() {}, navigate() {}, replace() {}, back() {}, setParams() {}, canGoBack: () => true },
        useFocusEffect: (cb: () => void | (() => void)) => useEffect(() => cb(), [cb]),
        useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
        useLocalSearchParams: () => route.params,
        ErrorBoundary: () => null,
    };
});
const store = vi.hoisted(() => ({ map: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: async (k: string) => store.map.get(k) ?? null,
        setItem: async (k: string, v: string) => { store.map.set(k, v); },
        removeItem: async (k: string) => { store.map.delete(k); },
    },
}));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: () => createElement('i', { 'data-style': '{"width":20,"height":20}' }) }));
vi.mock('expo-image', () => ({ Image: ({ style }: { style?: unknown }) => createElement('img', { 'data-style': JSON.stringify(Object.assign({}, ...[style].flat(4).filter((x) => x && typeof x === 'object'))) }) }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
vi.mock('expo-haptics', () => ({ impactAsync: async () => {}, notificationAsync: async () => {}, selectionAsync: async () => {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {}, WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1, WHEN_UNLOCKED: 2, AFTER_FIRST_UNLOCK: 3 }));
vi.mock('expo-location', () => ({
    getForegroundPermissionsAsync: async () => ({ status: 'denied', canAskAgain: false }), getLastKnownPositionAsync: async () => null,
    requestForegroundPermissionsAsync: async () => ({ status: 'denied' }), getCurrentPositionAsync: async () => null,
}));
vi.mock('react-native-maps', () => ({ default: () => null, Marker: () => null, Circle: () => null, PROVIDER_DEFAULT: 'default' }));
vi.mock('@react-native-community/slider', () => ({ default: () => null }));
vi.mock('react-native-safe-area-context', () => ({
    SafeAreaView: ({ children }: { children?: unknown }) => createElement('div', { 'data-style': '{"flex":1}' }, children as any),
    useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: ({ children }: { children?: unknown }) => createElement('div', null, children as any) }));
vi.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n), randomUUID: () => 'a-uuid' }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));
vi.mock('expo-local-authentication', () => ({ SecurityLevel: { NONE: 0 }, hasHardwareAsync: async () => false, isEnrolledAsync: async () => false, authenticateAsync: async () => ({ success: false }) }));
vi.mock('../../services/pillar-sync', () => ({ requestSync: async () => {}, isPillarSyncActive: () => false, syncLandedOnThisCopy: async () => true, PILLAR_SYNC_ENDED: 'pillar_sync_ended' }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    const ctx = { theme: 'light', colors: lightColors };
    return { useTheme: () => ctx, useStyles: (make: (t: unknown) => unknown) => make(ctx) };
});
const ME = 'a'.repeat(64);
const KOFI = 'b'.repeat(64);
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: { publicKey: 'a'.repeat(64), privateKey: 'c'.repeat(64), callsign: 'Ana' } }) }));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: ({ size = 24 }: { size?: number }) => createElement('div', { 'data-style': JSON.stringify({ width: size, height: size }) }) }));
vi.mock('../../components/NewPollModal', () => ({ NewPollModal: () => null }));
vi.mock('../../components/NewEventModal', () => ({ NewEventModal: () => null }));
vi.mock('../../components/ReviewModal', () => ({ ReviewModal: () => null }));
vi.mock('../../components/ArchetypeQuizModal', () => ({ ArchetypeQuizModal: () => null }));
vi.mock('../home-store', () => ({ readPhoneInterests: async () => [], saveInterests: async () => {} }));
vi.mock('../node-post', () => ({ signedGet: () => new Promise(() => {}), signedPost: () => new Promise(() => {}), anchorUrl: async () => 'https://riverside.example', getCachedAnchorUrl: () => 'https://riverside.example' }));
vi.mock('../blocklist', () => ({ getBlockedUsers: async () => [], isUserBlocked: async () => false, unblockUser: async () => true, BLOCKLIST_UPDATED_EVENT: 'blocklist_updated' }));
vi.mock('../photo-refresh', () => ({ refreshListingAfterPhotoError: () => true }));
vi.mock('../canonical-profile', () => ({ getCanonicalProfile: async () => null }));
vi.mock('../channels', () => ({ fetchPublicChannels: async () => [] }));
vi.mock('../crypto', () => ({ buildSignedHeaders: async () => ({}) }));
vi.mock('../members-lookup', () => ({ cardNeedsFetch: () => false, fetchCardByKey: async () => 'fresh', memberSeesReports: async () => null }));
const db = vi.hoisted(() => ({ answers: {} as Record<string, unknown> }));
vi.mock('../db', async () => (await import('./net-spy-db')).dbStandIn([], (name) => (name in db.answers ? Promise.resolve(db.answers[name]) : undefined)));

import { beansPriceWords, formatHundredths, freePriceWords, perItemCard, perItemLine, perItemOf, t, upperCase, type UiLang } from '@beanpool/core';
import { LanguageProvider } from '../../components/LanguageProvider';
import { MapPreviewCard } from '../../components/MapPreviewCard';
import { MyDealsSheet } from '../../components/MyDealsSheet';
import { AskedBody, MarketBody, SearchBody } from '../../components/home/HomeCardBodies';
import { ShopfrontFeatured, ShopfrontSections } from '../../components/shopfront/Shopfront';
import { lightColors } from '../../constants/colors';
import MarketScreen from '../../app/(tabs)/market';
import PublicProfileScreen from '../../app/public-profile';
import { layOut, type Layout } from './yoga-dom-layout';

const LANGS = ['en', 'de', 'es', 'fr', 'ru', 'ml', 'ar'] as const satisfies readonly UiLang[];
const PHONES = [320, 360].flatMap((width) => [1.2, 1.3].map((fontScale) => ({ width, fontScale })));

/** How a listing is priced, in whole hundredths of a Bean, and what else its row says. */
const KINDS = {
    plain: { price_c: 15000, price_type: 'fixed' },
    each: { price_c: 30000, price_type: 'each', units_left: 20 },
    'each, a price for all': { price_c: 30000, price_type: 'each', units_left: 20, lot_units: 20, lot_price_c: 550000 },
    'an hour': { price_c: 2000, price_type: 'hourly' },
    'a month': { price_c: 15000, price_type: 'monthly' },
    'a kilo': { price_c: 1478, price_type: 'per_kg' },
    free: { price_c: 0, price_type: 'fixed' },
} as const;
type Listing = Record<string, any> & { id: string; type: 'offer' | 'need'; price_c: number; price_type: string };
/** When every listing was made: one read of the clock, a minute ago. */
const ASKED_AT = new Date(Date.now() - 60_000).toISOString();
/** One listing for each way of pricing, an Offer and (where it can be) a Need. */
const listings = (over: Record<string, unknown> = {}): Array<{ kind: string; post: Listing }> => Object.entries(KINDS).flatMap(([kind, priced]) =>
    (priced.price_type === 'each' ? ['offer'] as const : ['offer', 'need'] as const).map((type) => ({
        kind: `${kind}, ${type}`,
        post: {
            id: `${kind}-${type}`.replace(/[^a-z]+/g, '-'), type, status: 'active', title: `Listing ${kind} ${type}`, description: '', category: 'garden',
            author_pubkey: KOFI, author_callsign: 'Kofi', author_energy_cycled: 0, photos: [], created_at: ASKED_AT, ...priced, ...over,
        },
    })));
/** The same listing as the node sends it to Home and to a shop. */
const sent = (p: Listing) => ({ ...p, priceType: p.price_type, unitsLeft: p.units_left, lot: p.lot_units ? { units: p.lot_units, price_c: p.lot_price_c } : null, createdAt: p.created_at });

/** What the price of a listing says, in core's words: each a phrase the card must show whole. */
function priceSays(p: Listing, all: 'none' | 'short' | 'line'): string[] {
    const free = freePriceWords(p.price_c, p.type);
    const each = perItemCard(p);
    if (all === 'line' && each) return [perItemLine(perItemOf(p)!)!];
    if (each?.price) return [each.price, ...(all === 'short' && each.allShort ? [each.allShort] : [])];
    return [free ?? beansPriceWords({ price_c: p.price_c, per: p.price_type as any })];
}
const chipSays = (p: Listing) => (p.type === 'offer' ? t('OFFER') : t('NEED'));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    store.map.clear();
    store.map.set('beanpool_anchor_url', 'https://riverside.example');
    store.map.set('beanpool_node_profiles', JSON.stringify({ 'https://riverside.example': { profile: 'local', features: { beans: true, escrow: true, showcase: false }, checkedAt: new Date().toISOString() } }));
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 404 })) as typeof fetch;
    db.answers = {};
    route.params = {};
    root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const settle = async (n: number) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function draw(lang: UiLang, screen: unknown, turns = 6) {
    act(() => root.unmount());
    root = createRoot(host);
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: lang }, screen as any) as any); });
    await settle(turns);
}
/** A column `inset` narrower than the screen, the room a card on Home or a shop's page gives what is in it. */
const column = (inset: number, child: unknown) => createElement('div', { 'data-style': JSON.stringify({ width: phone.width - inset }) }, child as any);

interface Edges { left: number; top: number; right: number; bottom: number }
/** Where a box is, from the corner of what was laid out. */
function edges(l: Layout, top: Element, el: Element): Edges {
    let left = 0, y = 0;
    for (let e: Element | null = el; e; e = e === top ? null : e.parentElement) { const b = l.box(e); left += b.left; y += b.top; }
    return { left, top: y, right: left + l.width(el), bottom: y + l.height(el) };
}
const inside = (a: Edges, b: Edges) => a.left >= b.left - 0.1 && a.right <= b.right + 0.1 && a.top >= b.top - 0.1 && a.bottom <= b.bottom + 0.1;
const across = (a: Edges, b: Edges) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.1;
/** Every Text on a card (a Text inside a Text is words of its parent), but the category tile's: it is a picture, behind the chips. */
const textsOf = (card: Element) => Array.from(card.querySelectorAll('span')).filter((e) => !e.parentElement?.closest('span') && !e.closest('[data-testid="category-tile"]') && !!e.textContent);
/** The pill or chip a Text sits in: the box round it with a ground of its own, below the card. */
function pillOf(card: Element, text: Element): Element {
    for (let e = text.parentElement; e && e !== card && !e.contains(card); e = e.parentElement) {
        if (e.children.length === 1 && JSON.parse(e.getAttribute('data-style') || '{}').backgroundColor) return e;
        if (e.children.length > 1) break;
    }
    return text;
}

/** What is wrong with one card's price and chip, in words; nothing when both can be read whole. */
function wrongOn(l: Layout, top: Element, card: Element, price: readonly string[], chip: string | null): string[] {
    const wrong: string[] = [];
    const texts = textsOf(card);
    const room = edges(l, top, card);
    const see = (what: string, says: string, exact: boolean) => {
        const text = texts.find((e) => (exact ? e.textContent === says : e.textContent!.includes(says)));
        if (!text) { wrong.push(`${what} "${says}" is not on the card: ${texts.map((e) => e.textContent).join(' | ')}`); return; }
        if (l.cut(text)) wrong.push(`${what} "${says}" is cut`);
        const pill = pillOf(card, text);
        // A chip's words are inside the chip, the chip inside every box round it: a card hides what runs past its edge.
        if (!inside(edges(l, top, text), edges(l, top, pill)) || !inside(edges(l, top, pill), room)) wrong.push(`${what} "${says}" runs off the card`);
        for (const other of texts) {
            if (other !== text && across(edges(l, top, pill), edges(l, top, pillOf(card, other)))) wrong.push(`${what} "${says}" is over "${other.textContent}"`);
        }
    };
    price.forEach((says) => see('price', says, false));
    if (chip) see('chip', chip, true);
    return [...new Set(wrong)];
}

interface Cell { cell: string; wrong: string[] }
interface Place {
    name: string;
    posts: Array<{ kind: string; post: Listing }>;
    draw: (lang: UiLang, posts: Listing[]) => Promise<void>;
    /** The card of a listing, and what the layout starts from. */
    card: (p: Listing) => Element | null;
    top: () => Element;
    all?: 'none' | 'short' | 'line';
    chip?: boolean;
}
const byId = (id: string) => host.querySelector(`[data-testid="${id}"]`);
/** The innermost box with a border round a title: a row's card where the row has no name of its own. */
function boxOf(title: string): Element | null {
    const text = Array.from(host.querySelectorAll('span')).find((e) => e.textContent === title);
    for (let e = text?.parentElement ?? null; e; e = e.parentElement) if (JSON.parse(e.getAttribute('data-style') || '{}').borderWidth) return e;
    return null;
}
/** A listing's own, pinned and coming again: every chip its row can have. */
const crowded = listings({ author_pubkey: ME, author_callsign: 'Ana', repeatable: 1, cash_also_needed: 1 }).slice(0, 6).map(({ kind, post }) => ({ kind: `${kind}, every chip`, post: { ...post, id: `own-${post.id}`, title: `Mine ${post.title}` } }));

async function market(lang: UiLang, posts: Listing[], view: 'list' | 'grid' | 'compact') {
    store.map.delete('beanpool_market_remembered');
    db.answers = { getPosts: posts, getMarketplaceTransactions: [], getMyPosts: [], fetchMyEvents: [], getBalance: { isBlockedFromTrading: true }, fetchGroups: [], getMemberRatings: { average: 0, count: 0 } };
    await draw(lang, createElement(MarketScreen));
    const presses: Record<typeof view, string[]> = { list: [], grid: [t('Grid view')], compact: [t('Grid view'), t('Compact view')] };
    for (const label of presses[view]) {
        const toggle = host.querySelector(`[aria-label="${label}"]`);
        expect(toggle, `the Market's ${label} button`).not.toBeNull();
        await act(async () => { (toggle as HTMLElement).click(); });
        await settle(2);
    }
}
const marketPlace = (view: 'list' | 'grid' | 'compact'): Place => ({
    name: `the Market's ${view}`,
    posts: [...listings(), ...crowded],
    draw: (lang, posts) => market(lang, posts, view),
    // A list or compact card's press holds the card; the grid's tile is the card.
    card: (p) => byId(`market-card-${p.id}`),
    top: () => byId('a-list')!,
    all: view === 'list' ? 'none' : 'short',
});
const homeItems = (posts: Listing[]) => posts.map((p) => ({ ...sent(p), distanceKm: 12, photoUrl: null }));

const PLACES: Place[] = [
    marketPlace('list'),
    marketPlace('grid'),
    marketPlace('compact'),
    {
        name: "the map's card",
        posts: [...listings(), ...crowded],
        draw: (lang, posts) => draw(lang, column(0, posts.map((p) => createElement('div', { key: p.id, 'data-testid': `pin-${p.id}`, 'data-style': '{}' },
            createElement(MapPreviewCard, { post: p, copy: null, showsBeans: true, onOpen() {}, onClose() {} }))))),
        card: (p) => byId(`pin-${p.id}`)?.querySelector('[data-testid="map-preview-open"]') ?? null,
        top: () => host.firstElementChild!,
    },
    {
        name: 'Your deals, My Posts',
        posts: [...listings(), ...listings({ status: 'paused' }).map(({ kind, post }) => ({ kind: `${kind}, paused`, post: { ...post, id: `paused-${post.id}`, title: `Paused ${post.title}` } }))]
            .map(({ kind, post }) => ({ kind, post: { ...post, author_pubkey: ME, author_callsign: 'Ana' } })),
        draw: (lang, posts) => {
            db.answers = { getPosts: [], getMyPosts: posts, getMarketplaceTransactions: [], peerReadCursors: new Map() };
            return draw(lang, createElement(MyDealsSheet, { visible: true, identity: { publicKey: ME }, onClose() {}, initialTab: 'active' } as any));
        },
        card: (p) => byId(`deal-card-${p.id}`),
        top: () => host.querySelector('[data-modal]')!,
    },
    {
        name: "a member's public profile",
        posts: listings(),
        draw: (lang, posts) => {
            route.params = { publicKey: KOFI, callsign: 'Kofi' };
            db.answers = {
                getMemberProfile: { public_key: KOFI, callsign: 'Kofi', joined_at: '2026-03-01T00:00:00.000Z' }, getMemberPosts: posts, getMemberRatings: { average: 0, count: 0, ratings: [] },
                getBalance: null, getRatingsGiven: [], getFriendsLocal: [], isFriendLocal: false, getTrustProfile: null,
            };
            return draw(lang, createElement(PublicProfileScreen), 8);
        },
        card: (p) => boxOf(p.title),
        top: () => host.firstElementChild!,
    },
    {
        name: "Home's Market tiles",
        posts: listings(),
        // The card's inside: the screen less its gutters, its padding and its border (home-layout-320.test.ts).
        draw: (lang, posts) => draw(lang, column(62, createElement(MarketBody, { items: homeItems(posts), examples: false, nodeUrl: null, showsBeans: true, colors: lightColors, onSeeAll() {} } as any))),
        card: (p) => byId(`home-market-${p.id}`),
        top: () => host.firstElementChild!,
        all: 'line',
    },
    {
        name: "Home's saved search rows",
        posts: listings(),
        draw: (lang, posts) => draw(lang, column(62, createElement(SearchBody, { settings: { q: 'garden' }, card: { q: 'garden', km: null, items: homeItems(posts), more: false }, nodeUrl: null, showsBeans: true, colors: lightColors, onMore() {} } as any))),
        card: (p) => byId(`home-search-row-${p.id}`),
        top: () => host.firstElementChild!,
        all: 'line',
    },
    {
        name: "Home's rows of what neighbours ask",
        posts: listings().filter(({ post }) => post.type === 'need'),
        draw: (lang, posts) => draw(lang, column(62, createElement(AskedBody, { items: homeItems(posts), nodeUrl: null, showsBeans: true, colors: lightColors, now: Date.now(), onSeeAll() {} } as any))),
        card: (p) => byId(`home-asked-${p.id}`),
        top: () => host.firstElementChild!,
        chip: false,
    },
    {
        name: "an enterprise's shop, on the shelf",
        posts: listings(),
        draw: (lang, posts) => draw(lang, column(32, createElement(ShopfrontFeatured, { listings: posts.map(sent) as any, showsBeans: true }))),
        card: (p) => byId(`shopfront-featured-${p.id}`),
        top: () => host.firstElementChild!,
        chip: false,
    },
    {
        name: "an enterprise's shop, in its sections",
        posts: listings(),
        draw: (lang, posts) => draw(lang, column(32, createElement(ShopfrontSections, { sections: posts.map((p) => ({ id: p.id, title: p.title, listings: [sent(p)] })) as any, showsBeans: true, empty: '' }))),
        card: (p) => byId(`shopfront-row-${p.id}`),
        top: () => host.firstElementChild!,
        chip: false,
    },
];
/** The words Home and a shop say a price in: Home's tiles name no unit of time beside it, a shop none of the per-item pieces. */
function saysAt(place: Place, p: Listing): string[] {
    if (place.name.startsWith('Home') && p.price_type !== 'each') return priceSays({ ...p, price_type: 'fixed' }, 'none');
    if (place.name.includes('shop')) return [freePriceWords(p.price_c, p.type) ?? beansPriceWords({ price_c: p.price_c, per: p.price_type as any })];
    return priceSays(p, place.all ?? 'none');
}

describe.each(PLACES.map((p) => [p.name, p] as const))('%s: every price and every OFFER / NEED chip is whole', (_name, place) => {
    it.each(LANGS)('%s', async (lang) => {
        const cells: Cell[] = [];
        for (const { width, fontScale } of PHONES) {
            Object.assign(phone, { width, fontScale });
            await place.draw(lang, place.posts.map((p) => p.post));
            const top = place.top();
            const l = layOut(top, { width, height: 9000 }, { fontScale, words: true });
            for (const { kind, post } of place.posts) {
                const card = place.card(post);
                const cell = `${width} dp, ${fontScale}: ${kind}`;
                cells.push({ cell, wrong: card ? wrongOn(l, top, card, saysAt(place, post), place.chip === false ? null : upperCase(chipSays(post))) : ['no card'] });
            }
        }
        const bad = cells.filter((c) => c.wrong.length > 0);
        expect(bad.map((c) => `${c.cell}: ${c.wrong.join('; ')}`), `${place.name}, ${lang}: ${bad.length} of ${cells.length} cells`).toEqual([]);
    }, 30_000);
});

describe.each(PLACES.filter((p) => p.name === 'Your deals, My Posts' || p.name === "a member's public profile").map((p) => [p.name, p] as const))('%s: a poll has no price', (_name, place) => {
    it('never reads Free, nor 0 Beans', async () => {
        const { post } = place.posts[0];
        const poll = { ...post, id: 'a-poll', type: 'poll', title: 'Which day for the swap?', price_c: 0, price_type: 'fixed' } as unknown as Listing;
        await place.draw('en', [poll]);
        const words = place.card(poll)!.textContent!;
        expect(words).toContain(poll.title);
        expect(words).not.toMatch(/Free|Beans/);
    });
});

/** Deals as Your deals draws them: its two lists, what the member pays (−) and gets (+), a deal that came to nothing (no sign). */
const DEALS = [
    { id: 'small', status: 'requested', pays: true, amount_c: 500 },
    { id: 'one', status: 'pending', pays: true, amount_c: 100 },
    { id: 'large', status: 'pending', pays: false, amount_c: 123450 },
    { id: 'paid', status: 'completed', pays: true, amount_c: 1478 },
    { id: 'got', status: 'completed', pays: false, amount_c: 48000 },
    { id: 'called-off', status: 'cancelled', pays: true, amount_c: 200 },
] as const;
describe.each([['pending', ['small', 'one', 'large']], ['history', ['paid', 'got', 'called-off']]] as const)("Your deals, %s: the badge, the date, then the amount, whole, at the row's right edge", (tab, ids) => {
    it.each(LANGS)('%s', async (lang) => {
        const wrong: string[] = [];
        const deals = DEALS.filter((d) => (ids as readonly string[]).includes(d.id));
        for (const { width, fontScale } of PHONES) {
            Object.assign(phone, { width, fontScale });
            db.answers = {
                getPosts: [], getMyPosts: [], peerReadCursors: new Map(),
                getMarketplaceTransactions: deals.map((d) => ({
                    id: d.id, postId: `post-${d.id}`, postTitle: 'Tomato seedlings', postType: 'offer', status: d.status, amount_c: d.amount_c, createdAt: '2026-12-23T09:00:00.000Z',
                    buyerPublicKey: d.pays ? ME : KOFI, buyerCallsign: d.pays ? 'Ana' : 'Kofi', sellerPublicKey: d.pays ? KOFI : ME, sellerCallsign: d.pays ? 'Kofi' : 'Ana', postAuthorPublicKey: d.pays ? KOFI : ME,
                })),
            };
            await draw(lang, createElement(MyDealsSheet, { visible: true, identity: { publicKey: ME }, onClose() {}, initialTab: tab } as any));
            const top = host.querySelector('[data-modal]')!;
            const l = layOut(top, { width, height: 9000 }, { fontScale, words: true });
            for (const d of deals) {
                const at = `${width} dp, ${fontScale}: ${d.id}`;
                const row = byId(`deal-top-${d.id}`);
                const amount = byId(`deal-amount-${d.id}`);
                if (!row || !amount) { wrong.push(`${at}: no row`); continue; }
                const [a, r] = [edges(l, top, amount), edges(l, top, row)];
                const texts = textsOf(row);
                const text = texts.find((e) => amount.contains(e))!;
                const sign = d.status === 'cancelled' ? '' : d.pays ? '−' : '+';
                if (sign && !text.textContent!.includes(sign)) wrong.push(`${at}: "${text.textContent}" has lost its sign`);
                if (d.amount_c > 200 && !text.textContent!.includes(`${sign}${formatHundredths(d.amount_c)}`)) wrong.push(`${at}: "${text.textContent}" is not the figure`);
                if (l.cut(text) || !inside(edges(l, top, text), r)) wrong.push(`${at}: "${text.textContent}" is not whole`);
                if (Math.abs(a.right - r.right) > 0.5) wrong.push(`${at}: "${text.textContent}" is ${(r.right - a.right).toFixed(1)} short of the right edge`);
                for (const other of texts.filter((e) => e !== text)) {
                    if (across(edges(l, top, pillOf(row, other)), a)) wrong.push(`${at}: the amount is over "${other.textContent}"`);
                    if (!(other.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING)) wrong.push(`${at}: "${other.textContent}" is after the amount`);
                }
            }
        }
        expect(wrong, `Your deals, ${tab}, ${lang}: ${wrong.length} faults`).toEqual([]);
    }, 30_000);
});
