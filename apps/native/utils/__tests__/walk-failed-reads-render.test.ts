// @vitest-environment jsdom
/**
 * The phone's screens say when the node gave no answer (walk of 25 Dec 2026, rows D and E, and "Also seen" 2), screens' half.
 *
 * The invariant: a read that did not answer is never drawn as an answer, and a member never reads the platform's own
 * network English. Another member's profile, rendered for real (app/public-profile.tsx), for each way its trust read ends:
 *  - no answer: "Couldn't reach your community. Check your connection and try again." with Try again, never the
 *    "Calculating trust signals..." spinner once the read has ended, never "100% Reciprocity Health";
 *  - the node's own "Member not found": its words, plainly; no verified tick, no 100%, no Message or "+ Add friend";
 *  - an answer: the trust panel, the tick and the figure, as before.
 * And the words a "Not saved" alert (and every screen wording db.ts's throws) shows for each raw platform sentence.
 * The read layer's half is walk-failed-reads-db.test.ts; the Wallet's rows are in ledger-wallet-truth.test.ts's table.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const alerts = vi.hoisted(() => ({ said: [] as string[], buttons: [] as Array<{ text?: string; onPress?: () => unknown }> }));
// The Report and Block sheet is drawn in report-block-sheet-render.test.ts; here it only has to be a component.
vi.mock('../../components/ReportBlockSheet', () => ({ ReportBlockSheet: () => null }));
vi.mock('react-native', async () => (await import('./profile-events-words-harness')).nativeMock(alerts));

const nav = vi.hoisted(() => ({ params: {} as Record<string, string> }));
vi.mock('expo-router', () => ({
    router: { push: () => {}, replace: () => {}, back: () => {}, canGoBack: () => true },
    useLocalSearchParams: () => nav.params,
    useFocusEffect: () => {},
    ErrorBoundary: () => null,
}));
vi.mock('react-native-safe-area-context', async () => {
    const { createElement: h } = await import('react');
    return { SafeAreaView: ({ children }: { children?: unknown }) => h('div', null, children as any), useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }) };
});
vi.mock('@expo/vector-icons', async () => {
    const { createElement: h } = await import('react');
    return { MaterialCommunityIcons: ({ name }: { name: string }) => h('i', { 'data-icon': name }) };
});
vi.mock('expo-image', async () => {
    const { createElement: h } = await import('react');
    return { Image: () => h('img', {}) };
});
const store = vi.hoisted(() => ({ map: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => store.map.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => { store.map.set(k, v); }),
        removeItem: vi.fn(async (k: string) => { store.map.delete(k); }),
    },
}));

const { OWN, KOFI, STRANGER, who } = vi.hoisted(() => {
    const OWN = '9'.repeat(64);
    const KOFI = '3'.repeat(64);
    const STRANGER = '5'.repeat(64);
    const who = { value: { identity: { publicKey: OWN, privateKey: '8'.repeat(64), callsign: 'Wren' } } };
    return { OWN, KOFI, STRANGER, who };
});
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => who.value }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    const ctx = { colors: lightColors, theme: 'light' };
    return { useTheme: () => ctx, useStyles: (make: (t: unknown) => unknown) => make(ctx) };
});

/** How the trust read ends this time: a function giving the promise getTrustProfile returns. */
const trustRead = vi.hoisted(() => ({ next: (): Promise<unknown> => Promise.resolve(null) }));
/** How the ratings read ends this time (getMemberRatings): answered at once unless a test holds it. */
const ratingsRead = vi.hoisted(() => ({ next: (): Promise<unknown> => Promise.resolve(null) }));
const profiles = vi.hoisted(() => ({ map: {} as Record<string, Record<string, unknown>> }));
vi.mock('../db', () => ({
    getMemberProfile: vi.fn(async (k: string) => profiles.map[k] ?? null),
    getMemberRatings: vi.fn(() => ratingsRead.next()),
    getMemberPosts: vi.fn(async () => []),
    getBalance: vi.fn(async () => null),
    getRatingsGiven: vi.fn(async () => []),
    getFriendsLocal: vi.fn(async () => []),
    isFriendLocal: vi.fn(async () => false),
    addFriendLocal: vi.fn(async () => undefined),
    removeFriendOnNode: vi.fn(async () => undefined),
    createConversationApi: vi.fn(async () => ({ id: 'conv-1' })),
    getTrustProfile: vi.fn(() => trustRead.next()),
    updateMemberProfile: vi.fn(async () => undefined),
    pushWaitingArchetype: vi.fn(async () => false),
}));
vi.mock('../blocklist', () => ({
    BLOCKLIST_UPDATED_EVENT: 'beanpool_blocklist_updated',
    blockUser: vi.fn(async () => true),
    unblockUser: vi.fn(async () => true),
    isUserBlocked: vi.fn(async () => false),
    getBlockedUsers: vi.fn(async () => []),
}));
vi.mock('../canonical-profile', () => ({ getCanonicalProfile: vi.fn(async () => null) }));
vi.mock('../channels', () => ({ fetchPublicChannels: vi.fn(async () => []) }));
vi.mock('../crypto', () => ({ buildSignedHeaders: vi.fn(async () => ({})) }));
// The community's switches: enterprises on unless a test turns them off (then a key with no card is drawn as a member while read).
const nodeFeatures = vi.hoisted(() => ({ value: { beans: true } as Record<string, boolean> }));
vi.mock('../use-node-profile', () => ({
    useNodeProfile: () => ({ profile: 'local', checkedAt: '2026-12-25T00:00:00.000Z', features: nodeFeatures.value }),
}));
vi.mock('../use-reader-features', () => ({ useShowcaseMode: () => 'off' }));
vi.mock('../reads-own', () => ({ readsOwn: vi.fn(async () => true) }));
vi.mock('../members-lookup', () => ({ cardNeedsFetch: () => false, fetchCardByKey: vi.fn(async () => 'fresh') }));
vi.mock('../image-processing', () => ({ avatarUri: (url: string | null) => url }));
vi.mock('../node-post', () => ({ anchorUrl: async () => null, getCachedAnchorUrl: () => 'https://riverside.example' }));
vi.mock('../bundled-avatars', () => ({ resolveBundledAvatar: () => null }));
vi.mock('../vouchers', () => ({ askMyVouching: vi.fn(async () => null), rereadMyVouching: vi.fn(async () => {}), vouchFromProfile: vi.fn(async () => ({ ok: false })) }));
vi.mock('../use-credit-giver', () => ({ useCreditGiver: () => 'none' }));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => null }));
vi.mock('../../components/ArchetypeQuizModal', () => ({ ArchetypeQuizModal: () => null }));
vi.mock('../../components/ReviewModal', () => ({ ReviewModal: () => null }));
vi.mock('../../components/showcase/LocalCommunityMark', async () => {
    const { createElement: h } = await import('react');
    return { LocalCommunityMark: ({ text }: { text: string }) => h('span', null, text) };
});

import { LanguageProvider } from '../../components/LanguageProvider';
import PublicProfileScreen from '../../app/public-profile';
import { signedRequestWords } from '../../components/signed-request-lines';

const UNREACHED = "Couldn't reach your community. Check your connection and try again.";
const SPINNER = 'Calculating trust signals...';
const TRUST = { publicKey: KOFI, callsign: 'Kofi', tier: { name: 'Newcomer', emoji: '🌱' }, risk: { band: 'green', headline: 'Good standing', reasons: [], tips: [] }, completionRate: 0.5, stats: { tradeCount: 2, uniquePartners: 1 } };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    alerts.said.length = 0;
    store.map.clear();
    store.map.set('beanpool_anchor_url', 'https://riverside.example');
    profiles.map = {
        [KOFI]: { public_key: KOFI, callsign: 'Kofi', avatar_url: null, bio: null, joined_at: '2026-03-01T00:00:00.000Z', archetype: null },
        [OWN]: { public_key: OWN, callsign: 'Wren', avatar_url: null, bio: null, joined_at: '2026-01-05T00:00:00.000Z', archetype: null },
    };
    trustRead.next = () => Promise.resolve(TRUST);
    ratingsRead.next = () => Promise.resolve(null);
    nodeFeatures.value = { beans: true };
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const settle = async (n = 10) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function open(publicKey: string, callsign?: string) {
    nav.params = callsign ? { publicKey, callsign } : { publicKey };
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: 'en' }, createElement(PublicProfileScreen)) as any); });
    await settle();
}
const text = () => host.textContent ?? '';
const byTestId = (id: string) => host.querySelector(`[data-testid="${id}"]`);
const tick = () => host.querySelector('i[data-icon="check-decagram"]');
const button = (label: string) => Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes(label));

/** The node's own refusal as db.ts _signedRequest throws it: its status, and its words in its JSON. */
const nodeSaid = (status: number, words: string) => Object.assign(new Error(words), { status, nodeAnswered: true });

describe("another member's profile: each way its trust read ends (row D)", () => {
    type Want = { failed: boolean; notFound: boolean; spinner: boolean; tick: boolean; pct: boolean; actions: boolean };
    // [the way, the read, the key opened, what is drawn].
    const ROWS: Array<[string, () => Promise<unknown>, string, Want]> = [
        ['the node answers', () => Promise.resolve(TRUST), KOFI, { failed: false, notFound: false, spinner: false, tick: true, pct: true, actions: true }],
        ["the node's own refusal (nothing to show)", () => Promise.resolve(null), KOFI, { failed: false, notFound: false, spinner: false, tick: true, pct: false, actions: true }],
        ['no network', () => Promise.reject(new TypeError('Network request failed')), KOFI, { failed: true, notFound: false, spinner: false, tick: true, pct: false, actions: true }],
        ['the read gave up at its deadline', () => Promise.reject(new Error('Could not reach the node.')), KOFI, { failed: true, notFound: false, spinner: false, tick: true, pct: false, actions: true }],
        ['a node error (500)', () => Promise.reject(Object.assign(new Error('boom'), { status: 500, nodeAnswered: true })), KOFI, { failed: true, notFound: false, spinner: false, tick: true, pct: false, actions: true }],
        ['a 404 with no words (an older node, no such route)', () => Promise.reject(Object.assign(new Error('Server returned 404'), { status: 404, nodeAnswered: false })), KOFI, { failed: true, notFound: false, spinner: false, tick: true, pct: false, actions: true }],
        // Until someone is known to be behind a key, only Try again (walk of 26 Dec, "Also seen" 3: this row pinned Message and
        // "+ Add friend" under the couldn't-reach line, which the brief of walk3-phone-slips changes).
        ['no network, a key with no card on this phone', () => Promise.reject(new TypeError('Network request failed')), STRANGER, { failed: true, notFound: false, spinner: false, tick: false, pct: false, actions: false }],
        // Enterprises on: what the key is (a member, or an enterprise) is waited for under a plain spinner, as before.
        ['still reading, a key with no card on this phone', () => new Promise(() => {}), STRANGER, { failed: false, notFound: false, spinner: false, tick: false, pct: false, actions: false }],
        ["the node's own 404: a key nobody has", () => Promise.reject(nodeSaid(404, 'Member not found')), STRANGER, { failed: false, notFound: true, spinner: false, tick: false, pct: false, actions: false }],
        ["the node's own 404 for a key this phone has a card for", () => Promise.reject(nodeSaid(404, 'Member not found')), KOFI, { failed: false, notFound: true, spinner: false, tick: false, pct: false, actions: false }],
        ['still reading', () => new Promise(() => {}), KOFI, { failed: false, notFound: false, spinner: true, tick: true, pct: false, actions: true }],
    ];
    for (const [w, read, key, want] of ROWS) {
        it(w, async () => {
            trustRead.next = read;
            await open(key);
            expect(!!byTestId('profile-read-failed'), 'the failed line').toBe(want.failed);
            if (want.failed) {
                expect(byTestId('profile-read-failed')?.textContent).toContain(UNREACHED);
                expect(button('Try again'), 'Try again').toBeTruthy();
            }
            expect(!!byTestId('profile-not-found'), 'the not-found state').toBe(want.notFound);
            if (want.notFound) {
                expect(byTestId('profile-not-found')?.textContent).toContain('Member not found');
                expect(button('Try again'), 'no Try again for an answer').toBeFalsy();
            }
            expect(text().includes(SPINNER), 'the trust spinner').toBe(want.spinner);
            expect(!!tick(), 'the verified tick').toBe(want.tick);
            expect(text().includes('Reciprocity Health'), 'the reciprocity figure').toBe(want.pct);
            expect(!!button('+ Add friend'), 'Message and + Add friend').toBe(want.actions);
            // The platform's own words never reach the member.
            expect(text()).not.toContain('Network request failed');
        });
    }

    it('a key with no card whose read got no answer shows only Try again and the key: no name line, no ⋯ menu', async () => {
        trustRead.next = () => Promise.reject(new TypeError('Network request failed'));
        await open(STRANGER);
        expect(byTestId('profile-key-unread')).toBeTruthy();
        expect(byTestId('profile-key-unread')?.textContent).toContain(STRANGER.slice(0, 16));
        const buttons = Array.from(host.querySelectorAll('button')).map((b) => (b.textContent ?? '').trim());
        // Back and Try again, nothing else.
        expect(buttons.filter((b) => !b.includes('Back'))).toEqual(['Try again']);
        expect(text()).not.toContain('Trust Profile');
        // Try again with an answer: the member, with their actions.
        trustRead.next = () => Promise.resolve({ ...TRUST, publicKey: STRANGER, callsign: 'Sam' });
        await act(async () => { button('Try again')!.click(); });
        await settle();
        expect(byTestId('profile-key-unread')).toBeNull();
        expect(button('+ Add friend'), 'the actions, once the node has answered').toBeTruthy();
        expect(byTestId('profile-more'), 'the ⋯ menu (Report, Block), once the node has answered').toBeTruthy();
    });

    // What names a key with no card on this phone, when its read got no answer (or is still out). Only a key nothing names
    // gets the Try-again-only screen; a key the door opened with a name (it came from a list that holds them), or one on a
    // community that reads its members by key (no card is the design there: DESIGN-global-members-by-area §2.4), is drawn
    // as before, with its name or the key's first 8 characters, and its actions. The tick stays the node's or a card's.
    describe('a key with no card: what names it (keyKnown)', () => {
        type Row = [string, Record<string, boolean>, string | undefined, () => Promise<unknown>, { unread: boolean; name: string | null }];
        const offline = () => Promise.reject(new TypeError('Network request failed'));
        const KEY8 = STRANGER.slice(0, 8);
        const TABLE: Row[] = [
            ['nothing names it: Try again and the key, nothing else', { beans: true }, undefined, offline, { unread: true, name: null }],
            ['the door passed a name: the profile on that name, as before', { beans: true }, 'Sam from the list', offline, { unread: false, name: 'Sam from the list' }],
            ['members read by key (membersOnDemand): the key\'s first 8 characters, as before', { beans: true, membersOnDemand: true }, undefined, offline, { unread: false, name: KEY8 }],
            ['members read by key (anyone can join: openMembership): the key\'s first 8 characters', { beans: true, openMembership: true }, undefined, offline, { unread: false, name: KEY8 }],
            ['members read by key and a name passed: that name', { beans: true, membersOnDemand: true }, 'Sam from the list', offline, { unread: false, name: 'Sam from the list' }],
            ['enterprises off, still reading, a name passed: drawn with its actions, as before', { beans: true, enterprises: false }, 'Sam from the list', () => new Promise(() => {}), { unread: false, name: 'Sam from the list' }],
        ];
        for (const [w, features, callsign, read, want] of TABLE) {
            it(w, async () => {
                nodeFeatures.value = features;
                trustRead.next = read;
                await open(STRANGER, callsign);
                expect(!!byTestId('profile-key-unread'), 'the Try-again-only screen').toBe(want.unread);
                expect(!!button('+ Add friend'), '+ Add friend').toBe(!want.unread);
                expect(!!button('Message'), 'Message').toBe(!want.unread);
                expect(!!byTestId('profile-more'), 'the ⋯ menu').toBe(!want.unread);
                if (want.name) expect(text()).toContain(want.name);
                expect(!!tick(), 'no tick: neither a card nor the node vouches for the key').toBe(false);
                expect(text()).not.toContain('Network request failed');
            });
        }
    });

    it('enterprises off: while a key with no card is read it is drawn as a member, with no Message, + Add friend or ⋯ menu', async () => {
        nodeFeatures.value = { beans: true, enterprises: false };
        trustRead.next = () => new Promise(() => {});
        await open(STRANGER);
        expect(text()).toContain(SPINNER);
        expect(button('+ Add friend')).toBeFalsy();
        expect(button('Message')).toBeFalsy();
        expect(byTestId('profile-more')).toBeFalsy();
    });

    it('enterprises off: a key with a card keeps its actions while the node is read', async () => {
        nodeFeatures.value = { beans: true, enterprises: false };
        trustRead.next = () => new Promise(() => {});
        await open(KOFI);
        expect(button('+ Add friend')).toBeTruthy();
        expect(byTestId('profile-more')).toBeTruthy();
    });

    it('a ratings read still out when the profile read got no answer draws no blank card with a spinner ("Also seen" 1)', async () => {
        ratingsRead.next = () => new Promise(() => {});
        trustRead.next = () => Promise.reject(new Error('Could not reach the node.'));
        await open(KOFI);
        expect(byTestId('profile-read-failed')?.textContent).toContain(UNREACHED);
        expect(host.querySelectorAll('[data-spinner]').length, 'no spinner left on the page').toBe(0);
    });

    it('while both reads are out, the ratings card waits with its spinner as before', async () => {
        ratingsRead.next = () => new Promise(() => {});
        trustRead.next = () => new Promise(() => {});
        await open(KOFI);
        expect(text()).toContain(SPINNER);
        expect(host.querySelectorAll('[data-spinner]').length).toBeGreaterThan(0);
    });

    it('Try again asks again, and the answer replaces the failed line', async () => {
        trustRead.next = () => Promise.reject(new TypeError('Network request failed'));
        await open(KOFI);
        expect(byTestId('profile-read-failed')).toBeTruthy();
        trustRead.next = () => Promise.resolve(TRUST);
        await act(async () => { button('Try again')!.click(); });
        await settle();
        expect(byTestId('profile-read-failed')).toBeNull();
        expect(text()).toContain('Reciprocity Health');
        expect(text()).toContain('Good standing');
    });
});

describe('the words a "Not saved" alert shows for what db.ts threw ("Also seen" 2)', () => {
    // [what db.ts threw, what the member reads].
    const ROWS: Array<[string, string]> = [
        ['Network request failed', UNREACHED],
        ['Network request timed out', UNREACHED],
        ['Aborted', UNREACHED],
        ['The operation was aborted.', UNREACHED],
        ['Failed to fetch', UNREACHED],
        ['Load failed', UNREACHED],
        ['NetworkError when attempting to fetch resource.', UNREACHED],
        ['The Internet connection appears to be offline.', UNREACHED],
        ['The network connection was lost.', UNREACHED],
        // db.ts's own sentences keep their own words, and the node's own words are shown as it wrote them.
        ['Could not reach the node.', 'Could not reach the node.'],
        ['Server returned 503', 'Server returned 503'],
        ['You can only send to an active member.', 'You can only send to an active member.'],
        ['Network request failed. You must be connected to a node.', 'Network request failed. You must be connected to a node.'],
    ];
    for (const [thrown, read] of ROWS) {
        it(`"${thrown}" → "${read}"`, () => {
            expect(signedRequestWords(thrown)).toBe(read);
        });
    }
});
