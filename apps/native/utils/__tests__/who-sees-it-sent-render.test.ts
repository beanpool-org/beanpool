// @vitest-environment jsdom
/**
 * Who sees it, on the phone (DESIGN-market-small-screens-2612 §5.4): a post goes to exactly who the row showed when its button
 * was pressed. app/new-listing.tsx drawn for real with its poll and event forms (NewPollModal, NewEventModal), and read off what
 * reaches createPost, never off a form's state. The web's table is MapPage.composer.test.tsx SENT.
 *
 * Every kind x every answer the row can show x every way to it: the chooser, a door for a kind, a group's own door, an
 * unfinished post continued or let go, an event's Copy; each again after sends that failed. Then a group left or closed
 * meanwhile; a member of no group; a list that hasn't answered; an event's Edit; a draft that doesn't say who it was for; and a
 * photo that is ready late. Then HOST AND AUDIENCE: who hosts x how the form was opened x what changed under it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// What a form asked to have brought into view (the real hook needs the keyboard library's native side).
const revealed = vi.hoisted(() => ({ now: [] as unknown[] }));
vi.mock('../../components/useKeepCaretVisible', () => ({ useKeepCaretVisible: () => ({ scrollRef: { current: null }, scrollProps: {}, reveal: (v: unknown) => { revealed.now.push(v); } }) }));
import Module from 'node:module';
import { act, createElement, forwardRef, useImperativeHandle } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const alerts = vi.hoisted(() => ({ said: [] as string[], buttons: [] as Array<{ text?: string; onPress?: () => unknown }> }));
/** Android's Back: who listens, in the order they asked. The last to ask is asked first. */
const backs = vi.hoisted(() => [] as Array<() => boolean>);
vi.mock('react-native', async () => {
    const native = (await import('./profile-events-words-harness')).nativeMock(alerts) as Record<string, any>;
    // The harness doesn't draw which chip is chosen: here a chosen one is found by `on:` and its words.
    // The location chips carry testIDs, so theirs is said in the label.
    const Pressable = (props: Record<string, any>) => createElement(native.Pressable, props.testID?.startsWith('listing-location-row-') ? { ...props, accessibilityLabel: `${props.testID}:${props.accessibilityState?.selected ? 'on' : 'off'}` }
        : props.accessibilityState?.selected && !props.testID ? { ...props, testID: `on:${props.accessibilityLabel}` } : props);
    const BackHandler = { addEventListener: (_e: string, run: () => boolean) => { backs.push(run); return { remove: () => { const i = backs.indexOf(run); if (i >= 0) backs.splice(i, 1); } }; } };
    return { ...native, Pressable, BackHandler };
});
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
// The Gallery gives one photo each time; `roll.wait` holds the next one being prepared until a case lets it go.
const roll = vi.hoisted(() => ({ n: 0, wait: null as null | Promise<void> }));
vi.mock('expo-image-picker', () => ({
    requestCameraPermissionsAsync: async () => ({ granted: false }),
    launchCameraAsync: async () => ({ canceled: true, assets: [] }),
    launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///roll/photo.jpg' }] }),
}));
vi.mock('expo-image-manipulator', () => ({ manipulateAsync: async () => { const base64 = `photo${++roll.n}`; await roll.wait; return { base64 }; }, SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('../../components/PhotoFocusAdjust', () => ({
    PhotoFocusAdjust: ({ visible, onDone }: { visible: boolean; onDone: (f: unknown) => void }) =>
        (visible ? createElement('button', { 'data-testid': 'photo-focus-done', onClick: () => onDone(null) }, 'Done') : null),
}));
// The starter door's module (tools/doors.ts, which the form loads when an idea is picked) keeps a tool's photos in files: not here.
vi.mock('../../tools/photos', () => ({ keepToolPhoto: async () => null, toolPhotoDataUri: async () => null }));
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
// Android's date, then its time, each answered at once with the value it opened on.
vi.mock('@react-native-community/datetimepicker', async () => {
    const { useEffect } = await import('react');
    return { default: (p: { value: Date; onChange: (e: { type: string }, d?: Date) => void }) => { useEffect(() => { p.onChange({ type: 'set' }, new Date(p.value)); }, []); return null; } };
});
vi.mock('../reads-own', () => ({ readsOwn: async () => node.keeps !== null }));
vi.mock('../../components/info-content/PricingInfoModal', () => ({ PricingInfoModal: () => null }));
vi.mock('../../components/PricingGuideModal', () => ({ PricingGuideModal: () => null }));
vi.mock('../node-post', () => ({
    signedGet: () => new Promise(() => {}), signedPost: () => new Promise(() => {}),
    anchorUrl: async () => store.map.get('beanpool_anchor_url') ?? null,
}));
vi.mock('../blocklist', () => ({ getBlockedUsers: async () => [], BLOCKLIST_UPDATED_EVENT: 'blocklist_updated' }));
vi.mock('../event-global', async (orig) => ({ ...(await orig<Record<string, unknown>>()), showEventOnGlobal: vi.fn(async () => {}) }));
// The node: the member's groups (or a promise that never answers), and each post answered in turn from `refuse`.
const node = vi.hoisted(() => ({
    groups: [] as unknown[] | Error | null, sent: [] as Record<string, unknown>[], refuse: [] as Array<Error | null>, patches: [] as unknown[],
    /** A post held on its way, to be answered by the case. */
    held: null as null | Promise<unknown>,
    /** The enterprises they keep; null where the community has none, so none are asked about. */
    keeps: null as string[] | null, offline: false, nextPoll: null as number | null, calls: [] as string[], refusePatch: 0,
}));
vi.mock('../db', async () => (await import('./net-spy-db')).dbStandIn(node.calls, (name, args) => {
    if (name === 'createPost') {
        node.sent.push(args[0] as Record<string, unknown>);
        if (node.held) return node.held;
        const refused = node.refuse.shift();
        return refused ? Promise.reject(refused) : Promise.resolve({ post: { id: `p${node.sent.length}` }, giftOpened: null });
    }
    if (name === 'fetchGroups' && node.offline) (args[1] as { onStale?: () => void } | undefined)?.onStale?.(); // the copy the phone keeps
    if (name === 'fetchGroups') return node.groups === null ? undefined : node.groups instanceof Error ? Promise.reject(node.groups) : Promise.resolve(node.groups);
    if (name === 'updateEvent') { node.patches.push(args); return node.refusePatch-- > 0 ? Promise.reject(new Error('Not now.')) : Promise.resolve({ eventState: 'scheduled' }); }
    if (name === 'getMemberProfile') return Promise.resolve({ avatar_url: 'https://riverside.example/a.jpg' });
    if (name === 'getReachablePeers') return Promise.resolve([{ peerId: 'peer-1', callsign: 'Hillside' }]);
    if (name === 'getPollNextStart') return Promise.resolve(node.nextPoll);
    if (name === 'isOwnerOrAdminHere') return Promise.resolve(false);
    if (name === 'fetchEventZone') return Promise.resolve(null);
    if (name === 'getBalance') return Promise.resolve({ keeperOf: node.keeps ?? [] });
    if (name === 'getTreasuries') return Promise.resolve((node.keeps ?? []).map((publicKey) => ({ publicKey, name: 'The hall' })));
    return undefined;
}));

import NewListingScreen from '../../app/new-listing';
import { NewEventModal } from '../../components/NewEventModal';
import { composerDraft } from '../../tools/doors';
import { groupPostDoor } from '../compose-options';
import type { EventCopy } from '../events';

const NODE = 'https://riverside.example';
const DRAFT = 'beanpool_offer_draft';
const LOCAL = { beans: true, escrow: true, showcase: false, exampleListings: true, onlineEvents: true };
const CREW = { id: 'g1', name: 'Garden Crew', viewerRole: 'member', viewerStatus: 'active' };
const CHOIR = { id: 'g2', name: 'Choir', viewerRole: 'member', viewerStatus: 'active' };
const NAME: Record<string, string> = { g1: 'Garden Crew', g2: 'Choir' };
const HELD_WORDS = 'This may have been written for a group only. Pick who can see it before you post.';
const KINDS = ['offer', 'need', 'poll', 'event'] as const;
type Kind = (typeof KINDS)[number];
const WHO = ['Everyone', 'Garden Crew', 'Choir'] as const;
type Who = (typeof WHO)[number];

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    Object.assign(node, { groups: [CREW, CHOIR], sent: [], refuse: [], patches: [], keeps: null, offline: false, nextPoll: null, refusePatch: 0 });
    node.calls.length = 0;
    node.held = null;
    backs.length = 0;
    roll.wait = null;
    params.now = {};
    nav.pushed.length = 0;
    alerts.said.length = 0;
    alerts.buttons = [];
    store.map.clear();
    store.map.set('beanpool_anchor_url', NODE);
    store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile: 'local', features: LOCAL, checkedAt: new Date().toISOString() } }));
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 404 })) as typeof fetch;
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

const settle = async (n = 5) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const click = async (el: Element | null | undefined, what: string) => {
    expect(el, what).toBeTruthy();
    await act(async () => { (el as HTMLElement).click(); });
    await settle();
};
const type = async (el: Element | null | undefined, text: string) => {
    expect(el, text).toBeTruthy();
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el as HTMLInputElement, text);
        (el as HTMLInputElement).dispatchEvent(new Event('input', { bubbles: true }));
    });
};
const pressAlert = async (shown: string) => {
    const b = alerts.buttons.find((x) => x.text === shown);
    expect(b, shown).toBeTruthy();
    await act(async () => { await b!.onPress?.(); });
    await settle();
};
const byId = (id: string) => host.querySelector(`[data-testid="${id}"]`);
const byLabel = (shown: string) => host.querySelector(`[aria-label="${shown}"]`);
const holding = (shown: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes(shown)) ?? null;
const boxOf = (placeholder: string) => host.querySelector(`[placeholder="${placeholder}"]`) as HTMLInputElement | null;

/** Which one answer the row shows: 'ask' while it shows none. */
const whoSees = () => { const v = byId('who-sees-it-value')?.textContent; return v === undefined ? 'no row' : v === 'Pick one' || v === '…' ? 'ask' : v; };
async function choose(who: Who) {
    await click(byId('who-sees-it-row'), 'Who sees it');
    const id = who === 'Everyone' ? 'everyone' : Object.keys(NAME).find((k) => NAME[k] === who);
    await click(byId(`who-sees-it-${id}`), who);
}
/** Who a request is for, read as the node reads it: no audience named is Everyone's (engine/posts.ts). */
const sentTo = (b: Record<string, unknown>) => (b.audienceScope === 'group' ? NAME[String(b.targetGroupId)] ?? `unclear: ${b.targetGroupId}`
    : (b.audienceScope ?? 'public') === 'public' && b.targetGroupId === undefined ? 'Everyone' : `unclear: ${b.audienceScope} ${b.targetGroupId}`);

/** The screen, opened by a door: the +, a door for a kind, or a group's own. */
async function open(door: Record<string, string> = { newPost: 'true' }) {
    act(() => root.unmount());
    root = createRoot(host);
    alerts.buttons = [];
    params.now = door;
    await act(async () => { root.render(createElement(NewListingScreen) as any); });
    await settle(8);
}
const crewDoor = groupPostDoor(CREW).params;
const KIND_ROW: Record<Kind, string> = { offer: 'Offer:', need: 'Need:', poll: 'Community Poll:', event: 'Event:' };
const pick = (kind: Kind) => click(host.querySelector(`[data-testid="new-post-type-sheet"] [aria-label^="${KIND_ROW[kind]}"]`), kind);
async function addPhoto(label: string) {
    await click(byLabel(label), label);
    await pressAlert('Gallery');
    if (byId('photo-focus-done')) await click(byId('photo-focus-done'), 'Done on the photo');
}
/** Everything a post of this kind needs that its form doesn't hold yet. */
async function fill(kind: Kind) {
    if (kind === 'poll') {
        await type(boxOf('e.g. Should the market move to Sunday?'), 'Lemons');
        await type(boxOf('Option 1'), 'Saturday');
        await type(boxOf('Option 2'), 'Sunday');
    } else if (kind === 'event') {
        await type(byLabel('Event title'), 'Lemons');
        await type(boxOf('e.g. The old bowls club'), 'The hall');
        if (byLabel('STARTS *: Pick a date and time')) await click(byLabel('STARTS *: Pick a date and time'), 'Starts');
        await click(byId('map'), 'the pin');
        if (!host.textContent!.includes('Remove photo')) await addPhoto('Add a photo');
    } else {
        await type(boxOf('What do you need/offer?'), 'Lemons');
        await type(boxOf('Describe what you need/offer...'), 'From my tree');
        await type(byLabel('Price'), '5');
        if (holding('Select a category...')) {
            await click(holding('Select a category...'), 'the category field');
            await click(Array.from(host.querySelectorAll('[data-testid="category-tiles-sheet"] button')).filter((b) => b.textContent?.includes('Tools')).pop(), 'Tools');
        }
        if (holding('Drop a pin')) { await click(holding('Drop a pin'), 'Drop a pin'); await click(byId('map'), 'the map'); await click(holding('Confirm Pin'), 'Confirm Pin'); }
        if (host.textContent!.includes('0/5')) await addPhoto('Add photo');
    }
}
const button = (kind: Kind) => (kind === 'poll' ? byLabel('Create poll') : kind === 'event' ? byLabel('Create event') : byId('post-submit-words')!.closest('button'));
/** Presses the button, and holds what went to what the row said. */
async function post(kind: Kind, who: Who) {
    const shown = whoSees();
    expect(shown === 'no row' ? 'Everyone' : shown).toBe(who);
    if (kind === 'offer' || kind === 'need') expect(button(kind)!.textContent).toBe(`Post ${kind === 'offer' ? 'Offer' : 'Need'}${who === 'Everyone' ? '' : ` to ${who}`}`);
    const before = node.sent.length;
    await click(button(kind), 'the button');
    expect(node.sent.slice(before).map(sentTo)).toEqual([who]);
    if (who !== 'Everyone') { expect(String(node.sent.at(-1)!.reach)).not.toMatch(/peers|everywhere/); expect(node.sent.at(-1)).not.toHaveProperty('reachPeers'); }
}
const copyOf = (groupId: string | null): EventCopy => ({ title: 'Working bee', description: '', placeName: 'The hall', lat: -28.6, lng: 153.6, privateNote: '', enterprisePubkey: null, groupId, online: false, link: '' });
async function openCopy(groupId: string | null) {
    await act(async () => { root.render(createElement(NewEventModal, { visible: true, onClose() {}, prefill: copyOf(groupId) }) as any); });
    await settle();
}
/** An Offer or a Need for `who`, left unfinished: the screen gone, its draft on the phone. */
async function unfinished(kind: Kind, who: Who) { await open({ newPost: kind }); await fill(kind); await choose(who); }

const REFUSED = () => new Error('You must be an active member of the target group.');
/** Who posts for each host the screen can name. Until the list of theirs answers, an enterprise is "Enterprise". */
const AUTHOR: Record<string, string> = { Me: 'me-key', Choir: 'me-key', 'Garden Crew': 'me-key', 'The hall': 'ent-1', Enterprise: 'ent-1' };
/** Post as, as the screen shows it: one host is marked. With nothing to pick, the member hosts. */
const hostShown = () => {
    const marked = Object.keys(AUTHOR).filter((h) => byId(`on:${h}`));
    if (!byLabel('Me')) return 'Me';
    expect(marked, 'one host is marked').toHaveLength(1);
    return marked[0];
};

describe('Who sees it on the phone: a post goes to exactly who the row showed', () => {
    const WAYS: Array<[string, { kinds?: Kind[]; who?: Who[]; go: (kind: Kind, who: Who) => Promise<void> }]> = [
        ['the +, picked on the row', { go: async (kind, who) => { await open(); await pick(kind); await choose(who); await fill(kind); } }],
        ['the +, every answer tried first', { go: async (kind, who) => { await open(); await pick(kind); await fill(kind); for (const w of [...WHO, who]) await choose(w); } }],
        ['a door for the kind, the row left alone', { who: ['Everyone'], go: async (kind) => { await open({ newPost: kind }); await fill(kind); } }],
        ["the group's own door, the row left alone", { who: ['Garden Crew'], go: async (kind) => { await open(crewDoor); await pick(kind); await fill(kind); } }],
        ["the group's own door, then picked on the row", { go: async (kind, who) => { await open(crewDoor); await pick(kind); await choose(who); await fill(kind); } }],
        ['an unfinished post, continued', { kinds: ['offer', 'need'], go: async (kind, who) => { await unfinished(kind, who); await open({ newPost: kind }); await pressAlert('Continue'); await fill(kind); } }],
        ["an unfinished post, continued from a group's own door: it is still for whom it was written", { kinds: ['offer', 'need'], go: async (kind, who) => { await unfinished(kind, who); await open(crewDoor); await pick(kind); await pressAlert('Continue'); await fill(kind); } }],
        ['an unfinished post for a group let go: a new one is for Everyone', { kinds: ['offer', 'need'], who: ['Everyone'], go: async (kind) => { await unfinished(kind, 'Choir'); await open({ newPost: kind }); await pressAlert('Start fresh'); await fill(kind); } }],
        ["another's unfinished post let go at the group's own door", { kinds: ['offer', 'need'], who: ['Garden Crew'], go: async (kind) => { await unfinished(kind, 'Choir'); await open(crewDoor); await pick(kind); await pressAlert('Start fresh'); await fill(kind); } }],
        ["a tool's draft", { kinds: ['offer', 'need'], who: ['Everyone'], go: async (kind) => {
            const draft = { title: 'Mower', description: 'Sharp', category: 'tools' } as any;
            store.map.set(DRAFT, JSON.stringify(composerDraft(kind as 'offer', draft, NODE, [], null, Date.now(), 'a-tool')));
            await open({ newPost: kind });
            await fill(kind);
        } }],
        ["an event's Copy, whoever the event was for", { kinds: ['event'], go: async (kind, who) => { await openCopy(who === 'Everyone' ? null : who === 'Choir' ? 'g2' : 'g1'); await fill(kind); } }],
        ["an event's Copy, then picked on the row", { kinds: ['event'], go: async (kind, who) => { await openCopy('g2'); await choose(who); await fill(kind); } }],
    ];
    const ROWS = WAYS.flatMap(([way, { kinds = [...KINDS], who = [...WHO], go }]) => kinds.flatMap((kind) => who.map((w) => ({ way, kind, who: w, go }))));
    it.each(ROWS)('$kind for $who: $way; two sends fail, and the third lands', async ({ kind, who, go }) => {
        node.refuse = [new TypeError('Failed to fetch'), REFUSED()];
        await go(kind, who);
        for (let i = 0; i < 3; i++) await post(kind, who);
    });

    const GONE: Array<[string, unknown[]]> = [
        ['left', [CREW]],
        ['closed', [CREW, { ...CHOIR, closedAt: '2026-12-01T00:00:00Z' }]],
        ['only watched now', [CREW, { ...CHOIR, viewerRole: 'observer' }]],
        ['left, their only one', []],
    ];
    const MEANWHILE = GONE.flatMap(([why, list]) => KINDS.flatMap((kind) => (list.length ? ['Everyone', 'Garden Crew'] as const : ['Everyone'] as const).map((then) => ({ why, list, kind, then }))));
    it.each(MEANWHILE)('$kind for Choir, $why meanwhile: refused, it asks and sends nothing until the member picks $then', async ({ list, kind, then }) => {
        node.refuse = [REFUSED()];
        await open({ newPost: kind });
        await fill(kind);
        await choose('Choir');
        node.groups = list;
        await post(kind, 'Choir');
        expect(whoSees()).toBe('ask');
        expect(byId('who-sees-it-asks')?.textContent).toContain(HELD_WORDS);
        await click(button(kind), 'the button, while it asks');
        expect(node.sent, 'asked: nothing goes').toHaveLength(1);
        await choose(then);
        await post(kind, then);
    });

    it.each(['offer', 'need'] as const)('an unfinished %s for a group left since: its words, the question, and nothing goes until the member picks', async (kind) => {
        await unfinished(kind, 'Choir');
        node.groups = [CREW];
        await open({ newPost: kind });
        await pressAlert('Continue');
        expect(boxOf('What do you need/offer?')?.value).toBe('Lemons');
        expect(whoSees()).toBe('ask');
        expect(button(kind)!.textContent).toBe('Who can see this?');
        await click(button(kind), 'the button');
        expect(node.sent).toEqual([]);
        await choose('Everyone');
        await post(kind, 'Everyone');
    });

    it('a draft that does not say who it was for is never read as Everyone\'s', async () => {
        await unfinished('offer', 'Everyone');
        const kept = JSON.parse(store.map.get(DRAFT)!);
        expect(kept.postAudience).toEqual({ scope: 'public', groupId: '' });
        delete kept.postAudience;
        store.map.set(DRAFT, JSON.stringify(kept));
        await open({ newPost: 'offer' });
        await pressAlert('Continue');
        expect(whoSees()).toBe('ask');
        await click(button('offer'), 'the button');
        expect(node.sent).toEqual([]);
    });

    it.each(KINDS)('%s by a member of no group, and before the list answers: no row, and it goes to Everyone', async (kind) => {
        for (const groups of [[], null, new Error('offline')]) {
            node.groups = groups;
            store.map.delete(DRAFT);
            await open({ newPost: kind });
            await fill(kind);
            expect(whoSees()).toBe('no row');
            await post(kind, 'Everyone');
        }
    });

    it.each(KINDS)("%s from the group's own door, before the list answers: the row names the group, and it goes there", async (kind) => {
        node.groups = null;
        await open(crewDoor);
        await pick(kind);
        await fill(kind);
        await post(kind, 'Garden Crew');
    });

    it.each(KINDS)("%s from the group's own door with no connection, the phone's own list without that group: it is still for the group", async (kind) => {
        Object.assign(node, { groups: [CHOIR], offline: true, refuse: [new TypeError('Failed to fetch'), REFUSED()] });
        await open(crewDoor);
        await pick(kind);
        await fill(kind);
        await post(kind, 'Garden Crew');
        await choose('Choir');
        await choose('Garden Crew');
        // The community answers, and they are not in it: only then is it not one of theirs.
        node.offline = false;
        await post(kind, 'Garden Crew');
        expect(whoSees()).toBe('ask');
    });

    it('an unfinished offer for a group the phone does not have, with no connection: it asks, and Try again brings the group back', async () => {
        await unfinished('offer', 'Choir');
        Object.assign(node, { groups: [CREW], offline: true });
        await open({ newPost: 'offer' });
        await pressAlert('Continue');
        expect(whoSees()).toBe('ask');
        Object.assign(node, { groups: [CREW, CHOIR], offline: false });
        await click(holding('Try again'), 'Try again');
        await post('offer', 'Choir');
    });

    it("an event's Edit shows no row and sends no audience: who sees it is fixed when it is made", async () => {
        const start = new Date(Date.now() + 86_400_000);
        const values = { title: 'Working bee', description: '', tags: [], freeTags: [], start, end: null, placeName: 'The hall', lat: -28.6, lng: 153.6, privateNote: '', photo: null, online: false, link: '', tz: null, tzOffsetMinutes: null, hostLetsIn: false, repeat: 'never', repeatUntil: '' };
        await act(async () => { root.render(createElement(NewEventModal, { visible: true, onClose() {}, editOf: { id: 'e1', values: values as any, audienceLabel: 'For Choir only.' } }) as any); });
        await settle();
        expect(whoSees()).toBe('no row');
        await type(byLabel('Event title'), 'Lemons');
        await click(byLabel('Save changes'), 'Save');
        expect(node.patches).toHaveLength(1);
        expect(JSON.stringify(node.patches)).not.toMatch(/audience|targetGroup/i);
    });

    it('a host and the row never disagree: a group hosts for itself, an enterprise for Everyone, and the member for the rest', async () => {
        node.groups = [CREW, { ...CHOIR, viewerRole: 'convenor' }];
        node.keeps = ['ent-1'];
        await open({ newPost: 'event' });
        await fill('event');
        await click(byLabel('Choir'), 'Post as Choir');
        expect([hostShown(), whoSees()]).toEqual(['Choir', 'Choir']);
        await click(byLabel('The hall'), 'Post as The hall');
        expect([hostShown(), whoSees()]).toEqual(['The hall', 'Everyone']);
        await click(byId('who-sees-it-row'), 'Who sees it');
        expect(byId('who-sees-it-g1'), 'an enterprise hosts for everyone').toBeNull();
        await click(byId('who-sees-it-everyone'), 'Everyone');
        await click(byLabel('Choir'), 'Post as Choir');
        await choose('Garden Crew');
        expect(hostShown(), 'Choir cannot host for Garden Crew').toBe('Me');
        await post('event', 'Garden Crew');
    });

    it('a poll the week holds back: the notice stands for Everyone, says a group is open, and picking it gives the form back', async () => {
        node.nextPoll = Date.now() + 3 * 86_400_000;
        await open({ newPost: 'poll' });
        expect(byId('poll-week-notice')).not.toBeNull();
        expect(byId('poll-week-group-note')?.textContent).toBe('You can still start a poll for one of your groups. Pick the group above.');
        await choose('Choir');
        expect(byId('poll-week-notice')).toBeNull();
        await fill('poll');
        await choose('Everyone');
        expect(byLabel('Create poll')).toBeNull();
        await choose('Choir');
        await post('poll', 'Choir');
    });

    it('a photo still being prepared when the form turns to another event never lands in it', async () => {
        await openCopy('g2');
        let ready!: () => void;
        roll.wait = new Promise((done) => { ready = done; });
        await click(byLabel('Add a photo'), 'Add a photo');
        // Not waited for: this press ends only when the photo is ready.
        await act(async () => { void alerts.buttons.find((b) => b.text === 'Gallery')!.onPress?.(); });
        await settle();
        await openCopy(null);
        expect(whoSees()).toBe('Everyone');
        await act(async () => { ready(); });
        await settle();
        if (byId('photo-focus-done')) await click(byId('photo-focus-done'), 'Done on the photo');
        expect(byLabel('Remove photo'), "Choir's photo in Everyone's event").toBeNull();
        // The same photo picked in this one does land: the guard drops the late one only.
        roll.wait = null;
        await addPhoto('Add a photo');
        expect(byLabel('Remove photo')).not.toBeNull();
    });
});

/**
 * HOST AND AUDIENCE. After any refusal, reload, lost role, closed group or lost connection, the next tap sends exactly the host and
 * the audience the screen shows, or nothing; and an audience is never wider than the one the member chose. Who hosts x how the form
 * was opened x what changed under it, each held to what reaches createPost (the review of #3549: a copied enterprise stood in for a
 * group that had closed, and the event went to Everyone).
 */
describe('host and audience: the next tap sends exactly what the screen shows, or nothing', () => {
    const MINE = { ...CHOIR, viewerRole: 'convenor' };
    const CHANGES: Record<string, { why: string; asks: boolean; now: () => void }> = {
        nothing: { why: 'nothing changed', asks: false, now: () => {} },
        closed: { why: 'Choir closed', asks: true, now: () => { node.groups = [CREW, { ...MINE, closedAt: '2026-12-01T00:00:00Z' }]; } },
        convenor: { why: 'they no longer convene Choir', asks: false, now: () => { node.groups = [CREW, CHOIR]; } },
        left: { why: 'they are no longer in Choir', asks: true, now: () => { node.groups = [CREW]; } },
        offline: { why: "no connection, and the phone's own list lacks Choir", asks: true, now: () => { Object.assign(node, { groups: [CREW], offline: true }); } },
        keeper: { why: 'they no longer keep the hall', asks: false, now: () => { node.keeps = []; } },
    };
    const OF_CHOIR = ['nothing', 'closed', 'convenor', 'left', 'offline'];

    /** Presses the button: what goes is what the screen shows, or nothing while it asks. */
    async function tap(kind: Kind) {
        const [by, who] = [kind === 'event' ? hostShown() : 'Me', whoSees()];
        const before = node.sent.length;
        await click(button(kind), 'the button');
        expect(node.sent.slice(before).map((b) => [b.author_pubkey, sentTo(b)]), `the screen: ${by}, ${who}`).toEqual(who === 'ask' ? [] : [[AUTHOR[by], who === 'no row' ? 'Everyone' : who]]);
    }
    /** From a filled form for `who`: the change, two taps the node refuses, then the member's own answers. */
    async function throughTheChange(kind: Kind, change: string, who: Who, reopen?: () => Promise<void>) {
        const shows = who === 'Choir' && CHANGES[change].asks ? 'ask' : who;
        node.refuse = Array.from({ length: 9 }, REFUSED);
        expect(whoSees()).toBe(who);
        CHANGES[change].now();
        await tap(kind);
        expect(whoSees()).toBe(shows);
        await tap(kind);
        if (reopen) { await reopen(); await tap(kind); }
        expect(whoSees(), 'nobody has picked since').toBe(shows);
        if (shows === 'ask') expect(byId('who-sees-it-asks')?.textContent).toContain(HELD_WORDS);
        // Their own answer stands, also when the list turns round again under it: Choir is back, and theirs.
        if (kind !== 'event' || AUTHOR[hostShown()] === 'me-key') {
            await choose('Garden Crew');
            Object.assign(node, { groups: [CREW, MINE], offline: false });
            await tap(kind);
            await tap(kind);
            expect(whoSees()).toBe('Garden Crew');
        }
        await choose('Everyone');
        await tap(kind);
        expect(whoSees()).toBe('Everyone');
    }

    // ── an event: opened new or as a Copy, then Post as left alone or picked ──
    const COPIES: Record<string, { of: Partial<EventCopy>; who: Who; host: string }> = {
        'a Copy of their own for Everyone': { of: {}, who: 'Everyone', host: 'Me' },
        "a Copy of Choir's": { of: { groupId: 'g2' }, who: 'Choir', host: 'Choir' },
        "a Copy of one for Garden Crew": { of: { groupId: 'g1' }, who: 'Garden Crew', host: 'Me' },
        "a Copy of the hall's": { of: { enterprisePubkey: 'ent-1' }, who: 'Everyone', host: 'The hall' },
    };
    const EVENTS = ['new', ...Object.keys(COPIES)].flatMap((opened) => ['left alone', 'Me', 'Choir', 'The hall'].flatMap((picked) => {
        const copied = COPIES[opened]?.host ?? 'Me';
        const of = [copied, picked];
        const changes = ['nothing', ...(of.includes('Choir') ? OF_CHOIR.slice(1) : []), ...(of.includes('The hall') ? ['keeper'] : [])];
        return changes.map((change) => ({ opened, picked, change, why: CHANGES[change].why }));
    }));
    it.each(EVENTS)('an event, $opened, Post as $picked: $why', async ({ opened, picked, change }) => {
        Object.assign(node, { groups: [CREW, MINE], keeps: ['ent-1'] });
        const copy = COPIES[opened];
        const prefill = copy ? { ...copyOf(null), ...copy.of } : null;
        const draw = async (visible: boolean) => { await act(async () => { root.render(createElement(NewEventModal, { visible, onClose() {}, prefill }) as any); }); await settle(); };
        await draw(true);
        await fill('event');
        if (picked !== 'left alone') await click(byLabel(picked), `Post as ${picked}`);
        const as = picked === 'left alone' ? copy?.host ?? 'Me' : picked;
        expect(hostShown()).toBe(as);
        const who = as === 'Choir' ? 'Choir' : as === 'The hall' ? 'Everyone' : copy?.who ?? 'Everyone';
        // Put away and opened again with its words, as the Market keeps it. A Copy opened again is a new one.
        await throughTheChange('event', change, who, copy ? undefined : async () => { await draw(false); await draw(true); });
    });

    it.each(['The hall', 'Choir'])("an event's Copy as %s, sent before the lists of theirs answer: the screen names the host, or asks", async (as) => {
        Object.assign(node, { groups: null, keeps: null });
        await act(async () => { root.render(createElement(NewEventModal, { visible: true, onClose() {}, prefill: { ...copyOf(as === 'Choir' ? 'g2' : null), ...(as === 'Choir' ? {} : { enterprisePubkey: 'ent-1' }) } }) as any); });
        await settle();
        await fill('event');
        if (as === 'The hall') expect(hostShown()).toBe('Enterprise');
        await tap('event');
        expect(node.sent).toHaveLength(as === 'Choir' ? 0 : 1);
    });

    // ── an Offer, a Need and a poll: always the member's own ──
    const LISTINGS = [['offer', 'new'], ['offer', 'a kept draft'], ['offer', "the List sheet's"], ['need', 'new'], ['need', 'a kept draft'], ['poll', 'new']] as Array<[Kind, string]>;
    it.each(LISTINGS.flatMap(([kind, opened]) => OF_CHOIR.map((change) => ({ kind, opened, change, why: CHANGES[change].why }))))('$kind for Choir, $opened: $why', async ({ kind, opened, change }) => {
        node.groups = [CREW, MINE];
        if (opened === 'a kept draft') { await unfinished(kind, 'Choir'); await open({ newPost: kind }); await pressAlert('Continue'); }
        else {
            if (opened !== 'new') store.map.set(DRAFT, JSON.stringify(composerDraft('offer', { title: 'Mower', description: 'Sharp', category: 'tools' } as any, NODE, [], null, Date.now(), 'a-tool')));
            await open({ newPost: kind });
            await fill(kind);
            await choose('Choir');
        }
        await throughTheChange(kind, change, 'Choir');
    });

    it.each(Object.keys(CHANGES))("an event's Edit, saved again after a refusal (%s): neither host nor audience is ever sent", async (change) => {
        Object.assign(node, { groups: [CREW, MINE], keeps: ['ent-1'] });
        const values = { title: 'Working bee', description: '', tags: [], freeTags: [], start: new Date(Date.now() + 86_400_000), end: null, placeName: 'The hall', lat: -28.6, lng: 153.6, privateNote: '', photo: null, online: false, link: '', tz: null, tzOffsetMinutes: null, hostLetsIn: false, repeat: 'never', repeatUntil: '' };
        node.refusePatch = 1;
        await act(async () => { root.render(createElement(NewEventModal, { visible: true, onClose() {}, editOf: { id: 'e1', values: values as any, audienceLabel: 'For Choir only.' } }) as any); });
        await settle();
        await type(byLabel('Event title'), 'Lemons');
        CHANGES[change].now();
        for (let i = 0; i < 2; i++) await click(byLabel('Save changes'), 'Save');
        expect(whoSees()).toBe('no row');
        expect(node.patches).toHaveLength(2);
        expect(JSON.stringify(node.patches)).not.toMatch(/audience|targetGroup|author|ent-1|g2/i);
    });
});

const chips = () => ['my-location', 'drop-pin'].map((c) => byId(`listing-location-row-${c}`)?.getAttribute('aria-label')?.split(':')[1]);
/** The walk of 28 Dec: New Post's location row and its last row. */
describe('New Post: the location row says which button set the pin', () => {
    const dropPin = async () => { await click(holding('Drop a pin'), 'Drop a pin'); await click(byId('map'), 'the map'); await click(holding('Confirm Pin'), 'Confirm Pin'); };

    it('neither is lit before there is a location', async () => {
        await open({ newPost: 'offer' });
        expect(chips()).toEqual(['off', 'off']);
    });

    it('Drop a pin, Confirm: Drop a pin is lit, not My location', async () => {
        await open({ newPost: 'offer' });
        await dropPin();
        expect(byId('listing-location-row-set')).toBeTruthy();
        expect(chips()).toEqual(['off', 'on']);
    });

    it('and still is when the unfinished post is continued', async () => {
        await open({ newPost: 'offer' });
        await type(boxOf('What do you need/offer?'), 'Lemons');
        await dropPin();
        await open({ newPost: 'offer' });
        await pressAlert('Continue');
        expect(chips()).toEqual(['off', 'on']);
    });
});

describe('New Post: Who sees it, opened at the end of the form', () => {
    it('asks the form to bring the row and its choices into view, once opened and not before', async () => {
        await open({ newPost: 'offer' });
        revealed.now.length = 0;
        expect(byId('who-sees-it-everyone')).toBeNull();
        await click(byId('who-sees-it-row'), 'Who sees it');
        expect(byId('who-sees-it-everyone')).toBeTruthy();
        expect(revealed.now).toHaveLength(1);
    });
});

// The category tiles are drawn inside the screen and answer Back themselves (components/ScreenSheet.tsx). A Post that is
// refused while they are open puts the screen's own Back in again, and it must not come ahead of theirs.
describe("Android's Back after a Post fails with the category tiles open", () => {
    const back = () => act(async () => { for (let i = backs.length - 1; i >= 0; i--) if (backs[i]()) break; });
    it('closes the tiles and leaves the form; the next Back goes to the chooser', async () => {
        await open();
        await pick('offer');
        await fill('offer');
        let refuse!: (e: Error) => void;
        node.held = new Promise((_r, reject) => { refuse = reject; });
        await click(button('offer'), 'Post Offer');
        expect(node.sent, 'on its way').toHaveLength(1);
        await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('Tools') && !b.closest('[data-testid="category-tiles-sheet"]')), 'the category field');
        expect(byId('category-tiles-sheet'), 'the tiles').not.toBeNull();
        await act(async () => { refuse(new Error('Not now.')); });
        await settle();
        await back();
        await settle();
        expect(byId('category-tiles-sheet'), 'the first Back closes the tiles').toBeNull();
        expect(byId('new-post-type-sheet'), 'not the chooser').toBeNull();
        expect(boxOf('What do you need/offer?')?.value).toBe('Lemons');
        await back();
        await settle();
        expect(byId('new-post-type-sheet'), 'the next Back: the chooser').not.toBeNull();
    });
});
