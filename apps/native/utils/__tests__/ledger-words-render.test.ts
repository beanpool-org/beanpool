// @vitest-environment jsdom
/**
 * The Ledger tab and its info sheets in the member's language (words slice S3, sweep B8): app/(tabs)/ledger.tsx rendered
 * for real inside the real LanguageProvider, with what only the Ledger draws drawn for real too: the frozen card's and
 * the bar's lines (utils/credit-line-card.ts), the rows' holds and dates, Example Valley's rows in preview, and every
 * sheet it opens (Your Beans and your credit line: from the credit card, the balance's ⓘ and the Monthly fee box). The
 * sheets nothing on the Ledger opens (Pricing & Fees, Invites & Vouching) are rendered on their own, with their frame
 * (components/InfoModal.tsx). React Native's host components are plain tags carrying their accessibility props,
 * placeholders and the layout props the 320 dp checks read; the node client answers a member's ledger.
 *
 * In the pseudo-locale (`xx`: every sentence accented, padded ~35 % and bracketed) any text, screen-reader label,
 * placeholder or alert with letters outside a bracket bypassed t(). What members and the node wrote is shown as written:
 * names, a pledge's project, a listing's title, a memo, a node's refusal, keys; and Example Valley's own words in
 * preview (core's SAMPLE_COMMUNITY, the showcase's sweep).
 *
 * Components the Ledger shares with other screens, or whose words live elsewhere, are drawn as stand-ins (their sweeps
 * are the screens they share): CreditBar, RepaymentCard (REPAYMENT_COPY, shared with Pay the Commons), CommonsInfoModal,
 * the showcase's LocalCommunityMark / ExampleHeader / LocalCommunitySheet (the marker's stand-in draws the label the
 * Ledger hands it, so that label is checked), MemberAvatar, TrustBadge.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Module from 'node:module';
import { act, createElement, Fragment, useEffect, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const alerts = vi.hoisted(() => ({ said: [] as string[], buttons: [] as Array<{ text?: string; onPress?: () => unknown }> }));

vi.mock('react-native', () => {
    const roles: Record<string, string> = { header: 'heading', button: 'button', link: 'link' };
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(6).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, accessibilityLabel, accessibilityRole, testID, placeholder, numberOfLines, adjustsFontSizeToFit, minimumFontScale, onLayout, value, onChangeText, disabled } = props;
        useEffect(() => { onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 288, height: 40 } } }); }, []);
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress && !disabled) attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {}, nativeEvent: {} }); };
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityRole && roles[accessibilityRole]) attrs.role = roles[accessibilityRole];
        if (placeholder) attrs.placeholder = placeholder;
        if (numberOfLines) attrs['data-lines'] = String(numberOfLines);
        if (adjustsFontSizeToFit) attrs['data-shrinks'] = 'true';
        if (minimumFontScale !== undefined) attrs['data-min-scale'] = String(minimumFontScale);
        const s = flat(props.style);
        if (typeof s.fontSize === 'number') attrs['data-font'] = String(s.fontSize);
        attrs['data-style'] = JSON.stringify(s);
        return createElement(tag, attrs, children);
    };
    const listener = () => ({ remove() {} });
    return {
        Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
        Image: el('img'),
        Dimensions: { get: () => ({ scale: 1.5, ...display }) },
        FlatList: ({ data, renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent }: Record<string, any>) => createElement('div', null,
            ListHeaderComponent,
            data.length
                ? data.map((item: unknown, index: number) => createElement(Fragment, { key: keyExtractor(item) }, renderItem({ item, index })))
                : ListEmptyComponent),
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), RefreshControl: () => null, TextInput: el('input'),
        TouchableOpacity: el('button'), TouchableWithoutFeedback: el('button'), SafeAreaView: el('div'),
        ActivityIndicator: () => createElement('span', { 'data-spinner': 'true' }),
        Modal: ({ visible, children }: { visible: boolean; children?: unknown }) => (visible ? createElement('div', { 'data-modal': 'true' }, children as any) : null),
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {}, absoluteFillObject: {}, flatten: (s: unknown) => flat(s) },
        Alert: {
            alert: (title: string, body?: string, buttons?: Array<{ text?: string; onPress?: () => unknown }>) => {
                alerts.said.push(title);
                if (body) alerts.said.push(body);
                for (const b of buttons ?? []) { if (b.text) alerts.said.push(b.text); alerts.buttons.push(b); }
            },
        },
        DeviceEventEmitter: { addListener: listener, emit() {} },
        AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
        Keyboard: { addListener: listener, dismiss() {} },
        LayoutAnimation: { configureNext() {}, create: () => ({}), Presets: { easeInEaseOut: {} } },
        I18nManager: { getConstants: () => ({ localeIdentifier: 'en_US' }), allowRTL: () => {}, forceRTL: () => {} },
        NativeModules: {},
        useWindowDimensions: () => ({ scale: 1.5, ...display }),
    };
});
const pushes = vi.hoisted(() => [] as unknown[]);
// The phone's screen. The floor the app is drawn for: 320 dp with 1.3x text.
const display = vi.hoisted(() => ({ width: 320, height: 569, fontScale: 1.3 }));
vi.mock('expo-router', async () => {
    const { useEffect: effect } = await import('react');
    return {
        router: { push: (to: unknown) => { pushes.push(to); }, navigate() {}, replace() {}, back() {} },
        useFocusEffect: (cb: () => void | (() => void)) => effect(() => cb(), [cb]),
        useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
        useLocalSearchParams: () => ({}),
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
vi.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: ({ children }: { children?: unknown }) => createElement('div', null, children as any) }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: ({ children }: { children?: unknown }) => createElement('div', null, children as any) }));
vi.mock('expo-file-system/legacy', () => ({ cacheDirectory: 'file:///cache/', EncodingType: { UTF8: 'utf8' }, writeAsStringAsync: async () => {} }));
vi.mock('expo-sharing', () => ({ shareAsync: async () => {} }));
vi.mock('../haptics', () => ({ hapticSuccess() {}, hapticWarning() {} }));
const blocked = vi.hoisted(() => ({ keys: [] as string[] }));
vi.mock('../blocklist', () => ({ getBlockedUsers: async () => blocked.keys, BLOCKLIST_UPDATED_EVENT: 'blocklist_updated' }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return {
        useTheme: () => ({ theme: 'light', colors: lightColors }),
        useStyles: (make: (t: { theme: string; colors: unknown }) => unknown) => make({ theme: 'light', colors: lightColors }),
    };
});
// One identity object for the whole run, as the app's context keeps it: a new one each render would reload the tab forever.
const me = vi.hoisted(() => ({ identity: { publicKey: 'ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12', callsign: 'Ana' } }));
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => me }));
const net = vi.hoisted(() => ({ calls: [] as string[], answer: null as null | ((name: string, args: unknown[]) => Promise<unknown> | undefined) }));
vi.mock('../db', async () => (await import('./net-spy-db')).dbStandIn(net.calls, (name, args) => net.answer?.(name, args)));
vi.mock('../node-post', () => ({
    signedGet: () => new Promise(() => {}),
    signedPost: () => new Promise(() => {}),
    anchorUrl: async () => store.map.get('beanpool_anchor_url') ?? null,
}));

// Shared with other screens, or with words that live elsewhere: drawn as stand-ins (see the note above).
vi.mock('../../components/CreditBar', () => ({ CreditBar: () => createElement('span', { 'data-later-sweep': 'CreditBar' }) }));
vi.mock('../../components/RepaymentCard', () => ({ RepaymentCard: () => createElement('span', { 'data-later-sweep': 'RepaymentCard' }) }));
vi.mock('../../components/CommonsInfoModal', () => ({ CommonsInfoModal: () => null }));
vi.mock('../../components/showcase/LocalCommunityMark', () => ({
    LocalCommunityMark: ({ label }: { label?: string }) => createElement('button', { 'data-later-sweep': 'LocalCommunityMark' }, label ?? null),
    LocalCommunitySheet: () => null,
    ExampleHeader: () => null,
}));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => createElement('span', { 'data-avatar': 'true' }) }));
vi.mock('../../components/TrustBadge', () => ({ TrustBadge: ({ level }: { level: string }) => createElement('span', { 'data-badge': level }) }));

import { BLOCKED_BEANS_NOTE, CIRCULATION_FREE_BEANS, CREDIT_SHEET_PARTS, SAMPLE_COMMUNITY, TIER_LEVELS, beansAmount, creditSheet, formatHundredths, formatNumber, monthlyCirculation, pseudoLocalise, setLanguage, wordsFor, type UiLang } from '@beanpool/core';
import { catalogsFor } from '../words-catalogs';
import { DrawnInLanguage, LanguageProvider } from '../../components/LanguageProvider';
import { LanguageRow } from '../../components/LanguagePicker';
import { PricingInfoModal } from '../../components/info-content/PricingInfoModal';
import { handOverSend } from '../send-handoff';
import { InviteInfoModal } from '../../components/info-content/InviteInfoModal';
import { KNOWN_FROZEN, frozenDebitLine } from '../credit-line-card';
import LedgerScreen from '../../app/(tabs)/ledger';

const NODE = 'https://mullum.example';
const OFFER_ID = '123e4567-e89b-12d3-a456-426614174000';
const DAY = Date.UTC(2026, 9, 3, 12);

/**
 * A Resident with 1200 Beans: spending paused below what one live offer unlocks, the known part of the line frozen. Every
 * figure is whole hundredths of a Bean, as getBalance answers them (db.ts: the node's `*_c` fields).
 */
const RESIDENT = {
    balance_c: 120000, floor_c: -20000, usableFloor_c: -15000, liveOffers: 1, activated: true, frozen: true, creditFrozen: false, knownFrozen: true, knownGrant_c: 5000,
    tier: { name: 'Resident', emoji: '🏠' }, tierCredit_c: 20000, earnedCredit_c: 15000, qualifiedValue_c: 30000, avgRating: 4.5, reviewCount: 3, commons_c: 1250,
    trustStats: { uniquePartners: 4 },
};
/** The rows getTransactions answers (amount_c: whole hundredths): holds (to, from, no title), a project, Beans from someone blocked, an offer link. */
const ROWS = [
    { id: 't1', type: 'debit', amount_c: 3000, peer: '', deal: { dealId: 'd1', postId: 'p1', status: 'pending', title: 'Fix the gate', name: 'Mia', buyer: true }, projectWallet: false, peerPubkey: 'escrow_1', memo: 'Escrow hold for offer p1', timestamp: '03/10/2026', at: DAY },
    { id: 't2', type: 'credit', amount_c: 1200, peer: '', deal: { dealId: 'd2', postId: 'p2', status: 'completed', title: 'Bike repair', name: 'Mia', buyer: false }, projectWallet: false, peerPubkey: 'escrow_2', memo: 'Escrow payout for completed post p2', timestamp: '03/10/2026', at: DAY },
    { id: 't3', type: 'debit', amount_c: 500, peer: '', deal: null, projectWallet: false, peerPubkey: 'escrow_3', memo: 'Escrow hold for offer p3', timestamp: '03/10/2026', at: DAY },
    { id: 't4', type: 'debit', amount_c: 2500, peer: 'Project Wallet', deal: null, projectWallet: true, peerPubkey: 'project_9', memo: 'Community garden', timestamp: '03/10/2026', at: DAY },
    { id: 't5', type: 'credit', amount_c: 700, peer: 'Rex', deal: null, projectWallet: false, peerPubkey: 'rex-key', memo: 'a note Ana never sees', timestamp: '03/10/2026', at: DAY },
    { id: 't6', type: 'credit', amount_c: 4000, peer: 'Mia', deal: null, projectWallet: false, peerPubkey: 'mia-key', memo: `Paid for ${OFFER_ID} thanks`, timestamp: '03/10/2026', at: DAY },
];
const MEMBERS = [{ publicKey: 'mia-key', callsign: 'Mia' }];
const PLEDGES = [{ id: 'p1', projectTitle: 'Community garden', timestamp: DAY, amount_c: 2500 }];

const ledger = vi.hoisted(() => ({ balance: null as any, rows: [] as any[], escrow: 0, send: null as null | (() => Promise<unknown>) }));

/** What members and the node wrote, and keys: shown as written. */
const OTHERS = [
    'Ana', 'Mia', 'Rex', 'Fix the gate', 'Bike repair', 'Community garden', 'Fresh eggs', 'Paid for', 'thanks', 'mia-key', 'Not allowed here',
].sort((a, b) => b.length - a.length);

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    alerts.said.length = 0;
    alerts.buttons.length = 0;
    pushes.length = 0;
    Object.assign(display, { width: 320, height: 569, fontScale: 1.3 });
    net.calls.length = 0;
    blocked.keys = ['rex-key'];
    ledger.balance = RESIDENT;
    ledger.rows = ROWS;
    ledger.escrow = 1500;
    ledger.send = null;
    store.map.clear();
    store.map.set('beanpool_anchor_url', NODE);
    rememberProfile('local', { beans: true, showcase: false });
    net.answer = (name, args) => {
        if (name === 'getBalance') return Promise.resolve(ledger.balance);
        // The node answered: db.ts getTransactions hands the rows it sent to onNodeRows (a read of the member's own rows).
        if (name === 'getTransactions') { (args[1] as { onNodeRows?: (rows: unknown[]) => void } | undefined)?.onNodeRows?.(ledger.rows); return Promise.resolve(ledger.rows); }
        if (name === 'getMemberProfile') return Promise.resolve({ avatar_url: null });
        if (name === 'getAllCommunityMembers') return Promise.resolve(MEMBERS);
        if (name === 'getEscrowTotal') return Promise.resolve(ledger.escrow);
        if (name === 'getPledgeHistory') return Promise.resolve(PLEDGES);
        if (name === 'sendTransfer') return ledger.send?.() ?? Promise.resolve({});
        return undefined;
    };
    globalThis.fetch = vi.fn(async () => new Response('not json', { status: 500 })) as typeof fetch;
});
afterEach(() => { vi.useRealTimers(); act(() => root.unmount()); host.remove(); setLanguage('en'); });

/** The phone's copy of the node's profile, heard just now, so the screen knows its mode without asking. */
function rememberProfile(profile: 'global' | 'local', features: Record<string, boolean>) {
    store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile, features, checkedAt: new Date().toISOString() } }));
}

const realSetTimeout = setTimeout;
const settle = async (n = 8) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => realSetTimeout(r, 0)); }); };
async function renderIn(lang: UiLang, screen: ReactElement = createElement(LedgerScreen)) {
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: lang }, screen) as any); });
    await settle();
}
const click = async (el: Element | null | undefined, what: string) => {
    expect(el, what).toBeTruthy();
    await act(async () => { (el as HTMLElement).click(); });
    await settle(4);
};
const type = async (el: Element | null | undefined, text: string) => {
    expect(el).toBeTruthy();
    const input = el as HTMLInputElement;
    await act(async () => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        set.call(input, text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle(2);
};
const xx = (english: string) => pseudoLocalise(english);
/** A catalog sentence in the pseudo-locale with its `{holes}` filled. */
const xxf = (english: string, holes: Record<string, string>) => Object.entries(holes).reduce((s, [k, v]) => s.replace(`{${k}}`, v), xx(english));
/** The Ledger opens on the Wallet; the level is on its second tab. */
const openLevels = (word = xx('Levels')) => click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent === word), 'Levels');
/** The button whose words include `english` in the pseudo-locale. */
const row = (english: string) => Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes(xx(english))) ?? null;
const byLabel = (label: string) => host.querySelector(`[aria-label="${label.replace(/"/g, '\\"')}"]`);
const byTestId = (id: string) => host.querySelector(`[data-testid="${id}"]`);
const byPlaceholder = (english: string) => host.querySelector(`[placeholder="${xx(english).replace(/"/g, '\\"')}"]`);
const text = () => host.textContent ?? '';
const styleOf = (el: Element | null | undefined) => JSON.parse(el?.getAttribute('data-style') || '{}');
/** The span whose own words are exactly `shown`. */
const spanSaying = (shown: string) => Array.from(host.querySelectorAll('span')).find((s) => s.textContent === shown) ?? null;

/** Text with letters outside a pseudo-locale bracket, once what others wrote is taken out. */
function outsideBrackets(value: string | null | undefined, others: readonly string[] = OTHERS): boolean {
    if (!value) return false;
    let rest = value;
    for (let was = ''; was !== rest;) { was = rest; rest = rest.replace(/\[[^[\]]*\]/g, ''); }
    for (const o of others) rest = rest.split(o).join('');
    return /\p{L}/u.test(rest);
}
/** A text node's whole sentence: its outermost span (a sentence's bold runs are spans inside it). */
function sentenceOf(n: Node): string {
    let el = n.parentElement;
    while (el?.parentElement?.tagName === 'SPAN') el = el.parentElement;
    return el?.textContent ?? n.nodeValue ?? '';
}
/** Every drawn text, label, placeholder and alert that bypassed t(). */
function bypassing(others: readonly string[] = OTHERS): string[] {
    const out = new Set<string>();
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const whole = sentenceOf(n);
        if (outsideBrackets(whole, others)) out.add(`text: ${JSON.stringify(whole)}`);
    }
    for (const [attr, kind] of [['aria-label', 'label'], ['placeholder', 'placeholder']] as const) {
        for (const e of Array.from(host.querySelectorAll(`[${attr}]`))) {
            const v = e.getAttribute(attr);
            if (outsideBrackets(v, others)) out.add(`${kind}: ${JSON.stringify(v)}`);
        }
    }
    for (const said of alerts.said) if (outsideBrackets(said, others)) out.add(`alert: ${JSON.stringify(said)}`);
    return [...out];
}
const bracketed = () => Array.from(host.querySelectorAll('span')).filter((s) => /^\[.*\]$/su.test(s.textContent ?? '')).length;

describe('the Ledger in the pseudo-locale: every word on it came through t() (words S3i)', () => {
    it('Levels: the level card, the four levels, the way to the next one, what builds trust points; no money, no lock', async () => {
        await renderIn('xx');
        await openLevels();
        expect(byTestId('ledger-level-name')?.textContent).toBe(xx('Resident'));
        expect(byTestId('ledger-level-line')?.textContent).toBe(xxf('Level {n} of {total}', { n: '2', total: '4' }));
        expect(byTestId('ledger-trust-points')?.textContent).toBe(xxf('{n} trust points', { n: '200' }));
        expect(byTestId('ledger-trust-to-go')?.textContent).toBe(xxf('{n} more to {emoji} {level}', { n: '400', emoji: '🏛️', level: xx('Steward') }));
        for (const english of ['Your trust level', 'A level is recognition, not permission. It gives no credit.', 'The four levels', 'You are here',
            'Where everyone starts.', 'What builds your trust points', 'Traded in the Market', 'People you have traded with', 'Your reviews',
            'Trust points grow quickly at first, then more slowly. Gifts add none.']) {
            expect(text(), english).toContain(xx(english));
        }
        for (const name of ['Newcomer', 'Resident', 'Steward', 'Elder']) {
            expect(byTestId(`level-row-${name.toLowerCase()}`)?.textContent, name).toContain(xx(name));
        }
        expect(byTestId('ledger-to-reach')?.textContent).toContain(xxf('To reach {emoji} {level}', { emoji: '🏛️', level: xx('Steward') }));
        expect(byTestId('page-title-ledger')?.textContent ?? text()).toContain(xx('Ledger'));
        expect(byTestId('ledger-send')).toBeNull();
        expect(text()).not.toContain('🔒');
        expect(bracketed()).toBeGreaterThan(30);
        expect(bypassing(), 'Levels').toEqual([]);
        // The ⓘ goes to the guide's page about levels; the sheet it used to open is no longer the Ledger's.
        await click(byLabel(xx('How trust works')), 'How trust works');
        expect(pushes).toEqual([{ pathname: '/guide/[slug]', params: { slug: 'trust-badges' } }]);
    });

    it('the credit card: one button labelled with core\'s spoken sentence, the known part frozen; it opens the sheet, six parts, every word through t()', async () => {
        await renderIn('xx');
        expect(host.querySelector('[data-later-sweep="CreditBar"]')).not.toBeNull();
        expect(text()).toContain(xx(KNOWN_FROZEN.part));
        // Slice R1: the card's sentences (spending paused among them) are core's, drawn by CreditBar (credit-bar-bubble-dark,
        // rest-words-render); the button's label is core's spoken sentence, through the words layer.
        expect(byTestId('credit-card')!.getAttribute('aria-label')).toMatch(/^\[.*\]$/s);
        expect(bypassing(), 'the card').toEqual([]);
        // Slice R2: the sheet "Your Beans and your credit line" (core's creditSheet) replaces Credit Slider Info.
        expect(byTestId('credit-sheet')).toBeNull();
        await click(byTestId('credit-card'), 'the credit card');
        expect(byTestId('credit-sheet')).not.toBeNull();
        expect(text()).toContain(xx('Your Beans and your credit line'));
        expect(CREDIT_SHEET_PARTS.map((id) => byTestId(`credit-sheet-part-${id}`) !== null)).toEqual(CREDIT_SHEET_PARTS.map(() => true));
        expect(text()).not.toMatch(/Credit Slider|Sweet Spot|Overdraft Floor|Fee-Free/);
        expect(bypassing(), 'the sheet').toEqual([]);
        expect(byLabel(xx('Close'))).not.toBeNull();
    });

    it('the credit sheet in English: the same six parts as core\'s, every row\'s words and figures core\'s own for the member', async () => {
        await renderIn('en');
        await click(byTestId('credit-card'), 'the credit card');
        const b = ledger.balance;
        const sheet = creditSheet(b, { qualifiedValue: b.qualifiedValue_c, avgRating: b.avgRating, reviewCount: b.reviewCount });
        expect(byTestId('credit-sheet')!.textContent).toContain('Your Beans and your credit line');
        for (const part of sheet.parts) {
            const el = byTestId(`credit-sheet-part-${part.id}`)!;
            expect(el, part.id).not.toBeNull();
            expect(el.textContent, part.id).toContain(part.title);
            for (const r of part.rows) {
                expect(el.textContent, `${part.id}: ${r.text}`).toContain(r.text);
                if (r.line) expect(el.textContent, `${part.id}: ${r.line}`).toContain(r.line);
            }
        }
        expect(Array.from(host.querySelectorAll('[data-testid^="credit-sheet-part-"]')).map((e) => e.getAttribute('data-testid')))
            .toEqual(CREDIT_SHEET_PARTS.map((id) => `credit-sheet-part-${id}`));
        // Its ✕ closes it.
        await click(byLabel('Close'), 'Close');
        expect(byTestId('credit-sheet')).toBeNull();
    });

    it('the Wallet: the balance and its metrics, Community Circulation, pledges, every kind of row, Export when it fails', async () => {
        await renderIn('xx');
        await click(byTestId('ledger-wallet-tab'), 'Wallet');
        expect(text()).toContain(xx('YOUR BALANCE'));
        expect(text()).toContain(xx('Held in trust'));
        expect(text()).toContain(xx('The Commons'));
        expect(byTestId('ledger-metric-credit-line')?.textContent).toBe(formatHundredths(20000, 'xx'));
        expect(byTestId('ledger-credit-size')?.textContent).toBe(xxf('about {n} hours of help', { n: '5' }));
        // 1,200 Beans: the month's charge is core's own figure, and over 1,000 the plain sentence about it.
        expect(byTestId('ledger-circulation-fee')?.textContent).toBe(xxf('{n} Beans a month, to the Commons', { n: formatHundredths(monthlyCirculation(120000), 'xx') }));
        expect(text()).toContain(xxf('You hold more than {n} Beans. The monthly fee takes a bigger share here. Beans are for using.', { n: formatHundredths(100000, 'xx') }));
        expect(text()).toContain(xx('{n} Beans').replace('{n}', '−25'));
        expect(text()).toContain(xx('Held in trust: {title} (for {name})').replace('{title}', 'Fix the gate').replace('{name}', 'Mia'));
        expect(text()).toContain(xx('{name} paid you: {title}').replace('{title}', 'Bike repair').replace('{name}', 'Mia'));
        expect(text()).toContain(xx('Market deal'));
        expect(text()).not.toMatch(/Escrow/);
        expect(text()).toContain(xx('Project Wallet'));
        expect(text()).toContain(xx(BLOCKED_BEANS_NOTE));
        expect(text()).not.toContain('a note Ana never sees');
        expect(text()).toContain(xx('View Offer'));
        expect(text()).toContain('[3 Öçţ 2026~~~~]');
        expect(bypassing(), 'the Wallet').toEqual([]);
        await click(byLabel(xx('Export CSV')), 'Export CSV');
        expect(alerts.said).toContain(xx('Export Failed'));
        expect(alerts.said).toContain(xx('Export failed'));
        expect(bypassing(), 'Export failed').toEqual([]);
    });

    it('Send Beans: the form, the member picker, each refusal and the sent line', async () => {
        await renderIn('xx');
        await click(byTestId('ledger-wallet-tab'), 'Wallet');
        await click(byLabel(xx('Send Beans')), 'Send Beans');
        expect(byLabel(xx('Cancel'))).not.toBeNull();
        await click(row('Select recipient...'), 'Select recipient');
        await type(byPlaceholder('Search members...'), 'zz');
        expect(text()).toContain(xx('No members found'));
        expect(bypassing(), 'no one found').toEqual([]);
        await type(byPlaceholder('Search members...'), '');
        await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').startsWith('Mia')), 'Mia');
        await type(byPlaceholder('Amount'), '5000');
        expect(text()).toContain(xxf('{name} gets:', { name: 'Mia' }));
        // The button says what it will send.
        expect(byTestId('send-confirm')?.textContent).toBe(xxf('Send {n} Beans', { n: formatHundredths(500000, 'xx') }));
        await click(byTestId('send-confirm'), 'Send');
        // The balance as every figure is written (core formatHundredths): no decimals when whole ("1200.00" before).
        expect(text()).toContain(xx('You can only send Beans you hold — your balance is {balance}.').replace('{balance}', xx('{n} Beans').replace('{n}', '1200')));
        await type(byPlaceholder('Amount'), 'abc');
        expect(byTestId('send-confirm')?.textContent).toBe(xx('Send Beans'));
        await click(byTestId('send-confirm'), 'Send');
        expect(text()).toContain(xx('Enter a valid amount'));
        await type(byPlaceholder('Amount'), '1.234');
        await click(byTestId('send-confirm'), 'Send');
        expect(text()).toContain(xx('The amount is a number of Beans above 0, to the cent.'));
        expect(bypassing(), 'refused').toEqual([]);
        await type(byPlaceholder('Amount'), '5');
        await click(byTestId('send-confirm'), 'Send');
        // The amount is its own plural sentence, so 1 Bean reads "1 Bean" (core beansAmount, walk of 27 Dec).
        expect(text()).toContain(xx('✓ Sent {amount} to {name}').replace('{amount}', xx('{n} Beans').replace('{n}', '5')).replace('{name}', 'Mia'));
        expect(bypassing(), 'sent').toEqual([]);
    });

    it('the balance\'s ⓘ and the Monthly fee box each open the one credit sheet, its two fees in it; no sheet of their own', async () => {
        await renderIn('xx');
        for (const [door, what] of [[byTestId('bean-sheet-open'), 'About your balance'], [row('Monthly fee'), 'Monthly fee']] as const) {
            await click(door, what);
            expect(byTestId('credit-sheet'), what).not.toBeNull();
            expect(CREDIT_SHEET_PARTS.map((id) => byTestId(`credit-sheet-part-${id}`) !== null), what).toEqual(CREDIT_SHEET_PARTS.map(() => true));
            expect(host.querySelectorAll('[data-modal]'), what).toHaveLength(1);
            expect(text(), what).not.toMatch(/Available Balance|System Circulation|Debt Recovery/);
            expect(bypassing(), what).toEqual([]);
            expect(pushes, what).toEqual([]);
            await click(byLabel(xx('Close')), 'Close');
            expect(byTestId('credit-sheet'), what).toBeNull();
        }
    });

    it('a community that can\'t be reached and no line on this phone: each opens its guide page, never a sheet that claims a line', async () => {
        // getBalance's answer from a phone that has a balance but never got the node's figures for the line (db.ts `lineKnown`).
        ledger.balance = { ...RESIDENT, floor_c: 0, usableFloor_c: 0, lineKnown: false };
        await renderIn('xx');
        await click(byTestId('bean-sheet-open'), 'About your balance');
        await click(row('Monthly fee'), 'Monthly fee');
        expect(byTestId('credit-sheet')).toBeNull();
        expect(pushes).toEqual([
            { pathname: '/guide/[slug]', params: { slug: 'credit-line' } },
            { pathname: '/guide/[slug]', params: { slug: 'circulation-fee' } },
        ]);
    });

    // Review of #3540: under the frozen card the sheet said "You have no credit line yet", or that a side opens with the first trade.
    it.each([
        ['the known floor frozen, and no other credit', { activated: false, knownFrozen: true, creditFrozen: false }],
        ['the whole line frozen', { activated: true, knownFrozen: false, creditFrozen: true }],
    ])('a line the admins froze (%s): each opens its guide page, never a sheet that says something else', async (_what, state) => {
        ledger.balance = { ...RESIDENT, frozen: false, ...state };
        await renderIn('xx');
        expect(byTestId('ledger-known-frozen')).not.toBeNull();
        await click(byTestId('bean-sheet-open'), 'About your balance');
        await click(row('Monthly fee'), 'Monthly fee');
        expect(byTestId('credit-sheet')).toBeNull();
        expect(pushes).toEqual([
            { pathname: '/guide/[slug]', params: { slug: 'credit-line' } },
            { pathname: '/guide/[slug]', params: { slug: 'circulation-fee' } },
        ]);
    });

    it('a balance read that fails with nothing on this phone: the ⓘ opens the credit line\'s guide page', async () => {
        net.answer = (name) => (name === 'getBalance' ? Promise.reject(new Error('Network request failed')) : undefined);
        await renderIn('xx');
        await click(byTestId('bean-sheet-open'), 'About your balance');
        expect(byTestId('credit-sheet')).toBeNull();
        expect(pushes).toEqual([{ pathname: '/guide/[slug]', params: { slug: 'credit-line' } }]);
    });

    it('a member with no credit line and no trade yet: the starter card, a quiet Send with its reason, the same words when another page asks, no rows yet', async () => {
        ledger.balance = { ...RESIDENT, balance_c: 0, floor_c: 0, usableFloor_c: 0, liveOffers: 0, activated: false, frozen: false, knownFrozen: false, tier: { name: 'Newcomer', emoji: '🌱' }, tierCredit_c: 0, earnedCredit_c: 0, qualifiedValue_c: 0, reviewCount: 0, avgRating: 0, commons_c: 0, trustStats: { uniquePartners: 0 } };
        ledger.rows = [];
        ledger.escrow = 0;
        // Learn's "Thank Mia" asks for Send: the one way left to the question a locked Send answers with.
        handOverSend({ to: 'mia-key', note: '' });
        await renderIn('xx');
        // Slice R1: a newcomer sees the credit card too (its left half striped, "no credit yet": CreditBar's own tests).
        expect(byTestId('credit-card')).not.toBeNull();
        expect(byTestId('ledger-send-why')?.textContent).toBe(xx('You can send Beans after your first trade in the Market.'));
        expect(alerts.said).toEqual([xx('Send Beans'), xx('You can send Beans after your first trade in the Market.'), xx('OK')]);
        expect(byTestId('send-confirm')).toBeNull();
        expect(text()).toContain(xx('No transactions yet.'));
        expect(bypassing(), 'Wallet').toEqual([]);
        await openLevels();
        expect(text()).toContain(xx('No reviews yet'));
        expect(bypassing(), 'Levels').toEqual([]);
    });

    it('a line the admins froze, in debit; a send that needs Beans held; the highest level', async () => {
        ledger.balance = { ...RESIDENT, balance_c: -4000, creditFrozen: true, frozen: false, knownFrozen: false, tier: { name: 'Elder', emoji: '⛰️' }, tierCredit_c: 150000, earnedCredit_c: 90000 };
        handOverSend({ to: 'mia-key', note: '' });
        await renderIn('xx');
        expect(text()).toContain(xx(KNOWN_FROZEN.title));
        expect(text()).toContain(xx(KNOWN_FROZEN.body));
        expect(text()).toContain(xx('You are {n} Beans in debit. Selling or receiving Beans brings you back up, and once you are above zero you can spend what you hold.').replace('{n}', '40'));
        expect(byTestId('ledger-send-why')?.textContent).toBe(xx('You can only send Beans you hold. You hold none right now.'));
        expect(alerts.said).toEqual([xx('Send Beans'), xx('You can only send Beans you hold. You hold none right now.'), xx('OK')]);
        expect(bypassing(), 'Wallet').toEqual([]);
        await openLevels();
        expect(byTestId('ledger-level-name')?.textContent).toBe(xx('Elder'));
        expect(byTestId('ledger-trust-to-go')?.textContent).toBe(xx('This is the highest level.'));
        expect(byTestId('ledger-to-reach')).toBeNull();
        expect(bypassing(), 'Levels').toEqual([]);
    });

    it('a confirmed member (floor -1,000, 0 Trust Points): sees no level promising a floor, and their own line once', async () => {
        ledger.balance = {
            balance_c: 0, floor_c: -100000, usableFloor_c: -100000, liveOffers: 0, activated: true, frozen: false, creditFrozen: false, knownFrozen: false, knownGrant_c: 100000,
            tier: { name: 'Newcomer', emoji: '🌱' }, tierCredit_c: 0, earnedCredit_c: 0, qualifiedValue_c: 0, avgRating: 0, reviewCount: 0, commons_c: 0,
            trustStats: { uniquePartners: 0 },
        };
        await renderIn('en');
        // Their own line, once, from their real floor (-1000), as a figure that is never below zero, grouped in English.
        expect(host.querySelectorAll('[data-testid="ledger-metric-credit-line"]')).toHaveLength(1);
        expect(byTestId('ledger-metric-credit-line')?.textContent).toBe('1,000');
        for (const gone of ['Your current floor', 'Floor starts at', 'Floor from this tier', 'opens your credit line']) expect(text(), gone).not.toContain(gone);

        await openLevels('Levels');
        expect(byTestId('ledger-level-name')?.textContent).toBe('Newcomer');
        expect(byTestId('ledger-trust-points')?.textContent).toBe('0 trust points');
        expect(byTestId('ledger-trust-to-go')?.textContent).toBe('200 more to 🏠 Resident');
        // Where each level starts, in trust points (grouped in English), and never a floor or a figure of credit beside it.
        for (const starts of ['From 200 trust points.', 'From 600.', 'From 1,400.']) expect(text(), starts).toContain(starts);
        expect(text()).not.toMatch(/credit line|Floor starts at|Floor from this tier/i);
        expect(text()).not.toMatch(/[-−]\d/);
    });

    it('a phone that has lost its community: Send asks to connect first', async () => {
        await renderIn('xx');
        store.map.delete('beanpool_anchor_url');
        await click(row('Send Beans'), 'Send Beans');
        expect(alerts.said).toEqual([xx('Not Connected'), xx('Connect to a community first.'), xx('Cancel'), xx('Connect')]);
        expect(bypassing()).toEqual([]);
    });

    it('in preview: the marker\'s labels, and Example Valley\'s rows say who and when in the member\'s language', async () => {
        rememberProfile('global', { beans: false, escrow: false, enterprises: false, decisions: false, invites: false, showcase: true });
        // Example Valley's own words (core's SAMPLE_COMMUNITY) are the showcase's sweep.
        const sample = [SAMPLE_COMMUNITY.member, SAMPLE_COMMUNITY.name, ...SAMPLE_COMMUNITY.transactions.map((r) => r.what)].sort((a, b) => b.length - a.length);
        await renderIn('xx');
        expect(row('Send Beans')?.getAttribute('data-later-sweep')).toBe('LocalCommunityMark');
        expect(bypassing([...sample, ...OTHERS])).toEqual([]);
        await click(byTestId('ledger-wallet-tab'), 'Wallet');
        expect(text()).toContain(xx('yesterday'));
        expect(text()).toContain(xx('a neighbour'));
        expect(row('Export CSV')?.getAttribute('data-later-sweep')).toBe('LocalCommunityMark');
        expect(bypassing([...sample, ...OTHERS])).toEqual([]);
    });

    it('the sheets nothing on the Ledger opens: Pricing & Fees, Invites & Vouching', async () => {
        const sheets: Array<[ReactElement, string[]]> = [
            [createElement(PricingInfoModal, { isOpen: true, onClose() {} }), ['🔒 Transaction Fee']],
            [createElement(InviteInfoModal, { isOpen: true, onClose() {} }), ['🤝 Vouching']],
        ];
        for (const [sheet, tabs] of sheets) {
            await renderIn('xx', sheet);
            expect(bypassing(['auth_signer']), 'first tab').toEqual([]);
            for (const tab of tabs) {
                await click(row(tab), tab);
                expect(bypassing(['auth_signer']), tab).toEqual([]);
            }
        }
        expect(text()).toContain(xx('They create an account and join as a **{tier}**').replace('{tier}', xx('Newcomer')).replace(/\*\*/g, ''));
    });

    it('in English nothing is bracketed, and the words are as they were', async () => {
        await renderIn('en');
        expect(bracketed()).toBe(0);
        // The floor and the balance as every figure is written (core formatHundredths): grouped in English.
        for (const english of ['YOUR BALANCE', 'about 5 hours of help', 'The Commons', 'Credit line', 'Held in trust', 'Monthly fee', 'Beans a month, to the Commons',
            'You hold more than 1,000 Beans.', 'PROJECT PLEDGES', '−25 Beans', '3 Oct 2026', 'RECENT TRANSACTIONS', 'Export CSV', 'Held in trust: Fix the gate (for Mia)',
            'Mia paid you: Bike repair', 'Market deal', 'Project Wallet', BLOCKED_BEANS_NOTE, 'View Offer', '+1,200', 'BEANS', 'Levels', 'Wallet', KNOWN_FROZEN.part]) {
            expect(text(), english).toContain(english);
        }
        expect(text()).toMatch(/\d{1,2} [A-Z][a-z]{2} · \d+d/);
        expect(byLabel('About your balance')).not.toBeNull();
        expect(byLabel('Send Beans')).not.toBeNull();
        await openLevels('Levels');
        for (const english of ['Your trust level', 'Resident', 'Level 2 of 4', '200 trust points', '400 more to 🏛️ Steward',
            'A level is recognition, not permission. It gives no credit.', 'The four levels', 'You are here', 'From 200 trust points. You have traded with your neighbours.',
            "From 1,400. Your community's highest recognition.", 'To reach 🏛️ Steward', 'What builds your trust points', 'Traded in the Market',
            'People you have traded with', 'Your reviews', '4.5 ★ · 3 reviews']) {
            expect(text(), english).toContain(english);
        }
        expect(bracketed()).toBe(0);
    });
});

describe('the lines the Ledger takes from utils/credit-line-card.ts, in English exactly as before', () => {
    it('the frozen card and the debit line', () => {
        expect(KNOWN_FROZEN.title).toBe('Your credit line is frozen');
        // The balance in whole hundredths (getBalance's balance_c): the figure is exact now, never rounded up to the tenth.
        expect(frozenDebitLine(-40000)).toBe('You are 400 Beans in debit. Selling or receiving Beans brings you back up, and once you are above zero you can spend what you hold.');
        expect(frozenDebitLine(-1234)).toMatch(/^You are 12\.34 Beans in debit\./);
        setLanguage('xx');
        expect(frozenDebitLine(-1234)).toBe(xx('You are {n} Beans in debit. Selling or receiving Beans brings you back up, and once you are above zero you can spend what you hold.').replace('{n}', '12.34'));
        setLanguage('en');
    });
});

// ── 320 dp with text at 1.3×: longer languages never push words past an edge (checked with the pseudo-locale) ─────────
describe('the Ledger at 320 dp with 1.3× text, in the pseudo-locale', () => {
    it('on Levels only the level\'s name is held to a line, and it shrinks; a builder\'s figure wraps under its name', async () => {
        await renderIn('xx');
        await openLevels();
        // The tab's own four blocks (the page's title and the header above them are not the tab's).
        const held = ['ledger-trust-card', 'levels-list', 'ledger-to-reach', 'ledger-trust-builders']
            .flatMap((id) => Array.from(byTestId(id)!.querySelectorAll('[data-lines]')));
        expect(held.map((e) => e.getAttribute('data-testid'))).toEqual(['ledger-level-name']);
        expect(held[0]!.getAttribute('data-shrinks')).toBe('true');
        expect(Number(held[0]!.getAttribute('data-min-scale'))).toBeLessThanOrEqual(0.7);
        for (const name of ['Traded in the Market', 'People you have traded with', 'Your reviews']) {
            expect(styleOf(spanSaying(xx(name))!.parentElement).flexWrap, name).toBe('wrap');
        }
    });

    it('the Wallet\'s tiles go one under another, and sit side by side on a wide screen', async () => {
        const tiles = () => Array.from(byTestId('ledger-metrics')!.querySelectorAll(':scope > button, :scope > div'))
            .filter((e) => e.textContent).map((e) => styleOf(e).flex);
        await renderIn('xx');
        expect(styleOf(byTestId('ledger-metrics')).flexDirection).toBe('column');
        expect(tiles()).toEqual([undefined, undefined, undefined]);
        Object.assign(display, { width: 412, fontScale: 1 });
        await renderIn('xx');
        expect(styleOf(byTestId('ledger-metrics')).flexDirection).toBe('row');
        expect(tiles()).toEqual([1, 1, 1]);
    });

    it('the rows that hold words side by side let them wrap rather than run past the edge', async () => {
        await renderIn('xx');
        // The monthly fee's name and figure, the transactions heading beside Export, Send, and what the recipient gets.
        expect(styleOf(spanSaying(xx('Monthly fee'))).flexShrink).toBe(1);
        expect(styleOf(spanSaying(xx('Monthly fee'))!.parentElement).flexShrink).toBe(1);
        expect(styleOf(byTestId('ledger-circulation-fee')).flexShrink).toBe(1);
        expect(styleOf(spanSaying(xx('RECENT TRANSACTIONS'))).flexShrink).toBe(1);
        expect(styleOf(spanSaying(xx('Send Beans'))).flexShrink).toBe(1);
        await click(byLabel(xx('Send Beans')), 'Send Beans');
        expect(styleOf(spanSaying(xx('Cancel'))).flexShrink).toBe(1);
        await click(row('Select recipient...'), 'Select recipient');
        await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').startsWith('Mia')), 'Mia');
        await type(byPlaceholder('Amount'), '5');
        expect(styleOf(spanSaying(xxf('{name} gets:', { name: 'Mia' }))).flexShrink).toBe(1);
        // A sheet's title wraps beside its close button: the credit sheet the ⓘ opens, and the other sheets' frame (InfoModal).
        await click(byTestId('bean-sheet-open'), 'About your balance');
        expect(styleOf(spanSaying(xx('Your Beans and your credit line')))).toMatchObject({ flex: 1 });
        await renderIn('xx', createElement(PricingInfoModal, { isOpen: true, onClose() {} }));
        const title = spanSaying(xx('Pricing & Fees'))!;
        expect(styleOf(title).flexShrink).toBe(1);
        expect(styleOf(title.parentElement).flexShrink).toBe(1);
    });

    it('the credit sheet\'s rows wrap beside their marks, and its links\' words shrink before the ›', async () => {
        await renderIn('xx');
        await click(byTestId('credit-card'), 'the credit card');
        const words = spanSaying(xx('Where your balance is now.'))!;
        expect(styleOf(words.parentElement)).toMatchObject({ flex: 1 });
        expect(styleOf(spanSaying(xx('More in the guide')))).toMatchObject({ flexShrink: 1 });
    });

    it('labels in capitals carry their own capitals: none is upper-cased by the phone', async () => {
        await renderIn('xx');
        const capitalised = () => Array.from(host.querySelectorAll('span')).filter((s) => styleOf(s).textTransform).map((s) => s.textContent);
        expect(capitalised(), 'Wallet').toEqual([]);
        for (const label of ['YOUR BALANCE', 'RECENT TRANSACTIONS', 'PROJECT PLEDGES']) expect(text(), label).toContain(xx(label));
        await openLevels();
        expect(capitalised(), 'Levels').toEqual([]);
    });

    it('a confirmed member\'s Wallet and Levels at 320 dp with 1.3× text in the pseudo-locale', async () => {
        ledger.balance = {
            balance_c: 0, floor_c: -100000, usableFloor_c: -100000, liveOffers: 0, activated: true, frozen: false, creditFrozen: false, knownFrozen: false, knownGrant_c: 100000,
            tier: { name: 'Newcomer', emoji: '🌱' }, tierCredit_c: 0, earnedCredit_c: 0, qualifiedValue_c: 0, avgRating: 0, reviewCount: 0, commons_c: 0,
            trustStats: { uniquePartners: 0 },
        };
        await renderIn('xx');
        expect(bypassing(), 'Wallet').toEqual([]);
        expect(byTestId('ledger-metric-credit-line')?.textContent).toBe(formatHundredths(100000, 'xx'));
        await openLevels();
        expect(bypassing(), 'Levels').toEqual([]);
        expect(byTestId('level-row-resident')?.textContent).toContain(xxf('From {n} trust points. You have traded with your neighbours.', { n: formatNumber(200, undefined, 'xx') }));
        expect(byTestId('level-row-elder')?.textContent).toContain(xxf("From {n}. Your community's highest recognition.", { n: formatNumber(1400, undefined, 'xx') }));
        expect(text()).not.toContain(xx('Floor starts at'));
        expect(text()).not.toContain(xx('Credit line'));
    });
});

/**
 * A sentence (its catalog key; a context after \u0004) as the phone shows it in French: the catalogs the phone loads, in
 * its order (utils/words-catalogs.ts: its own, then core's, core winning), read by core's own wordsFor. The English
 * while neither has it. Never the phone's catalog alone: a sentence core owns shows core's French (#3469).
 */
const frShown = (key: string): string => {
    const [source, context] = key.split('\u0004');
    return wordsFor('fr', catalogsFor('fr')).t(source as never, undefined, context); // any key: t() takes only literals in app code
};

describe('the Ledger follows a language picked in Settings', () => {
    const fr = { 'Send Beans': frShown('Send Beans'), 'Resident\u0004trust tier': frShown('Resident\u0004trust tier'), 'None. You hold {free} Beans or less.': wordsFor('fr', catalogsFor('fr')).tn(CIRCULATION_FREE_BEANS / 100, 'None. You hold {free} Bean or less.', 'None. You hold {free} Beans or less.', { free: formatHundredths(CIRCULATION_FREE_BEANS, 'fr') }) };
    const MENU = { menuBtn: {}, menuIconWrap: {}, menuIcon: {}, menuText: {}, menuSub: {}, menuChevron: {} };

    it('a pick redraws it in the new language: the tier, Send Beans, the Commons line, with nothing by hand', async () => {
        ledger.balance = { ...RESIDENT, balance_c: 15000, frozen: false };
        await act(async () => {
            root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'] },
                createElement(DrawnInLanguage, null, createElement(LanguageRow as any, { styles: MENU }), createElement(LedgerScreen))) as any);
        });
        await settle();
        expect(text()).toContain('Resident');
        expect(text()).toContain('Send Beans');
        await click(byTestId('settings-language'), 'Settings → Language');
        await click(byTestId('language-fr'), 'Français');
        await settle();
        // Both are translated (a French that fell back to the English would prove nothing here).
        expect(fr['Send Beans']).not.toBe('Send Beans');
        expect(fr['Resident\u0004trust tier']).not.toBe('Resident');
        expect(fr['None. You hold {free} Beans or less.']).not.toContain('None.');
        expect(text()).toContain(fr['Send Beans']);
        expect(text()).toContain(fr['Resident\u0004trust tier']);
        expect(text()).not.toContain('Send Beans');
        await click(byTestId('ledger-wallet-tab'), 'Wallet');
        expect(text()).toContain(fr['None. You hold {free} Beans or less.']);
        expect(text()).toContain('Ana');
    });
});

describe('Send Beans reads the amount in the member\'s language (#2202)', () => {
    /** A sentence as the screen draws it in `lang`: as the phone shows it (frShown), or the English. */
    const said = (lang: 'en' | 'fr', english: string) => (lang === 'fr' ? frShown(english) : english);

    /** The form's own button (its words are the amount: "Send 5 Beans"). */
    const pressSend = () => click(byTestId('send-confirm'), 'Send');

    /** Opens Send Beans in `lang`, picks Mia, types `amount`; returns what sendTransfer was handed. */
    async function sendIn(lang: 'en' | 'fr', amount: string, confirm = true) {
        const sent: unknown[][] = [];
        const answer = net.answer!;
        net.answer = (name, args) => { if (name === 'sendTransfer') sent.push(args); return answer(name, args); };
        await renderIn(lang);
        await click(byTestId('ledger-wallet-tab'), 'Wallet');
        await click(byLabel(said(lang, 'Send Beans')), 'Send Beans');
        await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes(said(lang, 'Select recipient...'))), 'Select recipient');
        await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').startsWith('Mia')), 'Mia');
        await type(byLabel(said(lang, 'Amount to send')), amount);
        const gets = said(lang, '{name} gets:').replace('{name}', 'Mia');
        const receives = Array.from(host.querySelectorAll('span')).find((el) => el.textContent === gets)?.parentElement?.textContent ?? null;
        if (confirm) await pressSend();
        return { sent, receives };
    }

    it('fr "12,5": the confirmation reads 12,50 and 12.5 Beans are sent, never the 12 parseFloat read', async () => {
        const { sent, receives } = await sendIn('fr', '12,5');
        expect(receives).toContain('12,50');
        // Whole hundredths: 12.5 Beans is 1250, never a float.
        expect(sent).toEqual([[me.identity.publicKey, 'mia-key', 1250, '']]);
        expect(text()).toContain(said('fr', '✓ Sent {amount} to {name}').replace('{amount}', beansAmount(1250)).replace('{name}', 'Mia'));
    });

    it('fr "12.5" is 12.5 too, shown the French way', async () => {
        const { sent, receives } = await sendIn('fr', '12.5');
        expect(receives).toContain('12,50');
        expect(sent).toEqual([[me.identity.publicKey, 'mia-key', 1250, '']]);
    });

    it('en "12.5" exactly as before: 12.50 shown, 12.5 sent', async () => {
        const { sent, receives } = await sendIn('en', '12.5');
        expect(receives).toContain('12.50');
        expect(sent).toEqual([[me.identity.publicKey, 'mia-key', 1250, '']]);
        expect(text()).toContain('✓ Sent 12.50 Beans to Mia');
    });

    it('fr "1.000" could be a thousand or one: no confirmation line, nothing sent, and words that say why', async () => {
        const { sent, receives } = await sendIn('fr', '1.000');
        expect(receives).toBeNull();
        expect(sent).toEqual([]);
        expect(text()).toContain(formatNumber(1000.5, undefined, 'fr'));
        // The sentence is core's (parseAmount's refusal): its French as the phone shows it, else the English.
        const why = 'Type the amount without thousands separators, like {example}.';
        expect(text()).toContain(frShown(why).replace('{example}', formatNumber(1000.5, undefined, 'fr')));
    });

    it('en "1.234" still gets the cents guard\'s own words, and "abc" its own', async () => {
        const cents = await sendIn('en', '1.234');
        expect(cents.sent).toEqual([]);
        expect(text()).toContain('The amount is a number of Beans above 0, to the cent.');
        await type(byLabel('Amount to send'), 'abc');
        await pressSend();
        expect(text()).toContain('Enter a valid amount');
        expect(cents.sent).toEqual([]);
    });

    it('unmounting within 1.5 s of send clears the success timer and fires no state updates (#ledger-send-timer)', async () => {
        const consoleErrors: unknown[][] = [];
        const spy = vi.spyOn(console, 'error').mockImplementation((...args) => { consoleErrors.push(args); });
        try {
            await sendIn('en', '5', false);
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            await pressSend();
            expect(text()).toContain('✓ Sent 5 Beans to Mia');
            expect(vi.getTimerCount()).toBe(1);

            act(() => { root.unmount(); });
            expect(vi.getTimerCount()).toBe(0);

            await act(async () => { vi.advanceTimersByTime(2000); });
            expect(consoleErrors).toEqual([]);
        } finally {
            spy.mockRestore();
            vi.useRealTimers();
        }
    });

    it('starting a second send clears any pending timer from the earlier send (#ledger-send-timer)', async () => {
        try {
            await sendIn('en', '5', false);
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            await pressSend();
            expect(text()).toContain('✓ Sent 5 Beans to Mia');
            expect(vi.getTimerCount()).toBe(1);

            await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('Select recipient...')), 'Select recipient');
            await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').startsWith('Mia')), 'Mia');
            await type(byLabel('Amount to send'), '3');
            await pressSend();
            expect(text()).toContain('✓ Sent 3 Beans to Mia');
            expect(vi.getTimerCount()).toBe(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('starting a second send clears any pending timer while the send is in flight (#ledger-send-timer)', async () => {
        let resolveSend: (() => void) | null = null;
        try {
            await sendIn('en', '5', false);
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            await pressSend();
            expect(text()).toContain('✓ Sent 5 Beans to Mia');
            expect(vi.getTimerCount()).toBe(1);

            await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('Select recipient...')), 'Select recipient');
            await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').startsWith('Mia')), 'Mia');
            await type(byLabel('Amount to send'), '3');

            const answer = net.answer!;
            net.answer = (name, args) => {
                if (name === 'sendTransfer') {
                    return new Promise((r) => { resolveSend = () => r({}); });
                }
                return answer(name, args);
            };

            await pressSend();
            expect(vi.getTimerCount()).toBe(0);
            expect(text()).toContain('Sending...');

            await act(async () => { vi.advanceTimersByTime(2000); });
            expect(text()).toContain('Sending...');

            await act(async () => { resolveSend?.(); });
            await settle(4);
            expect(text()).toContain('✓ Sent 3 Beans to Mia');
            expect(vi.getTimerCount()).toBe(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('cancelling the form clears any pending success timer (#ledger-send-timer)', async () => {
        try {
            await sendIn('en', '5', false);
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            await pressSend();
            expect(text()).toContain('✓ Sent 5 Beans to Mia');
            expect(vi.getTimerCount()).toBe(1);

            await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Cancel'), 'Cancel');
            expect(vi.getTimerCount()).toBe(0);

            await click(byLabel('Send Beans'), 'Send Beans');
            expect(byTestId('send-confirm')).not.toBeNull();

            await act(async () => { vi.advanceTimersByTime(2000); });
            expect(byTestId('send-confirm')).not.toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("the member's balance on the Ledger is whole hundredths, written as every figure is (M2)", () => {
    /** The hero's balance as drawn: the figure beside "BEANS" in the header's balance (the bean icon's space trimmed). */
    const heroBalance = () => spanSaying('BEANS')?.parentElement?.textContent?.replace(/BEANS$/, '').trim() ?? null;

    it.each([
        [1, '+0.01'], [100, '+1'], [4925, '+49.25'], [-982, '−9.82'], [50000, '+500'], [0, '0'], [123456, '+1,234.56'],
    ])('balance_c %i reads %s', async (balance_c, shown) => {
        ledger.balance = { ...RESIDENT, balance_c, frozen: false, knownFrozen: false };
        await renderIn('en');
        expect(heroBalance()).toBe(shown);
    });
});

describe('the credit card before the member\'s own line is in (round 2 of #3134): never a credit fact from an answer that isn\'t there', () => {
    /** Words the card would say from an empty answer: the starter card's, untrue for a member with a line. */
    const EMPTY_ANSWER_WORDS = /no credit (line )?yet|nothing to spend|You are at zero|Your credit line opens with/i;
    /** Every word on the screen and in every screen-reader label. */
    const allSaid = () => [text(), ...Array.from(host.querySelectorAll('[aria-label]')).map((e) => e.getAttribute('aria-label') ?? '')].join('\n');
    /** The node client answers as the default, but for the calls given here. */
    const answering = (over: Record<string, (args: unknown[]) => Promise<unknown> | undefined>) => {
        const base = net.answer!;
        net.answer = (name, args) => (name in over ? over[name]!(args) : base(name, args));
    };
    const calls = (name: string) => net.calls.filter((c) => c === `db.${name}`).length;
    /** A fresh screen in the same host, after the one drawn. */
    const again = () => { act(() => root.unmount()); root = createRoot(host); };

    it('while the balance is being read: the card\'s shape and "Loading…", no figure, no sentence, no note', async () => {
        answering({ getBalance: () => new Promise(() => {}) });
        await renderIn('en');
        const reading = byTestId('credit-card-reading');
        expect(reading).not.toBeNull();
        expect(reading!.getAttribute('aria-label')).toBe('Loading…');
        expect(byTestId('credit-card')).toBeNull();
        expect(byTestId('credit-card-unread')).toBeNull();
        expect(allSaid()).not.toMatch(EMPTY_ANSWER_WORDS);
    });

    it('a balance that could not be read: the card says so, and Try again reads it again and draws the card', async () => {
        let first = true;
        answering({ getBalance: () => { if (first) { first = false; return Promise.reject(new Error('disk')); } return Promise.resolve(ledger.balance); } });
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
        await renderIn('en');
        quiet.mockRestore();
        const unread = byTestId('credit-card-unread');
        expect(unread).not.toBeNull();
        expect(unread!.textContent).toContain('Your credit line couldn’t be read just now.');
        expect(byTestId('credit-card')).toBeNull();
        expect(allSaid()).not.toMatch(EMPTY_ANSWER_WORDS);
        const before = calls('getBalance');
        await click(byTestId('credit-card-retry'), 'Try again');
        expect(calls('getBalance')).toBeGreaterThan(before);
        expect(byTestId('credit-card')).not.toBeNull();
        expect(byTestId('credit-card-unread')).toBeNull();
        expect(byTestId('credit-card')!.getAttribute('aria-label')).toMatch(/^You hold 1,200 Beans\./);
    });

    it('a first open, none of the node\'s figures on this phone yet: asks the node, waits, and says so if the node can\'t be read', async () => {
        // db.ts getBalance with no cached line: floor 0 and `lineKnown: false`, which is not "no credit line".
        const firstOpen = { balance_c: 0, floor_c: 0, tier: { name: 'Newcomer', emoji: '🌱' }, earnedCredit_c: 0, commons_c: 0, trustStats: null, activated: false, lineKnown: false };
        answering({ getBalance: () => Promise.resolve(firstOpen), refreshBalanceFromServer: () => new Promise(() => {}) });
        await renderIn('en');
        expect(calls('refreshBalanceFromServer')).toBeGreaterThan(0);
        expect(byTestId('credit-card-reading')).not.toBeNull();
        expect(byTestId('credit-card')).toBeNull();
        expect(allSaid()).not.toMatch(EMPTY_ANSWER_WORDS);
        again();

        answering({ refreshBalanceFromServer: () => Promise.resolve(null) });
        await renderIn('en');
        expect(byTestId('credit-card-unread')).not.toBeNull();
        expect(byTestId('credit-card')).toBeNull();
        expect(allSaid()).not.toMatch(EMPTY_ANSWER_WORDS);
    });

    it('in the pseudo-locale: the reading and the unread card through t()', async () => {
        answering({ getBalance: () => Promise.reject(new Error('disk')) });
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
        await renderIn('xx');
        quiet.mockRestore();
        expect(byTestId('credit-card-unread')!.textContent).toBe(`${xx('Your credit line couldn’t be read just now.')}${xx('Try again')}`);
        expect(bypassing(), 'the unread card').toEqual([]);
        again();

        answering({ getBalance: () => new Promise(() => {}) });
        await renderIn('xx');
        expect(byTestId('credit-card-reading')!.getAttribute('aria-label')).toBe(xx('Loading…'));
        expect(bypassing(), 'the reading card').toEqual([]);
    });
});
