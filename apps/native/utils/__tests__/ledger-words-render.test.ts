// @vitest-environment jsdom
/**
 * The Ledger tab and its info sheets in the member's language (words slice S3, sweep B8): app/(tabs)/ledger.tsx rendered
 * for real inside the real LanguageProvider, with what only the Ledger draws drawn for real too: the frozen card's and
 * the bar's lines (utils/credit-line-card.ts), the rows' holds and dates, Example Valley's rows in preview, and every
 * sheet it opens (Trust & Reputation, Your Beans and your credit line, Available Balance, System Circulation) with their frame
 * (components/InfoModal.tsx). The sheets nothing on the Ledger opens (Pricing & Fees, Your deals & Trust Hold, Invites &
 * Vouching) are rendered on their own. React Native's host components are plain tags carrying their accessibility props,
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
        Dimensions: { get: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }) },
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
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
vi.mock('expo-router', async () => {
    const { useEffect: effect } = await import('react');
    return {
        router: { push() {}, navigate() {}, replace() {}, back() {} },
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

import { BLOCKED_BEANS_NOTE, CIRCULATION_FREE_BEANS, CREDIT_SHEET_PARTS, SAMPLE_COMMUNITY, TIER_LEVELS, beansAmount, creditSheet, formatHundredths, formatNumber, pseudoLocalise, setLanguage, wordsFor, type UiLang } from '@beanpool/core';
import { catalogsFor } from '../words-catalogs';
import { DrawnInLanguage, LanguageProvider } from '../../components/LanguageProvider';
import { LanguageRow } from '../../components/LanguagePicker';
import { PricingInfoModal } from '../../components/info-content/PricingInfoModal';
import { DealsInfoModal } from '../../components/info-content/DealsInfoModal';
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
    it('Levels: the standing hero, the quick actions, every level on the shelf and its card, the way to the next level, what builds trust', async () => {
        await renderIn('xx');
        expect(text()).toContain(xx('YOUR TRUST LEVEL'));
        expect(text()).toContain(xx('Resident'));
        expect(text()).toContain(xx('Level {level} of {levels} · credit line {n} Beans').replace('{level}', '2').replace('{levels}', '4').replace('{n}', '200'));
        expect(text()).toContain(xx('Send Beans'));
        expect(text()).toContain(xx('Invite Members'));
        expect(text()).toContain(xx('Recognised by the community for the value you bring. A level is recognition only: it gives no credit.'));
        expect(text()).toContain(xx('WHAT BUILDS YOUR TRUST'));
        expect(byTestId('page-title-ledger')?.textContent ?? text()).toContain(xx('Ledger'));
        expect(bracketed()).toBeGreaterThan(30);
        expect(bypassing(), 'Resident, the own level').toEqual([]);
        for (const tier of ['Newcomer', 'Steward', 'Elder']) {
            const shelf = Array.from(host.querySelectorAll('button')).find((b) => b.getAttribute('aria-label') === null && (b.textContent ?? '').startsWith(xx(tier)));
            await click(shelf, tier);
            expect(bypassing(), tier).toEqual([]);
        }
        // Steward, the next level: how far to go, in words.
        await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').startsWith(xx('Steward'))), 'Steward');
        expect(text()).toContain(xx('Next level'));
        expect(text()).toContain(xx('Reach {min} trust ({left} to go) from the real value you trade.').replace('{min}', '600').replace('{left}', '400'));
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

    it('Trust & Reputation: the trust formula and the tiers, every number in place', async () => {
        await renderIn('xx');
        await click(byLabel(xx('How trust works')), 'How trust works');
        expect(text()).toContain(xx('Trust & Reputation'));
        expect(text()).toContain(xx('2. REPUTATION MULTIPLIER'));
        expect(text()).toContain(xx('**{n} stars** = **{share}%** of score').replace('{n}', '5.0').replace('{share}', '100').replace(/\*\*/g, ''));
        expect(text()).toContain(xx('**{n} star** = **{share}%** of score').replace('{n}', '1.0').replace('{share}', '60').replace(/\*\*/g, ''));
        expect(bypassing(), 'Trust Formula').toEqual([]);
        await click(row('Tiers & Perks'), 'Tiers & Perks');
        expect(text()).toContain(xx('OPEN TO EVERYONE — NO TIER REQUIRED'));
        // The node's own table, never a copy: where Elder and Resident start, in trust. Never the credit floor: a confirmed
        // member's floor holds the known floor too, which no tier counts (Marty, 21 Oct: "Badge counts what they did only").
        // Trust is credit in whole hundredths (core's TIER_LEVELS), written as every figure is: Elder from 1400, and Resident
        // up to one hundredth below Steward's 600 (599.99; "599" when trust was whole Beans).
        expect(text()).toContain(xx('Reached at **{trust}** trust').replace('{trust}', formatHundredths(TIER_LEVELS[3].minCredit, 'xx')).replace(/\*\*/g, ''));
        expect(text()).toContain(xx('Reached at **{trust}** trust (up to {upTo})')
            .replace('{trust}', formatHundredths(TIER_LEVELS[1].minCredit, 'xx')).replace('{upTo}', formatHundredths(TIER_LEVELS[2].minCredit - 1, 'xx')).replace(/\*\*/g, ''));
        expect(text()).toContain(xx('Reached at **{trust}** trust (up to {upTo})').replace('{trust}', '200').replace('{upTo}', '599.99').replace(/\*\*/g, ''));
        expect(bypassing(), 'Tiers & Perks').toEqual([]);
    });

    it('the Wallet: the balance and its metrics, Community Circulation, pledges, every kind of row, Export when it fails', async () => {
        await renderIn('xx');
        await click(byTestId('ledger-wallet-tab'), 'Wallet');
        expect(text()).toContain(xx('YOUR BALANCE'));
        expect(text()).toContain(xx('HELD IN TRUST'));
        expect(text()).toContain(xx('⚠️ Balance above 1000 — consider spending!'));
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
        expect(text()).toContain(xx('Recipient receives:'));
        await click(row('Confirm Transfer'), 'Confirm Transfer');
        // The balance as every figure is written (core formatHundredths): no decimals when whole ("1200.00" before).
        expect(text()).toContain(xx('You can only send Beans you hold — your balance is {balance}.').replace('{balance}', xx('{n} Beans').replace('{n}', '1200')));
        await type(byPlaceholder('Amount'), 'abc');
        await click(row('Confirm Transfer'), 'Confirm Transfer');
        expect(text()).toContain(xx('Enter a valid amount'));
        await type(byPlaceholder('Amount'), '1.234');
        await click(row('Confirm Transfer'), 'Confirm Transfer');
        expect(text()).toContain(xx('The amount is a number of Beans above 0, to the cent.'));
        expect(bypassing(), 'refused').toEqual([]);
        await type(byPlaceholder('Amount'), '5');
        await click(row('Confirm Transfer'), 'Confirm Transfer');
        // The amount is its own plural sentence, so 1 Bean reads "1 Bean" (core beansAmount, walk of 27 Dec).
        expect(text()).toContain(xx('✓ Sent {amount} to {name}').replace('{amount}', xx('{n} Beans').replace('{n}', '5')).replace('{name}', 'Mia'));
        expect(bypassing(), 'sent').toEqual([]);
    });

    it('Available Balance and System Circulation, each tab', async () => {
        await renderIn('xx');
        await click(byTestId('ledger-wallet-tab'), 'Wallet');
        await click(byTestId('bean-sheet-open'), 'About your balance');
        expect(text()).toContain(xx('Available Balance'));
        expect(bypassing(), 'Your Balance').toEqual([]);
        await click(row('Credit line'), 'Credit line');
        expect(text()).toContain(xx('WHY A CREDIT LINE?'));
        expect(bypassing(), 'Credit line').toEqual([]);
        await click(byLabel(xx('Close')), 'Close');
        await click(row('Community Circulation ⓘ'), 'Community Circulation');
        expect(text()).toContain(xx('System Circulation'));
        expect(bypassing(), 'the circulation fee').toEqual([]);
        await click(row('Debt Recovery'), 'Debt Recovery');
        expect(text()).toContain(xx('CLEARING YOUR DEBT'));
        expect(bypassing(), 'Debt Recovery').toEqual([]);
    });

    it('a member with no credit line and no trade yet: the starter card, the sends that wait for a first trade and their question, no rows yet', async () => {
        ledger.balance = { ...RESIDENT, balance_c: 0, floor_c: 0, usableFloor_c: 0, liveOffers: 0, activated: false, frozen: false, knownFrozen: false, tier: { name: 'Newcomer', emoji: '🌱' }, tierCredit_c: 0, earnedCredit_c: 0, qualifiedValue_c: 0, reviewCount: 0, avgRating: 0, commons_c: 0, trustStats: { uniquePartners: 0 } };
        ledger.rows = [];
        ledger.escrow = 0;
        await renderIn('xx');
        // Slice R1: a newcomer sees the credit card too (its left half striped, "no credit line yet": CreditBar's own tests).
        expect(byTestId('credit-card')).not.toBeNull();
        expect(text()).toContain(xx('no reviews yet'));
        await click(row('Send (needs 1st trade)'), 'Send (needs 1st trade)');
        expect(alerts.said).toEqual([xx('First trade required'), xx('Direct sends are unlocked after your first completed trade on the Marketplace, and require a positive balance.'), xx('OK')]);
        expect(bypassing(), 'Levels').toEqual([]);
        await click(byTestId('ledger-wallet-tab'), 'Wallet');
        expect(text()).toContain(xx('Send Beans (needs 1 completed trade)'));
        expect(text()).toContain(xx('No transactions yet.'));
        expect(bypassing(), 'Wallet').toEqual([]);
    });

    it('a line the admins froze, in debit; the highest level; a send that needs Beans held', async () => {
        ledger.balance = { ...RESIDENT, balance_c: -4000, creditFrozen: true, frozen: false, knownFrozen: false, tier: { name: 'Elder', emoji: '⛰️' }, tierCredit_c: 150000, earnedCredit_c: 90000 };
        await renderIn('xx');
        expect(text()).toContain(xx(KNOWN_FROZEN.title));
        expect(text()).toContain(xx(KNOWN_FROZEN.body));
        expect(text()).toContain(xx('You are {n} Beans in debit. Selling or receiving Beans brings you back up, and once you are above zero you can spend what you hold.').replace('{n}', '40'));
        expect(text()).toContain(xx('✨ Highest level reached'));
        await click(row('Send (needs +ve balance)'), 'Send (needs +ve balance)');
        expect(alerts.said[0]).toBe(xx('Positive balance required'));
        expect(bypassing()).toEqual([]);
    });

    it('a confirmed member (floor -1,000, 0 Trust Points): sees no level promising a floor, and their own line once', async () => {
        ledger.balance = {
            balance_c: 0, floor_c: -100000, usableFloor_c: -100000, liveOffers: 0, activated: true, frozen: false, creditFrozen: false, knownFrozen: false, knownGrant_c: 100000,
            tier: { name: 'Newcomer', emoji: '🌱' }, tierCredit_c: 0, earnedCredit_c: 0, qualifiedValue_c: 0, avgRating: 0, reviewCount: 0, commons_c: 0,
            trustStats: { uniquePartners: 0 },
        };
        await renderIn('en');
        // Own line shown once from their real floor (-1000), as the card names it (credit bar R4): "Your credit line" and a
        // figure, never below zero, grouped in English ("Your current floor −1,000" before, "-1000" before that)
        expect(text()).toContain('Your credit lineGrows as you trade more1,000');
        expect(text()).not.toContain('Your current floor');
        expect(text()).not.toContain('Floor starts at');
        expect(text()).not.toContain('Floor from this tier');
        // Their line is open already: no 'your first completed trade … opens your credit line' above it
        expect(text()).toContain('and your credit line is already open.');
        expect(text()).not.toContain('opens your credit line');

        // Tap Resident shelf button
        const residentBtn = Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('Resident'));
        await click(residentBtn, 'Resident');
        expect(text()).toContain('from 200 trust');
        expect(text()).not.toContain('Floor starts at');
        expect(text()).not.toContain('Floor from this tier');
        expect(text()).not.toMatch(/[-−]200\b/);

        // Tap Steward shelf button
        const stewardBtn = Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('Steward'));
        await click(stewardBtn, 'Steward');
        expect(text()).toContain('from 600 trust');
        expect(text()).not.toContain('Floor starts at');
        expect(text()).not.toContain('Floor from this tier');
        expect(text()).not.toMatch(/[-−]600\b/);

        // Tap Elder shelf button
        const elderBtn = Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('Elder'));
        await click(elderBtn, 'Elder');
        // Trust as every figure is written (core formatHundredths), grouped in English ("from 1400 trust" before).
        expect(text()).toContain('from 1,400 trust');
        expect(text()).not.toContain('Floor starts at');
        expect(text()).not.toContain('Floor from this tier');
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

    it('the sheets nothing on the Ledger opens: Pricing & Fees, Your deals & Trust Hold, Invites & Vouching', async () => {
        const sheets: Array<[ReactElement, string[]]> = [
            [createElement(PricingInfoModal, { isOpen: true, onClose() {} }), ['🔒 Transaction Fee']],
            [createElement(DealsInfoModal, { isOpen: true, onClose() {} }), ['⚖️ Disputes', '⭐ Reviews']],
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
        for (const english of ['YOUR TRUST LEVEL', 'Resident', 'Level 2 of 4 · credit line 200 Beans', '400 more trust to 🏛️ Steward', 'Send Beans', 'Invite Members', 'ALL LEVELS',
            "You're here", '600 trust', 'Your credit line', 'Recognised as a community Resident', 'Invite others to join', '🚀 Reach 🏛️ Steward', 'Trust Manual', '400 trust to go',
            'beans of value to trade', 'THE LEVER', 'new partners (roughly)', 'WHAT BUILDS YOUR TRUST', 'VALUE TRADED', '+150 trust', '3 reviews', 'diverse = faster', 'BEANS', 'Levels', 'Wallet',
            KNOWN_FROZEN.part]) {
            expect(text(), english).toContain(english);
        }
        await click(byTestId('ledger-wallet-tab'), 'Wallet');
        // The floor and the balance as every figure is written (core formatHundredths): a true minus, no decimals when whole,
        // grouped in English ("Floor -200" and "+1200.0" before).
        for (const english of ['YOUR BALANCE', '≈ 30.0 hrs of value · Credit line 200', 'COMMONS ⓘ', 'CREDIT LINE', 'HELD IN TRUST', 'Community Circulation ⓘ', 'per month → commons pool',
            'PROJECT PLEDGES', '−25 Beans', '3 Oct 2026', 'RECENT TRANSACTIONS', 'Export CSV', 'Held in trust: Fix the gate (for Mia)', 'Mia paid you: Bike repair',
            'Market deal', 'Project Wallet', BLOCKED_BEANS_NOTE, 'View Offer', '+1,200']) {
            expect(text(), english).toContain(english);
        }
        expect(text()).toMatch(/\d{1,2} [A-Z][a-z]{2} · \d+d/);
        expect(byLabel('About your balance')).not.toBeNull();
        expect(byLabel('Send Beans')).not.toBeNull();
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
const SCALE = 1.3;
const glyphEm = (c: string) => (/\p{M}/u.test(c) || /[\uFE0F\u200B\u200C\u200D]/.test(c) ? 0 : /\p{Extended_Pictographic}/u.test(c) ? 1.25 : 0.62);
const widthOf = (value: string, px: number) => Array.from(value).reduce((w, c) => w + glyphEm(c) * px, 0);
/** The longest word, without the pseudo-locale's brackets: they mark a sentence; its ~35 % pad models a longer language. */
const longestWord = (value: string) => value.split(/[\s\u200B]+/).map((w) => w.replace(/^\[+|\]+$/g, '')).reduce((a, b) => (widthOf(b, 1) > widthOf(a, 1) ? b : a), '');

describe('the Ledger at 320 dp with 1.3× text, in the pseudo-locale', () => {
    /** Words held to `lines` lines in a column `width` wide: each word fits at the smallest size, and the whole fits the lines. */
    function fitsShrinking(span: Element, width: number, lines: number) {
        const words = span.textContent ?? '';
        expect(span.getAttribute('data-lines'), words).toBe(String(lines));
        expect(span.getAttribute('data-shrinks'), words).toBe('true');
        const px = Number(span.getAttribute('data-font')) * SCALE * Number(span.getAttribute('data-min-scale'));
        expect(widthOf(longestWord(words), px), longestWord(words)).toBeLessThanOrEqual(width);
        // Plus one tilde at the smallest size: the pseudo pad rounds up to whole tildes (slice T4, 4 Nov 2026), so the 23-letter
        // "beans of value to trade" carries 10 at 40 % / 30 % where 35 % gave 9 (232.7 against 230.4 dp; a tilde is 6.7 dp).
        expect(widthOf(words, px), words).toBeLessThanOrEqual(lines * width * 0.9 + widthOf('~', px));
    }

    it('the shelf\'s four states, the three achievement labels and the two path labels take a second line and shrink, never cut short', async () => {
        await renderIn('xx');
        // 320 - 2 × 16 (the page) - 3 × 8 (the gaps), a quarter, less 2 × 2 (an item's padding).
        const quarter = (320 - 32 - 24) / 4 - 4;
        const states = [xx("You're here"), xx('Reached'), xx('{n} trust').replace('{n}', '600'), xx('{n} trust').replace('{n}', '1400')].map(spanSaying);
        for (const s of states) fitsShrinking(s!, quarter, 2);
        // 320 - 2 × 16 - 2 × 10 (the gaps), a third, less 2 × 12 (a card's padding).
        const third = (320 - 32 - 20) / 3 - 24;
        for (const label of ['VALUE TRADED', 'PARTNERS', 'RATING']) fitsShrinking(spanSaying(xx(label))!, third, 2);
        // 320 - 2 × 16 - 2 × 16 (the card's padding), a half.
        const half = (320 - 32 - 32) / 2;
        for (const label of ['beans of value to trade', 'new partners (roughly)']) fitsShrinking(spanSaying(xx(label))!, half, 2);
    });

    it('the rows that hold words side by side let them wrap rather than run past the edge', async () => {
        await renderIn('xx');
        // Levels: the quick-action pills wrap their words inside the pill; the path card's header shares its row.
        for (const words of ['Send Beans', 'Invite Members']) {
            const span = spanSaying(xx(words))!;
            expect(styleOf(span).flexShrink, words).toBe(1);
            expect(styleOf(span.parentElement).maxWidth, words).toBe('100%');
        }
        expect(styleOf(spanSaying(xx('🚀 Reach {emoji} {tier}').replace('{emoji}', '🏛️').replace('{tier}', xx('Steward')))).flexShrink).toBe(1);
        expect(styleOf(spanSaying(xx('Trust Manual'))).flexShrink).toBe(1);
        // Wallet: Community Circulation's two rows, the transactions heading beside Export, Send Beans, Recipient receives.
        await click(byTestId('ledger-wallet-tab'), 'Wallet');
        expect(styleOf(spanSaying(xx('Community Circulation ⓘ'))).flexShrink).toBe(1);
        expect(styleOf(spanSaying(xx('Community Circulation ⓘ'))!.parentElement).flexShrink).toBe(1);
        expect(styleOf(spanSaying(xx('per month → commons pool'))).flexShrink).toBe(1);
        expect(styleOf(spanSaying(xx('RECENT TRANSACTIONS'))).flexShrink).toBe(1);
        await click(byLabel(xx('Send Beans')), 'Send Beans');
        expect(styleOf(spanSaying(xx('Cancel'))).flexShrink).toBe(1);
        await click(row('Select recipient...'), 'Select recipient');
        await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').startsWith('Mia')), 'Mia');
        await type(byPlaceholder('Amount'), '5');
        expect(styleOf(spanSaying(xx('Recipient receives:'))).flexShrink).toBe(1);
        // A sheet's title wraps beside its close button; its bracket rows wrap on their own side.
        await click(byTestId('bean-sheet-open'), 'About your balance');
        const title = spanSaying(xx('Available Balance'))!;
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
        const levels = Array.from(host.querySelectorAll('span')).filter((s) => styleOf(s).textTransform);
        await click(byTestId('ledger-wallet-tab'), 'Wallet');
        const wallet = Array.from(host.querySelectorAll('span')).filter((s) => styleOf(s).textTransform);
        expect([...levels, ...wallet].map((s) => s.textContent)).toEqual([]);
        for (const label of ['YOUR BALANCE', 'COMMONS ⓘ', 'CREDIT LINE', 'HELD IN TRUST', 'RECENT TRANSACTIONS']) expect(text(), label).toContain(xx(label));
    });

    it('a confirmed member\'s levels card at 320 dp with 1.3× text in the pseudo-locale', async () => {
        ledger.balance = {
            balance_c: 0, floor_c: -100000, usableFloor_c: -100000, liveOffers: 0, activated: true, frozen: false, creditFrozen: false, knownFrozen: false, knownGrant_c: 100000,
            tier: { name: 'Newcomer', emoji: '🌱' }, tierCredit_c: 0, earnedCredit_c: 0, qualifiedValue_c: 0, avgRating: 0, reviewCount: 0, commons_c: 0,
            trustStats: { uniquePartners: 0 },
        };
        await renderIn('xx');
        expect(bypassing()).toEqual([]);
        expect(text()).toContain(xx('Your credit line'));
        expect(text()).not.toContain(xx('Floor starts at'));

        const residentBtn = Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes(xx('Resident')));
        await click(residentBtn, 'Resident');
        expect(bypassing()).toEqual([]);
        const residentTrust = spanSaying(xx('from {n} trust').replace('{n}', '200'))!;
        expect(residentTrust).not.toBeNull();
        expect(text()).not.toContain(xx('Floor starts at'));

        const elderBtn = Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes(xx('Elder')));
        await click(elderBtn, 'Elder');
        expect(bypassing()).toEqual([]);
        const elderTrust = spanSaying(xx('from {n} trust').replace('{n}', formatNumber(1400, undefined, 'xx')))!;
        expect(elderTrust).not.toBeNull();
        expect(text()).not.toContain(xx('Floor starts at'));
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
    const fr = { 'Send Beans': frShown('Send Beans'), 'Resident\u0004trust tier': frShown('Resident\u0004trust tier'), 'Nothing goes to the Commons while you hold {free} Beans or less.': frShown('Nothing goes to the Commons while you hold {free} Beans or less.') };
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
        expect(text()).toContain(fr['Send Beans']);
        expect(text()).toContain(fr['Resident\u0004trust tier']);
        expect(text()).not.toContain('Send Beans');
        await click(byTestId('ledger-wallet-tab'), 'Wallet');
        expect(text()).toContain(fr['Nothing goes to the Commons while you hold {free} Beans or less.'].replace('{free}', formatHundredths(CIRCULATION_FREE_BEANS, 'fr')));
        expect(text()).toContain('Ana');
    });
});

describe('Send Beans reads the amount in the member\'s language (#2202)', () => {
    /** A sentence as the screen draws it in `lang`: as the phone shows it (frShown), or the English. */
    const said = (lang: 'en' | 'fr', english: string) => (lang === 'fr' ? frShown(english) : english);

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
        const receives = Array.from(host.querySelectorAll('span')).find((el) => el.textContent === said(lang, 'Recipient receives:'))?.parentElement?.textContent ?? null;
        if (confirm) await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent === said(lang, 'Confirm Transfer')), 'Confirm Transfer');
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
        await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Confirm Transfer'), 'Confirm Transfer');
        expect(text()).toContain('Enter a valid amount');
        expect(cents.sent).toEqual([]);
    });

    it('unmounting within 1.5 s of send clears the success timer and fires no state updates (#ledger-send-timer)', async () => {
        const consoleErrors: unknown[][] = [];
        const spy = vi.spyOn(console, 'error').mockImplementation((...args) => { consoleErrors.push(args); });
        try {
            await sendIn('en', '5', false);
            vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
            await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Confirm Transfer'), 'Confirm Transfer');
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
            await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Confirm Transfer'), 'Confirm Transfer');
            expect(text()).toContain('✓ Sent 5 Beans to Mia');
            expect(vi.getTimerCount()).toBe(1);

            await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('Select recipient...')), 'Select recipient');
            await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').startsWith('Mia')), 'Mia');
            await type(byLabel('Amount to send'), '3');
            await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Confirm Transfer'), 'Confirm Transfer');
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
            await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Confirm Transfer'), 'Confirm Transfer');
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

            await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Confirm Transfer'), 'Confirm Transfer');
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
            await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Confirm Transfer'), 'Confirm Transfer');
            expect(text()).toContain('✓ Sent 5 Beans to Mia');
            expect(vi.getTimerCount()).toBe(1);

            await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Cancel'), 'Cancel');
            expect(vi.getTimerCount()).toBe(0);

            await click(byLabel('Send Beans'), 'Send Beans');
            expect(text()).toContain('Confirm Transfer');

            await act(async () => { vi.advanceTimersByTime(2000); });
            expect(text()).toContain('Confirm Transfer');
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
    const EMPTY_ANSWER_WORDS = /no credit line yet|nothing to spend|You are at zero|Your credit line opens with/i;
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
