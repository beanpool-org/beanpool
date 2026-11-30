// @vitest-environment jsdom
/**
 * The wizard never says Done while the app still counts the profile unfinished for this community (PR #3416 review, item 2).
 *
 * The real wizard (app/profile-setup.tsx) on the phone, rendered in jsdom with React Native's host components as plain tags,
 * opened as the post gate's "Set up profile" opens it (new-listing.tsx openComposer: router.replace('/profile-setup'), no
 * params) for a member with a name and no photo here. One table: the community asks for a photo or not (the node's Beans
 * switch, core postRulesFor, read by the same composerNeedsProfilePhoto the post gate calls), times a photo picked or not.
 * Each row says whether Done is open, what is published, and what the post gate (and, where deals are on, the accept gate)
 * answers afterwards, read the gates' own way (utils/profile-status.ts) from this community's members row as the wizard
 * left it. The loop (gate -> Set up profile -> Done -> the same gate) must be impossible in every row.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('react-native-keyboard-controller', () => ({ KeyboardAwareScrollView: ({ children }: any) => children, KeyboardAvoidingView: ({ children }: any) => children, KeyboardStickyView: ({ children }: any) => children })); // the real one needs the keyboard library's native side
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const flat = (style: unknown): Record<string, unknown> =>
    (Array.isArray(style) ? style.flat(Infinity) : [style]).filter(Boolean).reduce((all: Record<string, unknown>, s: any) => ({ ...all, ...s }), {});

vi.mock('react-native', () => {
    const roles: Record<string, string> = { header: 'heading', button: 'button', checkbox: 'checkbox' };
    const el = (tag: string) => (props: Record<string, any>) => {
        const { children, onPress, accessibilityLabel, accessibilityRole, testID, accessibilityState, disabled, value, onChangeText, style } = props;
        const attrs: Record<string, unknown> = {};
        if (onPress && !disabled) attrs.onClick = () => onPress();
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityRole && roles[accessibilityRole]) attrs.role = roles[accessibilityRole];
        if (testID) attrs['data-testid'] = testID;
        if (accessibilityState?.disabled || disabled) attrs['aria-disabled'] = 'true';
        if (style) attrs['data-style'] = JSON.stringify(flat(style));
        return createElement(tag, attrs, children);
    };
    return {
        Platform: { OS: 'android' },
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), SafeAreaView: el('div'), TextInput: el('input'),
        ActivityIndicator: () => createElement('span', null, '…'),
        KeyboardAvoidingView: el('div'), Alert: { alert: vi.fn() },
        Modal: ({ visible, children }: { visible: boolean; children?: unknown }) => (visible ? createElement('div', null, children as any) : null),
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {} },
        // The floor of the audience's phones: 320 dp wide, the system font at 130 % (Marty).
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
// The post gate's own launch: no params (new-listing.tsx), so Done goes back to where the member was.
const nav = vi.hoisted(() => ({ params: {} as Record<string, string>, router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() } }));
vi.mock('expo-router', () => ({ router: nav.router, useLocalSearchParams: () => nav.params, ErrorBoundary: () => null }));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
const mem = vi.hoisted(() => ({ store: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => mem.store.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => { mem.store.set(k, v); }),
        removeItem: vi.fn(async (k: string) => { mem.store.delete(k); }),
    },
}));
const IDENTITY = { publicKey: 'a'.repeat(64), privateKey: 'b'.repeat(64), callsign: 'Rosa' };
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: IDENTITY, setIdentity: vi.fn() }) }));
const scheme = vi.hoisted(() => ({ theme: 'light' as 'light' | 'dark' }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors, darkColors } = await import('../../constants/colors');
    const { onboardingColors } = await import('../onboarding-colors');
    return {
        useTheme: () => ({ colors: scheme.theme === 'dark' ? darkColors : lightColors, theme: scheme.theme }),
        useStyles: (f: (t: unknown) => unknown) => f({ colors: scheme.theme === 'dark' ? darkColors : lightColors, theme: scheme.theme }),
        useOnboardingColors: () => onboardingColors(scheme.theme),
    };
});
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 24, bottom: 34, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children?: unknown }) => createElement('div', null, children as any),
}));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: ({ name }: { name: string }) => createElement('i', { 'data-icon': name }) }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
const PICK = 'bundled://bean-green';
// The picker, as one button that picks: what the wizard does with a pick is the test, not the sheet.
vi.mock('../../components/AvatarPickerSheet', () => ({
    AvatarPickerSheet: ({ onSelectImage }: { onSelectImage: (uri: string) => void }) => createElement('button', { 'data-testid': 'pick-photo', onClick: () => onSelectImage('bundled://bean-green') }, 'pick'),
}));
vi.mock('../../components/MemberAvatar', () => ({
    MemberAvatar: ({ avatarUrl, size }: { avatarUrl?: string | null; size?: number }) => createElement('span', { 'data-avatar': avatarUrl ?? '', 'data-size': String(size ?? '') }),
}));
// The node's profile as the screen has it: its features say whether Beans are on (and so whether a photo is asked).
const node = vi.hoisted(() => ({ features: { beans: true, invites: true } as Record<string, unknown> | null }));
vi.mock('../use-node-profile', () => ({ useNodeProfile: () => (node.features ? { profile: 'local', features: node.features, checkedAt: new Date().toISOString() } : null) }));
// The phone's saved copy of the node's profile, which the post gate reads when the screen has none yet.
const cached = vi.hoisted(() => ({ profile: null as null | Record<string, unknown> }));
vi.mock('../node-profile', async (orig) => ({ ...(await orig<Record<string, unknown>>()), getCachedNodeProfile: vi.fn(async () => cached.profile) }));
vi.mock('../identity', () => ({ updateCallsign: vi.fn(async () => null) }));
// This community's members row for the member, as SQLite keeps it: the wizard writes it (undefined is COALESCEd away, as
// db.updateMemberProfile does), and the gates read it back. One row, so what the wizard leaves is what the gates see.
const community = vi.hoisted(() => ({ row: null as null | Record<string, unknown> }));
vi.mock('../db', () => ({
    createPost: vi.fn(async () => undefined),
    getMemberProfile: vi.fn(async () => (community.row ? { ...community.row } : null)),
    updateMemberProfile: vi.fn(async (_pubkey: string, data: Record<string, unknown>) => {
        const kept = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
        community.row = { ...(community.row ?? {}), ...kept };
    }),
}));
vi.mock('../canonical-profile', () => ({ getCanonicalAvatar: vi.fn(async () => null), getLastPhoto: vi.fn(async () => null) }));
vi.mock('../nodes', () => ({ getSavedNodes: vi.fn(async () => []) }));
vi.mock('../callsign-suggest', () => ({ checkCallsignAvailable: vi.fn(async () => 'available'), suggestCallsigns: vi.fn(async () => []) }));
vi.mock('../crypto', () => ({
    buildSignedHeaders: vi.fn(async () => ({ 'Content-Type': 'application/json', 'X-Public-Key': 'a'.repeat(64) })),
}));
vi.mock('../../components/AddressSearch', () => ({ AddressSearch: () => null }));
vi.mock('expo-location', () => ({
    Accuracy: { Low: 2 },
    getForegroundPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
    requestForegroundPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
    getCurrentPositionAsync: vi.fn(async () => ({ coords: { latitude: 0, longitude: 0 } })),
}));

import ProfileSetupScreen from '../../app/profile-setup';
import { composerNeedsProfilePhoto } from '../market-global';
import { getProfileStatus, hasUsableAvatar } from '../profile-status';
import { onboardingColors } from '../onboarding-colors';

const HERE = 'https://riverside.example.test';
const KEY = 'a'.repeat(64);
const WAIT_LINE = 'Posting here needs a photo you choose.';

let host: HTMLElement | null = null;
let root: Root | null = null;
let requests: Array<{ url: string; method: string; body: string | undefined }> = [];

beforeEach(() => {
    mem.store.clear();
    mem.store.set('beanpool_anchor_url', HERE);
    nav.params = {};
    nav.router.replace.mockClear();
    nav.router.back.mockClear();
    node.features = { beans: true, invites: true };
    cached.profile = null;
    community.row = { public_key: KEY, callsign: 'Rosa', avatar_url: null };
    scheme.theme = 'light';
    requests = [];
    (globalThis as any).fetch = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
        requests.push({ url, method: init?.method ?? 'GET', body: init?.body });
        return { ok: true, status: 200, json: async () => ({ success: true }) };
    });
});
afterEach(() => {
    if (root) act(() => root!.unmount());
    host?.remove();
    host = null;
    root = null;
});

async function settle(rounds = 6) {
    for (let i = 0; i < rounds; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); });
}
async function render() {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(createElement(ProfileSetupScreen as any) as unknown as Parameters<Root['render']>[0]); });
    await settle();
}
const button = (label: string) => Array.from(document.querySelectorAll('button')).find(b => b.textContent === label || b.getAttribute('aria-label') === label) as HTMLElement | undefined;
async function click(label: string) {
    const b = button(label);
    if (!b) throw new Error(`no button ${label}`);
    await act(async () => { b.click(); });
    await settle();
}
async function pickPhoto() {
    await act(async () => { (document.querySelector('[data-testid="pick-photo"]') as HTMLElement).click(); });
    await settle();
}
const waitLine = () => document.querySelector('[data-testid="photo-step-wait"]') as HTMLElement | null;
const published = () => requests.filter(r => r.url === `${HERE}/api/profile/update`).map(r => JSON.parse(r.body ?? '{}'));
const left = () => nav.router.back.mock.calls.length + nav.router.replace.mock.calls.length > 0;
const styleOf = (el: Element | null) => JSON.parse(el?.getAttribute('data-style') ?? '{}') as Record<string, any>;

/** The post gate's answer, the gate's own way (new-listing.tsx openComposer, pinned in post-form-rules.test.ts). */
async function postGateOpen(): Promise<boolean> {
    const readCachedProfile = async () => cached.profile as any;
    return !(await composerNeedsProfilePhoto(node.features as any, readCachedProfile)) || await hasUsableAvatar(KEY);
}

type Row = { rule: 'on' | 'off'; picked: boolean; doneOpen: boolean; sent: Record<string, unknown>[]; postGate: boolean; acceptGate: boolean | 'no deals' };
// Where Beans are off the server switches deals off too (config/node-profile.ts), so the accept gate has no button there.
const TABLE: Row[] = [
    { rule: 'on', picked: true, doneOpen: true, sent: [{ publicKey: KEY, avatar: PICK }], postGate: true, acceptGate: true },
    // Done waits, and says why: nothing is sent, the wizard is not left, and the member was never told Done.
    { rule: 'on', picked: false, doneOpen: false, sent: [], postGate: false, acceptGate: false },
    { rule: 'off', picked: true, doneOpen: true, sent: [{ publicKey: KEY, avatar: PICK }], postGate: true, acceptGate: 'no deals' },
    // Done goes on with the default picture the step shows, and no avatar is sent: the post gate asks for none here.
    { rule: 'off', picked: false, doneOpen: true, sent: [{ publicKey: KEY }], postGate: true, acceptGate: 'no deals' },
];

describe('the photo step: Done waits for a photo only where this community asks for one, and never sends the member round', () => {
    for (const row of TABLE) {
        it(`photo asked ${row.rule}, ${row.picked ? 'a photo picked' : 'nothing picked'}: Done ${row.doneOpen ? 'open' : 'waits'}, sends ${JSON.stringify(row.sent.map(s => Object.keys(s)))}, post gate ${row.postGate ? 'open' : 'closed'}`, async () => {
            node.features = row.rule === 'on' ? { beans: true, invites: true } : { beans: false, invites: true };
            // Before: the post gate is what sent the member here (rule on) or would not have stopped them (rule off).
            expect(await postGateOpen()).toBe(row.rule === 'off');
            await render();
            // The wizard opens at the photo step: the name is there and the community holds no photo.
            expect(document.body.textContent).toContain('Choose your look');
            if (row.picked) {
                await click('Choose Photo or Avatar');
                await pickPhoto();
            }
            const done = button('Done')!;
            expect(done.getAttribute('aria-disabled') === 'true').toBe(!row.doneOpen);
            // The one line says why, exactly while Done waits.
            expect(waitLine()?.textContent ?? null).toBe(row.doneOpen ? null : WAIT_LINE);
            await click('Done');

            expect(published()).toEqual(row.sent);
            expect(left()).toBe(row.doneOpen);
            expect(await postGateOpen()).toBe(row.postGate);
            if (row.acceptGate !== 'no deals') expect((await getProfileStatus(IDENTITY as any)).complete).toBe(row.acceptGate);
            // The loop: whenever Done let the member leave, the gate that sent them here lets them through.
            if (left()) {
                expect(await postGateOpen()).toBe(true);
                if (row.acceptGate !== 'no deals') expect((await getProfileStatus(IDENTITY as any)).complete).toBe(true);
            }
        });
    }

    it('photo asked, and this community already holds one: Done is open without a new pick, sends no photo, and both gates are open', async () => {
        community.row = { public_key: KEY, callsign: 'Rosa', avatar_url: `/api/avatar/${KEY}?size=thumb&v=1&k=2` };
        await render();
        // It opens at the name (nothing is missing); Next waits for the debounced name check.
        await act(async () => { await new Promise(r => setTimeout(r, 450)); });
        await settle();
        await click('Next →');
        expect(button('Done')!.getAttribute('aria-disabled')).toBeNull();
        expect(waitLine()).toBeNull();
        await click('Done');
        expect(published()).toEqual([{ publicKey: KEY }]);
        expect(left()).toBe(true);
        expect(await postGateOpen()).toBe(true);
        expect((await getProfileStatus(IDENTITY as any)).complete).toBe(true);
    });

    it('photo asked, with a step after the photo: Next waits the same way, and opens with a pick', async () => {
        node.features = { beans: true, invites: true, nearbyListings: true };
        await render();
        expect(button('Next →')!.getAttribute('aria-disabled')).toBe('true');
        expect(waitLine()!.textContent).toBe(WAIT_LINE);
        await click('Next →');
        expect(document.body.textContent).toContain('Choose your look');
        await click('Choose Photo or Avatar');
        await pickPhoto();
        expect(button('Next →')!.getAttribute('aria-disabled')).toBeNull();
        expect(waitLine()).toBeNull();
    });

    it('before the screen has the node\'s profile, the phone\'s saved copy decides, and with neither the local rule asks', async () => {
        node.features = null;
        cached.profile = { profile: 'global', features: { beans: false } };
        await render();
        expect(button('Done')!.getAttribute('aria-disabled')).toBeNull();
        expect(waitLine()).toBeNull();
        act(() => root!.unmount()); host!.remove(); root = null; host = null;
        cached.profile = null;
        await render();
        expect(button('Done')!.getAttribute('aria-disabled')).toBe('true');
        expect(waitLine()!.textContent).toBe(WAIT_LINE);
    });
});

describe('the waiting line at 320 dp with the system font at 130 %, in light and in dark', () => {
    for (const theme of ['light', 'dark'] as const) {
        it(`${theme}: the line is the subtitle's ink, centred, wraps inside the card, and sits right above the Done it explains`, async () => {
            scheme.theme = theme;
            await render();
            const { colors } = onboardingColors(theme);
            const line = waitLine()!;
            const s = styleOf(line);
            expect(s.color).toBe(colors.text.secondary);
            expect(s.textAlign).toBe('center');
            expect(s.fontSize).toBe(14);
            // A plain Text with no fixed width or numberOfLines: it wraps inside the card's 240 dp (320 - 2 x 20 - 2 x 20).
            expect(s.width).toBeUndefined();
            expect(line.getAttribute('numberOfLines')).toBeNull();
            const next = line.nextElementSibling as HTMLElement;
            expect(next.getAttribute('aria-label')).toBe('Done');
        });
    }
});
