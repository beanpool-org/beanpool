// @vitest-environment jsdom
/**
 * Every way to a main tab goes back to the tabs already there (utils/open-tab.ts), never to a second set on top.
 *
 * A member's iPhone, 28 Dec 2026: My Profile, Edit, and from then on the whole app sat in a pop-up sheet whose only way out was to
 * close it. My Profile is a sheet of the root Stack (app/_layout.tsx) and Edit pushed `/(tabs)/settings`, which put a second tab
 * navigator over it. Here the real My Profile is drawn and pressed in the app's two real navigators (real-navigator.ts), and what
 * is left in the root Stack is read. What iOS draws of it is owed on an iPhone.
 *
 * tab-doors-source.test.ts holds every other door to a tab to the same way in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useCallback } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useFocusEffect as onFocus, useRoute } from '@react-navigation/core';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const nav = vi.hoisted(() => ({ real: null as any, params: {} as Record<string, string> }));
vi.mock('expo-router', async () => {
    const { useEffect } = await import('react');
    return {
    router: new Proxy({}, { get: (_t, call: string) => (...args: unknown[]) => nav.real.router[call](...args) }),
    // As a focus does: once per callback, not on every draw (another member's profile would read itself for ever).
    useLocalSearchParams: () => nav.params, ErrorBoundary: () => null, useFocusEffect: (cb: () => void | (() => void)) => useEffect(() => cb(), [cb]),
    };
});

const KEY = 'a'.repeat(64);
const COMMUNITY = 'https://second.example.test';
vi.mock('react-native', () => {
    const el = (tag: string) => ({ children, onPress, accessibilityLabel, testID, disabled }: Record<string, any>) => createElement(tag, {
        ...(onPress && !disabled ? { onClick: () => onPress() } : {}), 'aria-label': accessibilityLabel, 'data-testid': testID,
    }, children);
    return {
        Platform: { OS: 'ios', select: (o: any) => o.ios ?? o.default }, Alert: { alert: vi.fn() },
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), SafeAreaView: el('div'), TextInput: el('input'), KeyboardAvoidingView: el('div'),
        ActivityIndicator: () => null, Modal: ({ visible, children }: any) => (visible ? createElement('div', null, children) : null),
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {} },
        useWindowDimensions: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }),
        DeviceEventEmitter: { addListener: () => ({ remove() {} }), emit: vi.fn() },
    };
});
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('expo-web-browser', () => ({ dismissBrowser: async () => {} }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: { getItem: async (k: string) => (k === 'beanpool_anchor_url' ? COMMUNITY : null), setItem: async () => {}, removeItem: async () => {} },
}));
// The same objects on every draw, as the app's contexts hand them out: new ones would re-run another member's reads for ever.
vi.mock('../../app/IdentityContext', () => {
    const ctx = { identity: { publicKey: KEY, privateKey: 'b'.repeat(64), callsign: 'Rosa' }, setIdentity: () => {} };
    return { useIdentity: () => ctx };
});
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    const ctx = { colors: lightColors, theme: 'light' };
    return { useTheme: () => ctx, useStyles: (f: (t: unknown) => unknown) => f(ctx) };
});
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }), SafeAreaView: ({ children }: any) => createElement('div', null, children) }));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: () => null }));
vi.mock('../db', () => ({
    getMemberProfile: async () => ({ public_key: KEY, callsign: 'Rosa', avatar_url: null, bio: null, archetype: null }),
    getMemberRatings: async () => ({ average: 5, count: 1, asProvider: { average: 5 }, asReceiver: { average: 5 }, ratings: [] }),
    getMemberPosts: async () => [], getRatingsGiven: async () => [], getFriendsLocal: async () => [], getTrustProfile: async () => null,
    getBalance: async () => ({ balance: 100, balance_c: 10000, lineKnown: true }), isFriendLocal: async () => false,
    addFriendLocal: async () => {}, removeFriendLocal: async () => {}, createConversationApi: async () => ({ id: 'dm1' }), updateMemberProfile: async () => {}, pushWaitingArchetype: async () => true,
}));
vi.mock('../blocklist', () => ({ BLOCKLIST_UPDATED_EVENT: 'beanpool_blocklist_updated', blockUser: async () => true, unblockUser: async () => true, isUserBlocked: async () => false }));
vi.mock('../channels', () => ({ fetchPublicChannels: async () => [] }));
vi.mock('../crypto', () => ({ buildSignedHeaders: async () => ({}) }));
vi.mock('../use-node-profile', () => {
    const profile = { profile: 'local', checkedAt: '2026-12-28T00:00:00Z', features: { beans: true } };
    return { useNodeProfile: () => profile };
});
vi.mock('../use-reader-features', () => ({ useShowcaseMode: () => 'off' }));
vi.mock('../reads-own', () => ({ readsOwn: async () => true }));
vi.mock('../members-lookup', () => ({ cardNeedsFetch: () => false, fetchCardByKey: async () => null }));
vi.mock('../canonical-profile', () => ({ getCanonicalProfile: async () => null, saveCanonicalProfile: async () => {} }));
for (const part of ['ReportBlockSheet', 'MemberAvatar', 'ReviewModal', 'ChannelChips', 'ArchetypeQuizModal']) vi.doMock(`../../components/${part}`, () => ({ [part]: () => null }));
vi.mock('../../components/showcase/LocalCommunityMark', () => ({ LocalCommunityMark: () => null }));

import { createRealNavigator } from './real-navigator';
import { openPage, openPlace, openTab, startTabs } from '../open-tab';
import { SHEET_SCREENS } from '../screen-showing';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readRootStackFrom, TAB_PATHS } from '../root-stack';

const { default: MyProfile } = await import('../../app/public-profile');

let root: Root | null = null;
let host: HTMLElement | null = null;
let stop = () => {};
/** What each tab was handed, each time it came on screen: every tab in the app reads its params as it does (`useFocusEffect`). */
const shown: Array<{ tab: string; params: Record<string, unknown> | undefined }> = [];
const tabScreen = (tab: string) => function Tab() {
    const { params } = useRoute() as { params?: Record<string, unknown> };
    onFocus(useCallback(() => { shown.push({ tab, params }); }, [params]));
    return null;
};
const SCREENS = { 'public-profile': MyProfile as any, ...Object.fromEntries(['index', 'market', 'people', 'ledger', 'settings', 'chats'].map((tab) => [`(tabs)/${tab}`, tabScreen(tab)])) };

const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const run = async (go: () => void) => { await act(async () => { go(); }); await settle(); };
/** Whose profile the next {@link open} draws. */
let whose = KEY;
async function open(...start: string[]) {
    await close();
    // Another member's profile is opened with their name, as a tap on them does.
    nav.params = whose === KEY ? { publicKey: whose } : { publicKey: whose, callsign: 'Kofi' };
    nav.real = createRealNavigator(start, SCREENS);
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => { root!.render(nav.real.element); });
    stop = readRootStackFrom(nav.real.containerRef);
    await settle();
    shown.length = 0;
}
async function close() {
    stop();
    if (root) await act(async () => { root!.unmount(); });
    host?.remove();
    root = host = null;
}
beforeEach(() => { (globalThis as any).fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })); });
afterEach(close);

/** The button with these words on the topmost profile. */
const button = (words: string) => {
    const profile = Array.from(host!.querySelectorAll('[data-screen="public-profile"]')).at(-1)!;
    const found = Array.from(profile.querySelectorAll('button')).filter((b) => (b.textContent ?? '').includes(words));
    expect(found.map((b) => b.textContent), `one button reads ${words}`).toHaveLength(1);
    return found[0];
};
const tabsOpen = () => nav.real.names().filter((name: string) => name === '(tabs)').length;

/** Where a member can be when they open My Profile, or a link does: the root Stack, the lowest first. */
const STARTS: Array<[string, string[]]> = [
    ['from People', ['/(tabs)/people', '/public-profile']],
    ['from Settings itself, its menu showing', ['/(tabs)/settings', '/public-profile']],
    ['from a listing', ['/(tabs)/market', '/post/p1', '/public-profile']],
    ['from one profile to another', ['/(tabs)/people', '/public-profile', '/public-profile']],
    ['a link opened the app on it: nothing under it', ['/public-profile']],
    ['a link opened the app on a listing', ['/post/p1', '/public-profile']],
];

describe('My Profile, the real screen, in the real navigators', () => {
    const BUTTONS: Array<[string, string, string, Record<string, string>]> = [
        ['Edit', 'Edit', 'settings', { section: 'profile' }],
        ['the trust card', 'trust points', 'ledger', {}],
        ['Friends', 'Friends', 'people', { view: 'friends' }],
    ];
    it.each(STARTS.flatMap(([from, start]) => BUTTONS.map(([name, words, tab, params]) => [name, from, start, words, tab, params] as const)))(
        '%s, %s: one set of tabs is left, on the right tab, and nothing is in a pop-up', async (_name, _from, start, words, tab, params) => {
            await open(...start);
            const before = nav.real.tabsKey();
            await run(() => button(words).click());
            expect(nav.real.names()).toEqual(['(tabs)']);
            expect(nav.real.inASheet()).toEqual([]);
            expect(nav.real.tab().name).toBe(tab);
            // The tab is on screen, and was handed what the button asks of it, mounted before or not.
            expect(shown.at(-1)).toMatchObject({ tab, params: expect.objectContaining(params) });
            // The member's own tabs, with their lists and places, not new ones.
            if (before) expect(nav.real.tabsKey()).toBe(before);
        });

    it('Edit twice: Settings opens the profile form the second time too, and the gear after it opens the menu', async () => {
        await open('/(tabs)/market', '/public-profile');
        await run(() => button('Edit').click());
        await run(() => nav.real.router.push('/(tabs)/market'));
        await run(() => nav.real.router.push('/public-profile'));
        shown.length = 0;
        await run(() => button('Edit').click());
        expect(nav.real.names()).toEqual(['(tabs)']);
        expect(shown.at(-1)).toMatchObject({ tab: 'settings', params: { section: 'profile' } });
        // As the header's gear goes there (components/GlobalHeader.tsx): no section is left from Edit.
        await run(() => nav.real.router.push('/(tabs)/market'));
        await run(() => nav.real.router.push('/(tabs)/settings'));
        expect(shown.at(-1)!.tab).toBe('settings');
        expect(shown.at(-1)!.params?.section).toBeUndefined();
    });

    it('Back from there: the tab the member was on; and Home where a link had opened the app with no tabs', async () => {
        await open('/(tabs)/people', '/public-profile');
        await run(() => button('Edit').click());
        await run(() => nav.real.router.back());
        expect(nav.real.tab().name).toBe('people');

        await open('/public-profile');
        await run(() => button('Edit').click());
        await run(() => nav.real.router.back());
        expect(nav.real.names()).toEqual(['(tabs)']);
        expect(nav.real.tab().name).toBe('index');
    });
});

describe('openTab', () => {
    const TABS = TAB_PATHS.map((p) => (p === '/' ? '/(tabs)' : `/(tabs)${p}`));
    it.each([['on a tab', ['/(tabs)/people']] as [string, string[]], ...STARTS])('%s: every main tab opens in the one set of tabs, in no pop-up', async (_from, start) => {
        for (const href of TABS) {
            await open(...start);
            await run(() => openTab(href as any));
            const tab = href === '/(tabs)' ? 'index' : href.slice('/(tabs)/'.length);
            expect({ href, names: nav.real.names(), tab: nav.real.tab().name, sheet: nav.real.inASheet() }).toEqual({ href, names: ['(tabs)'], tab, sheet: [] });
        }
    });
});

describe('openPlace: a tapped notice, whose place is known only then', () => {
    it('a main tab: the tabs already there; a listing: over what is open', async () => {
        await open('/(tabs)/people', '/public-profile');
        await run(() => openPlace('/(tabs)/chats?view=messages' as any));
        expect(nav.real.names()).toEqual(['(tabs)']);
        expect(shown.at(-1)).toMatchObject({ tab: 'chats', params: { view: 'messages' } });
        await run(() => openPlace('/post/p1' as any));
        expect(nav.real.names()).toEqual(['(tabs)', 'post/[id]']);
    });

    // The root guard (app/_layout.tsx) does both in one go, for a notice from another community, and Switch & Join does for the
    // listing its link was sent from: the second asks what is open before the router has run the first. A push there left a
    // second set of tabs over the first.
    it.each([['from Welcome alone', ['/welcome']], ['from Welcome over the tabs', ['/(tabs)/people', '/welcome']], ['from a tab', ['/(tabs)/people']]] as Array<[string, string[]]>)(
        'straight after the tabs are started, %s: a main tab in the one set, a listing over it', async (_name, start) => {
            await open(...start);
            const before = nav.real.tabsKey();
            await run(() => { startTabs('/(tabs)'); openPlace('/(tabs)/chats?view=messages' as any); });
            expect(nav.real.names()).toEqual(['(tabs)']);
            expect(shown.at(-1)).toMatchObject({ tab: 'chats', params: { view: 'messages' } });
            expect(nav.real.tabsKey()).not.toBe(before);
            // Back goes Home from Welcome alone, which is where a switch for a notice leaves the phone (utils/use-communities.ts closes
            // all to it first). With older tabs there, which no switch for a notice leaves, the new ones hold only the notice's own.
            if (start.join() === '/welcome') {
                await run(() => nav.real.router.back());
                expect(nav.real.tab().name).toBe('index');
            }

            await open(...start);
            const under = nav.real.tabsKey();
            await run(() => { startTabs('/(tabs)'); openPlace('/post/p1' as any); });
            expect(nav.real.names()).toEqual(['(tabs)', 'post/[id]']);
            expect(nav.real.tabsKey()).not.toBe(under);
        });
});

describe('startTabs: at the start, or after the account or the community changed', () => {
    // On a tab with nothing over it: an invite link tapped there, then Switch & Join. A bare replace only moved within the old
    // tabs, and People's Invites went on making invites for the community just left.
    it.each([['over the tabs', ['/(tabs)/people', '/rekey-code']], ['over a sheet', ['/(tabs)/people', '/public-profile', '/welcome']], ['alone', ['/welcome']], ['from a tab', ['/(tabs)/people']]] as Array<[string, string[]]>)(
        '%s: one set of tabs, new, so every tab reads the community in use now; Welcome is never shown on the way', async (_name, start) => {
            await open(...start);
            const before = nav.real.tabsKey();
            const tops: string[] = [];
            nav.real.containerRef.current.addListener('state', () => { tops.push(nav.real.names().at(-1)); });
            await run(() => startTabs('/(tabs)/settings'));
            expect(nav.real.names()).toEqual(['(tabs)']);
            expect(nav.real.tab().name).toBe('settings');
            expect(nav.real.tabsKey()).not.toBe(before);
            expect(new Set(tops)).toEqual(new Set(['(tabs)']));
        });
});

describe('a link to a main tab, tapped with the app open on a link\'s own screen and no tabs under it', () => {
    it('the tabs take its place: the router is told there is nothing new', async () => {
        const { redirectSystemPath } = await import('../../app/+native-intent');
        await open('/post/p1', '/public-profile');
        await act(async () => { expect(await redirectSystemPath({ path: '/project-detail', initial: false })).toBeNull(); });
        await settle();
        expect(nav.real.names()).toEqual(['(tabs)']);
        expect(nav.real.tab().name).toBe('projects');
        // As the system hands over the app's own link, scheme and all.
        await open('/post/p1', '/public-profile');
        await act(async () => { expect(await redirectSystemPath({ path: 'beanpool://settings', initial: false })).toBeNull(); });
        await settle();
        expect(nav.real.names()).toEqual(['(tabs)']);
        expect(nav.real.tab().name).toBe('settings');
        // With tabs open the router goes back to them itself, and at a cold start there is nothing over which to open them.
        await open('/(tabs)/people', '/public-profile');
        expect(await redirectSystemPath({ path: '/project-detail', initial: false })).toBe('/(tabs)/projects');
        await open('/public-profile');
        expect(await redirectSystemPath({ path: '/project-detail', initial: true })).toBe('/(tabs)/projects');
    });
});

/** Why there is an openTab at all: what expo-router's own calls leave. An update of it that changes a row is worth a look. */
describe('what each call of the router leaves, asked for Settings', () => {
    const LEFT: Array<[string, string[], string[], string[]]> = [
        ['push', ['/(tabs)/people', '/public-profile'], ['(tabs)', 'public-profile', '(tabs)'], ['public-profile', '(tabs)']],
        ['navigate', ['/(tabs)/people', '/public-profile'], ['(tabs)', 'public-profile', '(tabs)'], ['public-profile', '(tabs)']],
        ['replace', ['/(tabs)/people', '/public-profile'], ['(tabs)', '(tabs)'], []],
        ['replace', ['/(tabs)/market', '/post/p1', '/public-profile'], ['(tabs)', 'post/[id]', '(tabs)'], ['post/[id]', '(tabs)']],
        ['dismissTo', ['/(tabs)/people', '/public-profile'], ['(tabs)'], []],
        ['dismissTo', ['/post/p1', '/public-profile'], ['post/[id]', '(tabs)'], ['(tabs)']],
    ];
    it.each(LEFT)('%s from %j', async (call, start, names, sheet) => {
        await open(...start);
        await run(() => nav.real.router[call]('/(tabs)/settings?section=profile'));
        expect({ names: nav.real.names(), sheet: nav.real.inASheet() }).toEqual({ names, sheet });
        expect(tabsOpen()).toBe(names.filter((n) => n === '(tabs)').length);
    });
    it('dismissTo from a tab does nothing at all', async () => {
        await open('/(tabs)/people');
        await run(() => nav.real.router.dismissTo('/(tabs)/settings'));
        expect(nav.real.tab().name).toBe('people');
    });
});

/** Walk of 28 Dec: a profile opened from a chat, then Message, drew the chat inside the pop-up. */
describe("Message on someone's profile: the chat is a page, never inside the pop-up", () => {
    afterEach(() => { whose = KEY; });

    it('the sheets it closes are the ones app/_layout.tsx presents as sheets', () => {
        const layout = fs.readFileSync(path.resolve(__dirname, '../../app/_layout.tsx'), 'utf8');
        const sheets = [...layout.matchAll(/<Stack\.Screen name="([^"]+)" options=\{([^\n]*)\} \/>/g)]
            .filter(([, , options]) => options === 'sheetOptions' || /presentation: '(modal|transparentModal)'/.test(options)).map(([, name]) => name);
        expect([...SHEET_SCREENS].sort()).toEqual(sheets.sort());
    });

    it.each([
        ['from a chat', ['/(tabs)/chats', '/chat/g1', '/public-profile'], ['(tabs)', 'chat/[id]', 'chat/[id]']],
        ['from People', ['/(tabs)/people', '/public-profile'], ['(tabs)', 'chat/[id]']],
        ['from a listing opened from a chat', ['/(tabs)/chats', '/chat/g1', '/post/p1', '/public-profile'], ['(tabs)', 'chat/[id]', 'chat/[id]']],
        ['from a link that opened the app on it', ['/public-profile'], ['(tabs)', 'chat/[id]']],
    ])('%s', async (_from, start, left) => {
        whose = 'c'.repeat(64);
        await open(...start);
        const message = Array.from(host!.querySelectorAll('[data-screen="public-profile"] button')).find((b) => b.getAttribute('aria-label') === 'Message');
        expect(message, 'Message').toBeTruthy();
        await run(() => (message as HTMLElement).click());
        expect(nav.real.names()).toEqual(left);
        expect(nav.real.inASheet()).toEqual([]);
    });
});

/**
 * Every other chat opened from a sheet goes the same way (openPage): a listing's deal rows and its accept, approve and decline,
 * an event's chat, a request held for review, a gift's giver, a bill's sender in Your deals, an enterprise's lead and a shop.
 */
describe('the other chat doors on a sheet', () => {
    // What those doors pass: a path, the event's chat, and the decline's chat with its words still in the box.
    const HREFS: Array<[string, unknown]> = [
        ['a chat', '/chat/g2'],
        ['an event\'s chat', { pathname: '/chat/g2', params: { event: '1' } }],
        ['a chat with words ready', { pathname: '/chat/[id]', params: { id: 'g2', prefill: 'Sorry, not this week' } }],
    ];
    const FROM: Array<[string, string[], string[]]> = [
        ['a listing over the tabs', ['/(tabs)/market', '/post/p1'], ['(tabs)', 'chat/[id]']],
        ['a listing over a profile', ['/(tabs)/people', '/public-profile', '/post/p1'], ['(tabs)', 'chat/[id]']],
        ['a listing over a chat', ['/(tabs)/chats', '/chat/g1', '/post/p1'], ['(tabs)', 'chat/[id]', 'chat/[id]']],
        ['a link opened the app on a listing', ['/post/p1'], ['(tabs)', 'chat/[id]']],
        ['no sheet open', ['/(tabs)/market'], ['(tabs)', 'chat/[id]']],
    ];
    it.each(FROM.flatMap(([from, start, left]) => HREFS.map(([what, href]) => [what, from, href, start, left] as const)))(
        '%s, from %s: a page, never inside the pop-up', async (_what, _from, href, start, left) => {
            await open(...start);
            await run(() => openPage(href as any));
            expect(nav.real.names()).toEqual(left);
            expect(nav.real.inASheet()).toEqual([]);
        });

    // Read from the source: a chat pushed or replaced to by name, with no openPage, is in one of these files, none of them
    // drawn over a sheet. (New Post's own "Ask {name}" keeps the form under the chat: it hands chatWithGiver a plain push.)
    const NEVER_OVER_A_SHEET = [
        // On the tabs, or drawn on one.
        'app/(tabs)/chats.tsx', 'app/(tabs)/index.tsx', 'app/(tabs)/people.tsx', 'components/YourGroupsPane.tsx',
        // On a chat already.
        'app/chat/[id].tsx', 'app/chat/key-code.tsx',
        // Opened from Chats.
        'app/address-card.tsx', 'app/contacts.tsx', 'app/new-message.tsx',
    ];
    const DIRECT = /router\.(?:push|replace|navigate)\(\s*(?:\{\s*pathname:\s*)?[`'"]\/(?:chat|outside-chat|guest-chat)\//;
    it('no other file opens a chat without openPage', () => {
        const root = path.resolve(__dirname, '../..');
        const walk = (dir: string): string[] => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
            const at = `${dir}/${e.name}`;
            return e.isDirectory() ? walk(at) : /\.tsx?$/.test(e.name) ? [at] : [];
        });
        const direct = [...walk('app'), ...walk('components')].filter((f) => DIRECT.test(fs.readFileSync(path.join(root, f), 'utf8')));
        expect(direct.filter((f) => !NEVER_OVER_A_SHEET.includes(f))).toEqual([]);
    });
});
