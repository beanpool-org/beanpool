// @vitest-environment jsdom
/**
 * The Need door's set-aside Need (DESIGN-credit-unlock-offer-fable.md §2.7, slice FO3, review of #3432): app/new-listing.tsx
 * drawn for real. A Need the node refuses (OFFER_FIRST) shows the gift's sheet; Post my Offer opens the ideas; an idea fills
 * the same form as an Offer, and the Need waits aside (utils/need-aside.ts). What the review found, each pinned here:
 *  1. A Need opened from a forum topic ("Make this a Need"): the Offer posted from the ideas is never linked to that topic,
 *     the Need comes back with the topic still its own, the thank-you shows, and the Need, once posted, is the one linked.
 *  2. The Need set aside is kept on the phone, not only in the screen: Close (or the app shut) and the next open offer the
 *     Need with its title, words and photos; an idea opened later posts first and then brings the Need back.
 *  3. The Need's photos keep the focus the member chose through all of it.
 *  4. (Round 3.) Continue with a Need set aside brings back the Offer the member was writing, as they changed it (from the
 *     Need door's ideas, or an idea opened later from Home or a listing), and the Need waits on until that Offer posts: the
 *     node refuses the Need until then. Only with no Offer written (Something else, left blank) does the Need come straight back.
 * Start fresh lets the Need go. (A tool's Need door never opens over a Need set aside: tools-template.test.ts.)
 *
 * The harness is map-words-render.test.ts's (the form's own test): the same stand-ins for the native side, the node client
 * (net-spy-db) and storage. The Adjust screen is a stand-in whose Done hands back `focusPick.next`, so a case can choose a
 * focus without dragging; each photo picked is a new one, so the Need's and the Offer's photos never share a focus.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../components/useKeepCaretVisible', () => ({ useKeepCaretVisible: () => ({ scrollRef: { current: null }, scrollProps: {} }) }));
import Module from 'node:module';
import { act, createElement, forwardRef, useImperativeHandle } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const alerts = vi.hoisted(() => ({ said: [] as string[], buttons: [] as Array<{ text?: string; onPress?: () => unknown }> }));
vi.mock('react-native', async () => (await import('./profile-events-words-harness')).nativeMock(alerts));
const params = vi.hoisted(() => ({ now: {} as Record<string, string> }));
const nav = vi.hoisted(() => ({ pushed: [] as unknown[] }));
const SOLO_ROUTE = vi.hoisted(() => ({ key: 'solo-route', name: 'new-listing' }));
vi.mock('expo-router', async () => {
    const { useEffect: effect } = await import('react');
    const { addTransitionListener } = await import('./stack-sim');
    const solo = {
        addListener: addTransitionListener, isFocused: () => true, goBack: () => { nav.pushed.push('goBack'); },
        dispatch: () => { nav.pushed.push('goBack'); },
        getState: () => ({ key: 'solo', index: 0, routes: [SOLO_ROUTE] }),
    };
    return {
        router: {
            push: (to: unknown) => { nav.pushed.push(to); }, navigate() {}, setParams() {},
            back: () => { nav.pushed.push('back'); }, canGoBack: () => true, canDismiss: () => false, dismissAll() {}, replace() {},
        },
        useFocusEffect: (cb: () => void | (() => void)) => effect(() => cb(), [cb]),
        useNavigation: () => solo,
        useLocalSearchParams: () => params.now,
    };
});
vi.mock('@react-navigation/native', async () => {
    const { StackActions } = await import('@react-navigation/routers');
    return { StackActions, useRoute: () => SOLO_ROUTE };
});
const store = vi.hoisted(() => ({ map: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => store.map.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => { store.map.set(k, v); }),
        removeItem: vi.fn(async (k: string) => { store.map.delete(k); }),
    },
}));
const TAP = { latitude: -28.6543, longitude: 153.6123 };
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
vi.mock('../maps', () => ({ HAS_MAPS_KEY: true }));
vi.mock('expo-location', () => ({
    getForegroundPermissionsAsync: async () => ({ status: 'denied', canAskAgain: false }),
    requestForegroundPermissionsAsync: async () => ({ status: 'denied' }),
    getCurrentPositionAsync: async () => { throw new Error('no fix'); },
    getLastKnownPositionAsync: async () => null,
}));
// The Gallery gives one photo each time, and each photo is a new one (its own data, so its own focus).
const roll = vi.hoisted(() => ({ n: 0 }));
vi.mock('expo-image-picker', () => ({
    requestCameraPermissionsAsync: async () => ({ granted: false }),
    launchCameraAsync: async () => ({ canceled: true, assets: [] }),
    launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///roll/photo.jpg' }] }),
}));
vi.mock('expo-image-manipulator', () => ({ manipulateAsync: async () => ({ base64: `photo${++roll.n}` }), SaveFormat: { JPEG: 'jpeg' } }));
// The Adjust screen: Done hands back the focus a case chose (null: none chosen).
const focusPick = vi.hoisted(() => ({ next: null as null | { x: number; y: number } }));
vi.mock('../../components/PhotoFocusAdjust', () => ({
    PhotoFocusAdjust: ({ visible, onDone }: { visible: boolean; onDone: (f: unknown) => void }) =>
        (visible ? createElement('button', { 'data-testid': 'photo-focus-done', onClick: () => onDone(focusPick.next) }, 'Done') : null),
}));
// The starter door's module (tools/doors.ts, which the form loads when an idea is picked) keeps a tool's photos in files: not here.
vi.mock('../../tools/photos', () => ({ keepToolPhoto: async () => null, toolPhotoDataUri: async () => null }));
// The form loads that module (import()) only when an idea is picked, and on a busy runner its first load takes real time: CI
// failed here twice when the title was read a fixed number of ticks after the pick. Here its first load always takes a while,
// so a case that reads the form before the idea is in it fails every run, not one run in many.
vi.mock('../../tools/doors', async (importOriginal) => { await new Promise((r) => setTimeout(r, 60)); return importOriginal(); });
vi.mock('@react-native-picker/picker', () => ({ Picker: Object.assign(() => null, { Item: () => null }) }));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: ({ name }: { name: string }) => createElement('i', { 'data-icon': name }) }));
vi.mock('expo-image', () => ({ Image: () => createElement('img') }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: ({ children }: { children?: unknown }) => createElement('div', null, children as any) }));
vi.mock('expo-haptics', () => ({ impactAsync: async () => {}, notificationAsync: async () => {}, selectionAsync: async () => {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {}, WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1, WHEN_UNLOCKED: 2, AFTER_FIRST_UNLOCK: 3 }));
vi.mock('expo-crypto', async () => {
    const { randomBytes } = await import('node:crypto');
    let n = 0;
    return { getRandomBytes: (len: number) => new Uint8Array(randomBytes(len)), randomUUID: () => `uuid-${++n}` };
});
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));
vi.mock('react-native-safe-area-context', () => ({
    SafeAreaView: ({ children }: { children?: unknown }) => createElement('div', null, children as any),
    useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: ({ children }: { children?: unknown }) => createElement('div', null, children as any) }));
vi.mock('../../services/pillar-sync', () => ({ requestSync: async () => {}, isPillarSyncActive: () => false, syncLandedOnThisCopy: async () => false, PILLAR_SYNC_ENDED: 'pillar_sync_ended' }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return {
        useTheme: () => ({ theme: 'light', colors: lightColors }),
        useStyles: (make: (t: { theme: string; colors: unknown }) => unknown) => make({ theme: 'light', colors: lightColors }),
    };
});
const ME = { publicKey: 'me-key', callsign: 'Sam' };
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: ME }) }));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => createElement('span', { 'data-avatar': 'true' }) }));
vi.mock('../../components/NewPollModal', () => ({ NewPollModal: () => null }));
vi.mock('../../components/NewEventModal', () => ({ NewEventModal: () => null }));
vi.mock('../../components/info-content/PricingInfoModal', () => ({ PricingInfoModal: () => null }));
vi.mock('../../components/PricingGuideModal', () => ({ PricingGuideModal: () => null }));
vi.mock('../node-post', () => ({
    signedGet: () => new Promise(() => {}), signedPost: () => new Promise(() => {}),
    anchorUrl: async () => store.map.get('beanpool_anchor_url') ?? null,
}));
vi.mock('../blocklist', () => ({ getBlockedUsers: async () => [], BLOCKLIST_UPDATED_EVENT: 'blocklist_updated' }));
// The topic's link (utils/forum-need.ts linkPostedNeed reads ./forum when it first links).
const forum = vi.hoisted(() => ({ links: [] as unknown[][] }));
vi.mock('../forum', () => ({ linkForumTarget: vi.fn(async (...args: unknown[]) => { forum.links.push(args); }) }));
// The node: each Post answered in turn from `posts` (an Error is a refusal), everything the form reads before it answered too.
// `balance`: the node's balance answer (refreshBalanceFromServer) the form reads when a Need waits aside; null: not read.
const net = vi.hoisted(() => ({ calls: [] as string[], posts: [] as unknown[], sent: [] as Record<string, unknown>[], balance: null as unknown }));
vi.mock('../db', async () => (await import('./net-spy-db')).dbStandIn(net.calls, (name, args) => {
    if (name === 'createPost') {
        net.sent.push(args[0] as Record<string, unknown>);
        const next = net.posts.shift();
        return next instanceof Error ? Promise.reject(next) : Promise.resolve(next ?? { post: { id: (args[0] as { id: string }).id }, giftOpened: null });
    }
    if (name === 'getMemberProfile') return Promise.resolve({ avatar_url: 'https://riverside.example/a.jpg' });
    if (name === 'getReachablePeers') return Promise.resolve([]);
    if (name === 'refreshBalanceFromServer') return Promise.resolve(net.balance);
    return undefined;
}));

import NewListingScreen from '../../app/new-listing';
import { handNeedSeed, needSeedFrom } from '../forum-need';
import { NEED_ASIDE_KEY } from '../need-aside';

const NODE = 'https://riverside.example';
const LOCAL = { beans: true, escrow: true, showcase: false, exampleListings: true };
const MARTY = { pubkey: 'ab'.repeat(32), name: 'Marty' };
/** The node's answer to a newcomer's Need: share a first Offer first (code beside the sentence, as db.ts keeps it). */
const offerFirst = () => Object.assign(new Error('Share one thing you could offer first.'), { code: 'OFFER_FIRST' });
const OPENED = { amount_c: 10_000, from: [MARTY], community: false };
const NEED_TITLE = 'Borrow a long ladder';
const NEED_WORDS = 'For the gutters, two days';
const NEED_FOCUS = { x: 0.2, y: 0.8 };
/** The member's own words for the idea's Offer, in place of the idea's. */
const MY_WORDS = 'Two hours on a Saturday, I bring my own gloves';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    net.calls.length = 0;
    net.posts = [];
    net.sent = [];
    net.balance = null;
    forum.links = [];
    params.now = {};
    nav.pushed.length = 0;
    alerts.said.length = 0;
    alerts.buttons = [];
    roll.n = 0;
    focusPick.next = null;
    store.map.clear();
    store.map.set('beanpool_anchor_url', NODE);
    store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile: 'local', features: LOCAL, checkedAt: new Date().toISOString() } }));
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 404 })) as typeof fetch;
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const settle = async (n = 8) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
/** Ticks (each inside act, as settle's) until `ready()` holds, for at most `ms`: for a wait on a real load, not a count of ticks. */
const settleUntil = async (ready: () => boolean, ms = 10_000) => {
    const end = Date.now() + ms;
    while (!ready() && Date.now() < end) await settle(1);
};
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
const byLabel = (shown: string) => host.querySelector(`[aria-label="${shown}"]`);
const byText = (shown: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === shown) ?? null;
const buttonHolding = (shown: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes(shown)) ?? null;
const byId = (id: string) => host.querySelector(`[data-testid="${id}"]`);
const titleBox = () => host.querySelector('input[placeholder="What do you need/offer?"]') as HTMLInputElement | null;
const wordsBox = () => host.querySelector('input[placeholder="Describe what you need/offer..."]') as HTMLInputElement | null;
const kept = () => store.map.get(NEED_ASIDE_KEY) ?? null;

/** The form, opened by `newPost` (and Make this a Need's topic, when given). */
async function open(newPost: 'need' | 'offer', fromTopic?: string) {
    params.now = { newPost, ...(fromTopic ? { fromTopic } : {}) };
    await act(async () => { root.render(createElement(NewListingScreen) as any); });
    await settle(12);
}
/** A fresh screen, as the next open of the form is (the last one went: Close, Back, or the app shut). */
async function reopen(newPost: 'need' | 'offer') {
    act(() => root.unmount());
    root = createRoot(host);
    alerts.buttons = [];
    await open(newPost);
}
/** The pin, dropped on the form's map. */
async function dropPin() {
    await click(buttonHolding('Drop a pin'), 'Drop a pin');
    await click(byId('map'), 'the map');
    await click(byText('Confirm Pin ✓'), 'Confirm Pin ✓');
}
/** One photo from the Gallery, its Adjust screen's Done handing back `focus`. */
async function addPhoto(focus: { x: number; y: number } | null) {
    focusPick.next = focus;
    await click(byLabel('Add photo'), 'Add photo');
    await pressAlert('Gallery');
    await settle(4);
    await click(byId('photo-focus-done'), 'Done on the photo just added');
}
/** The Need from the topic: its title and words are the topic's; the category, the pin and a photo with its focus. */
async function writeNeedFromTopic() {
    handNeedSeed(needSeedFrom('t1', NEED_TITLE, NEED_WORDS));
    await open('need', 't1');
    expect(titleBox()?.value).toBe(NEED_TITLE);
    expect(wordsBox()?.value).toBe(NEED_WORDS);
    await click(buttonHolding('Select a category...'), 'the category field');
    await click(Array.from(host.querySelectorAll('[data-testid="category-tiles-sheet"] button')).filter((b) => b.textContent?.includes('Tools')).pop(), 'Tools');
    await dropPin();
    await addPhoto(NEED_FOCUS);
    await type(byLabel('Price'), '5');
    expect(byText('Post Need'), 'every field of the Need filled').not.toBeNull();
}
/**
 * Post Need, refused (OFFER_FIRST): the gift's sheet; Post my Offer; the first idea fills this form as an Offer (or, with
 * `something-else`, Something else leaves it a blank Offer).
 */
async function toTheIdeasOffer(pick: 'idea' | 'something-else' = 'idea') {
    net.posts.push(offerFirst());
    await click(byText('Post Need'), 'Post Need');
    expect(byId('gift-spend-sheet'), 'the gift\'s sheet, not "Error"').not.toBeNull();
    expect(alerts.said).not.toContain('Error');
    await click(byId('gift-spend-post'), 'Post my Offer');
    if (pick === 'something-else') {
        await click(byId('starter-offer-other'), 'Something else');
        await settle(6);
        expect(titleBox()?.value, 'a blank Offer').toBe('');
        expect(kept(), 'the Need set aside').not.toBeNull();
        return;
    }
    const idea = Array.from(host.querySelectorAll('[data-testid^="starter-offer-"]')).find((b) => b.getAttribute('data-testid') !== 'starter-offer-other');
    await click(idea, 'the first idea');
    // The form fills from the idea once its module (tools/doors.ts) has loaded: wait for that, then for what follows it.
    await settleUntil(() => (titleBox()?.value ?? NEED_TITLE) !== NEED_TITLE);
    await settle(6);
    expect(titleBox()?.value, 'the form holds the idea now').not.toBe(NEED_TITLE);
    expect(titleBox()?.value).not.toBe('');
}
/** The idea's Offer changed as the member would: their own words and a photo (no focus), a price where the guide had none. */
async function changeTheOffer() {
    await type(wordsBox(), MY_WORDS);
    await addPhoto(null);
    const price = byLabel('Price') as HTMLInputElement | null;
    if (price && !price.value) await type(price, '5');
}
/** The Need is back in the form after its Offer posted: the thank-you, then Post Need sends it with its focus, linked to its topic. */
async function needBackThenPosted() {
    expect(forum.links, 'the Offer is not linked to the topic').toEqual([]);
    expect(titleBox()?.value).toBe(NEED_TITLE);
    expect(wordsBox()?.value).toBe(NEED_WORDS);
    expect(byText('Post Need')).not.toBeNull();
    expect(byId('gift-thanks-sheet')).not.toBeNull();
    expect(kept(), 'nothing waits aside once the Need is back').toBeNull();
    await click(byId('gift-thanks-done'), 'Done');
    await click(byText('Post Need'), 'Post Need, again');
    const need = net.sent.at(-1)!;
    expect(need).toMatchObject({ type: 'need', title: NEED_TITLE, description: NEED_WORDS });
    expect(need.photoFocus).toEqual([NEED_FOCUS]);
    expect(forum.links).toEqual([['t1', 'listing', need.id]]);
}
/** The idea's Offer finished (a photo with no focus, a price where the guide had none) and posted. */
async function postTheOffer(answer: unknown) {
    await addPhoto(null);
    const price = byLabel('Price') as HTMLInputElement | null;
    if (price && !price.value) await type(price, '5');
    net.posts.push(answer);
    await click(byText('Post Offer'), 'Post Offer');
}

describe('the Need door\'s Offer, from a Need made from a forum topic', () => {
    it('the Offer posted from the ideas is never linked to the topic; the Need comes back with its topic, photo and focus; the thank-you shows', async () => {
        await writeNeedFromTopic();
        await toTheIdeasOffer();
        await postTheOffer({ post: { id: 'offer-1' }, giftOpened: OPENED });

        const offer = net.sent[1];
        expect(offer.type).toBe('offer');
        expect(forum.links, 'the Offer is not linked to the topic').toEqual([]);
        // The Need is back, as it was typed: its title and words, its photo, the Post Need button.
        expect(titleBox()?.value).toBe(NEED_TITLE);
        expect(wordsBox()?.value).toBe(NEED_WORDS);
        expect(byText('Post Need')).not.toBeNull();
        // The thank-you for the Post that opened the gift, with "See my Offer" (the follow-up the FO3 and FO4 reviews named: it
        // opens the Offer just posted, by its id; the next case taps it).
        expect(byId('gift-thanks-sheet')).not.toBeNull();
        expect(byId('gift-thanks-title')?.textContent).toBe('Thank you, Sam');
        expect(byId('gift-thanks-see')?.textContent).toBe('See my Offer');
        expect(kept(), 'nothing waits aside once the Need is back').toBeNull();
        await click(byId('gift-thanks-done'), 'Done');

        // Posted now: the Need is the one linked to the topic, with the focus its photo was given.
        await click(byText('Post Need'), 'Post Need, again');
        const need = net.sent[2];
        expect(need.type).toBe('need');
        expect(need.title).toBe(NEED_TITLE);
        expect(need.photoFocus).toEqual([NEED_FOCUS]);
        expect(forum.links).toEqual([['t1', 'listing', need.id]]);
    });
});

describe('"See my Offer" after an Offer posted from the Need door', () => {
    it('opens the Offer just posted, by its id, over the form; the Need stays in the form (and its draft) to post when they come back', async () => {
        await writeNeedFromTopic();
        await toTheIdeasOffer();
        await postTheOffer({ post: { id: 'offer-9' }, giftOpened: OPENED });
        expect(titleBox()?.value).toBe(NEED_TITLE);
        nav.pushed.length = 0;
        await click(byId('gift-thanks-see'), 'See my Offer');
        // The Offer's own page, by the id the node gave it, pushed over this form: no dismissAll, no Back, the form not reset.
        expect(nav.pushed).toEqual([{ pathname: '/post/[id]', params: { id: 'offer-9' } }]);
        expect(byId('gift-thanks-sheet')).toBeNull();
        expect(titleBox()?.value, 'the Need is still in the form').toBe(NEED_TITLE);
        expect(byText('Post Need')).not.toBeNull();
        // Kept as the form's draft too, so it is the unfinished post if the form goes meanwhile.
        expect(JSON.parse(store.map.get('beanpool_offer_draft')!)).toMatchObject({ postType: 'need', postTitle: NEED_TITLE });
        // Back on the form, the Need posts as before, linked to its topic.
        await click(byText('Post Need'), 'Post Need, again');
        const need = net.sent.at(-1)!;
        expect(need).toMatchObject({ type: 'need', title: NEED_TITLE });
        expect(forum.links).toEqual([['t1', 'listing', need.id]]);
    });
});

describe('a Need set aside that the node takes by now (an Offer posted elsewhere, or Beans that cover it)', () => {
    for (const [why, balance] of [
        ['an Offer of theirs counts by now (posted in a group or on the web): the balance answer\'s gift.open', { balance_c: 0, gift: { held_c: 10_000, open: true } }],
        ['the Beans they hold cover its 5 Beans now', { balance_c: 500, gift: { held_c: 10_000, open: false } }],
    ] as const) {
        it(`${why}: Continue brings the Need straight back, not the Offer it was waiting for`, async () => {
            await writeNeedFromTopic();
            await toTheIdeasOffer();
            await changeTheOffer();
            await click(byLabel('Close'), 'Close');
            net.balance = balance;
            await reopen('need');
            expect(net.calls).toContain('db.refreshBalanceFromServer');
            expect(alerts.said).toContain('Unfinished post');
            await pressAlert('Continue');
            expect(titleBox()?.value).toBe(NEED_TITLE);
            expect(wordsBox()?.value).toBe(NEED_WORDS);
            expect(byText('Post Need')).not.toBeNull();
            expect(kept(), 'it waits aside no longer').toBeNull();
            await click(byText('Post Need'), 'Post Need');
            const need = net.sent.at(-1)!;
            expect(need).toMatchObject({ type: 'need', title: NEED_TITLE });
            expect(need.photoFocus).toEqual([NEED_FOCUS]);
            expect(forum.links).toEqual([['t1', 'listing', need.id]]);
        });
    }

    it('the node still refuses it (no Offer counts, too few Beans held) or can\'t be read: the Offer first, as before', async () => {
        for (const balance of [{ balance_c: 499, gift: { held_c: 10_000, open: false } }, null]) {
            act(() => root.unmount());
            root = createRoot(host);
            store.map.delete(NEED_ASIDE_KEY);
            store.map.delete('beanpool_offer_draft');
            net.balance = null;
            await writeNeedFromTopic();
            await toTheIdeasOffer();
            const ideaTitle = titleBox()!.value;
            await changeTheOffer();
            await click(byLabel('Close'), 'Close');
            net.balance = balance;
            await reopen('need');
            await pressAlert('Continue');
            expect(titleBox()?.value, JSON.stringify(balance)).toBe(ideaTitle);
            expect(kept(), 'the Need waits on').not.toBeNull();
        }
    });
});

describe('the Need set aside is kept on the phone', () => {
    it('kept as soon as the form becomes the Offer, with its photos\' focus and its topic', async () => {
        await writeNeedFromTopic();
        await toTheIdeasOffer();
        const aside = JSON.parse(kept()!);
        expect(aside.anchorUrl).toBe(NODE);
        expect(aside.form).toMatchObject({ postType: 'need', postTitle: NEED_TITLE, postDescription: NEED_WORDS, postCategory: 'tools' });
        expect(aside.form.postPhotos).toHaveLength(1);
        expect(aside.focus).toEqual([NEED_FOCUS]);
        expect(aside.seed).toMatchObject({ topicId: 't1', title: NEED_TITLE });
    });

    it('Something else, left blank, Close, then the next open: no Offer was written, so Continue brings the Need straight back with its title, words, photo and focus, and it is linked to its topic', async () => {
        await writeNeedFromTopic();
        await toTheIdeasOffer('something-else');
        await click(byLabel('Close'), 'Close');
        expect(kept(), 'still kept after Close').not.toBeNull();

        await reopen('need');
        expect(alerts.said).toContain('Unfinished post');
        await pressAlert('Continue');
        expect(titleBox()?.value).toBe(NEED_TITLE);
        expect(wordsBox()?.value).toBe(NEED_WORDS);
        expect(host.textContent).toContain('1/5 photos'.toUpperCase());
        expect(byText('Post Need')).not.toBeNull();
        expect(kept(), 'back in the form: nothing waits aside').toBeNull();

        await click(byText('Post Need'), 'Post Need');
        const need = net.sent.at(-1)!;
        expect(need.type).toBe('need');
        expect(need.photoFocus).toEqual([NEED_FOCUS]);
        expect(forum.links).toEqual([['t1', 'listing', need.id]]);
    });

    it('an idea opened later (its door\'s fresh draft) opens without asking; once that Offer posts, the Need comes back', async () => {
        await writeNeedFromTopic();
        await toTheIdeasOffer();
        await click(byLabel('Close'), 'Close');
        // The starter door writes the idea's draft, marked and fresh (tools/doors.ts openStarterOffer), and opens the form.
        const { starterOfferDraft } = await import('../../tools/doors');
        const { giftIdeasSheet } = await import('@beanpool/core');
        const row = giftIdeasSheet({ beans: true, guide: null, gift: null }).rows[0];
        store.map.set('beanpool_offer_draft', JSON.stringify(starterOfferDraft(row.opening, NODE, Date.now())));

        net.calls.length = 0;
        await reopen('offer');
        expect(alerts.said, 'the idea opens without asking').not.toContain('Unfinished post');
        // Review of #3435: the idea's own post opens first whatever the node would say of the Need, so the form waits for no
        // balance answer (up to 3 s) before it opens.
        expect(net.calls).not.toContain('db.refreshBalanceFromServer');
        expect(titleBox()?.value).toBe(row.opening.title);
        // A door's draft has no pin (tools/doors.ts composerDraft): the member drops one, as on any idea from Home.
        await dropPin();
        await postTheOffer({ post: { id: 'offer-2' }, giftOpened: OPENED });
        expect(net.sent.at(-1)!.type).toBe('offer');
        expect(forum.links).toEqual([]);
        expect(titleBox()?.value).toBe(NEED_TITLE);
        expect(byId('gift-thanks-sheet')).not.toBeNull();
        expect(kept()).toBeNull();
    });

    it('the idea\'s Offer changed (words and a photo), Close, then the next open: Continue brings that Offer back as changed, and the Need waits until it posts', async () => {
        await writeNeedFromTopic();
        await toTheIdeasOffer();
        const ideaTitle = titleBox()!.value;
        await changeTheOffer();
        await click(byLabel('Close'), 'Close');
        expect(kept(), 'still kept after Close').not.toBeNull();

        await reopen('need');
        expect(alerts.said).toContain('Unfinished post');
        await pressAlert('Continue');
        // The Offer as the member left it, not the Need over it.
        expect(titleBox()?.value).toBe(ideaTitle);
        expect(wordsBox()?.value).toBe(MY_WORDS);
        expect(host.textContent).toContain('1/5 photos'.toUpperCase());
        expect(byText('Post Offer'), 'the Offer, ready to post').not.toBeNull();
        expect(kept(), 'the Need waits on until the Offer posts').not.toBeNull();

        net.posts.push({ post: { id: 'offer-3' }, giftOpened: OPENED });
        await click(byText('Post Offer'), 'Post Offer');
        const offer = net.sent.at(-1)!;
        expect(offer).toMatchObject({ type: 'offer', title: ideaTitle, description: MY_WORDS });
        expect(JSON.parse(offer.photos as string)).toHaveLength(1);
        await needBackThenPosted();
    });

    it('an idea opened later from Home or a listing, changed and closed before it posts: Continue brings that Offer back as changed, and the Need after it', async () => {
        await writeNeedFromTopic();
        await toTheIdeasOffer();
        await click(byLabel('Close'), 'Close');
        // The starter door writes the idea's draft, marked and fresh (tools/doors.ts openStarterOffer), and opens the form.
        const { starterOfferDraft } = await import('../../tools/doors');
        const { giftIdeasSheet } = await import('@beanpool/core');
        const row = giftIdeasSheet({ beans: true, guide: null, gift: null }).rows[0];
        store.map.set('beanpool_offer_draft', JSON.stringify(starterOfferDraft(row.opening, NODE, Date.now())));
        await reopen('offer');
        expect(alerts.said, 'the idea opens without asking').not.toContain('Unfinished post');
        expect(titleBox()?.value).toBe(row.opening.title);
        await dropPin();
        await changeTheOffer();
        await click(byLabel('Close'), 'Close, before it posts');
        expect(kept(), 'the Need still waits').not.toBeNull();

        alerts.said.length = 0;
        await reopen('offer');
        expect(alerts.said).toContain('Unfinished post');
        await pressAlert('Continue');
        expect(titleBox()?.value).toBe(row.opening.title);
        expect(wordsBox()?.value).toBe(MY_WORDS);
        expect(host.textContent).toContain('1/5 photos'.toUpperCase());
        expect(byText('Post Offer')).not.toBeNull();

        net.posts.push({ post: { id: 'offer-4' }, giftOpened: OPENED });
        await click(byText('Post Offer'), 'Post Offer');
        expect(net.sent.at(-1)!).toMatchObject({ type: 'offer', title: row.opening.title, description: MY_WORDS });
        await needBackThenPosted();
    });

    it('Start fresh lets the Need go', async () => {
        await writeNeedFromTopic();
        await toTheIdeasOffer();
        await click(byLabel('Close'), 'Close');
        await reopen('need');
        await pressAlert('Start fresh');
        expect(kept()).toBeNull();
        expect(titleBox()?.value).toBe('');
    });

    it('another community\'s open finds nothing aside', async () => {
        await writeNeedFromTopic();
        await toTheIdeasOffer();
        await click(byLabel('Close'), 'Close');
        store.map.delete('beanpool_offer_draft');
        store.map.set('beanpool_anchor_url', 'https://hillside.example');
        store.map.set('beanpool_node_profiles', JSON.stringify({ 'https://hillside.example': { profile: 'local', features: LOCAL, checkedAt: new Date().toISOString() } }));
        await reopen('need');
        expect(alerts.said).not.toContain('Unfinished post');
        expect(titleBox()?.value).toBe('');
        expect(kept(), 'left for its own community').not.toBeNull();
    });
});
