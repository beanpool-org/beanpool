// @vitest-environment jsdom
/**
 * The safety line on another member's profile, drawn in each of the three looks (Light, Classic, Dark): the node's 'yellow'
 * (a brand-new member) is amber all through, box, words and meeting advice; its 'red' (a poor record) is red. The meeting
 * advice was drawn in the danger ink whatever the band, so a new member's amber box still read as a red warning.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// The Report and Block sheet is drawn in report-block-sheet-render.test.ts; here it only has to be a component.
vi.mock('../../components/ReportBlockSheet', () => ({ ReportBlockSheet: () => null }));
vi.mock('react-native', () => {
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(8).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => (props: Record<string, any>) => {
        const s = flat(props.style);
        return createElement(tag, { 'data-ink': s.color, 'data-ground': s.backgroundColor, 'data-edge': s.borderColor }, props.children);
    };
    return {
        Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), SafeAreaView: el('div'), TextInput: el('input'),
        ActivityIndicator: () => null, KeyboardAvoidingView: el('div'), Alert: { alert: () => {} }, Modal: () => null,
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {} },
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
        DeviceEventEmitter: { addListener: () => ({ remove: () => {} }), emit: () => {} },
    };
});

vi.mock('expo-router', () => ({
    router: { push: () => {}, replace: () => {}, back: () => {} },
    useLocalSearchParams: () => ({ publicKey: 'b'.repeat(64), callsign: 'Kofi' }),
    ErrorBoundary: () => null,
    useFocusEffect: () => {},
}));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) },
}));
const who = vi.hoisted(() => ({ value: { identity: { publicKey: 'a'.repeat(64), privateKey: 'c'.repeat(64), callsign: 'Viewer' } } }));
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => who.value }));
const look = vi.hoisted(() => ({ set: 'light' as 'light' | 'dark' | 'night' }));
vi.mock('../../app/ThemeContext', async () => {
    const { COLOUR_SETS } = await import('../../constants/colors');
    const ctx = () => ({ colors: COLOUR_SETS[look.set], theme: look.set === 'light' ? 'light' : 'dark' });
    return { useTheme: ctx, useStyles: (f: (t: unknown) => unknown) => f(ctx()) };
});
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 24, bottom: 34, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children?: unknown }) => createElement('div', null, children as any),
}));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: () => null }));

const verdict = vi.hoisted(() => ({ risk: null as null | Record<string, unknown> }));
vi.mock('../db', () => ({
    getMemberProfile: vi.fn(async () => ({ public_key: 'b'.repeat(64), callsign: 'Kofi', avatar_url: null, bio: null, joined_at: '2026-10-01T00:00:00.000Z', archetype: null })),
    getMemberRatings: vi.fn(async () => ({ average: 0, count: 0, asProvider: { average: 0 }, asReceiver: { average: 0 }, ratings: [] })),
    getMemberPosts: vi.fn(async () => []),
    getBalance: vi.fn(async () => null),
    getRatingsGiven: vi.fn(async () => []),
    getFriendsLocal: vi.fn(async () => []),
    isFriendLocal: vi.fn(async () => false),
    addFriendLocal: vi.fn(async () => {}),
    removeFriendLocal: vi.fn(async () => {}),
    createConversationApi: vi.fn(async () => ({})),
    getTrustProfile: vi.fn(async () => ({
        tier: { name: 'Newcomer', emoji: '🌱' }, earnedCredit: 0, stats: { tradeCount: 0, uniquePartners: 0 }, completionRate: null,
        risk: verdict.risk, mutualCount: 0, mutualConnections: [], vouchedInBy: null,
    })),
    updateMemberProfile: vi.fn(async () => {}),
    pushWaitingArchetype: vi.fn(async () => true),
}));
vi.mock('../blocklist', () => ({
    BLOCKLIST_UPDATED_EVENT: 'beanpool_blocklist_updated',
    blockUser: vi.fn(async () => true), unblockUser: vi.fn(async () => true), isUserBlocked: vi.fn(async () => false),
}));
vi.mock('../channels', () => ({ fetchPublicChannels: vi.fn(async () => []) }));
vi.mock('../crypto', () => ({ buildSignedHeaders: vi.fn(async () => ({})) }));
vi.mock('../use-node-profile', () => ({ useNodeProfile: () => ({ profile: 'local', checkedAt: '2026-10-19T00:00:00.000Z', features: { beans: true } }) }));
vi.mock('../use-reader-features', () => ({ useShowcaseMode: () => 'off' }));
vi.mock('../reads-own', () => ({ readsOwn: vi.fn(async () => true) }));
vi.mock('../members-lookup', () => ({ cardNeedsFetch: () => false, fetchCardByKey: vi.fn(async () => null) }));
vi.mock('../canonical-profile', () => ({ getCanonicalProfile: vi.fn(async () => null), saveCanonicalProfile: vi.fn(async () => {}) }));
vi.mock('../node-post', () => ({ signedGet: vi.fn(async () => ({ ok: false, json: async () => ({}) })), signedPost: vi.fn(), anchorUrl: async () => null, getCachedAnchorUrl: () => null }));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => null }));
vi.mock('../../components/ReviewModal', () => ({ ReviewModal: () => null }));
vi.mock('../../components/ChannelChips', () => ({ ChannelChips: () => null }));
vi.mock('../../components/showcase/LocalCommunityMark', () => ({ LocalCommunityMark: () => null }));
vi.mock('../../components/ArchetypeQuizModal', () => ({ ArchetypeQuizModal: () => null }));

import { COLOUR_SETS } from '../../constants/colors';
import PublicProfileScreen from '../../app/public-profile';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const HEADLINE = 'New here — take normal precautions';
const REASON = 'New member with no completed trades yet.';
const TIP = 'Meet somewhere public the first time.';

const spanOf = (words: string) => Array.from(host.querySelectorAll('span')).find((s) => (s.textContent ?? '').includes(words) && !s.querySelector('span'));

async function draw(set: typeof look.set, band: string) {
    look.set = set;
    verdict.risk = { band, headline: HEADLINE, reasons: [REASON], tips: [TIP] };
    await act(async () => { root.render(createElement(PublicProfileScreen) as any); });
    for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const headline = spanOf(HEADLINE)!;
    expect(headline, 'the verdict is drawn').toBeTruthy();
    const box = headline.parentElement!.parentElement!;
    return {
        ground: box.getAttribute('data-ground'),
        edge: box.getAttribute('data-edge'),
        headline: headline.getAttribute('data-ink')!,
        reason: spanOf(REASON)!.getAttribute('data-ink')!,
        tip: spanOf(TIP)!.getAttribute('data-ink')!,
    };
}

/** WCAG 2 contrast of two #rrggbb colours. */
function contrast(a: string, b: string): number {
    const lum = (hex: string) => {
        expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
        const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    };
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

describe.each(['light', 'dark', 'night'] as const)('the safety line in the %s look', (set) => {
    it('a brand-new member (yellow): amber box, amber headline and meeting advice, all readable', async () => {
        const c = COLOUR_SETS[set];
        const drawn = await draw(set, 'yellow');
        expect(drawn).toMatchObject({ ground: c.feedback.warning.bg, edge: c.feedback.warning.border, headline: c.feedback.warning.fg, tip: c.feedback.warning.fg });
        for (const ink of [drawn.headline, drawn.reason, drawn.tip]) expect(contrast(ink, drawn.ground!), ink).toBeGreaterThanOrEqual(4.5);
    });

    it('a poor record (red): red box, red headline and meeting advice', async () => {
        const c = COLOUR_SETS[set];
        expect(await draw(set, 'red')).toMatchObject({ ground: c.feedback.danger.bg, edge: c.feedback.danger.border, headline: c.feedback.danger.fg, tip: c.feedback.danger.fg });
    });
});
