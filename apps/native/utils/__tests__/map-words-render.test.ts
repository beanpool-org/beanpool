// @vitest-environment jsdom
/**
 * The Map in the member's language (words slice S3, sweep B12): app/(tabs)/map.tsx rendered for real inside the real
 * LanguageProvider. Marty's go for this protected file covers its words only (20 Oct, a screenshot in Portuguese: the
 * top pill and ADD POST were English), so what is checked is that every sentence it draws, says to a screen reader,
 * shows as a placeholder or puts in an alert came through t(): the top pill, the category and date rows, the left
 * pill, the event and listing previews, ADD POST and its chooser, the New Post form (every field, the price and fee,
 * the toggles, the reach chooser), dropping a pin, and the alerts.
 *
 * The New Post form and its chooser are a screen of their own since MAP-FORM (app/new-listing.tsx): the map's + and its
 * `?newPost=` link open it, and the form's cases render it, inside the same provider, with the same stand-ins.
 *
 * The map itself and its pins (components/Map, UnifiedMapPin) draw no words: they are stand-ins here, a box that hears
 * a tap and a button per pin. The form's own pin map (react-native-maps) is the same stand-in. Google's map labels and what members wrote (titles, names, places) are shown as written.
 * React Native's host components are profile-events-words-harness.ts's plain tags.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { phoneCatalog } from './phone-catalog';
vi.mock('../../components/useKeepCaretVisible', () => ({ useKeepCaretVisible: () => ({ scrollRef: { current: null }, scrollProps: {} }) })); // the real one needs the keyboard library's native side
import Module from 'node:module';
import { act, createElement, forwardRef, useImperativeHandle } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const alerts = vi.hoisted(() => ({ said: [] as string[], buttons: [] as Array<{ text?: string; onPress?: () => unknown }> }));
vi.mock('react-native', async () => {
    const native = (await import('./profile-events-words-harness')).nativeMock(alerts);
    // The top pill sits in a sideways scroller: recorded, so the 320 dp check can see it scrolls rather than clips.
    const ScrollView = (props: Record<string, any>) => createElement('div', {
        'data-horizontal': props.horizontal ? 'true' : 'false', ...(props.accessibilityLabel ? { 'aria-label': props.accessibilityLabel } : {}),
    }, createElement(native.View as any, { style: props.contentContainerStyle }, props.children));
    // Android's Back: the listeners as React Native asks them, newest first until one answers (`pressBack`).
    const BackHandler = { addEventListener: (_: string, cb: () => boolean) => { backs.push(cb); return { remove: () => { const i = backs.indexOf(cb); if (i >= 0) backs.splice(i, 1); } }; } };
    return { ...native, ScrollView, BackHandler };
});
const backs = vi.hoisted(() => [] as Array<() => boolean>);
const params = vi.hoisted(() => ({ now: {} as Record<string, string> }));
// `stack`: a case that needs what is LEFT in the stack sets a stack-sim.ts stack, and the router acts on it as well as recording.
const nav = vi.hoisted(() => ({ pushed: [] as unknown[], stack: null as null | ReturnType<typeof import('./stack-sim').createStack> }));
// A screen drawn alone (no stack): the one route it is, focused, with no copy under it.
const SOLO_ROUTE = vi.hoisted(() => ({ key: 'solo-route', name: 'new-listing' }));
vi.mock('expo-router', async () => {
    const { useEffect: effect, useContext } = await import('react');
    const { RouteCtx, addTransitionListener } = await import('./stack-sim');
    const solo = {
        addListener: addTransitionListener, isFocused: () => true, goBack: () => { nav.pushed.push('goBack'); },
        dispatch: () => { nav.pushed.push('goBack'); },
        getState: () => ({ key: 'solo', index: 0, routes: [SOLO_ROUTE] }),
    };
    return {
        router: {
            push: (to: unknown) => { nav.pushed.push(to); nav.stack?.push(to); }, navigate() {}, setParams() {},
            back: () => { nav.pushed.push('back'); nav.stack?.back(); },
            canGoBack: () => nav.stack?.canGoBack() ?? true, canDismiss: () => nav.stack?.canDismiss() ?? false,
            dismissAll() { nav.stack?.dismissAll(); }, replace(to: unknown) { nav.stack?.replace(to); },
        },
        useFocusEffect: (cb: () => void | (() => void)) => effect(() => cb(), [cb]),
        useNavigation: () => useContext(RouteCtx)?.navigation ?? solo,
        useLocalSearchParams: () => (useContext(RouteCtx) ? (useContext(RouteCtx)!.route.params ?? {}) : params.now),
    };
});
vi.mock('@react-navigation/native', async () => {
    const { useContext } = await import('react');
    const { RouteCtx } = await import('./stack-sim');
    const { StackActions } = await import('@react-navigation/routers');
    return { StackActions, useRoute: () => useContext(RouteCtx)?.route ?? SOLO_ROUTE };
});
const store = vi.hoisted(() => ({ map: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => store.map.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => { store.map.set(k, v); }),
        removeItem: vi.fn(async (k: string) => { store.map.delete(k); }),
    },
}));
/** Where the map's tap lands: a pin dropped there. */
const TAP = { latitude: -28.6543, longitude: 153.6123 };
vi.mock('../../components/Map', async () => {
    const MapView = forwardRef((props: Record<string, any>, ref) => {
        useImperativeHandle(ref, () => ({ animateToRegion() {}, fitToCoordinates() {} }));
        return createElement('div', { 'data-testid': 'map', onClick: () => props.onPress?.({ nativeEvent: { coordinate: TAP } }) }, props.children);
    });
    const Marker = ({ coordinate, onPress, children }: Record<string, any>) => createElement('button', {
        'data-marker': `${coordinate.latitude},${coordinate.longitude}`,
        onClick: (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress?.({ stopPropagation() {} }); },
    }, children);
    return { default: MapView, Marker, Circle: () => null, Callout: () => null, PROVIDER_DEFAULT: 'default' };
});
// The listing form's own pin map: the same stand-in, a box that drops a pin where it is tapped.
vi.mock('react-native-maps', async () => {
    const MapView = forwardRef((props: Record<string, any>, ref) => {
        useImperativeHandle(ref, () => ({ animateToRegion() {}, fitToCoordinates() {} }));
        return createElement('div', { 'data-testid': 'map', onClick: () => props.onPress?.({ nativeEvent: { coordinate: TAP } }) }, props.children);
    });
    const Marker = ({ coordinate, children }: Record<string, any>) => createElement('button', { 'data-marker': `${coordinate.latitude},${coordinate.longitude}` }, children);
    return { default: MapView, Marker, Circle: () => null, PROVIDER_DEFAULT: 'default' };
});
vi.mock('../../components/UnifiedMapPin', () => ({
    PinVisual: () => null, MapMarkerManager: () => null, ClusterCaptureManager: () => null,
    getCachedMarkerImage: () => null, getCachedClusterImage: () => null, buildVariantList: () => [], pinCacheKey: () => '',
    PIN_ANCHOR: { x: 0.5, y: 1 }, PIN_RENDER_W: 40, PIN_RENDER_H: 50, CLUSTER_ANCHOR: { x: 0.5, y: 0.5 },
    EVENT_PIN: { key: 'calendar|#7c3aed|0', emoji: '', bgColor: '#7c3aed', isElder: false, glyph: 'calendar' },
}));
const mapsKey = vi.hoisted(() => ({ on: true }));
vi.mock('../maps', () => ({ get HAS_MAPS_KEY() { return mapsKey.on; } }));
const loc = vi.hoisted(() => ({ granted: false, reading: null as null | Promise<unknown> }));
vi.mock('expo-location', () => ({
    getForegroundPermissionsAsync: async () => (loc.granted ? { status: 'granted', canAskAgain: true } : { status: 'denied', canAskAgain: false }),
    requestForegroundPermissionsAsync: async () => ({ status: loc.granted ? 'granted' : 'denied' }),
    getCurrentPositionAsync: async () => { await loc.reading; throw new Error('no fix'); },
    getLastKnownPositionAsync: async () => null,
}));
// The Gallery closes with nothing picked, unless a case has it give a photo: every Offer and Need needs one.
const roll = vi.hoisted(() => ({ gives: false }));
vi.mock('expo-image-picker', () => ({
    requestCameraPermissionsAsync: async () => ({ granted: false }),
    launchCameraAsync: async () => ({ canceled: true, assets: [] }),
    launchImageLibraryAsync: async () => (roll.gives ? { canceled: false, assets: [{ uri: 'file:///roll/ladder.jpg' }] } : { canceled: true, assets: [] }),
}));
vi.mock('expo-image-manipulator', () => ({ manipulateAsync: async () => ({ base64: '/9j/4AAQSkZJRg' }), SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('@react-native-picker/picker', () => ({ Picker: Object.assign(() => null, { Item: () => null }) }));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: ({ name }: { name: string }) => createElement('i', { 'data-icon': name }) }));
vi.mock('expo-image', () => ({ Image: () => createElement('img') }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: ({ children }: { children?: unknown }) => createElement('div', null, children as any) }));
vi.mock('expo-haptics', () => ({ impactAsync: async () => {}, notificationAsync: async () => {}, selectionAsync: async () => {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {}, WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1, WHEN_UNLOCKED: 2, AFTER_FIRST_UNLOCK: 3 }));
vi.mock('expo-crypto', async () => {
    const { randomBytes } = await import('node:crypto');
    return { getRandomBytes: (len: number) => new Uint8Array(randomBytes(len)), randomUUID: () => 'a-uuid' };
});
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));
vi.mock('react-native-safe-area-context', () => ({
    SafeAreaView: ({ children }: { children?: unknown }) => createElement('div', null, children as any),
    useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('react-native-keyboard-controller', async () => {
    const { a11yAttrs } = await import('./profile-events-words-harness');
    return { KeyboardAvoidingView: ({ children, ...props }: { children?: unknown }) => createElement('div', a11yAttrs(props), children as any) };
});
vi.mock('../../services/pillar-sync', () => ({ requestSync: async () => {}, isPillarSyncActive: () => false, syncLandedOnThisCopy: async () => false, PILLAR_SYNC_ENDED: 'pillar_sync_ended' }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return {
        useTheme: () => ({ theme: 'light', colors: lightColors }),
        useStyles: (make: (t: { theme: string; colors: unknown }) => unknown) => make({ theme: 'light', colors: lightColors }),
    };
});
const ME = { publicKey: 'me-key', callsign: 'Ana' };
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: ME }) }));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => createElement('span', { 'data-avatar': 'true' }) }));
// The poll and event composers are their own screens and sweeps. Each says only whether it is open, and goes through the Modal as
// the real one does (its `onShow`, and iOS's refusals and dismissals: profile-events-words-harness.ts), so a form asked for at a
// bad moment is not drawn here either. The listing screen opens them for `?newPost=poll|event` and for the chooser's pick.
vi.mock('../../components/NewPollModal', async () => {
    const { Modal } = await import('react-native');
    return { NewPollModal: ({ visible, onShow }: { visible: boolean; onShow?: () => void }) => createElement(Modal as any, { visible, onShow }, createElement('div', { 'data-testid': 'poll-form' })) };
});
vi.mock('../../components/NewEventModal', async () => {
    const { Modal } = await import('react-native');
    return { NewEventModal: ({ visible, onShow }: { visible: boolean; onShow?: () => void }) => createElement(Modal as any, { visible, onShow }, createElement('div', { 'data-testid': 'event-form' })) };
});
vi.mock('../../components/info-content/PricingInfoModal', () => ({ PricingInfoModal: () => null }));
const guide = vi.hoisted(() => ({ pick: null as null | ((item: Record<string, string>, price: number) => void) }));
vi.mock('../../components/PricingGuideModal', () => ({
    PricingGuideModal: (p: { onSelectOfferItem: (item: Record<string, string>, price: number) => void }) => { guide.pick = p.onSelectOfferItem; return null; },
}));
vi.mock('../node-post', () => ({
    signedGet: () => new Promise(() => {}), signedPost: () => new Promise(() => {}),
    anchorUrl: async () => store.map.get('beanpool_anchor_url') ?? null,
}));
vi.mock('../blocklist', () => ({ getBlockedUsers: async () => [], BLOCKLIST_UPDATED_EVENT: 'blocklist_updated' }));
const net = vi.hoisted(() => ({ calls: [] as string[], answer: null as null | ((name: string, args: unknown[]) => Promise<unknown> | undefined) }));
vi.mock('../db', async () => (await import('./net-spy-db')).dbStandIn(net.calls, (name, args) => net.answer?.(name, args)));

import { copyPriceLine, eventCopyOf, pseudoLocalise, setLanguage, upperCase, type UiLang } from '@beanpool/core';
import { DrawnInLanguage, LanguageProvider } from '../../components/LanguageProvider';
import { LanguageRow } from '../../components/LanguagePicker';
import { DOT } from '../dot-mark';
import { bracketed, bypassing as bypassingIn, unfit, widthOf, SCALE } from './profile-events-words-harness';
import { categoryEmoji } from '../../constants/categories';
import { lightColors } from '../../constants/colors';
import MapScreen from '../../app/(tabs)/map';
import NewListingScreen from '../../app/new-listing';
import { router } from 'expo-router';
import { createStack, presentation } from './stack-sim';
import { modalControl } from './profile-events-words-harness';
import { MODAL_SHOW_GUARD_MS, PRESENTED_FALLBACK_MS } from '../screen-presented';

const NODE = 'https://mullum.example';
const DAY = 24 * 60 * 60 * 1000;
const iso = (ms: number) => new Date(ms).toISOString();
const now = Date.now();
const xx = (s: string) => pseudoLocalise(s);
/** A fee line in the pseudo-locale: its own sentence, its rate written through t('{rate}%'), and the figure. */
const xxFee = (line: string, n = '') => xx(line).replace('{rate}', xx('{rate}%').replace('{rate}', '1.5')).replace('{n}', n);

/**
 * A small community on the map: an Elder's offer with no photo, a need, an event the host has changed. An author's
 * author_energy_cycled is their tier's start in whole hundredths, as the node fills it (tierForCredit(…).minCredit):
 * Kofi's 1200000 is an Elder's, Mia's 70000 a Steward's. A price is the copy's price_c, whole hundredths too.
 */
const POSTS = [
    {
        id: 'p-eggs', type: 'offer', status: 'active', title: 'Fresh duck eggs', description: 'A dozen a week', category: 'food',
        author_pubkey: 'kofi-key', author_callsign: 'Kofi', author_energy_cycled: 1200000, price_c: 500, price_type: 'fixed',
        photos: [], lat: -28.65, lng: 153.6, created_at: iso(now - 60_000),
    },
    {
        id: 'p-ladder', type: 'need', status: 'active', title: 'Borrow a long ladder', description: 'For the gutters', category: 'tools',
        author_pubkey: 'mia-key', author_callsign: 'Mia', author_energy_cycled: 70000, price_c: 300, price_type: 'daily',
        photos: [], lat: -28.66, lng: 153.61, created_at: iso(now - DAY),
    },
    {
        id: 'p-event', type: 'event', status: 'active', title: 'Repair café', event_place_name: 'Scout hall', event_state: 'updated',
        event_start_at: iso(now + 2 * DAY), event_end_at: iso(now + 2 * DAY + 2 * 60 * 60 * 1000),
        author_pubkey: 'mia-key', author_callsign: 'Mia', goingCount: 2, lat: -28.67, lng: 153.62, created_at: iso(now - 3 * DAY),
    },
];
/** Two partner communities: one with a name, one known only by its id. */
const PEERS = [{ peerId: 'peer-byron-0001', callsign: 'Byron Bay' }, { peerId: 'peer-0000000099999999', callsign: null }];
/** Everything members and communities wrote: shown as written, in every language. */
const COPY = {
    id: 'p-copy', type: 'offer', status: 'active', title: 'Quince paste', description: 'A jar', category: 'food', author_pubkey: 'hidden',
    price_c: 0, price_type: 'fixed', photos: [], lat: -28.68, lng: 153.63, created_at: iso(now - DAY),
    shown_from: JSON.stringify({ host: 'byron.beanpool.org', name: 'Mullumbimby', url: 'https://byron.beanpool.org', door: 'ask', price: { amount: 20, unit: 'fixed' } }),
};
POSTS.push(COPY as any);
const WRITTEN = [...POSTS.flatMap((p: any) => [p.title, p.description, p.author_callsign, p.event_place_name]), 'Byron Bay', ME.callsign]
    .filter((s): s is string => typeof s === 'string');

type Answers = Record<string, unknown>;
function community(over: Answers = {}): (name: string, args: unknown[]) => Promise<unknown> | undefined {
    const answers: Answers = {
        getPosts: POSTS, getBalance: { isBlockedFromTrading: true }, getMemberProfile: { avatar_url: 'https://mullum.example/a.jpg' },
        getReachablePeers: PEERS, ...over,
    };
    return (name) => {
        if (!(name in answers)) return undefined;
        const a = answers[name];
        return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
    };
}
const LOCAL = { beans: true, escrow: true, showcase: false, exampleListings: true };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    net.calls.length = 0;
    net.answer = community();
    params.now = {};
    nav.pushed.length = 0;
    nav.stack = null;
    alerts.said.length = 0;
    alerts.buttons = [];
    mapsKey.on = true;
    loc.granted = false;
    loc.reading = null;
    roll.gives = false;
    store.map.clear();
    store.map.set('beanpool_anchor_url', NODE);
    store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile: 'local', features: LOCAL, checkedAt: new Date().toISOString() } }));
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 404 })) as typeof fetch;
});
afterEach(() => { vi.useRealTimers(); presentation.reset(); modalControl.reset(); act(() => root.unmount()); host.remove(); setLanguage('en'); });

const settle = async (n = 8) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function renderIn(lang: UiLang, screen: unknown = createElement(MapScreen)) {
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: lang }, screen as any) as any); });
    await settle();
}
const click = async (el: Element | null | undefined, what: string) => {
    expect(el, what).toBeTruthy();
    await act(async () => { (el as HTMLElement).click(); });
    await settle(6);
};
const type = async (el: Element | null | undefined, text: string) => {
    expect(el).toBeTruthy();
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el as HTMLInputElement, text);
        (el as HTMLInputElement).dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle(2);
};
const pressAlert = async (shown: string) => {
    const b = alerts.buttons.find((x) => x.text === shown);
    expect(b, shown).toBeTruthy();
    await act(async () => { await b!.onPress?.(); });
    await settle();
};
const byLabel = (shown: string) => host.querySelector(`[aria-label="${shown.replace(/"/g, '\\"')}"]`);
const byText = (shown: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === shown) ?? null;
const buttonHolding = (shown: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes(shown)) ?? null;
const marker = (p: { lat: number; lng: number }) => host.querySelector(`[data-marker="${p.lat},${p.lng}"]`);
const bypassing = () => bypassingIn(host, WRITTEN, alerts.said);
const said = () => alerts.said;
/** The New Post form, opened the way the Market's Offer row opens it (`/new-listing?newPost=offer`). */
const listing = () => createElement(NewListingScreen);
async function openForm(lang: UiLang) {
    params.now = { newPost: 'offer' };
    await renderIn(lang, listing());
    expect(host.querySelector('input[placeholder]'), 'the form').not.toBeNull();
}

describe('the Map in the pseudo-locale: every word on it came through t() (words S3m)', () => {
    it('the map: the top pill, the category chip, the left pill and ADD POST', async () => {
        await renderIn('xx');
        for (const pill of ['All', 'Offers', 'Needs', 'Events']) expect(byText(xx(pill)), pill).not.toBeNull();
        expect(buttonHolding(xx('ADD POST'))).not.toBeNull();
        for (const label of ['Filter by category', 'Toggle dark mode', 'Recenter map', 'Zoom in', 'Zoom out']) expect(byLabel(xx(label)), label).not.toBeNull();
        expect(bracketed(host)).toBeGreaterThan(5);
        expect(bypassing()).toEqual([]);
    });

    it('the filters: Offers with Clear filters, the category tiles, Events with its date chips', async () => {
        await renderIn('xx');
        await click(byText(xx('Offers')), 'Offers');
        expect(byLabel(xx('Clear filters'))).not.toBeNull();
        await click(byLabel(xx('Filter by category')), 'the category chip');
        expect(host.textContent).toContain(xx('Education'));
        expect(bypassing(), 'tiles').toEqual([]);
        await click(host.querySelector('[data-testid="map"]'), 'a tap on the map closes the panel');
        await click(byText(xx('Events')), 'Events');
        expect(byLabel(xx('Filter events by date'))).not.toBeNull();
        expect(bypassing(), 'events').toEqual([]);
    });

    // The pin's card is the Market's list card (slice M1): the type chip, the category chip, the who-line with its tier; no
    // View Details button (the whole card opens the listing).
    it('a listing\'s preview: its OFFER and category chips, the Elder\'s tier on the who-line, Close; no View Details', async () => {
        await renderIn('xx');
        await click(marker(POSTS[0] as any), 'the eggs pin');
        expect(host.textContent).toContain('Fresh duck eggs');
        expect(host.querySelector('[data-testid="map-preview-type-chip"]')?.textContent).toBe(xx('OFFER'));
        expect(host.querySelector('[data-testid="map-preview-category-chip"]')?.textContent).toContain(xx('Food'));
        expect(host.querySelector('[data-testid="map-preview-author"] [data-testid="author-tier"]')?.textContent).toContain(xx('Elder'));
        expect(host.querySelector('[data-testid="map-preview-author"]')?.textContent).toContain('Kofi');
        expect(host.textContent).not.toContain(xx('View Details'));
        expect(byLabel(xx('Close preview'))).not.toBeNull();
        expect(byLabel(xx('Close'))).not.toBeNull();
        expect(bypassing()).toEqual([]);
    });

    it('a copy\'s preview: its community line where the author would be, no name, no profile, no 0', async () => {
        await renderIn('xx');
        await click(marker(COPY as any), 'the copy pin');
        expect(host.querySelector('[data-testid="map-preview-copy-line"]')?.textContent).toBe(copyPriceLine(eventCopyOf(COPY as any)!));
        expect(host.textContent).not.toContain('hidden');
        expect(host.textContent).not.toContain(xx('Unknown'));
        const preview = host.querySelector('[data-testid="map-preview-copy-line"]')?.parentElement?.textContent ?? '';
        expect(preview.replace(copyPriceLine(eventCopyOf(COPY as any)!), '')).not.toMatch(/\d/);
    });

    // The Market's event card (EventCard): the EVENT and UPDATED chips, the counts once someone has answered; no View event.
    it('an event\'s preview: its EVENT and UPDATED chips, its date, how many are going; no View event', async () => {
        await renderIn('xx');
        await click(marker(POSTS[2] as any), 'the event pin');
        expect(host.textContent).toContain('Repair café');
        expect(host.querySelector('[data-testid="event-type-chip"]')?.textContent).toBe(upperCase(xx('EVENT'), 'xx'));
        expect(host.querySelector('[data-testid="event-state-chip"]')?.textContent).toBe(xx('UPDATED'));
        expect(host.querySelector('[data-testid="event-when"]')?.textContent).not.toBe('');
        expect(host.querySelector('[data-testid="event-counts"]')?.textContent).toBe(`👥 ${xx('{going} going · {interested} interested').replace('{going}', '2').replace('{interested}', '0')}`);
        expect(host.textContent).not.toContain(xx('View event'));
        expect(bypassing()).toEqual([]);
    });

    it('ADD POST opens the chooser; with no community it says so', async () => {
        await renderIn('xx');
        await click(buttonHolding(xx('ADD POST')), 'ADD POST');
        // The chooser is on the listing screen: the + opens it with the link the Market's rows used.
        expect(nav.pushed).toEqual([{ pathname: '/new-listing', params: { newPost: 'true' } }]);
        root.unmount();
        root = createRoot(host);
        params.now = { newPost: 'true' };
        await renderIn('xx', listing());
        expect(host.textContent).toContain(xx('New Post'));
        expect(bypassing(), 'the chooser').toEqual([]);
        root.unmount();
        root = createRoot(host);
        store.map.delete('beanpool_anchor_url');
        await renderIn('xx');
        await click(buttonHolding(xx('ADD POST')), 'ADD POST, no community');
        expect(said()).toEqual([xx('Not Connected'), xx('You need to connect to a BeanPool community before posting. Go to Settings → Advanced to add a node.'), xx('Cancel'), xx('Connect')]);
        expect(bypassing()).toEqual([]);
    });

    it('the New Post form: every field, the price and fee, the toggles, the reach chooser and the submit button', async () => {
        await openForm('xx');
        expect(host.textContent).toContain(xx('New Post'));
        for (const label of ['Title', 'Category', 'Description', 'Location', 'Price']) expect(host.textContent, label).toContain(upperCase(xx(label), 'xx'));
        expect(host.querySelector(`input[placeholder="${xx('What do you need/offer?')}"]`)).not.toBeNull();
        expect(host.querySelector(`input[placeholder="${xx('Describe what you need/offer...')}"]`)).not.toBeNull();
        expect(host.textContent).toContain(upperCase(xx('{n}/5 photos').replace('{n}', '0'), 'xx'));
        expect(host.textContent).toContain(xxFee('The {rate} market fee goes to the Commons.'));
        expect(byText(xx('Add a title'))).not.toBeNull();
        expect(bypassing(), 'the form').toEqual([]);

        // The price: a figure gives the fee line with the amount in it; the unit button steps through its words.
        await type(byLabel(xx('Price')), '10');
        expect(host.textContent).toContain(xxFee('After the {rate} market fee you get {n} Beans.', '9.85'));
        await click(byText(xx('Total')), 'the unit button');
        expect(byText(xx('/ Hr'))).not.toBeNull();
        // Cash too, and the reach chooser's partners.
        await click(buttonHolding(xx('💸 Cash also needed — for fuel or materials')), 'Cash also needed');
        expect(host.textContent).toContain(xx('Cash is for fuel and consumables you paid for — not your time, not your tools. At cost, no markup. Agree the details in chat; the app never handles the money.'));
        await click(byText(xx('🤝 Chosen')), 'Chosen');
        expect(byLabel(xx('Community {name}').replace('{name}', 'Byron Bay'))).not.toBeNull();
        expect(byLabel(xx('Community {name}').replace('{name}', xx('Peer {id}').replace('{id}', '2')))).not.toBeNull();
        expect(host.textContent).toContain(xx('Tap a community to include it'));
        // A Need from a member with no Offer yet: nothing on the form stops it (D1, Marty 5 Dec 2026). The node decides the Need,
        // and its refusal is the gift's sheet (slice FO3), so neither the old note nor the old button is drawn.
        await click(buttonHolding(`${DOT} ${xx('Need')}`), 'Need');
        // On a Need the poster is the one who would pay (Marty, 14 Nov 2026): the same ticked box, its words the other way round.
        expect(buttonHolding(xx("💸 I'll pay cash too — for fuel or materials")), 'the Need cash box').not.toBeNull();
        expect(host.textContent).toContain(xx('Cash covers fuel or materials the helper buys — at cost, not their time or tools.'));
        expect(host.textContent).not.toContain(xx('💸 Cash also needed — for fuel or materials'));
        expect(host.textContent).not.toContain(xx('Cash is for fuel and consumables you paid for — not your time, not your tools. At cost, no markup. Agree the details in chat; the app never handles the money.'));
        expect(host.textContent).not.toContain(xx('💡 Contributions First'));
        expect(byText(xx('🟢 List an Offer first to post Needs'))).toBeNull();
        expect(host.textContent).toContain(xxFee('After the {rate} market fee, the person who helps you gets {n} Beans.', '9.85'));
        expect(bypassing(), 'the form, filled').toEqual([]);
        // The category sheet.
        await click(buttonHolding(xx('Select a category...')), 'the category field');
        expect(host.textContent).toContain(xx('Select Category'));
        expect(host.textContent).toContain(xx('Education'));
        expect(bypassing(), 'the category sheet').toEqual([]);
    });

    it('the form\'s own moments where Beans are off: the note for the price, a missing field, dropping a pin, a photo, the location, a post that fails', async () => {
        // A community with Beans off (the global one): no price, the note in the price's place. A Need asks for a photo here
        // too, as every Offer and Need does (core postRulesFor: needPhoto everywhere).
        store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile: 'global', features: { ...LOCAL, beans: false, escrow: false }, checkedAt: new Date().toISOString() } }));
        net.answer = community({ getBalance: { isBlockedFromTrading: false }, createPost: new Error('') });
        await openForm('xx');
        expect(host.textContent).toContain(xx('No price here: say in the description what you would like in return, or that it is free.'));
        expect(byLabel(xx('Price'))).toBeNull();
        expect(bypassing(), 'the form without Beans').toEqual([]);
        // Sent with nothing filled in. The line hides itself 3 s later on a bare timer in the form, run here on a fake clock so it
        // never outlives the test: left running, it fired after the file's jsdom was gone ("window is not defined", CI 23 Oct).
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const submit = byText(xx('Add a title'));
        expect(submit, 'submit').toBeTruthy();
        await act(async () => { (submit as HTMLElement).click(); });
        expect(host.textContent).toContain(xx('⚠️ Please complete all required fields'));
        await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
        vi.useRealTimers();
        expect(host.textContent).not.toContain(xx('⚠️ Please complete all required fields'));
        // Adding a photo: the shared sheet (utils/post-photo), with Browse files on Android and closed by Back. Then the camera refused.
        await click(byLabel(xx('Add photo')), 'Add photo');
        expect(said()).toEqual([xx('Add Photo'), xx('Choose a source'), xx('Camera'), xx('Gallery'), xx('Browse files')]);
        await pressAlert(xx('Camera'));
        expect(said().slice(-2)).toEqual([xx('Permission needed'), xx('Camera access is needed.')]);
        // My location, refused, then a phone that can't find itself.
        alerts.said.length = 0;
        await click(buttonHolding(xx('My location')), 'My location');
        expect(said()).toEqual([xx('Permission Denied'), xx('Location permission was denied. Please enable it in your device settings to use your current location.'), xx('Cancel'), xx('Open Settings')]);
        alerts.said.length = 0;
        loc.granted = true;
        await click(buttonHolding(xx('My location')), 'My location, no fix');
        expect(said()).toEqual([xx('Error'), xx("Could not get your location. Try 'Drop a pin' instead.")]);
        // Dropping a pin: the banner, Cancel and Confirm Pin, then ✓ once it is down.
        await click(buttonHolding(xx('Drop a pin')), 'Drop a pin');
        expect(host.textContent).toContain(xx('📌 Tap the map to place your pin'));
        expect(byText(xx('Cancel'))).not.toBeNull();
        expect(byText(xx('Confirm Pin'))).not.toBeNull();
        expect(bypassing(), 'dropping a pin').toEqual([]);
        await click(host.querySelector('[data-testid="map"]'), 'the map, where the pin goes');
        await click(byText(xx('Confirm Pin ✓')), 'Confirm Pin ✓');
        expect(host.textContent).toContain(xx('✓ Set'));
        // A Need with every field filled, which the node refuses without a reason.
        await click(buttonHolding(`${DOT} ${xx('Need')}`), 'Need');
        await type(host.querySelector(`input[placeholder="${xx('What do you need/offer?')}"]`), 'A ladder');
        await type(host.querySelector(`input[placeholder="${xx('Describe what you need/offer...')}"]`), 'Two days');
        await click(buttonHolding(xx('Select a category...')), 'the category field');
        // The row itself, the innermost button holding the name (the sheet's backdrop holds every row).
        await click(Array.from(host.querySelectorAll('[data-testid="category-tiles-sheet"] button')).filter((b) => b.textContent?.includes(xx('Tools'))).pop(), 'Tools');
        expect(host.textContent).toContain(xx('{emoji} {label}').replace('{emoji}', categoryEmoji('tools')).replace('{label}', xx('Tools')));
        // Every field filled but the photo: the button asks for one, and is not Post Need until it is there.
        expect(byText(xx('Add a photo')), 'the button, asking for a photo').not.toBeNull();
        expect(byText(xx('Post Need'))).toBeNull();
        roll.gives = true;
        await click(byLabel(xx('Add photo')), 'Add photo');
        await pressAlert(xx('Gallery'));
        expect(host.textContent).toContain(upperCase(xx('{n}/5 photos').replace('{n}', '1'), 'xx'));
        // The photo just added opens Choose what the card shows by itself (Marty, 28 Nov 2026), its words through t() too; Done.
        await settle(2);
        expect(host.textContent).toContain(xx('Choose what the card shows'));
        expect(bypassing(), 'the Adjust screen over the form').toEqual([]);
        await click(host.querySelector('[data-testid="photo-focus-done"]'), 'Done');
        expect(host.textContent).not.toContain(xx('Choose what the card shows'));
        alerts.said.length = 0;
        await click(byText(xx('Post Need')), 'Post Need');
        expect(said()).toEqual([xx('Error'), xx('Could not publish post.')]);
        expect(bypassing(), 'the form at the end').toEqual([]);
    });

    it('the alerts before the form: Recenter map refused, a profile to finish, an unfinished post', async () => {
        await renderIn('xx');
        await click(byLabel(xx('Recenter map')), 'Recenter map');
        expect(said()).toEqual([xx('Permission Denied'), xx('Location permission was denied. Please enable it in your device settings to center the map.'), xx('Cancel'), xx('Open Settings')]);
        root.unmount();
        root = createRoot(host);

        // The map's `?newPost=` link is passed on to the listing screen as it came, and the map opens nothing itself.
        alerts.said.length = 0;
        nav.pushed.length = 0;
        params.now = { newPost: 'offer' };
        await renderIn('xx');
        expect(nav.pushed).toEqual([{ pathname: '/new-listing', params: { newPost: 'offer' } }]);
        expect(said()).toEqual([]);
        root.unmount();
        root = createRoot(host);

        alerts.said.length = 0;
        // Profile S2 (Marty 29 Oct): a photo in canonical-profile does not satisfy this community's gate.
        store.map.set('beanpool_canonical_profile', JSON.stringify({ avatar: 'bundled://bean-green' }));
        net.answer = community({ getMemberProfile: {} });
        params.now = { newPost: 'offer' };
        await renderIn('xx', listing());
        expect(said()).toEqual([xx('Finish your profile first'), xx("Your community likes to know who they're dealing with, so you need a photo before you can post. It only takes a moment."), xx('Not now'), xx('Set up profile')]);
        store.map.delete('beanpool_canonical_profile');
        root.unmount();
        root = createRoot(host);

        alerts.said.length = 0;
        net.answer = community();
        store.map.set('beanpool_offer_draft', JSON.stringify({ anchorUrl: NODE, postType: 'offer', postTitle: 'Half-written', postPhotos: [] }));
        await renderIn('xx', listing());
        expect(said()).toEqual([xx('Unfinished post'), xx('You started a post earlier. Continue it, or start fresh?'), xx('Cancel'), xx('Start fresh'), xx('Continue')]);
        await pressAlert(xx('Continue'));
        expect(bypassing()).toEqual([]);
    });

    it('a build with no maps key says so in the member\'s language', async () => {
        mapsKey.on = false;
        await renderIn('xx');
        expect(host.textContent).toContain(xx('Google Maps is not configured'));
        expect(host.textContent).toContain(xx('API key is missing in build config.'));
        expect(bypassing()).toEqual([]);
    });
});

describe('the Map in English: the words are as they were', () => {
    it('the pill, ADD POST, the previews: nothing bracketed', async () => {
        await renderIn('en');
        expect(bracketed(host)).toBe(0);
        for (const pill of ['All', 'Offers', 'Needs', 'Events']) expect(byText(pill), pill).not.toBeNull();
        expect(buttonHolding('ADD POST')!.textContent).toBe('+ADD POST');
        await click(marker(POSTS[0] as any), 'the eggs pin');
        expect(host.querySelector('[data-testid="map-preview-type-chip"]')?.textContent).toBe('OFFER');
        expect(host.querySelector('[data-testid="map-preview-category-chip"]')?.textContent).toContain('Food');
        expect(host.querySelector('[data-testid="map-preview-author"]')?.textContent).toContain('Kofi');
        expect(host.querySelector('[data-testid="map-preview-author"] [data-testid="author-tier"]')?.textContent).toContain('Elder');
        expect(host.textContent).not.toContain('View Details');
        await click(byLabel('Close'), 'Close');
        await click(marker(POSTS[2] as any), 'the event pin');
        expect(host.querySelector('[data-testid="event-state-chip"]')?.textContent).toBe('UPDATED');
        expect(host.querySelector('[data-testid="event-counts"]')?.textContent).toBe('👥 2 going · 0 interested');
        expect(host.textContent).not.toContain('View event');
    });

    it('the form: the labels in capitals as the style drew them, the fee line whole, Confirm Pin', async () => {
        await openForm('en');
        expect(bracketed(host)).toBe(0);
        for (const label of ['TITLE *', 'CATEGORY *', 'DESCRIPTION *', 'LOCATION *', 'PRICE *', 'PHOTOS * (min 1)']) {
            expect(Array.from(host.querySelectorAll('span')).some((s) => s.textContent === label), label).toBe(true);
        }
        expect(host.textContent).toContain('0/5 PHOTOS');
        expect(host.textContent).toContain('🔁 Repeatable — keep listing active for ongoing bookings');
        const fee = () => Array.from(host.querySelectorAll('span')).find((s) => /^(The|After the) 1\.5% market fee/.test(s.textContent ?? ''))!.textContent;
        expect(fee()).toBe('The 1.5% market fee goes to the Commons. Learn more ⓘ (100% community owned)');
        await type(byLabel('Price'), '10');
        expect(fee()).toBe('After the 1.5% market fee you get 9.85 Beans. Learn more ⓘ (100% community owned)');
        expect(byText('Total')).not.toBeNull();
        expect(byText('FREE')).not.toBeNull();
        await click(byText('🤝 Chosen'), 'Chosen');
        expect(byLabel('Community Byron Bay')).not.toBeNull();
        expect(byLabel('Community Peer 2')).not.toBeNull();
        await click(buttonHolding('Drop a pin'), 'Drop a pin');
        expect(byText('Confirm Pin')).not.toBeNull();
        await click(host.querySelector('[data-testid="map"]'), 'the map');
        expect(byText('Confirm Pin ✓')).not.toBeNull();
    });
});

describe('the listing screen (app/new-listing.tsx): the form out of the map, opened by its link', () => {
    const title = () => host.querySelector('input[placeholder="What do you need/offer?"]') as HTMLInputElement | null;

    it('newPost=need opens the form on Need: the fee line is the Need\'s', async () => {
        net.answer = community({ getBalance: { isBlockedFromTrading: false } });
        params.now = { newPost: 'need' };
        await renderIn('en', listing());
        expect(title(), 'the form').not.toBeNull();
        expect(host.textContent).not.toContain('Contributions First');
        await type(byLabel('Price'), '10');
        expect(host.textContent).toContain('After the 1.5% market fee, the person who helps you gets 9.85 Beans.');
        // Photos are asked for, as every Offer and Need asks.
        expect(Array.from(host.querySelectorAll('span')).some((x) => x.textContent === 'PHOTOS * (min 1)')).toBe(true);
    });

    // 1.01 less the node's 1.5% is exactly one Bean: the one price the fee line can write "1 Beans" at.
    it.each([['offer', 'After the 1.5% market fee you get 1 Bean.'], ['need', 'After the 1.5% market fee, the person who helps you gets 1 Bean.']] as const)('newPost=%s at 1.01: the fee line says one Bean', async (kind, line) => {
        net.answer = community({ getBalance: { isBlockedFromTrading: false } });
        params.now = { newPost: kind };
        await renderIn('en', listing());
        await type(byLabel('Price'), '1.01');
        expect(host.textContent).toContain(line);
        expect(host.textContent).not.toContain('1 Beans');
    });

    it('a tool door\'s fresh draft opens prefilled, nothing asked', async () => {
        store.map.set('beanpool_offer_draft', JSON.stringify({
            anchorUrl: NODE, postType: 'offer', postTitle: 'Lawnmower for loan', postDescription: 'Sharp blade.', postCategory: 'tools',
            postCredits: '5', postPriceType: 'daily', postPhotos: ['data:image/jpeg;base64,abc'], source: 'tool', tool: 'fixture-kit', savedAt: Date.now(),
        }));
        params.now = { newPost: 'offer' };
        await renderIn('en', listing());
        expect(said()).toEqual([]);
        expect(title()?.value).toBe('Lawnmower for loan');
        expect(host.textContent).toContain('1/5 PHOTOS');
    });

    it('newPost=event opens the event form; ✕ on the form takes the member back', async () => {
        params.now = { newPost: 'event' };
        await renderIn('en', listing());
        expect(host.querySelector('[data-testid="event-form"]')).not.toBeNull();
        expect(title()).toBeNull();
        root.unmount();
        root = createRoot(host);
        nav.pushed.length = 0;
        params.now = { newPost: 'offer' };
        await renderIn('en', listing());
        await click(byLabel('Close'), 'the form\'s ✕');
        expect(nav.pushed).toEqual(['back']);
        expect(title()).toBeNull();
    });

    it('"Not now" on the profile question takes the member back: the screen never sits empty', async () => {
        net.answer = community({ getMemberProfile: {} });
        params.now = { newPost: 'offer' };
        await renderIn('en', listing());
        expect(said()[0]).toBe('Finish your profile first');
        await pressAlert('Not now');
        expect(nav.pushed).toEqual(['back']);
    });

    it('"Cancel" on the unfinished post question takes the member back: the screen never sits empty', async () => {
        net.answer = community();
        store.map.set('beanpool_offer_draft', JSON.stringify({ anchorUrl: NODE, postType: 'offer', postTitle: 'Half-written', postPhotos: [] }));
        params.now = { newPost: 'offer' };
        await renderIn('en', listing());
        expect(said()[0]).toBe('Unfinished post');
        await pressAlert('Cancel');
        expect(nav.pushed).toEqual(['back']);
    });
});

/**
 * The Market that froze on iOS (Rob, 9 Nov: "the market is not scrollable or clickable"). The listing screen is a full-window
 * transparentModal that draws nothing until its chooser or form opens. Opened with `newPost=true` it made the chooser (an RN
 * Modal) visible on its first render, while the screen was still being presented; iOS refuses that and React Native never
 * asks again, so no chooser appeared and the empty screen took every tap and scroll. Two rules, both asserted here: nothing
 * is asked for until the stack says the screen is up, and a Modal that never reports it is up sends the member back.
 * `presentation.held` is the fade not finished (stack-sim.ts); `modalControl.refuse` is iOS refusing the Modal.
 */
describe('the listing screen is never left empty on top (iOS Market freeze, 9 Nov)', () => {
    const choosers = () => Array.from(host.querySelectorAll('[data-testid="new-post-type-sheet"]'));
    const wait = async (ms: number) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
    const finishPresenting = async () => { await act(async () => { presentation.finish(); }); await settle(); };

    const row = (label: string) => host.querySelector(`[data-testid="new-post-type-sheet"] [aria-label^="${label}:"]`);

    it.each([['true', { newPost: 'true' }], ['no value', {}]])('newPost %s: the chooser, a view of the screen, is up at once and fades in with it; no Modal is asked for', async (_, link) => {
        presentation.held = true;
        params.now = link as Record<string, string>;
        await renderIn('en', listing());
        expect(choosers(), 'up before the screen has finished').toHaveLength(1);
        expect(host.querySelector('[data-modal]')).toBeNull();
        await finishPresenting();
        expect(choosers()).toHaveLength(1);
        expect(nav.pushed).toEqual([]);
    });

    it.each([
        ['Community Poll', () => host.querySelector('[data-testid="poll-form"]') !== null],
        ['Event', () => host.querySelector('[data-testid="event-form"]') !== null],
        ['Offer', () => said().includes('Finish your profile first')],
        ['Need', () => said().includes('Finish your profile first')],
    ] as const)('%s picked before the screen is up: its Modal or question waits for the screen', async (label, opened) => {
        net.answer = community({ getMemberProfile: {} });
        presentation.held = true;
        params.now = {};
        await renderIn('en', listing());
        await click(row(label), label);
        expect(opened(), 'nothing is presented on a screen still coming up').toBe(false);
        expect(choosers(), 'the chooser waits with it').toHaveLength(1);
        await finishPresenting();
        expect(opened()).toBe(true);
    });

    it('a row picked and then Cancel, both before the screen is up: nothing opens or is asked afterwards', async () => {
        net.answer = community({ getMemberProfile: {} });
        presentation.held = true;
        params.now = {};
        await renderIn('en', listing());
        await click(row('Offer'), 'Offer');
        await click(host.querySelector('[data-testid="new-post-type-sheet"] [aria-label="Cancel"]'), 'Cancel');
        await finishPresenting();
        expect(said()).toEqual([]);
        expect(nav.pushed).toEqual(['back']);
    });

    it('the event and poll links wait too: their Modals are asked for only once the screen is presented', async () => {
        presentation.held = true;
        params.now = { newPost: 'event' };
        await renderIn('en', listing());
        expect(host.querySelector('[data-testid="event-form"]'), 'the event form').toBeNull();
        await finishPresenting();
        expect(host.querySelector('[data-testid="event-form"]')).not.toBeNull();
    });

    it('the form link waits as well: no question is asked, and no form drawn, before the screen is up', async () => {
        net.answer = community({ getMemberProfile: {} });
        presentation.held = true;
        params.now = { newPost: 'offer' };
        await renderIn('en', listing());
        expect(said(), 'an alert is a window of its own: it waits too').toEqual([]);
        await finishPresenting();
        expect(said()[0]).toBe('Finish your profile first');
    });

    it('a second tap\'s copy still goes at once, before its screen is presented', async () => {
        const Other = () => createElement('div', { 'data-testid': 'other' });
        nav.stack = createStack();
        await renderIn('en', nav.stack.host({ index: MapScreen, 'new-listing': NewListingScreen, other: Other }));
        presentation.held = true;
        await act(async () => { for (let i = 0; i < 2; i++) router.push({ pathname: '/new-listing', params: { newPost: 'true' } }); });
        await settle(10);
        expect(nav.stack.names()).toEqual(['index', 'new-listing']);
        await finishPresenting();
        expect(choosers()).toHaveLength(1);
    });

    it('a stack that never says the screen is up does not hold a picked row for ever', async () => {
        presentation.held = true;
        params.now = { newPost: 'true' };
        await renderIn('en', listing());
        await click(row('Community Poll'), 'Community Poll');
        expect(host.querySelector('[data-testid="poll-form"]')).toBeNull();
        await wait(PRESENTED_FALLBACK_MS + 150);
        expect(host.querySelector('[data-testid="poll-form"]')).not.toBeNull();
    });

    it('a Modal the platform refuses (no onShow) sends the member back within the guard: the screen never stays empty', async () => {
        modalControl.refuse = true;
        params.now = { newPost: 'poll' };
        await renderIn('en', listing());
        expect(host.querySelector('[data-modal]'), 'iOS drew nothing').toBeNull();
        await wait(MODAL_SHOW_GUARD_MS / 2);
        expect(nav.pushed, 'not yet').toEqual([]);
        await wait(MODAL_SHOW_GUARD_MS / 2 + 200);
        expect(nav.pushed).toEqual(['back']);
    });

    it('the chooser is no Modal, so the platform has nothing to refuse: it is up and nothing sends the member back', async () => {
        modalControl.refuse = true;
        params.now = { newPost: 'true' };
        await renderIn('en', listing());
        expect(choosers()).toHaveLength(1);
        expect(host.querySelector('[data-modal]')).toBeNull();
        await wait(MODAL_SHOW_GUARD_MS + 300);
        expect(choosers()).toHaveLength(1);
        expect(nav.pushed).toEqual([]);
    });

    it('a refused event Modal does the same', async () => {
        modalControl.refuse = true;
        params.now = { newPost: 'event' };
        await renderIn('en', listing());
        await wait(MODAL_SHOW_GUARD_MS + 200);
        expect(nav.pushed).toEqual(['back']);
    });

    it('a Modal that does show is left alone past the guard (Android and web are not sent back)', async () => {
        params.now = { newPost: 'true' };
        await renderIn('en', listing());
        expect(choosers()).toHaveLength(1);
        await wait(MODAL_SHOW_GUARD_MS + 300);
        expect(choosers()).toHaveLength(1);
        expect(nav.pushed).toEqual([]);
    });

    it('cancelling the chooser leaves once, not twice', async () => {
        params.now = { newPost: 'true' };
        await renderIn('en', listing());
        await click(host.querySelector('[data-testid="new-post-type-sheet"] [aria-label="Cancel"]'), 'Cancel');
        await wait(MODAL_SHOW_GUARD_MS + 300);
        expect(nav.pushed).toEqual(['back']);
    });
});

/**
 * Round 2 of #2984. The chooser on the listing screen was a Modal, and a Poll or Event Modal asked for while it was still
 * closing was refused by iOS. The chooser is now the screen's own content (components/ScreenSheet.tsx), so there is no Modal
 * to close first: every pick opens at once, on iOS too. `modalControl.ios` is iOS's dismissal (profile-events-words-harness.ts):
 * a Modal asked for while one is closing is refused for good.
 */
describe('a Poll or Event picked in the listing screen\'s chooser opens on iOS too (round 2)', () => {
    const choosers = () => Array.from(host.querySelectorAll('[data-testid="new-post-type-sheet"]'));
    const forms = { poll: () => host.querySelector('[data-testid="poll-form"]'), event: () => host.querySelector('[data-testid="event-form"]') };
    const wait = async (ms: number) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
    const pick = (label: string) => click(host.querySelector(`[data-testid="new-post-type-sheet"] [aria-label^="${label}:"]`), `${label} in the chooser`);

    for (const [type, label] of [['poll', 'Community Poll'], ['event', 'Event']] as const) {
        for (const ios of [true, false]) {
            it(`${ios ? 'iOS' : 'Android'}: ${label} opens at once, with no window to wait for; the member is not sent back`, async () => {
                modalControl.ios = ios;
                params.now = {};
                await renderIn('en', listing());
                expect(choosers(), 'the chooser is up').toHaveLength(1);
                await pick(label);
                expect(choosers(), 'the chooser has gone').toHaveLength(0);
                expect(forms[type](), `the ${type} form is up`).not.toBeNull();
                await wait(MODAL_SHOW_GUARD_MS + 300);
                expect(forms[type](), 'and stays up').not.toBeNull();
                expect(nav.pushed, 'nothing sent the member back').toEqual([]);
            });
        }
    }

    it('iOS: the Map\'s ADD POST → chooser → Community Poll opens the poll form on the listing screen, with the Map under it', async () => {
        modalControl.ios = true;
        nav.stack = createStack();
        await renderIn('en', nav.stack.host({ index: MapScreen, 'new-listing': NewListingScreen, other: () => null }));
        await click(buttonHolding('ADD POST'), 'ADD POST');
        expect(nav.stack.names()).toEqual(['index', 'new-listing']);
        await pick('Community Poll');
        expect(forms.poll()).not.toBeNull();
        await wait(MODAL_SHOW_GUARD_MS + 300);
        expect(forms.poll(), 'still up past the guard').not.toBeNull();
        expect(nav.stack.names(), 'the listing screen was not left').toEqual(['index', 'new-listing']);
    });

    it('Cancel takes the member back (a cancel is not a pick)', async () => {
        modalControl.ios = true;
        params.now = {};
        await renderIn('en', listing());
        await click(host.querySelector('[data-testid="new-post-type-sheet"] [aria-label="Cancel"]'), 'Cancel');
        await wait(50);
        expect(nav.pushed).toEqual(['back']);
        expect(forms.poll()).toBeNull();
    });
});

/**
 * One listing screen, for every door. expo-router's push always adds a route, so a second tap before the first screen has
 * covered the window pushed a second /new-listing: each opened its own chooser, and the one underneath, once its chooser
 * closed, could not leave (it was not the screen showing), so it stayed in the stack drawing nothing and taking every tap.
 * These run the real StackRouter (stack-sim.ts): what is asserted is what is LEFT in the stack.
 */
describe('a double tap on any door never stacks two listing screens', () => {
    const Other = () => createElement('div', { 'data-testid': 'other' });
    const SCREENS = { index: MapScreen, 'new-listing': NewListingScreen, other: Other };
    const choosers = () => Array.from(host.querySelectorAll('[data-testid="new-post-type-sheet"]'));
    const chooserCancel = () => host.querySelector('[data-testid="new-post-type-sheet"] [aria-label="Cancel"]');
    const forms = () => host.querySelectorAll('input[placeholder="What do you need/offer?"]');
    const opened = (n: number) => nav.pushed.filter((p) => typeof p === 'object' || (typeof p === 'string' && p.startsWith('/new-listing'))).length === n;

    async function mapInStack() {
        nav.stack = createStack();
        await renderIn('en', nav.stack.host(SCREENS));
        expect(nav.stack.names()).toEqual(['index']);
        return nav.stack;
    }
    /** `n` taps on a door in a row, before anything has been drawn between them. */
    const tapTimes = async (n: number, door: () => unknown) => {
        await act(async () => { for (let i = 0; i < n; i++) door(); });
        await settle(10);
    };

    for (const [name, taps] of [['a double tap', 2], ['a triple tap', 3]] as const) {
        it(`${name} on ADD POST opens one /new-listing and one chooser; Cancel returns to the map with nothing left`, async () => {
            const stack = await mapInStack();
            const add = buttonHolding('ADD POST') as HTMLElement;
            await tapTimes(taps, () => add.click());
            expect(opened(taps), 'every tap pushed, as the door does').toBe(true);
            expect(stack.names()).toEqual(['index', 'new-listing']);
            expect(choosers()).toHaveLength(1);
            await click(chooserCancel(), 'the chooser\'s Cancel');
            expect(stack.names()).toEqual(['index']);
            expect(host.querySelector('[data-modal]')).toBeNull();
        });
    }

    it('a double and a triple tap on the Market\'s + (the same link) leave one screen; the chooser\'s pick opens one form, ✕ returns', async () => {
        const stack = await mapInStack();
        await tapTimes(2, () => router.push({ pathname: '/new-listing', params: { newPost: 'true' } }));
        expect(stack.names()).toEqual(['index', 'new-listing']);
        expect(choosers()).toHaveLength(1);
        await click(host.querySelector('[data-testid="new-post-type-sheet"] [aria-label^="Offer:"]'), 'Offer in the one chooser');
        expect(forms()).toHaveLength(1);
        await click(byLabel('Close'), 'the form\'s ✕');
        expect(stack.names()).toEqual(['index']);
        await tapTimes(3, () => router.push({ pathname: '/new-listing', params: { newPost: 'true' } }));
        expect(stack.names()).toEqual(['index', 'new-listing']);
        expect(choosers()).toHaveLength(1);
    });

    it('a tool door\'s link (a string, with its type) twice or three times opens one form, and ✕ leaves nothing behind', async () => {
        const stack = await mapInStack();
        await tapTimes(3, () => router.push('/new-listing?newPost=offer'));
        expect(stack.names()).toEqual(['index', 'new-listing']);
        expect(forms()).toHaveLength(1);
        await click(byLabel('Close'), 'the form\'s ✕');
        expect(stack.names()).toEqual(['index']);
        expect(forms()).toHaveLength(0);
        await tapTimes(2, () => router.push('/new-listing?newPost=need'));
        expect(stack.names()).toEqual(['index', 'new-listing']);
        expect(forms()).toHaveLength(1);
    });

    it('a copy covered by another screen (a tool opened over it) takes itself out when its chooser closes: never left empty', async () => {
        const stack = await mapInStack();
        await tapTimes(1, () => router.push({ pathname: '/new-listing', params: { newPost: 'true' } }));
        expect(choosers()).toHaveLength(1);
        await tapTimes(1, () => stack.pushOther());
        expect(stack.names()).toEqual(['index', 'new-listing', 'other']);
        await click(chooserCancel(), 'the covered copy\'s Cancel');
        expect(stack.names()).toEqual(['index', 'other']);
        expect(host.querySelector('[data-modal]')).toBeNull();
    });

    it('a screen opened over a listing screen later is not a second tap: the form under it stays, with what the member typed', async () => {
        const stack = await mapInStack();
        await tapTimes(1, () => router.push('/new-listing?newPost=offer'));
        await type(forms()[0], 'Lawnmower');
        await tapTimes(1, () => stack.pushOther());
        await tapTimes(1, () => router.push('/new-listing?newPost=need'));
        expect(stack.names()).toEqual(['index', 'new-listing', 'other', 'new-listing']);
        expect((forms()[0] as HTMLInputElement).value).toBe('Lawnmower');
    });
});

describe('words in capitals, the language\'s way (never the English rule on a translation)', () => {
    const catalog = (lang: string) => phoneCatalog(lang) as Record<string, string>;

    it('Turkish: the form\'s CATEGORY label keeps its dotted capital "İ"; ADD POST is the catalog\'s own capitals', async () => {
        const tr = catalog('tr');
        expect(tr['Category']).toMatch(/i/);
        await openForm('tr');
        expect(host.textContent).toContain(`${tr['Category'].toLocaleUpperCase('tr')} *`);
        expect(host.textContent).not.toContain(tr['Category'].toUpperCase());
        root.unmount();
        root = createRoot(host);
        params.now = {};
        await renderIn('tr');
        expect(buttonHolding(tr['ADD POST'])).not.toBeNull();
    });
});

describe('the Map follows a language picked in Settings', () => {
    const fr = phoneCatalog('fr') as Record<string, string>;
    const MENU = { menuBtn: {}, menuIconWrap: {}, menuIcon: {}, menuText: {}, menuSub: {}, menuChevron: {} };

    it('a pick redraws the top pill and ADD POST in French, with nothing by hand (Marty\'s screenshot, 20 Oct)', async () => {
        await act(async () => {
            root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'] },
                createElement(DrawnInLanguage, null, createElement(LanguageRow as any, { styles: MENU }), createElement(MapScreen))) as any);
        });
        await settle();
        expect(byText('Offers')).not.toBeNull();
        expect(buttonHolding('ADD POST')).not.toBeNull();
        await click(host.querySelector('[data-testid="settings-language"]'), 'Settings → Language');
        await click(host.querySelector('[data-testid="language-fr"]'), 'Français');
        for (const pill of ['All', 'Offers', 'Needs', 'Events']) {
            expect(fr[pill], pill).toBeTruthy();
            expect(byText(fr[pill]), pill).not.toBeNull();
        }
        expect(byText('Offers')).toBeNull();
        expect(buttonHolding(fr['ADD POST'])).not.toBeNull();
        expect(buttonHolding('ADD POST')).toBeNull();
    });
});

// ── 320 dp with text at 1.3× ──────────────────────────────────────────────────────────────────────────────────────
describe('the Map at 320 dp with 1.3× text, in the pseudo-locale', () => {
    it('the top pill scrolls sideways rather than clipping a longer language', async () => {
        await renderIn('xx');
        const pill = byText(xx('Offers'))!;
        expect(pill.closest('[data-horizontal]')?.getAttribute('data-horizontal')).toBe('true');
    });

    it('the form: no word wider than the sheet; what sits in a row that cannot wrap is named here', async () => {
        await openForm('xx');
        await click(byText(xx('🤝 Chosen')), 'Chosen');
        // The sheet: 320 dp less its 14 dp padding a side.
        const found = unfit(host, 320 - 2 * 14, WRITTEN);
        // The form moved as it was (MAP-FORM), its layout with it (map.tsx's go was words only, Marty, 20 Oct). These rows hold translated words
        // beside each other without wrapping; measured in xx and listed in the PR for Marty's call. Anything new fails.
        const KNOWN = [`stuck in a row: ${xx('My location')}`, `stuck in a row: ${xx('Drop a pin')}`, `stuck in a row: ${xx('New Post')}`];
        expect(found.filter((line) => !KNOWN.includes(line))).toEqual([]);
        // The sheet's title shares its row (space-between) with the 32 dp ✕ only, and fits beside it (18 dp, 0.5 letter-spacing).
        const title = xx('New Post');
        expect(widthOf(title, 18 * SCALE) + Array.from(title).length * 0.5 * SCALE + 32).toBeLessThanOrEqual(320 - 2 * 14);
    });

    it("a Need's cash box and its note (Marty, 14 Nov 2026): no word wider than the sheet, nothing new stuck in a row", async () => {
        await openForm('xx');
        await click(buttonHolding(`${DOT} ${xx('Need')}`), 'Need');
        await click(buttonHolding(xx("💸 I'll pay cash too — for fuel or materials")), "I'll pay cash too");
        expect(host.textContent).toContain(xx('Cash covers fuel or materials the helper buys — at cost, not their time or tools.'));
        const found = unfit(host, 320 - 2 * 14, WRITTEN);
        const KNOWN = [`stuck in a row: ${xx('My location')}`, `stuck in a row: ${xx('Drop a pin')}`, `stuck in a row: ${xx('New Post')}`];
        expect(found.filter((line) => !KNOWN.includes(line))).toEqual([]);
    });

    it('ADD POST in xx clears the left pill on a 320 dp phone', async () => {
        await renderIn('xx');
        // The button: right 24, 20 dp padding a side, the + (20 dp text) and a 6 dp gap; the left pill: 16 + 48 dp.
        const words = widthOf(xx('ADD POST'), 13 * SCALE);
        const plus = widthOf('+', 20 * SCALE);
        expect(24 + 20 + plus + 6 + words + 20).toBeLessThanOrEqual(320 - 16 - 48 - 8);
    });
});

/**
 * New Post is one screen with two steps (DESIGN-market-small-screens-2612 §5.1, A29 of the 23 Dec sweep): the chooser and the
 * form are this screen's own content. The chooser stays until the form is there, so there is never a screen with neither.
 */
describe('New Post: one screen, two steps', () => {
    const sheet = () => host.querySelector('[data-testid="new-post-type-sheet"]');
    const pick = (label: string) => click(sheet()?.querySelector(`[aria-label^="${label}:"]`), `${label} in the chooser`);
    const title = () => host.querySelector('input[placeholder="What do you need/offer?"]') as HTMLInputElement | null;
    const button = () => host.querySelector('[data-testid="post-submit-words"]')!;
    const tiles = () => host.querySelector('[data-testid="category-tiles-sheet"]');
    /** Android's Back. False: nothing here took it, so it is the navigator's. */
    const pressBack = async () => {
        let taken = false;
        await act(async () => { for (let i = backs.length - 1; i >= 0 && !taken; i--) taken = backs[i](); });
        await settle();
        return taken;
    };
    const chooser = async () => {
        backs.length = 0;
        net.answer = community({ getBalance: { isBlockedFromTrading: false } });
        params.now = { newPost: 'true' };
        await renderIn('en', listing());
    };

    it('the chooser stays until the form is there, and a second tap meanwhile picks nothing', async () => {
        let answer: (v: unknown) => void = () => {};
        await chooser();
        net.answer = community({ getMemberProfile: new Promise((r) => { answer = r; }) });
        await pick('Offer');
        expect(sheet(), 'still there while the form is got ready').not.toBeNull();
        expect(title()).toBeNull();
        await pick('Need');
        await act(async () => { answer({ avatar_url: 'https://riverside.example/a.jpg' }); });
        await settle();
        expect(sheet()).toBeNull();
        expect(title(), 'the form').not.toBeNull();
        expect(host.querySelector('[data-marker]')).toBeNull();
        expect(button().textContent).toBe('Add a title');
        expect(nav.pushed).toEqual([]);
    });

    it('Back from the form shows the chooser; the next pick shows the form as it was, asking nothing', async () => {
        await chooser();
        await pick('Offer');
        await type(title(), 'Lawnmower for loan');
        expect(await pressBack(), 'Back is taken by the form').toBe(true);
        expect(title()).toBeNull();
        expect(sheet()).not.toBeNull();
        expect(nav.pushed, 'the screen is not left').toEqual([]);
        alerts.said.length = 0;
        await pick('Need');
        expect(title()?.value).toBe('Lawnmower for loan');
        expect(said(), 'no "Unfinished post"').toEqual([]);
        expect(await pressBack()).toBe(true);
        expect(await pressBack(), 'Back on the chooser closes it').toBe(true);
        await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
        expect(nav.pushed).toEqual(['back']);
    });

    it('a form opened by its own link has no chooser behind it: Back is the navigator\'s', async () => {
        backs.length = 0;
        net.answer = community({ getBalance: { isBlockedFromTrading: false } });
        params.now = { newPost: 'offer' };
        await renderIn('en', listing());
        expect(title()).not.toBeNull();
        expect(await pressBack()).toBe(false);
    });

    it('Back leaves "Drop a pin" first', async () => {
        await chooser();
        await pick('Offer');
        await click(buttonHolding('Drop a pin'), 'Drop a pin');
        expect(title()).toBeNull();
        expect(await pressBack()).toBe(true);
        expect(title(), 'the form again, not the chooser').not.toBeNull();
        expect(sheet()).toBeNull();
    });

    it('the button takes the member to the first thing missing and opens it; the categories are tiles with no All', async () => {
        await chooser();
        await pick('Offer');
        await type(title(), 'Lawnmower');
        expect(button().textContent).toBe('Pick a category');
        await click(button(), 'the button');
        expect(tiles(), 'the tiles are open').not.toBeNull();
        expect(tiles()!.querySelectorAll('[data-testid^="category-tile-"]')).toHaveLength(17);
        expect(tiles()!.querySelector('[data-testid="category-tile-all"]')).toBeNull();
        expect(await pressBack(), 'Back closes the tiles').toBe(true);
        expect(tiles()).toBeNull();
        expect(title()).not.toBeNull();
        await click(button(), 'the button');
        await click(tiles()!.querySelector('[data-testid="category-tile-tools"]'), 'Tools');
        expect(tiles()).toBeNull();
        expect(button().textContent).toBe('Add a description');
        await type(host.querySelector('input[placeholder="Describe what you need/offer..."]'), 'Sharp blade');
        expect(button().textContent).toBe('Add a photo');
        alerts.said.length = 0;
        await click(button(), 'the button');
        expect(said().slice(0, 1), 'the photo sheet').toEqual(['Add Photo']);
        const photosRow = () => byLabel('Add photo')!.parentElement!;
        expect(photosRow().getAttribute('data-border-color'), 'marked as missing').toBe(lightColors.feedback.danger.fg);
        roll.gives = true;
        await pressAlert('Gallery');
        expect(host.textContent).toContain('1/5 PHOTOS');
        expect(photosRow().getAttribute('data-border-color'), 'filled: the mark goes').toBeNull();
    });

    /** Every route that fills a required field, after a Post that marked them all: that field's mark goes. */
    const marked = (el: Element | null | undefined) => el?.getAttribute('data-border-color') === lightColors.feedback.danger.fg;
    const box = {
        title: () => title(),
        category: () => buttonHolding('▼'),
        description: () => host.querySelector('input[placeholder="Describe what you need/offer..."]'),
        photos: () => byLabel('Add photo')?.parentElement,
        price: () => byLabel('Price'),
    };
    const gallery = async () => { roll.gives = true; await pressAlert('Gallery'); };
    const ROUTES: Array<[string, Array<keyof typeof box>, () => Promise<void>]> = [
        ['typing the title', ['title'], () => type(title(), 'Lawnmower')],
        ['a category tile', ['category'], async () => {
            await click(box.category(), 'the category row');
            await click(tiles()!.querySelector('[data-testid="category-tile-tools"]'), 'Tools');
        }],
        ['typing the description', ['description'], () => type(box.description(), 'Sharp blade')],
        ['a photo through the Post button', ['photos'], async () => {
            await type(title(), 'Lawnmower');
            await click(box.category(), 'the category row');
            await click(tiles()!.querySelector('[data-testid="category-tile-tools"]'), 'Tools');
            await type(box.description(), 'Sharp blade');
            await click(button(), 'Add a photo');
            await gallery();
        }],
        ['a photo through the camera box', ['photos'], async () => { await click(byLabel('Add photo'), '📷'); await gallery(); }],
        ['FREE', ['price'], () => click(byText('FREE'), 'FREE')],
        ['a pricing guide pick', ['title', 'category', 'description', 'price'], async () => {
            await act(async () => { guide.pick!({ category: 'tools', name: 'Mower hire', description: 'An afternoon' }, 5); });
            await settle();
        }],
    ];
    it.each(ROUTES)('%s clears that field\'s red mark', async (_, fields, fill) => {
        await chooser();
        await pick('Offer');
        await type(byLabel('Price'), '1.234');
        // The Post button marks everything missing, then takes the member to the title.
        await click(button(), 'the button');
        for (const f of fields) expect(marked(box[f]()), `${f} marked first`).toBe(true);
        await fill();
        for (const f of fields) expect(marked(box[f]()), `${f} filled`).toBe(false);
    });
});

/**
 * With a ScreenSheet open, a screen reader reaches what is in it, its close included, and nothing else the screen draws.
 * The drawn tree is read the way each platform reads it: VoiceOver ignores the siblings of a view marked
 * accessibilityViewIsModal and any view with accessibilityElementsHidden; TalkBack any view with no-hide-descendants.
 */
describe('nothing behind a sheet of the listing screen can be reached by a screen reader', () => {
    const reachableOnIos = (el: Element) => {
        for (let e: Element | null = el; e && e !== host; e = e.parentElement) {
            if (e.hasAttribute('data-ios-hidden')) return false;
            const siblings = Array.from(e.parentElement!.children).filter((s) => s !== e);
            if (siblings.some((s) => s.hasAttribute('data-ios-modal'))) return false;
        }
        return true;
    };
    const reachableOnAndroid = (el: Element) => !el.closest('[data-android-hidden]');
    const SHEETS = [
        ['the chooser', 'new-post-type-sheet', 'Close create post sheet', async () => {}],
        ['the category tiles', 'category-tiles-sheet', 'Close category picker', async () => {
            await click(host.querySelector('[data-testid="new-post-type-sheet"] [aria-label^="Offer:"]'), 'Offer');
            await click(buttonHolding('Select a category...'), 'the category row');
        }],
    ] as const;

    it.each(SHEETS)('%s', async (_, testID, closeLabel, open) => {
        net.answer = community({ getBalance: { isBlockedFromTrading: false } });
        params.now = { newPost: 'true' };
        await renderIn('en', listing());
        await open();
        const sheet = host.querySelector(`[data-testid="${testID}"]`)!;
        const cover = sheet.parentElement!;
        const close = byLabel(closeLabel)!;
        const all = Array.from(host.querySelectorAll('button, input'));
        const inSheet = all.filter((el) => cover.contains(el));
        const behind = all.filter((el) => !cover.contains(el));
        expect(inSheet).toContain(close);
        expect(inSheet.length).toBeGreaterThan(1);
        for (const [platform, reachable] of [['iOS', reachableOnIos], ['Android', reachableOnAndroid]] as const) {
            expect(behind.filter(reachable).map((el) => el.getAttribute('aria-label') ?? el.textContent), `${platform}: reachable behind the sheet`).toEqual([]);
            expect(inSheet.filter((el) => !reachable(el)), `${platform}: the sheet and its close`).toEqual([]);
        }
    });

    it('those are all the sheets: a new ScreenSheet joins the table above', async () => {
        const { readFileSync, readdirSync } = await import('node:fs');
        const { resolve } = await import('node:path');
        const at = (rel: string) => resolve(__dirname, '../..', rel);
        const users = ['app', 'components'].flatMap((dir) => (readdirSync(at(dir), { recursive: true }) as string[])
            .filter((f) => f.endsWith('.tsx'))
            .flatMap((f) => Array.from(readFileSync(at(`${dir}/${f}`), 'utf8').matchAll(/<ScreenSheet\b/g), () => `${dir}/${f}`)));
        expect(users.sort()).toEqual(['app/new-listing.tsx', 'components/NewPostTypeSheet.tsx']);
    });
});

/**
 * The listing screen waits for the phone, the node and the person. Whatever answers after the member has left must not ask
 * them anything, take them anywhere or cost them what they wrote.
 */
describe('nothing is asked, opened or lost after the member has left the listing screen', () => {
    const held = () => {
        let answer: (v: unknown) => void = () => {};
        let fail: (e: unknown) => void = () => {};
        const promise = new Promise<unknown>((resolve, reject) => { answer = resolve; fail = reject; });
        return { promise, answer: (v: unknown) => answer(v), fail: (e: unknown) => fail(e) };
    };
    const NEED = { postType: 'need', postTitle: 'Borrow a ladder', postDescription: 'For the gutters', postCategory: 'tools', postPhotos: [], postCredits: '5' };
    const keepNeed = () => store.map.set('beanpool_need_aside', JSON.stringify({ anchorUrl: NODE, form: NEED, focus: null, seed: null }));
    const OFFER = { anchorUrl: NODE, postType: 'offer', postTitle: 'Mower', postDescription: 'Sharp', postCategory: 'tools', postPhotos: ['data:image/jpeg;base64,/9j/'], postCredits: '2', postLat: -28.6, postLng: 153.6, postAudience: { scope: 'public', groupId: '' } };
    const cancelChooser = () => click(host.querySelector('[data-testid="new-post-type-sheet"] [aria-label="Cancel"]'), 'Cancel');
    const closeForm = () => click(byLabel('Close'), 'the form\'s ✕');
    /** The navigator's own Back or a swipe: the screen goes without its `leave`. */
    const removeScreen = async () => { await act(async () => { root.unmount(); }); root = createRoot(host); };
    const answered = async (run: () => void) => { await act(async () => { run(); }); await settle(); await act(async () => { await new Promise((r) => setTimeout(r, 400)); }); };

    it.each([
        ['Cancel on the chooser', async () => { params.now = {}; await renderIn('en', listing()); await click(host.querySelector('[data-testid="new-post-type-sheet"] [aria-label^="Offer:"]'), 'Offer'); await cancelChooser(); }, ['back']],
        ['the navigator\'s Back on a form opened by its link', async () => { params.now = { newPost: 'offer' }; await renderIn('en', listing()); await removeScreen(); }, []],
    ] as const)('the balance read for a Need set aside, left by %s: no "Unfinished post" after', async (_, openAndLeave, went) => {
        const balance = held();
        net.answer = community({ getMemberProfile: { avatar_url: 'https://riverside.example/a.jpg' }, refreshBalanceFromServer: balance.promise });
        keepNeed();
        store.map.set('beanpool_offer_draft', JSON.stringify(OFFER));
        await openAndLeave();
        await answered(() => balance.answer({ gift: { open: true }, balance_c: 0 }));
        expect(said()).toEqual([]);
        expect(nav.pushed).toEqual(went);
        expect(store.map.has('beanpool_need_aside'), 'the Need still waits').toBe(true);
    });

    it('a location read that fails: no "Could not get your location" over the screen the member went back to', async () => {
        const reading = held();
        loc.granted = true;
        loc.reading = reading.promise;
        net.answer = community({ getBalance: { isBlockedFromTrading: false } });
        await openForm('en');
        await click(buttonHolding('My location'), 'My location');
        await closeForm();
        await answered(() => reading.answer(null));
        expect(said()).toEqual([]);
        expect(nav.pushed).toEqual(['back']);
    });

    /** An Offer's Post, held: the form is closed while it is sending. */
    const closedWhileSending = async (over: { aside?: boolean; after?: string } = {}) => {
        const sending = held();
        net.answer = community({ createPost: sending.promise, getBalance: { isBlockedFromTrading: false } });
        if (over.aside) keepNeed();
        store.map.set('beanpool_offer_draft', JSON.stringify({ ...OFFER, source: 'tool', tool: 'a-tool', savedAt: Date.now() }));
        params.now = { newPost: 'offer', ...(over.after ? { after: over.after } : {}) };
        await renderIn('en', listing());
        await click(host.querySelector('[data-testid="post-submit-words"]')!.parentElement, 'Post');
        expect(net.calls).toContain('db.createPost');
        await closeForm();
        return sending;
    };

    it.each([['from a + ', undefined], ['from the middle of something ', 'back']])('an Offer posted %safter the form was closed: nowhere else is opened', async (_, after) => {
        const sending = await closedWhileSending({ after });
        await answered(() => sending.answer({ post: { id: 'new' } }));
        expect(nav.pushed).toEqual(['back']);
        expect(said()).toEqual([]);
    });

    it('an Offer posted after the form was closed leaves the Need set aside on the phone', async () => {
        const sending = await closedWhileSending({ aside: true });
        await answered(() => sending.answer({ post: { id: 'new' } }));
        expect(store.map.has('beanpool_need_aside'), 'the Need still waits').toBe(true);
        expect(said()).toEqual([]);
        expect(nav.pushed).toEqual(['back']);
    });

    /** Back in a form that has the chooser behind it. While the Post sends it is the navigator's, which takes the screen away. */
    it('Back while an Offer from the chooser is sending leaves the screen: the Need stays, and nothing else is opened', async () => {
        const sending = held();
        backs.length = 0;
        const back = () => { let taken = false; for (let i = backs.length - 1; i >= 0 && !taken; i--) taken = backs[i](); return taken; };
        net.answer = community({
            createPost: sending.promise, getBalance: { isBlockedFromTrading: false },
            getMemberProfile: { avatar_url: 'https://riverside.example/a.jpg' }, refreshBalanceFromServer: { gift: { open: false }, balance_c: 0 },
        });
        keepNeed();
        store.map.set('beanpool_offer_draft', JSON.stringify(OFFER));
        params.now = { newPost: 'true' };
        await renderIn('en', listing());
        await click(host.querySelector('[data-testid="new-post-type-sheet"] [aria-label^="Offer:"]'), 'Offer');
        await settle();
        await pressAlert('Continue');
        alerts.said.length = 0;
        await click(host.querySelector('[data-testid="post-submit-words"]')!.parentElement, 'Post');
        expect(net.calls).toContain('db.createPost');
        let taken = true;
        await act(async () => { taken = back(); });
        expect(taken, 'Back is the navigator\'s').toBe(false);
        expect(host.querySelector('[data-testid="new-post-type-sheet"]'), 'not the chooser').toBeNull();
        await removeScreen();
        await answered(() => sending.answer({ post: { id: 'new' } }));
        expect(store.map.has('beanpool_need_aside'), 'the Need still waits').toBe(true);
        expect(said()).toEqual([]);
        expect(nav.pushed).toEqual([]);
    });

    it('a Post that fails after the form was closed is still told: the member is not left thinking it went', async () => {
        const sending = await closedWhileSending();
        await answered(() => sending.fail(new Error('No connection.')));
        expect(said().slice(0, 2)).toEqual(['Error', 'No connection.']);
    });
});
