// @vitest-environment jsdom
/**
 * A listing's own page in the member's language (words slice S3, sweep B1): app/post/[id].tsx rendered for real inside
 * the real LanguageProvider, with its photo viewer and review sheet drawn for real, in every state a member meets: another
 * member's Offer to accept (the confirmation, by the job and by the hour), the report form and the block question; the
 * member's own Need with requests to approve or deny (and the decline note), its edit form, a paused offer; a deal held in
 * trust, as the one who pays and as the one paid; a finished deal to rate; a community with Beans off.
 *
 * In the pseudo-locale (`xx`) any text, screen-reader label, hint, placeholder, picker item, alert title, body or button
 * with letters outside a bracket bypassed t(), except what members wrote (titles, descriptions, names, a group's name) and
 * what the node said (an error's own sentence, slice S4). The market-words-render.test.ts harness.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { phoneCatalog } from './phone-catalog';
vi.mock('../../components/useKeepCaretVisible', () => ({ useKeepCaretVisible: () => ({ scrollRef: { current: null }, scrollProps: {} }) })); // the real one needs the keyboard library's native side
import Module from 'node:module';
import { act, createElement, Fragment, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const alerts = vi.hoisted(() => ({ said: [] as string[] }));
vi.mock('react-native', () => {
    const roles: Record<string, string> = { header: 'heading', button: 'button', link: 'link' };
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(4).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, accessibilityLabel, accessibilityHint, accessibilityRole, testID, placeholder, numberOfLines, adjustsFontSizeToFit, minimumFontScale, onLayout, value, onChangeText, disabled } = props;
        useEffect(() => { onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 280, height: 40 } } }); }, []);
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress && !disabled) attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {} }); };
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (props.source?.uri) attrs['data-src'] = props.source.uri; // an <Image>'s photo, so a test can say WHICH photo is drawn
        if (accessibilityHint) attrs['data-hint'] = accessibilityHint;
        if (accessibilityRole && roles[accessibilityRole]) attrs.role = roles[accessibilityRole];
        if (placeholder) attrs.placeholder = placeholder;
        if (numberOfLines) attrs['data-lines'] = String(numberOfLines);
        if (adjustsFontSizeToFit) attrs['data-shrinks'] = 'true';
        if (minimumFontScale !== undefined) attrs['data-min-scale'] = String(minimumFontScale);
        const s = flat(props.style);
        if (typeof s.maxWidth === 'number') attrs['data-max-width'] = String(s.maxWidth);
        return createElement(tag, attrs, children);
    };
    const listener = () => ({ remove() {} });
    const absolute = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };
    return {
        Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
        Image: el('img'),
        Dimensions: { get: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }) },
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), TextInput: el('input'), TouchableOpacity: el('button'),
        ActivityIndicator: () => createElement('span', { 'data-spinner': 'true' }),
        Modal: ({ visible, children }: { visible: boolean; children?: unknown }) => (visible ? createElement('div', { 'data-modal': 'true' }, children as any) : null),
        // React Native's status-bar stack, which components/LightBarModal.tsx (the photo viewer) pushes on.
        StatusBar: { pushStackEntry: () => ({}), popStackEntry: () => {} },
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: absolute, absoluteFillObject: absolute, flatten: (s: unknown) => flat(s) },
        Alert: {
            alert: (title: string, body?: string, buttons?: Array<{ text?: string }>) => {
                alerts.said.push(title);
                if (body) alerts.said.push(body);
                for (const b of buttons ?? []) if (b.text) alerts.said.push(b.text);
            },
        },
        Linking: { openURL: async () => {} },
        DeviceEventEmitter: { addListener: listener, emit() {} },
        AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
        Keyboard: { addListener: listener, dismiss() {} },
        I18nManager: { getConstants: () => ({ localeIdentifier: 'en_US' }), allowRTL: () => {}, forceRTL: () => {} },
        NativeModules: {},
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
const params = vi.hoisted(() => ({ now: {} as Record<string, string> }));
vi.mock('expo-router', async () => {
    const { useEffect: effect } = await import('react');
    return {
        router: { push() {}, navigate() {}, replace() {}, back() {}, canGoBack: () => true, setParams() {} },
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
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: ({ name }: { name: string }) => createElement('i', { 'data-icon': name }) }));
vi.mock('expo-image', () => ({ Image: (p: { accessibilityLabel?: string; source?: { uri?: string } }) => createElement('img', { ...(p.accessibilityLabel ? { 'aria-label': p.accessibilityLabel } : {}), ...(p.source?.uri ? { 'data-src': p.source.uri } : {}) }) }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {}, WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1, WHEN_UNLOCKED: 2, AFTER_FIRST_UNLOCK: 3 }));
vi.mock('expo-crypto', async () => {
    const { randomBytes } = await import('node:crypto');
    return { getRandomBytes: (len: number) => new Uint8Array(randomBytes(len)), randomUUID: () => 'a-uuid' };
});
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));
vi.mock('expo-local-authentication', () => ({ SecurityLevel: { NONE: 0 }, hasHardwareAsync: async () => false, isEnrolledAsync: async () => false, authenticateAsync: async () => ({ success: false }) }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-image-manipulator', () => ({}));
vi.mock('expo-location', () => ({ getForegroundPermissionsAsync: async () => ({ status: 'denied' }), getLastKnownPositionAsync: async () => null }));
vi.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: ({ children }: { children?: unknown }) => createElement('div', null, children as any), KeyboardAwareScrollView: ({ children }: { children?: unknown }) => createElement('div', null, children as any), KeyboardStickyView: ({ children }: { children?: unknown }) => createElement('div', null, children as any) }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }) }));
// The category picker: each item's label drawn, so a category's name is checked too.
vi.mock('@react-native-picker/picker', () => ({
    Picker: Object.assign(({ children }: { children?: unknown }) => createElement('select', null, children as any), {
        Item: ({ label }: { label: string }) => createElement('option', null, label),
    }),
}));
vi.mock('../haptics', () => ({ hapticTick: () => {}, hapticSuccess: () => {}, hapticWarning: () => {}, hapticLight: () => {} }));
vi.mock('../../services/pillar-sync', () => ({ requestSync: async () => {}, isPillarSyncActive: () => false, syncLandedOnThisCopy: async () => false, PILLAR_SYNC_ENDED: 'pillar_sync_ended' }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return {
        useTheme: () => ({ theme: 'light', colors: lightColors }),
        useStyles: (make: (t: { theme: string; colors: unknown }) => unknown) => make({ theme: 'light', colors: lightColors }),
    };
});
const ME = { publicKey: 'me-key', callsign: 'Ana', privateKey: 'p' };
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: ME }) }));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => createElement('span', { 'data-avatar': 'true' }) }));
// An event's page is its own screen (components/EventDetail), for the events sweep.
vi.mock('../../components/EventDetail', () => ({ EventDetail: () => null }));
vi.mock('../../components/useModalKeyboardLift', () => ({ useModalKeyboardLift: () => ({ lift: 0, maxHeight: 500 }) }));
const blocks = vi.hoisted(() => ({ calls: [] as unknown[][], list: [] as string[] }));
vi.mock('../members-lookup', async (importOriginal) => ({ ...(await importOriginal<typeof import('../members-lookup')>()), memberSeesReports: async () => null }));
vi.mock('../blocklist', () => ({ blockAndReport: async (...args: unknown[]) => { blocks.calls.push(args); return { made: true, report: args[1] ? 'sent' : 'none' }; }, isUserBlocked: async () => false, getBlockedUsers: async () => blocks.list, BLOCKLIST_UPDATED_EVENT: 'blocklist_updated' }));
const profile = vi.hoisted(() => ({ status: { complete: true, missingName: false, missingAvatar: false } }));
vi.mock('../profile-status', async (importOriginal) => ({ ...(await importOriginal<typeof import('../profile-status')>()), getProfileStatus: async () => profile.status }));
const net = vi.hoisted(() => ({ calls: [] as string[], answer: null as null | ((name: string, args: unknown[]) => Promise<unknown> | undefined) }));
vi.mock('../db', async () => (await import('./net-spy-db')).dbStandIn(net.calls, (name, args) => net.answer?.(name, args)));

import { beansPriceWords, PRICE_UNITS, dealAmountFor, formatHundredths, needAnswerLine, pseudoLocalise, releaseAmount, setLanguage, type PriceUnit, type UiLang } from '@beanpool/core';
import { confirmWorkedLabel, priceUnitWords, trustCommitmentCopy } from '../price-unit-words';
import { LanguageProvider } from '../../components/LanguageProvider';
import { ReviewModal } from '../../components/ReviewModal';
import PostDetailScreen from '../../app/post/[id]';

const NODE = 'https://mullum.example';
const now = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();

const KOFI = { pubkey: 'kofi-key', callsign: 'Kofi' };
/** Another member's Offer, with every badge: a photo pair, cash too, recurring, a group's own. */
const OFFER = {
    id: 'p-offer', type: 'offer', status: 'active', title: 'Bike repairs at home', description: 'Flat tyres, brakes, gears',
    category: 'transport', author_pubkey: KOFI.pubkey, author_callsign: KOFI.callsign, price_c: 1200, price_type: 'fixed',
    photos: JSON.stringify(['https://mullum.example/p/1.jpg', 'https://mullum.example/p/2.jpg']), repeatable: 1, cash_also_needed: 1,
    audience_scope: 'group', target_group_id: 'g1', target_group_name: 'Garden club', created_at: iso(now - 3 * 60 * 60_000),
};
const HOURLY = { ...OFFER, id: 'p-hourly', price_type: 'hourly', target_group_id: null, audience_scope: 'public', cash_also_needed: 0, repeatable: 0 };
/** The member's own Need, with two requests waiting. */
const NEED = {
    id: 'p-need', type: 'need', status: 'active', title: 'Help moving a sofa', description: 'Second floor, no lift', category: 'labour',
    author_pubkey: ME.publicKey, author_callsign: ME.callsign, price_c: 2000, price_type: 'hourly', photos: '[]', created_at: iso(now - 26 * 60 * 60_000),
};
const REQUESTS = [
    { id: 'tx-r1', post_id: 'p-need', status: 'requested', buyer_pubkey: ME.publicKey, seller_pubkey: KOFI.pubkey, seller_callsign: KOFI.callsign, amount_c: 4000, hours: 2 },
    { id: 'tx-r2', post_id: 'p-need', status: 'requested', buyer_pubkey: ME.publicKey, seller_pubkey: 'mia-key', seller_callsign: 'Mia', amount_c: 2000, hours: null },
];
/** A deal held in trust on Kofi's Offer: the member pays. */
const HELD = { ...HOURLY, id: 'p-held', status: 'pending', pending_transaction_id: 'tx-held' };
const HELD_TX = { id: 'tx-held', post_id: 'p-held', status: 'pending', buyer_pubkey: ME.publicKey, seller_pubkey: KOFI.pubkey, seller_callsign: KOFI.callsign, amount_c: 2400, hours: 2, created_at: '2026-10-24T10:00:00.000Z' };
/** The member's own Offer held in trust: the member is paid. */
const MINE_HELD = { ...HOURLY, id: 'p-mine-held', status: 'pending', author_pubkey: ME.publicKey, author_callsign: ME.callsign, accepted_by: KOFI.pubkey, accepted_by_callsign: KOFI.callsign, pending_transaction_id: 'tx-mine' };
const MINE_HELD_TX = { id: 'tx-mine', post_id: 'p-mine-held', status: 'pending', buyer_pubkey: KOFI.pubkey, buyer_callsign: KOFI.callsign, seller_pubkey: ME.publicKey, amount_c: 2400, hours: 2 };
const DONE = { ...OFFER, id: 'p-done', status: 'completed', target_group_id: null, audience_scope: 'public', pending_transaction_id: 'tx-done', accepted_by: ME.publicKey };
const PAUSED = { ...HOURLY, id: 'p-paused', status: 'paused', author_pubkey: ME.publicKey, author_callsign: ME.callsign };
/** What members and the node wrote: shown as written. */
const OTHERS = [
    ...[OFFER, NEED].flatMap((p) => [p.title, p.description]),
    KOFI.callsign, 'Mia', ME.callsign, 'Garden club',
].sort((a, b) => b.length - a.length);

function answers(post: Record<string, unknown>, db: { first?: (sql: string, params?: unknown[]) => unknown; all?: (sql: string) => unknown[] } = {}) {
    const database = {
        getFirstAsync: async (sql: string, params?: unknown[]) => db.first?.(sql, params) ?? null,
        getAllAsync: async (sql: string) => db.all?.(sql) ?? [],
    };
    const table: Record<string, unknown> = {
        getPost: post, getDb: database, getMemberRatings: { average: 4.5, count: 3 }, getUnreadCountForPost: 2,
        getBalance: { isBlockedFromTrading: false, keeperOf: [] }, fetchGroupDetails: { group: { viewerRole: 'convenor' } },
        reportAbuse: { wordsLeftOut: undefined },
    };
    return (name: string) => (name in table ? Promise.resolve(table[name]) : undefined);
}
function rememberProfile(features: Record<string, boolean>) {
    store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile: 'local', features, checkedAt: new Date().toISOString() } }));
}
const LOCAL = { beans: true, escrow: true, enterprises: true, decisions: true, invites: true, showcase: false };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    net.calls.length = 0;
    alerts.said.length = 0;
    store.map.clear();
    store.map.set('beanpool_anchor_url', NODE);
    rememberProfile(LOCAL);
    profile.status = { complete: true, missingName: false, missingAvatar: false };
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 404 })) as typeof fetch;
});
afterEach(() => { act(() => root.unmount()); host.remove(); setLanguage('en'); });

const settle = async (n = 10) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function open(post: Record<string, unknown>, lang: UiLang = 'xx', db?: Parameters<typeof answers>[1], txId?: string) {
    net.answer = answers(post, db);
    params.now = txId ? { id: String(post.id), txId } : { id: String(post.id) };
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: lang }, createElement(PostDetailScreen)) as any); });
    await settle();
}
const tapId = async (id: string) => {
    const el = host.querySelector(`[data-testid="${id}"]`);
    expect(el, id).toBeTruthy();
    await act(async () => { (el as HTMLElement).click(); });
    await settle(4);
};
/** A button by its words in the pseudo-locale; for a sentence with a {name} in it, by the words before the name. */
const press = async (text: string) => {
    const want = pseudoLocalise(text).split('{')[0];
    const el = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes(want) || b.getAttribute('aria-label') === want);
    expect(el, text).toBeTruthy();
    await act(async () => { (el as HTMLElement).click(); });
    await settle(4);
};

function outsideBrackets(text: string | null | undefined): boolean {
    if (!text) return false;
    let rest = text;
    for (let was = ''; was !== rest;) { was = rest; rest = rest.replace(/\[[^[\]]*\]/g, ''); }
    for (const o of OTHERS) rest = rest.split(o).join('');
    return /\p{L}/u.test(rest);
}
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
const bracketed = () => Array.from(host.querySelectorAll('span')).filter((s) => /^\[.*\]$/su.test(s.textContent ?? '')).length;
/**
 * The chip row's chips, each its own node, in order (DESIGN-detail-pages-fable.md §2.1 row 1, slice DP3): the list card's chips
 * where the page had one coloured line, "● OFFER · TRANSPORT · RECURRING" (§2.8 retires its two keys).
 */
const chips = () => Array.from(host.querySelectorAll('[data-testid="post-chip-row"] > div > div')).map((c) => c.textContent);

describe("a listing's page in the pseudo-locale: every word on it came through t() (words S3b)", () => {
    it("another member's Offer: the badges, the price, the poster, the photos; accepting it; the report form; blocking", async () => {
        await open(OFFER);
        expect(host.textContent).toContain('Bike repairs at home');
        expect(host.querySelector(`img[aria-label="${pseudoLocalise('Photo {n} of {count}').replace('{n}', '1').replace('{count}', '2')}"]`)).not.toBeNull();
        expect(bracketed()).toBeGreaterThan(10);
        expect(bypassing(), 'the page').toEqual([]);
        await press('🤝 Accept Offer');
        expect(host.textContent).toContain(pseudoLocalise('🤝 Held in trust'));
        expect(bypassing(), 'the confirmation').toEqual([]);
        await press('Report Post');
        expect(host.textContent).toContain(pseudoLocalise('SELECT REPORT REASON'));
        await press('Spam or scam');
        expect(bypassing(), 'the report form').toEqual([]);
        // Block, beside Report at the foot: the sheet (parity slice R1). The block alone reports nobody and names no post.
        await press('Block {name}');
        expect(host.querySelector('[data-testid="member-sheet-block"]')?.textContent).toContain(pseudoLocalise('Block {name}?').replace('{name}', String(OFFER.author_callsign)));
        expect(bypassing(), 'the block sheet').toEqual([]);
        blocks.calls.length = 0;
        await tapId('member-sheet-submit');
        expect(blocks.calls).toEqual([[OFFER.author_pubkey, null]]);
        expect(alerts.said).toEqual([]);
    });

    it('Child safety picked on a listing\'s Block sheet goes with the block as picked, about the person: no post is named', async () => {
        await open(OFFER, 'en');
        blocks.calls.length = 0;
        await tapId('post-block');
        await tapId('member-sheet-also');
        await act(async () => { Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Child safety')!.click(); });
        await tapId('member-sheet-submit');
        expect(blocks.calls).toEqual([[OFFER.author_pubkey, { reporterPubkey: ME.publicKey, reason: 'Child safety', name: OFFER.author_callsign }]]);
    });

    it('an Offer by the hour: the confirmation asks the hours; a profile with no photo is asked for one first', async () => {
        await open(HOURLY);
        await press('🤝 Accept Offer');
        expect(host.textContent).toContain(pseudoLocalise('TRUST COMMITMENT (HOURS)'));
        expect(bypassing()).toEqual([]);
        root.unmount();
        root = createRoot(host);
        profile.status = { complete: false, missingName: false, missingAvatar: true };
        await open(HOURLY);
        await press('🤝 Accept Offer');
        expect(alerts.said).toContain(pseudoLocalise('Finish your profile first'));
        expect(bypassing()).toEqual([]);
    });

    it("another member's Need: \"I can do this\" and its sentence, the amount and the name through t(), the fee left to the deal (cold start N4)", async () => {
        const ASKED = { ...NEED, id: 'p-need-asked', author_pubkey: KOFI.pubkey, author_callsign: KOFI.callsign, price_type: 'fixed', price_c: 2000 };
        await open(ASKED);
        expect(host.textContent).toContain(pseudoLocalise('✋ I can do this'));
        await press('✋ I can do this');
        expect(host.textContent).toContain(pseudoLocalise('I can do this'));
        const line = host.querySelector('[data-testid="need-answer-line"]')?.textContent ?? '';
        expect(line).toBe(pseudoLocalise("You'd do it for {price}. {name} agrees, you do it, {name} confirms, and the Beans are yours.")
            .replace('{price}', pseudoLocalise('{n} Beans').replace('{n}', '20')).split('{name}').join(KOFI.callsign));
        expect(host.textContent).not.toContain(pseudoLocalise('🤝 Held in trust'));
        expect(bypassing(), 'the confirmation').toEqual([]);
    });

    it('a lendable Offer is asked for, never taken in one step (Free and priced); then the borrower waits for the yes', async () => {
        const LENT = { ...OFFER, id: 'p-lent', price_c: 0, lendable: 1, audience_scope: 'public', target_group_id: null, cash_also_needed: 0 };
        await open(LENT);
        expect(host.textContent).not.toContain(pseudoLocalise('🤝 Accept Offer'));
        await press('📦 Ask to borrow');
        expect(host.textContent).toContain(pseudoLocalise('Ask to borrow this?'));
        expect(host.textContent).toContain(pseudoLocalise('Free to borrow. Nothing is held: the lender says yes first.'));
        expect(bypassing(), 'the ask').toEqual([]);
        await press('Confirm');
        expect(net.calls).toContain('db.requestMarketplacePost');
        expect(net.calls).not.toContain('db.acceptMarketplacePost');

        act(() => root.unmount());
        root = createRoot(host);
        net.calls.length = 0;
        await open({ ...LENT, id: 'p-lent-fee', price_c: 800 });
        await press('📦 Ask to borrow');
        expect(host.textContent).toContain(pseudoLocalise('Nothing is held until {name} says yes. Then {n} Beans are held in trust. Once it is back, you release them and {name} gets {net}. The {rate} market fee goes to the Commons.').split('{name}')[0]);
        expect(bypassing(), 'the priced ask').toEqual([]);
        await press('Confirm');
        expect(net.calls).toContain('db.requestMarketplacePost');
        expect(net.calls).not.toContain('db.acceptMarketplacePost');

        act(() => root.unmount());
        root = createRoot(host);
        const ASKED = [{ id: 'tx-ask', post_id: 'p-lent', status: 'requested', buyer_pubkey: ME.publicKey, seller_pubkey: KOFI.pubkey, seller_callsign: KOFI.callsign, amount_c: 0, hours: 3 }];
        await open(LENT, 'xx', { all: (sql) => (sql.includes("status='requested'") ? ASKED : []) });
        expect(host.textContent).toContain(pseudoLocalise('Asked to borrow'));
        expect(host.textContent).toContain(pseudoLocalise('Nothing is held until the lender says yes.'));
        expect(host.textContent).not.toContain(pseudoLocalise('Deal Established'));
        expect(bypassing(), 'the ask waiting').toEqual([]);
    });

    it("the ask just made can be withdrawn at once: by the node's id for it, not one made up on the phone", async () => {
        const LENT = { ...OFFER, id: 'p-lent', price_c: 0, lendable: 1, audience_scope: 'public', target_group_id: null, cash_also_needed: 0 };
        await open(LENT);
        const page = net.answer!;
        const withdrawn: unknown[][] = [];
        net.answer = (name, args) => {
            if (name === 'requestMarketplacePost') return Promise.resolve({ success: true, transaction: { id: 'tx-node', postId: 'p-lent', status: 'requested' } });
            if (name === 'createConversationApi') return Promise.resolve(null);
            if (name === 'cancelMarketplaceRequest') { withdrawn.push(args); return Promise.resolve({ success: true }); }
            return page(name, args);
        };
        await press('📦 Ask to borrow');
        await press('Confirm');
        expect(host.textContent).toContain(pseudoLocalise('Asked to borrow'));
        await press('Withdraw Request');
        expect(withdrawn).toEqual([['tx-node', ME.publicKey]]);
    });

    it("the member's own Need: its requests to approve or deny, the decline note, and its edit form", async () => {
        await open(NEED, 'xx', { all: (sql) => (sql.includes("status='requested'") ? REQUESTS : []) });
        expect(host.textContent).toContain('Mia');
        expect(bypassing(), 'requests').toEqual([]);
        await press('Deny');
        expect(host.textContent).toContain(pseudoLocalise('Decline Offer'));
        expect(bypassing(), 'the decline note').toEqual([]);
        await press('Cancel');
        await press('✏️ Edit Post');
        expect(host.querySelectorAll('option').length).toBeGreaterThan(10);
        expect(bypassing(), 'the edit form').toEqual([]);
    });

    it('requests word quantity in the price’s unit: daily says days, fixed lendable loan says days, hourly says hours', async () => {
        // Hourly deal unchanged
        await open(NEED, 'xx', { all: (sql) => (sql.includes("status='requested'") ? REQUESTS : []) });
        expect(host.textContent).toContain(pseudoLocalise('{n} hours estimated').replace('{n}', '2'));
        expect(bypassing(), 'hourly requests').toEqual([]);

        // Daily deal as days
        act(() => root.unmount());
        root = createRoot(host);
        const DAILY_NEED = { ...NEED, id: 'p-daily-need', price_type: 'daily' };
        await open(DAILY_NEED, 'xx', { all: (sql) => (sql.includes("status='requested'") ? REQUESTS : []) });
        expect(host.textContent).toContain(pseudoLocalise('{n} days').replace('{n}', '2'));
        expect(bypassing(), 'daily requests').toEqual([]);

        // Fixed lendable loan as days
        act(() => root.unmount());
        root = createRoot(host);
        const LENDABLE_OFFER = { ...OFFER, id: 'p-loan', author_pubkey: ME.publicKey, author_callsign: ME.callsign, price_type: 'fixed', lendable: 1 };
        const LOAN_REQUESTS = [{ id: 'tx-loan', post_id: 'p-loan', status: 'requested', buyer_pubkey: KOFI.pubkey, buyer_callsign: KOFI.callsign, amount_c: 0, hours: 3 }];
        await open(LENDABLE_OFFER, 'xx', { all: (sql) => (sql.includes("status='requested'") ? LOAN_REQUESTS : []) });
        expect(host.textContent).toContain(pseudoLocalise('for {n} days').replace('{n}', '3'));
        expect(bypassing(), 'loan requests').toEqual([]);

        // Weekly lendable loan as weeks
        act(() => root.unmount());
        root = createRoot(host);
        const WEEKLY_LENDABLE_OFFER = { ...OFFER, id: 'p-loan-wk', author_pubkey: ME.publicKey, author_callsign: ME.callsign, price_type: 'weekly', lendable: 1 };
        const WEEKLY_LOAN_REQUESTS = [{ id: 'tx-loan-wk', post_id: 'p-loan-wk', status: 'requested', buyer_pubkey: KOFI.pubkey, buyer_callsign: KOFI.callsign, amount_c: 0, hours: 2 }];
        await open(WEEKLY_LENDABLE_OFFER, 'xx', { all: (sql) => (sql.includes("status='requested'") ? WEEKLY_LOAN_REQUESTS : []) });
        expect(host.textContent).toContain(pseudoLocalise('for {n} weeks').replace('{n}', '2'));
        expect(bypassing(), 'weekly loan requests').toEqual([]);

        // Fixed non-loan: no quantity unit line
        act(() => root.unmount());
        root = createRoot(host);
        const FIXED_NEED = { ...NEED, id: 'p-fixed-need', price_type: 'fixed' };
        await open(FIXED_NEED, 'xx', { all: (sql) => (sql.includes("status='requested'") ? REQUESTS : []) });
        expect(host.textContent).not.toContain('estimated');
        expect(bypassing(), 'fixed non-loan requests').toEqual([]);

        // Fixed non-loan need commitment: no hours in commitment sentence
        act(() => root.unmount());
        root = createRoot(host);
        const OTHER_FIXED_NEED = { ...NEED, id: 'p-other-fixed-need', author_pubkey: KOFI.pubkey, author_callsign: KOFI.callsign, price_type: 'fixed' };
        const MY_FIXED_NEED_REQUEST = [{ id: 'tx-req-fixed', post_id: 'p-other-fixed-need', status: 'requested', buyer_pubkey: KOFI.pubkey, seller_pubkey: ME.publicKey, seller_callsign: ME.callsign, amount_c: 2000, hours: 2 }];
        await open(OTHER_FIXED_NEED, 'xx', { all: (sql) => (sql.includes("status='requested'") ? MY_FIXED_NEED_REQUEST : []) });
        expect(host.textContent).toContain(pseudoLocalise('Deal Established'));
        expect(host.textContent).not.toContain(pseudoLocalise('{hours} hours').replace('{hours}', '2'));
        expect(bypassing(), 'fixed need commitment').toEqual([]);

        // In English: words read as expected
        act(() => root.unmount());
        root = createRoot(host);
        await open(NEED, 'en', { all: (sql) => (sql.includes("status='requested'") ? REQUESTS : []) });
        expect(host.textContent).toContain('2 hours estimated');

        act(() => root.unmount());
        root = createRoot(host);
        await open(DAILY_NEED, 'en', { all: (sql) => (sql.includes("status='requested'") ? REQUESTS : []) });
        expect(host.textContent).toContain('2 days');

        act(() => root.unmount());
        root = createRoot(host);
        await open(LENDABLE_OFFER, 'en', { all: (sql) => (sql.includes("status='requested'") ? LOAN_REQUESTS : []) });
        expect(host.textContent).toContain('for 3 days');

        act(() => root.unmount());
        root = createRoot(host);
        await open(WEEKLY_LENDABLE_OFFER, 'en', { all: (sql) => (sql.includes("status='requested'") ? WEEKLY_LOAN_REQUESTS : []) });
        expect(host.textContent).toContain('for 2 weeks');

        act(() => root.unmount());
        root = createRoot(host);
        await open(OTHER_FIXED_NEED, 'en', { all: (sql) => (sql.includes("status='requested'") ? MY_FIXED_NEED_REQUEST : []) });
        expect(host.textContent).toContain('Deal Established');
        expect(host.textContent).toContain('You asked for 20 Beans. After the 1.5% market fee you get 19.70 Beans.');
        expect(host.textContent).not.toContain('hours');
    });

    it('a deal held in trust: the one who pays, releasing the credits by the hour', async () => {
        await open(HELD, 'xx', { first: (sql) => (sql.includes('marketplace_transactions') ? HELD_TX : null) }, 'tx-held');
        expect(host.textContent).toContain(pseudoLocalise('✅ You took this up on {date} · {n} Beans held in trust').split('{')[0]);
        expect(host.textContent).toContain(pseudoLocalise("Release the Beans when it's done."));
        expect(host.textContent).toContain(pseudoLocalise('All your deals ›'));
        expect(bypassing(), 'held').toEqual([]);
        await press('✅ Release Beans');
        expect(host.textContent).toContain(pseudoLocalise('CONFIRM ACTUAL HOURS WORKED'));
        expect(bypassing(), 'release').toEqual([]);
        await press('Cancel deal');
        expect(bypassing(), 'the cancel question').toEqual([]);
    });

    // Deals S1 deciding review: on a Need the author pays, and is never told they "took this up".
    it("a deal held in trust on the member's own Need: Release, but not \"You took this up\"", async () => {
        const NEED_HELD = { ...NEED, id: 'p-need-held', status: 'pending', pending_transaction_id: 'tx-need' };
        const NEED_TX = { id: 'tx-need', post_id: 'p-need-held', status: 'pending', buyer_pubkey: ME.publicKey, seller_pubkey: KOFI.pubkey, seller_callsign: KOFI.callsign, amount_c: 2000, hours: 1, created_at: '2026-10-24T10:00:00.000Z' };
        await open(NEED_HELD, 'xx', { first: (sql) => (sql.includes('marketplace_transactions') ? NEED_TX : null) }, 'tx-need');
        expect(host.textContent).toContain(pseudoLocalise("Release the Beans when it's done."));
        expect(host.textContent).not.toContain(pseudoLocalise('✅ You took this up on {date} · {n} Beans held in trust').split('{')[0]);
        expect(bypassing(), 'own need held').toEqual([]);
    });

    it('a deal held in trust on a recurring Offer shows the recurring note', async () => {
        const RECURRING_HELD = { ...OFFER, id: 'p-rec-held', status: 'active', repeatable: 1, pending_transaction_id: 'tx-rec' };
        const REC_TX = { id: 'tx-rec', post_id: 'p-rec-held', status: 'pending', buyer_pubkey: ME.publicKey, seller_pubkey: KOFI.pubkey, seller_callsign: KOFI.callsign, amount_c: 1200, hours: null, created_at: iso(now - 2 * 3600_000) };
        await open(RECURRING_HELD, 'xx', { first: (sql) => (sql.includes('marketplace_transactions') ? REC_TX : null) }, 'tx-rec');
        expect(host.textContent).toContain(pseudoLocalise('You can take it up again once this one is done.'));
        expect(bypassing(), 'recurring held').toEqual([]);
    });

    // Deals S2 confirmation: a hand-made link (post/<B>?txId=<a deal on A>) never puts that deal's Release on B.
    it('a deal id from another listing in the link: no Release on this listing', async () => {
        const OTHER = { ...HOURLY, id: 'p-other', status: 'active' };
        // The read as the database answers it: the row only when every bound column matches.
        const first = (sql: string, params?: unknown[]) => {
            if (!sql.includes('marketplace_transactions')) return null;
            if (params?.[0] !== HELD_TX.id) return null;
            if (sql.includes('t.post_id = ?') && params?.[1] !== HELD_TX.post_id) return null;
            return HELD_TX;
        };
        await open(OTHER, 'xx', { first }, 'tx-held');
        expect(host.textContent).not.toContain(pseudoLocalise('✅ Release Beans'));
    });

    it('a deal held in trust: the one paid', async () => {
        await open(MINE_HELD, 'xx', { first: (sql) => (sql.includes('marketplace_transactions') ? MINE_HELD_TX : null) }, 'tx-mine');
        expect(host.textContent).toContain(pseudoLocalise('If this post still shows here, you have not had your Beans yet.'));
        expect(bypassing()).toEqual([]);
    });

    it('a finished deal: rating the other member', async () => {
        await open(DONE);
        await press('★ Rate {name}');
        expect(bypassing()).toEqual([]);
    });

    it('a paused offer of the member\'s own; a community with Beans off', async () => {
        await open(PAUSED);
        expect(host.textContent).toContain(pseudoLocalise('⏸️ Offer paused'));
        expect(bypassing(), 'paused').toEqual([]);
        root.unmount();
        root = createRoot(host);
        rememberProfile({ ...LOCAL, beans: false, escrow: false });
        await open(OFFER);
        expect(host.querySelector('[data-testid="no-beans-terms"]')).not.toBeNull();
        expect(bypassing(), 'Beans off').toEqual([]);
    });

    it('in English nothing is bracketed, and the words are as they were', async () => {
        await open(OFFER, 'en');
        expect(bracketed()).toBe(0);
        expect(chips()).toEqual(['OFFER', '🚲 Transport', '↻ RECURRING', '💸 CASH TOO']);
        expect(host.textContent).toContain('Only Garden club can see this');
        expect(host.textContent).toContain('💸 Cash also needed for fuel or materials, at cost.');
        expect(host.textContent).toContain('(4.5) • 3 Reviews');
        expect(host.textContent).toContain('ASKING PRICE');
        expect(host.querySelector('img[aria-label="Photo 2 of 2"]')).not.toBeNull();
    });

    // Marty, 14 Nov 2026: on a Need the poster is the one who would pay, so the same flag's line says the cash is offered.
    it("a Need with cash too says the cash is offered, in English and in the pseudo-locale; the chip is the Offer's", async () => {
        const CASH_NEED = { ...NEED, id: 'p-need-cash', author_pubkey: KOFI.pubkey, author_callsign: KOFI.callsign, cash_also_needed: 1 };
        await open(CASH_NEED, 'en');
        expect(chips()).toContain('💸 CASH TOO');
        expect(host.textContent).toContain('💸 Cash offered too for fuel or materials, at cost.');
        expect(host.textContent).not.toContain('Cash also needed');
        act(() => root.unmount());
        root = createRoot(host);
        await open(CASH_NEED);
        expect(host.textContent).toContain(pseudoLocalise('Cash offered too'));
        expect(host.textContent).not.toContain(pseudoLocalise('Cash also needed'));
        expect(bypassing(), 'a Need with cash too').toEqual([]);
    });
});

// The photo opens whole (DESIGN-detail-pages-fable.md §2.6, slice DP4; Marty, 7 Nov: "maybe we should? why not"): the page's 4:3
// frame crops, so a tap shows the SAME photo the page already holds, whole, in the chat's full-screen viewer. No bigger copy
// exists (memory photos-stay-800px): the viewer gets the photo's own URL, its keys and all.
describe('a listing by someone the member has blocked (walk of 28 Dec)', () => {
    afterEach(() => { blocks.list = []; });

    it.each([['not blocked', false], ['blocked from their profile', true]])('%s: Block is offered only while it would do something', async (_name, blocked) => {
        blocks.list = blocked ? [KOFI.pubkey] : [];
        await open(HOURLY);
        expect(host.querySelector('[data-testid="post-block"]') === null).toBe(blocked);
    });
});

describe('the photo opens whole', () => {
    const photoButton = (n: number, of: number) => host.querySelector<HTMLElement>(`button[aria-label="Photo ${n} of ${of}"]`);
    const viewer = () => host.querySelector('[data-modal]');
    // The photo on show: with several photos the viewer swipes through them all, one page each, and its count ("2 / 2") names
    // the page in view; with one photo it is the only one.
    const viewed = () => {
        const v = viewer();
        const count = v?.querySelector('[data-testid="photo-viewer-count"]')?.textContent?.match(/^(\d+) \/ \d+$/);
        const page = count ? v?.querySelector(`[data-testid="photo-viewer-page-${Number(count[1]) - 1}"]`) : v;
        return page?.querySelector('img[aria-label="Full-size photo"]')?.getAttribute('data-src') ?? null;
    };
    /** A button by its English label, exactly (`press` looks for the pseudo-locale's). */
    const tap = async (label: string) => {
        const el = host.querySelector<HTMLElement>(`button[aria-label="${label}"]`);
        expect(el, label).toBeTruthy();
        await act(async () => { el!.click(); });
        await settle(4);
    };

    it("a press on the first photo opens the viewer with that photo's own URL; Close photo closes it", async () => {
        await open(OFFER, 'en');
        expect(viewer()).toBeNull();
        expect(photoButton(1, 2)).not.toBeNull();
        expect(photoButton(2, 2)).not.toBeNull();
        await act(async () => { photoButton(1, 2)!.click(); });
        expect(viewed()).toBe('https://mullum.example/p/1.jpg');
        await tap('Close photo');
        expect(viewer()).toBeNull();
    });

    it('each photo opens as itself, and a tap anywhere on the viewer closes it', async () => {
        await open(OFFER, 'en');
        await act(async () => { photoButton(2, 2)!.click(); });
        expect(viewed()).toBe('https://mullum.example/p/2.jpg');
        await tap('Dismiss full-size photo');
        expect(viewer()).toBeNull();
    });

    it("the photo's keys go with it, and nothing is made smaller or bigger", async () => {
        const KEYED = 'https://mullum.example/api/marketplace/posts/p1/photos/0?v=1791608803169&k=Yqpu8qmgAGQ';
        await open({ ...OFFER, photos: JSON.stringify([KEYED]) }, 'en');
        await act(async () => { photoButton(1, 1)!.click(); });
        expect(viewed()).toBe(KEYED);
    });

    it("in the pseudo-locale the photo's button and the viewer's words all came through t()", async () => {
        await open(OFFER);
        const label = pseudoLocalise('Photo {n} of {count}').replace('{n}', '1').replace('{count}', '2');
        await act(async () => { host.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!.click(); });
        expect(viewer()).not.toBeNull();
        expect(host.querySelector(`[data-modal] button[aria-label="${pseudoLocalise('Close photo')}"]`)).not.toBeNull();
        expect(bypassing(), 'the photo, open whole').toEqual([]);
    });
});

describe('a listing an owner\'s AI assistant posted (MCP-OWNER-POSTS)', () => {
    it('renders as any other: the same page, and nothing on it says an assistant made it', async () => {
        // The node keeps who made it (posts.created_via) for moderators only; a copy that carried it anyway changes nothing here.
        await open({ ...OFFER, createdVia: 'assistant:0123456789ab' }, 'en');
        expect(host.textContent).toContain('Bike repairs at home');
        expect(chips()).toEqual(['OFFER', '🚲 Transport', '↻ RECURRING', '💸 CASH TOO']);
        expect(host.textContent).toContain('ASKING PRICE');
        expect(host.querySelector('img[aria-label="Photo 2 of 2"]')).not.toBeNull();
        expect(host.textContent ?? '').not.toMatch(/assistant/i);
    });
});

describe('the review sheet after a deal, in the pseudo-locale', () => {
    it('its title, the question with the name in it, the stars, the note and both buttons', async () => {
        await act(async () => {
            root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: 'xx' },
                createElement(ReviewModal, { visible: true, txId: 'tx-done', targetPubkey: KOFI.pubkey, targetCallsign: KOFI.callsign, onClose: () => {}, onSuccess: () => {} })) as any);
        });
        net.answer = answers(DONE);
        await settle();
        expect(host.textContent).toContain('Kofi');
        expect(host.textContent).toContain(pseudoLocalise('Deal Complete!'));
        expect(bypassing()).toEqual([]);
    });
});

// The page's chips are the list card's (DESIGN-detail-pages-fable.md §2.1 row 1, slice DP3): the type in the words' own capitals,
// the category as the card writes it. The old line put the category in capitals by the language's rule; the chip has none to
// apply, and a translated word is still never put through toUpperCase.
describe("the listing's chips in Greek: the type in the words' capitals, the category as the card writes it", () => {
    it('Greek: OFFER from the catalog, the category in its own case, never toUpperCase on a translated word', async () => {
        const el = phoneCatalog('el') as Record<string, string>;
        const transport = el['Transport'];
        expect(transport.toUpperCase()).not.toBe(transport.toLocaleUpperCase('el'));
        await open(OFFER, 'el');
        expect(host.textContent).toContain('Bike repairs at home');
        expect(chips().slice(0, 2)).toEqual([el['OFFER'], `🚲 ${transport}`]);
        expect(host.textContent).not.toContain(transport.toUpperCase());
    });
});

describe('the page at 320 dp with 1.3× text: the fixed-width words shrink to fit rather than being cut', () => {
    it('Back grows to 120 dp and then shrinks; Deny stays one line, shrinking; Approve and hold in trust wraps, never cut', async () => {
        await open(NEED, 'xx', { all: (sql) => (sql.includes("status='requested'") ? REQUESTS : []) });
        const back = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes(pseudoLocalise('Back')))!;
        expect(back.getAttribute('data-max-width')).toBe('120');
        for (const word of ['Back', 'Deny']) {
            const label = Array.from(host.querySelectorAll('span[data-shrinks]')).find((s) => s.textContent === pseudoLocalise(word));
            expect(label, word).toBeTruthy();
            expect(label!.getAttribute('data-lines')).toBe('1');
            expect(Number(label!.getAttribute('data-min-scale'))).toBeLessThanOrEqual(0.7);
        }
        // One line shrunk to 0.7 cut this label in most languages (deciding review of #3512, finding 4): it takes the lines it needs.
        const approve = Array.from(host.querySelectorAll('span')).filter((s) => s.textContent === pseudoLocalise('Approve and hold in trust')).pop();
        expect(approve).toBeTruthy();
        for (const cuts of ['data-lines', 'data-shrinks', 'data-min-scale']) expect(approve!.hasAttribute(cuts), cuts).toBe(false);
    });
});

// Every listing price unit, taken up on the phone (#3378): the listing's page in English, its node calls answered here, so
// each row says what a member SEES (the box over the quantity, the line with the total) and what the page SENDS (`hours`,
// the quantity on the wire). A per-kilo listing asks for the weight as an hourly one asks for hours (Marty, 25 Nov 2026):
// any decimals, Confirm off for nothing, 0 or a negative; the node refuses a weight past what a deal can be for (its own
// words, as for hours). The web's twin is apps/pwa/src/pages/MarketplacePage.price-units.test.tsx, the node's
// apps/server/src/test-price-units.ts.
describe('every price unit, taken up on the phone: the box, the total, and what is sent', () => {
    const UNIT_PRICE = 750;
    const sentBy = () => {
        const sent: Array<{ name: string; args: unknown[] }> = [];
        return { sent, answer: (post: Record<string, unknown>) => {
            const base = answers(post);
            return (name: string, args: unknown[]) => {
                if (name === 'acceptMarketplacePost' || name === 'requestMarketplacePost') { sent.push({ name, args }); return Promise.resolve({ success: true, transaction: { id: 'tx-new' } }); }
                return base(name);
            };
        } };
    };
    async function openEn(post: Record<string, unknown>, answer: (name: string, args: unknown[]) => Promise<unknown> | undefined) {
        net.answer = answer;
        params.now = { id: String(post.id) };
        await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: 'en' }, createElement(PostDetailScreen)) as any); });
        await settle();
    }
    const pressEn = async (text: string) => {
        const el = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text);
        expect(el, text).toBeTruthy();
        await act(async () => { (el as HTMLElement).click(); });
        await settle(4);
    };
    const confirmEl = () => Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Confirm') as HTMLButtonElement | undefined;
    const type = async (input: HTMLInputElement, value: string) => {
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await settle(2);
    };
    /** The listing's take-up by the node's rules (core priceUnitDealKind, standingUnitForListing), as the web's table. */
    const TAKE_UP: Record<PriceUnit, 'none' | 'each' | 'box' | 'standing'> = {
        fixed: 'none', each: 'each', hourly: 'box', daily: 'box', weekly: 'standing', monthly: 'standing', yearly: 'box', per_kg: 'box',
    };
    const listingOf = (kind: 'offer' | 'need', unit: PriceUnit) => ({
        id: `l-${kind}-${unit}`, type: kind, status: 'active', title: `Thing ${kind} ${unit}`, description: 'For the table test', category: 'food',
        author_pubkey: KOFI.pubkey, author_callsign: KOFI.callsign, price_c: UNIT_PRICE, price_type: unit, photos: OFFER.photos,
        audience_scope: 'public', created_at: iso(now - 60 * 60_000), ...(unit === 'each' ? { units_left: 9 } : {}),
    });

    it('the table covers every unit the node knows', () => {
        expect(Object.keys(TAKE_UP)).toEqual([...PRICE_UNITS]);
    });

    for (const unit of PRICE_UNITS) {
        for (const kind of ['offer', 'need'] as const) {
            if (unit === 'each' && kind === 'need') continue; // the node refuses a Need priced each (test-price-units)
            const how = TAKE_UP[unit];
            it(`${kind} priced ${unit}: ${how}`, async () => {
                const post = listingOf(kind, unit);
                const spy = sentBy();
                await openEn(post, spy.answer(post));
                expect(host.textContent).toContain(post.title);
                // The price box says the rate in words, never "/ Hr" (money words §2.2).
                if (priceUnitWords(unit)) expect(host.textContent).toContain(beansPriceWords({ price_c: UNIT_PRICE, per: unit }));
                await pressEn(kind === 'offer' ? '🤝 Accept Offer' : '✋ I can do this');
                const copy = trustCommitmentCopy(unit);
                const box = host.querySelector(`input[aria-label="${copy.accessibilityLabel}"]`) as HTMLInputElement | null;
                const wantName = kind === 'offer' ? 'acceptMarketplacePost' : 'requestMarketplacePost';
                if (how === 'box') {
                    expect(host.textContent).toContain(copy.label);
                    expect(box?.value).toBe('1');
                    await type(box!, '2.5');
                    const weight = host.querySelector('[data-testid="weight-take-up-line"]');
                    if (unit === 'per_kg') expect(weight?.textContent).toBe('2.5 kilos at 7.50 Beans a kilo comes to 18.75 Beans.');
                    else expect(weight).toBeNull();
                    if (kind === 'need') expect(host.querySelector('[data-testid="need-answer-line"]')?.textContent).toBe(needAnswerLine(dealAmountFor(UNIT_PRICE, 2.5), KOFI.callsign));
                    await act(async () => { confirmEl()!.click(); });
                    await settle(4);
                    expect(spy.sent.map((s) => [s.name, s.args[0], s.args[2]])).toEqual([[wantName, post.id, 2.5]]);
                } else if (how === 'standing') {
                    expect(box).toBeNull();
                    if (kind === 'need') {
                        await act(async () => { confirmEl()!.click(); });
                        await settle(4);
                        expect(spy.sent.map((s) => [s.name, s.args[2]])).toEqual([[wantName, 1]]);
                    } else {
                        expect(confirmEl()).toBeUndefined();
                        expect(spy.sent).toEqual([]);
                    }
                } else if (how === 'each') {
                    expect(box).toBeNull();
                    expect(host.textContent).not.toContain('TRUST COMMITMENT');
                } else {
                    expect(box).toBeNull();
                    expect(host.textContent).not.toContain('TRUST COMMITMENT');
                    expect(host.textContent).not.toContain('WEIGHT (KILOS)');
                    if (kind === 'need') expect(host.querySelector('[data-testid="need-answer-line"]')?.textContent).toBe(needAnswerLine(UNIT_PRICE, KOFI.callsign));
                    await act(async () => { confirmEl()!.click(); });
                    await settle(4);
                    expect(spy.sent.map((s) => [s.name, s.args[0], s.args[2]])).toEqual([[wantName, post.id, undefined]]);
                }
            });
        }
    }

    for (const kind of ['offer', 'need'] as const) {
        it(`${kind} per kilo: nothing, 0 or a negative weight leaves Confirm off and sends nothing; 0.25 kg is taken`, async () => {
            const post = listingOf(kind, 'per_kg');
            const spy = sentBy();
            await openEn(post, spy.answer(post));
            await pressEn(kind === 'offer' ? '🤝 Accept Offer' : '✋ I can do this');
            const box = host.querySelector('input[aria-label="Weight in kilos"]') as HTMLInputElement;
            for (const typed of ['', '0', '-2']) {
                await type(box, typed);
                await act(async () => { confirmEl()!.click(); });
                await settle(2);
                expect(host.querySelector('[data-testid="weight-take-up-line"]'), `"${typed}"`).toBeNull();
            }
            expect(spy.sent).toEqual([]);
            await type(box, '0.25');
            expect(host.querySelector('[data-testid="weight-take-up-line"]')?.textContent).toBe('0.25 kilos at 7.50 Beans a kilo comes to 1.87 Beans.');
            await act(async () => { confirmEl()!.click(); });
            await settle(4);
            expect(spy.sent.map((s) => s.args[2])).toEqual([0.25]);
        });
    }

    it('a per-kilo deal held in trust: the payer confirms the weight, the line follows it, and Release sends it', async () => {
        const post = { ...listingOf('offer', 'per_kg'), id: 'p-kg-held', status: 'pending', pending_transaction_id: 'tx-kg' };
        const tx = { id: 'tx-kg', post_id: 'p-kg-held', status: 'pending', buyer_pubkey: ME.publicKey, seller_pubkey: KOFI.pubkey, seller_callsign: KOFI.callsign, amount_c: 1875, hours: 2.5, created_at: iso(now - 60_000) };
        const released: unknown[][] = [];
        const base = answers(post, { first: (sql) => (sql.includes('marketplace_transactions') ? tx : null), all: (sql) => (sql.includes('marketplace_transactions') ? [tx] : []) });
        await openEn(post, (name, args) => {
            if (name === 'completeMarketplaceTransaction') { released.push(args); return Promise.resolve({ success: true }); }
            return base(name);
        });
        await pressEn('✅ Release Beans');
        expect(host.textContent).toContain(confirmWorkedLabel('per_kg'));
        expect(confirmWorkedLabel('per_kg')).toBe('CONFIRM ACTUAL WEIGHT (KILOS)');
        const box = Array.from(host.querySelectorAll('input')).find((i) => i.value === '2.5') as HTMLInputElement;
        expect(box).toBeTruthy();
        expect(host.textContent).toContain('Releasing 18.75 Beans to Kofi');
        await type(box, '3');
        expect(host.textContent).toContain(`Releasing ${formatHundredths(releaseAmount({ amount_c: 1875, hours: 2.5 }, 3, { priceType: 'per_kg' }))} Beans to Kofi`);
        const release = host.querySelector('[data-testid="release-confirm"]') as HTMLButtonElement;
        await act(async () => { release.click(); });
        await settle(4);
        expect(released.map((a) => a[2])).toEqual([3]);
    });
});
