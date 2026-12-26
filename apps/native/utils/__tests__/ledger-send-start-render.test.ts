// @vitest-environment jsdom
/**
 * The Ledger's half of Learn's "🫘 Thank {name}" (slice K8; DESIGN-local-knowledge-fable.md §3.7): app/(tabs)/ledger.tsx
 * rendered for real, opened by the Learn page with a recipient and a note handed over in memory (utils/send-handoff.ts), never
 * in the route: route params also arrive from a beanpool:// link from outside the app (app/+native-intent.ts; review of #3243).
 * First a table over where a request comes from (the in-app hand-over; a deep link's route params, sendTo/sendName/sendNote or
 * to/amount/name) and whom it names (a member the phone holds; one whose card the node reads by key; a key nobody holds) ->
 * the Beans form naming the member as the member list names them / no form. Then one over the reader (can send, first trade
 * required, positive balance required, the recipient being themselves) -> the form / today's words in today's alert and no
 * form / nothing. Then the form honours both and changes nothing else: each is changeable, what is sent is what the form
 * shows, the request is taken once, and Send opened by its own button is as before (ledger-credit-gift.test.ts and
 * ledger-words-render.test.ts stay as they are). The stand-ins are ledger-credit-gift.test.ts's, copied, with the route's
 * params (what a link would put there), the card read by key, and the sync's event added.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Module from 'node:module';
import { act, createElement, Fragment, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const alerts = vi.hoisted(() => ({ said: [] as string[], buttons: [] as Array<{ text?: string; onPress?: () => unknown }> }));
const events = vi.hoisted(() => ({ on: [] as Array<[string, () => void]> }));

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
    // The sync's events reach the screen (a request waits for the node's figures, which land with sync_data_updated).
    const addListener = (name: string, fn: () => void) => { events.on.push([name, fn]); return { remove() { events.on = events.on.filter(([, f]) => f !== fn); } }; };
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
        DeviceEventEmitter: { addListener, emit() {} },
        AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
        Keyboard: { addListener: listener, dismiss() {} },
        LayoutAnimation: { configureNext() {}, create: () => ({}), Presets: { easeInEaseOut: {} } },
        I18nManager: { getConstants: () => ({ localeIdentifier: 'en_US' }), allowRTL: () => {}, forceRTL: () => {} },
        NativeModules: {},
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
// The route's params, as a link from outside the app would fill them (beanpool://ledger?sendTo=…): the Ledger must read none.
const route = vi.hoisted(() => ({ params: {} as Record<string, string>, cleared: [] as Array<Record<string, string>>, rerender: null as null | (() => void) }));
vi.mock('expo-router', async () => {
    const { useEffect: effect, useState } = await import('react');
    return {
        router: {
            push() {}, navigate() {}, replace() {}, back() {},
            setParams: (p: Record<string, string>) => { route.cleared.push(p); route.params = { ...route.params, ...p }; route.rerender?.(); },
        },
        useFocusEffect: (cb: () => void | (() => void)) => effect(() => cb(), [cb]),
        useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
        useLocalSearchParams: () => {
            const [, bump] = useState(0);
            route.rerender = () => bump((n: number) => n + 1);
            return route.params;
        },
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
// A card the node holds for a key the phone doesn't (utils/members-lookup.ts fetchCardByKey writes it into the phone's copy).
const cards = vi.hoisted(() => ({ node: new Map<string, string>(), asked: [] as string[], held: [] as Array<{ publicKey: string; callsign: string }> }));
vi.mock('../members-lookup', () => ({
    fetchCardByKey: async (key: string) => {
        cards.asked.push(key);
        const callsign = cards.node.get(key);
        if (callsign === undefined) return 'none';
        cards.held.push({ publicKey: key, callsign });
        return 'fetched';
    },
}));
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

import { setLanguage, type UiLang } from '@beanpool/core';
import { LanguageProvider } from '../../components/LanguageProvider';
import LedgerScreen from '../../app/(tabs)/ledger';
import { handOverSend, takeSendRequest } from '../send-handoff';

const NODE = 'https://riverside.example';
/** A member who can send Beans: 120 held, a first trade made. Whole hundredths of a Bean, as getBalance answers (db.ts). */
const HOLDER = {
    balance_c: 12000, floor_c: -15000, usableFloor_c: -15000, liveOffers: 1, activated: true, frozen: false, creditFrozen: false, knownFrozen: false, knownGrant_c: 0,
    tier: { name: 'Newcomer', emoji: '🌱' }, tierCredit_c: 300, earnedCredit_c: 300, qualifiedValue_c: 1000, avgRating: 5, reviewCount: 0, commons_c: 1250,
    trustStats: { uniquePartners: 1 },
};
const ADA = 'ada'.padEnd(64, '0');
const BEA = 'bea'.padEnd(64, '0');
const STRANGER = 'eee'.padEnd(64, '0');
// The member list this phone holds (getAllCommunityMembers): Ada, whom the page thanks, among them unless a case says.
const MEMBERS = [{ publicKey: 'mia-key', callsign: 'Mia' }, { publicKey: ADA, callsign: 'Ada' }];
const node = vi.hoisted(() => ({
    balance: null as any,
    offer: null as any,
    gifts: [] as unknown[][],
    refuse: null as string | null,
    offerReads: 0,
    sends: [] as unknown[][],
}));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    alerts.said.length = 0;
    net.calls.length = 0;
    blocked.keys = [];
    node.balance = HOLDER;
    // The node's figures are whole hundredths (engine/credit-gift.ts creditGiftOffer: `max`, `room`, `canGive` kept their names).
    node.offer = { offered: true, max: 10000, room: 10000, canGive: 10000, why: null };
    node.gifts = [];
    node.refuse = null;
    node.offerReads = 0;
    node.sends = [];
    route.params = {};
    route.cleared = [];
    events.on = [];
    cards.held = MEMBERS.map((m) => ({ ...m }));
    cards.node.clear();
    cards.asked = [];
    takeSendRequest();   // nothing handed over from the case before
    store.map.clear();
    store.map.set('beanpool_anchor_url', NODE);
    store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile: 'local', features: { beans: true, showcase: false }, checkedAt: new Date().toISOString() } }));
    net.answer = (name, args) => {
        if (name === 'getBalance') return Promise.resolve(node.balance);
        // The node answered: db.ts getTransactions hands the rows it sent to onNodeRows (a read of the member's own rows).
        if (name === 'getTransactions') { (args[1] as { onNodeRows?: (rows: unknown[]) => void } | undefined)?.onNodeRows?.([]); return Promise.resolve([]); }
        if (name === 'getMemberProfile') return Promise.resolve({ avatar_url: null });
        if (name === 'getAllCommunityMembers') return Promise.resolve(cards.held.map((m) => ({ ...m })));
        if (name === 'getEscrowTotal') return Promise.resolve(0);
        if (name === 'getPledgeHistory') return Promise.resolve([]);
        if (name === 'refreshBalanceFromServer') return Promise.resolve(null);
        if (name === 'sendTransfer') { node.sends.push(args); return Promise.resolve({}); }
        if (name === 'signedGet' && args[0] === '/api/credit/gift') {
            node.offerReads++;
            return Promise.resolve(node.offer ? new Response(JSON.stringify(node.offer), { status: 200 }) : new Response('{}', { status: 404 }));
        }
        if (name === 'signedRequest' && args[0] === '/api/credit/gift') {
            node.gifts.push(args);
            return node.refuse ? Promise.reject(new Error(node.refuse)) : Promise.resolve({ amount: (args[1] as any).amount_c, room: 5000, canGive: 5000 });
        }
        return undefined;
    };
});
afterEach(() => { act(() => root.unmount()); host.remove(); setLanguage('en'); });

const realSetTimeout = setTimeout;
const settle = async (n = 8) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => realSetTimeout(r, 0)); }); };
async function render(lang: UiLang = 'en') {
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: lang }, createElement(LedgerScreen)) as any); });
    await settle();
}
const click = async (el: Element | null | undefined, what: string) => {
    expect(el, what).toBeTruthy();
    await act(async () => { (el as HTMLElement).click(); });
    await settle(4);
};
const type = async (el: Element | null | undefined, value: string) => {
    expect(el).toBeTruthy();
    const input = el as HTMLInputElement;
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle(2);
};
const byTestId = (id: string) => host.querySelector(`[data-testid="${id}"]`);
const byLabel = (label: string) => host.querySelector(`[aria-label="${label.replace(/"/g, '\\"')}"]`);
const buttonSaying = (words: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === words) ?? null;
const text = () => host.textContent ?? '';
const NOTE = 'Thanks for "How recycling works at the tip"';
const THANK = { to: ADA, note: NOTE };
const FIGURES = {
    'can send': { balance_c: 12000, earnedCredit_c: 300 },
    'first trade required': { balance_c: 12000, earnedCredit_c: 0 },
    'positive balance required': { balance_c: 0, earnedCredit_c: 300 },
} as const;
type Reader = keyof typeof FIGURES;
const recipient = () => Array.from(host.querySelectorAll('button')).find((b) => /\b(Ada|Bea)\b|Select recipient\.\.\./.test(b.textContent ?? '')) ?? null;
const confirm = () => buttonSaying('Confirm Transfer') ?? Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('Confirm')) ?? null;
const formOpen = () => byLabel('Amount to send') !== null;

describe('where a prefilled Send can come from (review of #3243: never a route param a link can fill)', () => {
    // (money screen: the Ledger's Send) x (where the request comes from) x (whom it names) -> the form, named from the member
    // list / nothing. A deep link's route params are what beanpool://ledger?… puts there; the in-app hand-over is the Thank tap's.
    type Source = 'in-app hand-over' | 'deep link (sendTo, sendName, sendNote)' | 'deep link (to, amount, name)';
    type Whom = 'a member this phone holds' | 'a member whose card the node reads by key' | 'a key nobody holds';
    const TABLE: Array<[Source, Whom, 'form' | 'none']> = [
        ['in-app hand-over', 'a member this phone holds', 'form'],
        ['in-app hand-over', 'a member whose card the node reads by key', 'form'],
        ['in-app hand-over', 'a key nobody holds', 'none'],
        ['deep link (sendTo, sendName, sendNote)', 'a member this phone holds', 'none'],
        ['deep link (sendTo, sendName, sendNote)', 'a member whose card the node reads by key', 'none'],
        ['deep link (sendTo, sendName, sendNote)', 'a key nobody holds', 'none'],
        ['deep link (to, amount, name)', 'a member this phone holds', 'none'],
        ['deep link (to, amount, name)', 'a key nobody holds', 'none'],
    ];
    it.each(TABLE)('%s naming %s -> %s (red when a link opens a form, or a form names anyone but the member list\'s name)', async (source, whom, outcome) => {
        const key = whom === 'a key nobody holds' ? STRANGER : whom === 'a member whose card the node reads by key' ? BEA : ADA;
        if (whom === 'a member whose card the node reads by key') cards.node.set(BEA, 'Bea');
        if (source === 'in-app hand-over') handOverSend({ to: key, note: NOTE });
        if (source === 'deep link (sendTo, sendName, sendNote)') route.params = { sendTo: key, sendName: 'Ada', sendNote: NOTE };
        if (source === 'deep link (to, amount, name)') route.params = { to: key, amount: '50', name: 'Ada', note: NOTE };
        await render();
        expect(formOpen(), `${source} / ${whom}: form open`).toBe(outcome === 'form');
        if (outcome === 'form') {
            // Named only as the member list names them: the phone's copy, or the card the node read for that key.
            expect(recipient()?.textContent).toContain(whom === 'a member this phone holds' ? 'Ada' : 'Bea');
            expect((byLabel('Memo') as HTMLInputElement | null)?.value).toBe(NOTE);
            expect((byLabel('Amount to send') as HTMLInputElement | null)?.value).toBe('');
        } else {
            expect(byLabel('Memo')).toBeNull();
            // Nothing a link supplied is drawn anywhere on the screen.
            expect(text()).not.toContain(NOTE);
        }
        // Nobody is told anything, and nothing is sent.
        expect(alerts.said).toEqual([]);
        expect(node.sends).toEqual([]);
        // A link's params are not even cleared: the screen doesn't look at the route.
        expect(route.cleared).toEqual([]);
    });

    it('the shown name is always the member list\'s: a hand-over to Bea\'s key while a link names a stranger "Ada" shows Bea', async () => {
        cards.held.push({ publicKey: BEA, callsign: 'Bea' });
        route.params = { sendTo: STRANGER, sendName: 'Ada', sendNote: 'from a link' };
        handOverSend({ to: BEA, note: NOTE });
        await render();
        expect(recipient()?.textContent).toContain('Bea');
        expect(text()).not.toContain('from a link');
        await type(byLabel('Amount to send'), '1');
        await click(confirm(), 'Confirm');
        expect(node.sends).toEqual([[me.identity.publicKey, BEA, 100, NOTE]]);
    });

    it('a key nobody holds is asked of the node once, by key, and opens nothing when the node has no such member', async () => {
        handOverSend({ to: STRANGER, note: NOTE });
        await render();
        expect(cards.asked).toEqual([STRANGER]);
        expect(formOpen()).toBe(false);
    });
});

describe('Send opened by Learn\'s Thank (K8)', () => {
    const TABLE: Array<[Reader, 'form' | 'first-trade' | 'positive-balance']> = [
        ['can send', 'form'],
        ['first trade required', 'first-trade'],
        ['positive balance required', 'positive-balance'],
    ];
    it.each(TABLE)('%s -> %s (red when the request is dropped, the gate is skipped, or new words replace today\'s)', async (reader, outcome) => {
        node.balance = { ...HOLDER, ...FIGURES[reader] };
        handOverSend(THANK);
        await render();
        // Taken once: nothing is left to hand over.
        expect(takeSendRequest()).toBeNull();
        if (outcome === 'form') {
            expect(recipient()?.textContent).toContain('Ada');
            expect((byLabel('Memo') as HTMLInputElement | null)?.value).toBe(NOTE);
            expect((byLabel('Amount to send') as HTMLInputElement | null)?.value).toBe('');
            expect(alerts.said).toEqual([]);
        } else {
            // Today's alert, word for word, and no form.
            expect(alerts.said).toEqual(outcome === 'first-trade'
                ? ['First trade required', 'Direct sends are unlocked after your first completed trade on the Marketplace, and require a positive balance.', 'OK']
                : ['Positive balance required', 'You can only send beans you currently hold — direct sends require a positive balance.', 'OK']);
            expect(byLabel('Memo')).toBeNull();
            expect(byLabel('Amount to send')).toBeNull();
        }
        expect(node.sends).toEqual([]);
    });

    it('the recipient being the member themselves: no form and no alert (Learn shows no button for one\'s own page; this is the guard behind it)', async () => {
        handOverSend({ ...THANK, to: me.identity.publicKey });
        await render();
        expect(takeSendRequest()).toBeNull();
        expect(byLabel('Memo')).toBeNull();
        expect(alerts.said).toEqual([]);
    });

    it('sends what the form shows: the writer and the note as filled in, the typed amount, through the ordinary send', async () => {
        handOverSend(THANK);
        await render();
        await type(byLabel('Amount to send'), '5');
        await click(confirm(), 'Confirm');
        expect(node.sends).toEqual([[me.identity.publicKey, ADA, 500, NOTE]]);
    });

    it('both are changeable: another note, another recipient from the picker, and that is what is sent', async () => {
        handOverSend(THANK);
        await render();
        await type(byLabel('Memo'), 'Ta!');
        await click(recipient(), 'the recipient row');
        await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').startsWith('Mia')), 'Mia');
        await type(byLabel('Amount to send'), '2');
        await click(confirm(), 'Confirm');
        expect(node.sends).toEqual([[me.identity.publicKey, 'mia-key', 200, 'Ta!']]);
    });

    it('figures not on this phone yet (lineKnown false): no refusal from zeros, the request waits; real figures open the form', async () => {
        // A member who can send, but whose phone holds none of the node's figures yet: zeros, and the node asked (refresh).
        node.balance = { balance_c: 0, earnedCredit_c: 0, lineKnown: false, tier: { name: 'Newcomer', emoji: '🌱' } };
        handOverSend(THANK);
        await render();
        expect(alerts.said).toEqual([]);
        expect(byLabel('Memo')).toBeNull();
        // The node's figures land and the sync says so: the request the screen kept opens now, with the real gate.
        node.balance = HOLDER;
        await act(async () => { for (const [name, fn] of events.on.slice()) if (name === 'sync_data_updated') fn(); });
        await settle();
        expect((byLabel('Memo') as HTMLInputElement | null)?.value).toBe(NOTE);
        expect(recipient()?.textContent).toContain('Ada');
        expect(alerts.said).toEqual([]);
    });

    it('a hand-over left more than a minute is dropped: a later visit opens the Ledger as before', async () => {
        handOverSend(THANK, Date.now() - 61_000);
        await render();
        expect(formOpen()).toBe(false);
        expect(alerts.said).toEqual([]);
    });

    it('with no request, the Ledger opens as before: nothing cleared, no form, no alert', async () => {
        await render();
        expect(route.cleared).toEqual([]);
        expect(byLabel('Memo')).toBeNull();
        expect(text()).toContain('Ledger');
        expect(alerts.said).toEqual([]);
    });
});

describe('Send opened by an enterprise\'s page (stall slice 3)', () => {
    const STALL = 'c'.repeat(64);
    const LOGO = 'https://riverside.example/api/members/stall/avatar';
    // The node's read of an enterprise open for trade (GET /api/treasury/:t): what core enterpriseTakesSend reads, by those names.
    const STALL_READ = { publicKey: STALL, name: 'Riverside stall', avatar: LOGO, status: 'active', paused: false, lifecycle: 'ongoing', goalAmount_c: null };
    const ASK = { to: STALL, note: '', enterprise: true };
    let reads: unknown[][];
    const answerTreasury = (read: unknown) => {
        reads = [];
        const base = net.answer!;
        net.answer = (name, args) => {
            if (name === 'getTreasuryDetail') { reads.push(args); return read instanceof Error ? Promise.reject(read) : Promise.resolve(read); }
            return base(name, args);
        };
    };
    const stallRow = () => Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('Riverside stall')) ?? null;

    it('opens the Beans form on the enterprise, named and with its logo as the node reads it by key, never its key; no Credit line tab', async () => {
        answerTreasury(STALL_READ);
        handOverSend(ASK);
        await render();
        // Red if the Ledger names the enterprise from anything but the node's read of it by key (the directory never lists one).
        expect(reads).toEqual([[STALL]]);
        expect(formOpen()).toBe(true);
        expect(stallRow()).toBeTruthy();
        expect(byTestId('send-recipient-logo')).toBeTruthy();
        expect(text()).not.toContain(STALL.slice(0, 12));
        expect((byLabel('Amount to send') as HTMLInputElement | null)?.value).toBe('');
        // Red if the Credit line tab shows with an enterprise chosen, though the node offers one for a member: a tap that always fails.
        expect(byTestId('send-kind-tabs')).toBeNull();
        expect(byTestId('send-kind-credit')).toBeNull();
        expect(alerts.said).toEqual([]);
    });

    it('sends what the form shows through the ordinary send, and the node\'s refusal is shown as it comes', async () => {
        answerTreasury(STALL_READ);
        handOverSend(ASK);
        await render();
        await type(byLabel('Amount to send'), '8');
        await click(confirm(), 'Confirm');
        // Red if a send to an enterprise goes anywhere but the member's own send (POST /api/ledger/transfer), or changes the figure.
        expect(node.sends).toEqual([[me.identity.publicKey, STALL, 800, '']]);
    });

    it('closing the form lets the enterprise go: once the Beans held run out, the Wallet\'s Send gives part of the credit line as before', async () => {
        answerTreasury(STALL_READ);
        handOverSend(ASK);
        await render();
        expect(formOpen()).toBe(true);
        await click(byLabel('Cancel'), 'Cancel');
        expect(formOpen()).toBe(false);
        // Later the member spends all they hold (a Market deal): the node's figures land with the sync's event.
        node.balance = { ...HOLDER, ...FIGURES['positive balance required'] };
        await act(async () => { for (const [name, fn] of events.on.slice()) if (name === 'sync_data_updated') fn(); });
        await settle();
        // Red if the enterprise stays the recipient once the form is gone (review of #3419): it keeps the Credit line away for the
        // session, so Send reads "Send Beans (needs positive balance)" and a tap alerts "Positive balance required".
        expect(text()).not.toContain('Send Beans (needs positive balance)');
        await click(byLabel('Give part of your credit line'), 'Give part of your credit line');
        // As before the enterprise asked: the form on the Credit line tab, nobody chosen, no logo.
        expect(alerts.said).toEqual([]);
        expect(byTestId('send-kind-credit')).toBeTruthy();
        expect(byLabel('Credit line to give')).toBeTruthy();
        expect(stallRow()).toBeNull();
        expect(byTestId('send-recipient-logo')).toBeNull();
    });

    it('more than the member holds is refused before anything is sent, in today\'s words: never the credit line', async () => {
        answerTreasury(STALL_READ);
        handOverSend(ASK);
        await render();
        await type(byLabel('Amount to send'), '121');
        await click(confirm(), 'Confirm');
        // Red if a send to an enterprise may reach into the credit line (floor −150 here): only the 120 held may go.
        expect(node.sends).toEqual([]);
        expect(text()).toContain('You can only send Beans you hold — your balance is 120 Beans.');
    });

    it.each([['first trade required'], ['positive balance required']] as const)('%s: today\'s alert, word for word, and no form', async (reader) => {
        node.balance = { ...HOLDER, ...FIGURES[reader] };
        answerTreasury(STALL_READ);
        handOverSend(ASK);
        await render();
        // Red if the enterprise send skips the locks every send has, or words them anew.
        expect(alerts.said).toEqual(reader === 'first trade required'
            ? ['First trade required', 'Direct sends are unlocked after your first completed trade on the Marketplace, and require a positive balance.', 'OK']
            : ['Positive balance required', 'You can only send beans you currently hold — direct sends require a positive balance.', 'OK']);
        expect(formOpen()).toBe(false);
        expect(node.sends).toEqual([]);
    });

    it.each([
        ['the node reads another key', { ...STALL_READ, publicKey: ADA }],
        // Only an enterprise open for trade (Marty, 3 Dec 2026: "active enterprises only"; the node refuses the rest).
        ['the enterprise has wound up', { ...STALL_READ, status: 'completed' }],
        ['the enterprise is winding up', { ...STALL_READ, status: 'winding_up' }],
        ['the enterprise is paused', { ...STALL_READ, paused: true }],
        ['it is a project', { ...STALL_READ, lifecycle: 'bounded', goalAmount_c: 50_000 }],
        ['the read fails', new Error('offline')],
    ] as const)('%s: no form, and nothing named', async (_label, read) => {
        answerTreasury(read);
        handOverSend(ASK);
        await render();
        // Red if the form opens on a name the node did not give for that key, or on an enterprise it would refuse.
        expect(formOpen()).toBe(false);
        expect(text()).not.toContain('Riverside stall');
        expect(alerts.said).toEqual([]);
    });

    it('the member list is never asked to name an enterprise, and a member\'s key handed over as an enterprise opens nothing', async () => {
        answerTreasury(null);
        handOverSend({ to: ADA, note: '', enterprise: true });
        await render();
        expect(cards.asked).toEqual([]);
        expect(formOpen()).toBe(false);
    });
});
