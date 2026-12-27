// @vitest-environment jsdom
/**
 * The phone Wallet tells the truth (bug sweep 23 Dec 2026, bundle B2; core wallet-truth.ts; the web's
 * apps/pwa/src/pages/LedgerPage.wallet-truth.test.tsx): app/(tabs)/ledger.tsx rendered for real, with the node client
 * answering as the test says.
 * - P33: a transactions read that failed is never "No transactions yet": it keeps the last list and says so, with Try again.
 * - S11 on the phone: a send the node took says "✓ Sent {n} Beans to {name}", the web's words, and a read after it that
 *   fails never shows as the send's error.
 * - The figure says when it couldn't be updated, and the pull reads the Wallet again (27 Dec 2026, "phone stale balance" and
 *   slice P1): the web's line and words under the last figure, gone at the next good read, never clearing a held payment.
 * The stand-ins are ledger-credit-gift.test.ts's, copied.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Module from 'node:module';
import { act, createElement, Fragment, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// The phone's events, delivered: a test emits 'sync_data_updated' to reload the Wallet as a sync does.
const emitter = vi.hoisted(() => ({ subs: new Map<string, Set<(...a: unknown[]) => void>>() }));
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
        FlatList: ({ data, renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent, ListFooterComponent, refreshControl }: Record<string, any>) => createElement('div', null,
            refreshControl,
            ListHeaderComponent,
            data.length
                ? data.map((item: unknown, index: number) => createElement(Fragment, { key: keyExtractor(item) }, renderItem({ item, index })))
                : ListEmptyComponent,
            ListFooterComponent),
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), TextInput: el('input'),
        TouchableOpacity: el('button'), TouchableWithoutFeedback: el('button'), SafeAreaView: el('div'),
        // The pull: pressed as the member's finger would, and whether its spinner turns.
        RefreshControl: ({ refreshing, onRefresh }: { refreshing: boolean; onRefresh: () => void }) => createElement('i', { 'data-testid': 'pull', 'data-refreshing': String(refreshing), onClick: () => onRefresh() }),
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
        DeviceEventEmitter: {
            addListener: (ev: string, fn: (...a: unknown[]) => void) => {
                if (!emitter.subs.has(ev)) emitter.subs.set(ev, new Set());
                emitter.subs.get(ev)!.add(fn);
                return { remove() { emitter.subs.get(ev)?.delete(fn); } };
            },
            emit: (ev: string, ...a: unknown[]) => { for (const fn of [...(emitter.subs.get(ev) ?? [])]) fn(...a); },
        },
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

// The sync a pull asks for: ended at once unless a test holds it.
const sync = vi.hoisted(() => ({ asked: 0, next: null as null | Promise<void> }));
vi.mock('../../services/pillar-sync', () => ({ requestSync: () => { sync.asked += 1; return sync.next ?? Promise.resolve(); } }));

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

import { PAY_UNANSWERED, setLanguage, type UiLang } from '@beanpool/core';
import { LanguageProvider } from '../../components/LanguageProvider';
import LedgerScreen from '../../app/(tabs)/ledger';

const NODE = 'https://riverside.example';
/** A member who can send Beans: 120 held, a first trade made. Whole hundredths of a Bean, as getBalance answers (db.ts). */
const HOLDER = {
    balance_c: 12000, floor_c: -15000, usableFloor_c: -15000, liveOffers: 1, activated: true, frozen: false, creditFrozen: false, knownFrozen: false, knownGrant_c: 0,
    tier: { name: 'Newcomer', emoji: '🌱' }, tierCredit_c: 300, earnedCredit_c: 300, qualifiedValue_c: 1000, avgRating: 5, reviewCount: 0, commons_c: 1250,
    trustStats: { uniquePartners: 1 },
};
const MEMBERS = [{ publicKey: 'mia-key', callsign: 'Mia' }];
const OLD_ROW = { id: 'old', type: 'credit', peer_pubkey: 'mia-key', peer: 'Mia', peer_callsign: 'Mia', amount_c: 500, memo: 'Eggs from last week', timestamp: '2026-12-01T09:00:00.000Z' };
const NONE_YET = 'No transactions yet.';
const FAILED_LIST = "Couldn't load your transactions.";

// 'rows, node missed first|after': the phone's copy has the row, and the node then gave no answer (db.ts getTransactions'
// onNodeMissed), told before the copy's rows land or after (walk of 25 Dec, row E).
type Answer = 'rows' | 'none' | 'fails' | 'waits' | 'rows, node missed first' | 'rows, node missed after';
const node = vi.hoisted(() => ({
    list: 'rows' as string, balanceFails: false, balance: null as null | (() => Promise<unknown>), sends: [] as unknown[][], refuse: null as string | null, thrown: null as unknown,
    // After a lost answer: each read of the node's Ledger in turn (rows, or null for no answer); none left = still reading.
    ledger: [] as Array<unknown[] | null>, ledgerReads: 0, copyIds: [] as string[],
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
    node.list = 'rows';
    node.balanceFails = false;
    node.balance = null;
    sync.asked = 0;
    sync.next = null;
    node.sends = [];
    node.refuse = null;
    node.thrown = null;
    node.ledger = [];
    node.ledgerReads = 0;
    node.copyIds = [];
    store.map.clear();
    store.map.set('beanpool_anchor_url', NODE);
    store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile: 'local', features: { beans: true, showcase: false }, checkedAt: new Date().toISOString() } }));
    net.answer = (name, args) => {
        if (name === 'getBalance') return node.balanceFails ? Promise.reject(new Error('database is locked')) : Promise.resolve(HOLDER);
        if (name === 'getTransactions') {
            if (node.list === 'fails') return Promise.reject(new Error('database is locked'));
            if (node.list === 'waits') return new Promise(() => {});
            const told = (args as any[])[1]?.onNodeMissed as (() => void) | undefined;
            if (node.list === 'rows, node missed first') told?.();
            if (node.list === 'rows, node missed after') setTimeout(() => told?.(), 0);
            // The node answered: db.ts getTransactions hands the rows it sent to onNodeRows (a read of the member's own rows).
            if (node.list === 'rows' || node.list === 'none') ((args as any[])[1]?.onNodeRows as ((rows: unknown[]) => void) | undefined)?.(node.list === 'none' ? [] : [OLD_ROW]);
            return Promise.resolve(node.list === 'none' ? [] : [OLD_ROW]);
        }
        if (name === 'getMemberProfile') return Promise.resolve({ avatar_url: null });
        if (name === 'getAllCommunityMembers') return Promise.resolve(MEMBERS);
        if (name === 'getEscrowTotal') return Promise.resolve(0);
        if (name === 'getPledgeHistory') return Promise.resolve([]);
        // The node's own answer to the balance (db.ts refreshBalanceFromServer): its figures unless a test says; null is no answer.
        if (name === 'refreshBalanceFromServer') return node.balance ? node.balance() : Promise.resolve(HOLDER);
        if (name === 'sendTransfer') {
            node.sends.push(args);
            if (node.thrown) return Promise.reject(node.thrown);
            return node.refuse ? Promise.reject(new Error(node.refuse)) : Promise.resolve({ success: true });
        }
        if (name === 'signedGet' && args[0] === '/api/credit/gift') return Promise.resolve(new Response('{}', { status: 404 }));
        if (name === 'sentTransactionIds') return Promise.resolve(node.copyIds);
        if (name === 'readNodeTransactions') {
            node.ledgerReads++;
            return node.ledger.length ? Promise.resolve(node.ledger.shift()) : new Promise(() => {});
        }
        return undefined;
    };
});
afterEach(() => { act(() => root.unmount()); host.remove(); setLanguage('en'); emitter.subs.clear(); });

const realSetTimeout = setTimeout;
const settle = async (n = 8) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => realSetTimeout(r, 0)); }); };
async function render() {
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: 'en' }, createElement(LedgerScreen)) as any); });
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
const text = () => host.textContent ?? '';

async function openWallet() {
    await render();
    await click(byTestId('ledger-wallet-tab'), 'Wallet');
}

describe('the phone Wallet\'s list: every answer of its read (P33)', () => {
    // The read's answer → what the list says. "none yet" is the app's "No transactions yet."
    const cases: Array<[Answer, { row: boolean; failed: boolean; noneYet: boolean; waiting: boolean }]> = [
        ['rows', { row: true, failed: false, noneYet: false, waiting: false }],
        ['none', { row: false, failed: false, noneYet: true, waiting: false }],
        ['fails', { row: false, failed: true, noneYet: false, waiting: false }],
        ['waits', { row: false, failed: false, noneYet: false, waiting: true }],
        ['rows, node missed first', { row: true, failed: true, noneYet: false, waiting: false }],
        ['rows, node missed after', { row: true, failed: true, noneYet: false, waiting: false }],
    ];
    for (const [answer, want] of cases) {
        it(`the read ${answer}`, async () => {
            node.list = answer;
            await openWallet();
            expect(text().includes('Eggs from last week'), 'the row').toBe(want.row);
            expect(!!byTestId('ledger-txns-failed'), 'the failed line').toBe(want.failed);
            if (want.failed) expect(byTestId('ledger-txns-failed')?.textContent).toContain(FAILED_LIST);
            expect(text().includes(NONE_YET), '"No transactions yet."').toBe(want.noneYet);
            expect(!!byTestId('ledger-txns-waiting'), 'the wait').toBe(want.waiting);
        });
    }

    it('a re-read that fails keeps the list it had and says so; Try again reads it', async () => {
        await openWallet();
        expect(text()).toContain('Eggs from last week');
        // A sync reloads the Wallet, and this time the read fails.
        node.list = 'fails';
        await act(async () => { for (const fn of [...(emitter.subs.get('sync_data_updated') ?? [])]) fn(); });
        await settle();
        expect(byTestId('ledger-txns-failed')?.textContent).toContain(FAILED_LIST);
        expect(text()).toContain('Eggs from last week');
        expect(text()).not.toContain(NONE_YET);
        node.list = 'rows';
        await click(byTestId('ledger-txns-retry'), 'Try again');
        expect(byTestId('ledger-txns-failed')).toBeNull();
        expect(text()).toContain('Eggs from last week');
    });
});

describe('Send on the phone: the node took it', () => {
    async function sendTwenty() {
        await openWallet();
        await click(byLabel('Send Beans'), 'Send Beans');
        await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('Select recipient...')), 'Select recipient');
        await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').startsWith('Mia')), 'Mia');
        await type(byLabel('Amount to send'), '20');
        await click(byTestId('send-confirm'), 'Confirm');
    }

    for (const after of ['the reads after it answer', 'the reads after it fail'] as const) {
        it(`says "✓ Sent 20 Beans to Mia" when ${after}, and never an error`, async () => {
            if (after === 'the reads after it fail') {
                // Answered once at open; from the send on, every read fails.
                const answer = net.answer!;
                let opened = false;
                net.answer = (name, args) => {
                    if (name === 'sendTransfer') opened = true;
                    if (opened && (name === 'getBalance' || name === 'getTransactions')) return Promise.reject(new Error('database is locked'));
                    return answer(name, args);
                };
            }
            await sendTwenty();
            expect(node.sends).toHaveLength(1);
            expect(byTestId('send-ok')?.textContent).toBe('✓ Sent 20 Beans to Mia');
            // The figure from before the Send is never left as if it were current (review of #3456, on the web).
            expect(!!byTestId('ledger-balance-stale'), "Couldn't update your balance.").toBe(after === 'the reads after it fail');
            expect(text()).not.toContain('Transfer failed');
            expect(text()).not.toContain('database is locked');
        });
    }

    it('a refusal says the node\'s words and no Sent line', async () => {
        node.refuse = 'You can only send to an active member.';
        await sendTwenty();
        expect(byTestId('send-ok')).toBeNull();
        expect(text()).toContain('You can only send to an active member.');
    });

    // A Send carries no payment id: a second tap is a second transfer. Its lost answer may have paid, so it says core's
    // PAY_UNANSWERED, never the plain line's "try again" (deciding review of #3465, blocking).
    const LOST: Array<[string, unknown]> = [
        ["React Native's no answer", new Error('Network request failed')],
        ["db.ts's 12 s deadline", new Error('Could not reach the node.')],
        ["a gateway's 502 page", Object.assign(new Error('Server returned 502'), { status: 502, nodeAnswered: false })],
    ];
    for (const [how, thrown] of LOST) {
        it(`${how}: it may have gone through, check the Ledger; never "try again", no Sent line`, async () => {
            node.thrown = thrown;
            await sendTwenty();
            expect(node.sends).toHaveLength(1);
            expect(byTestId('send-ok')).toBeNull();
            expect(text()).toContain(PAY_UNANSWERED);
            expect(text()).not.toContain("Couldn't reach your community. Check your connection and try again.");
            expect(text()).not.toContain('Network request failed');
        });
    }
});

describe('no balance read is never 0 Beans on the phone either (owed web walk, 25 Dec 2026, Also seen 1)', () => {
    // [the balance read] → the figures drawn, and what Send says. The web read "+0B" and "needs 1 completed trade" offline.
    const cases: Array<{ name: string; fails: boolean; dash: boolean; needsTrade: boolean }> = [
        { name: 'its read failed: a dash, Send gives no reason it cannot know', fails: true, dash: true, needsTrade: false },
        { name: 'read: the figure, and Send open', fails: false, dash: false, needsTrade: false },
    ];
    for (const c of cases) {
        it(c.name, async () => {
            node.balanceFails = c.fails;
            await openWallet();
            expect(text().includes('—'), 'a dash where the figure goes').toBe(c.dash);
            expect(text().includes('+120'), 'the figure read').toBe(!c.fails);
            if (c.fails) expect(text()).not.toMatch(/\+0(?!\.)/);
            expect(text().includes('after your first trade'), 'the first-trade words').toBe(c.needsTrade);
            expect(text().includes('You hold none right now'), 'the none-held words').toBe(false);
        });
    }
});

describe('an unread standing is never 0 and never a level on the phone either (re-walk of 26 Dec 2026, Also seen 1)', () => {
    // The web read "Level 1 of 4 · credit line 0 Beans · 200 more trust" and "Credit line 0", "Commons Pool 0" offline; the
    // phone drew its Levels, its Wallet strip and its page header's level chip from a stand-in of zeros the same way (deciding
    // review of #3475: the chip read "🌱 Newcomer" above a trust card that read the dash). The standing is unread two ways:
    // the read failed, or it answered from a phone with none of the node's figures yet (db.ts getBalance's `lineKnown: false`,
    // a first open, whose stand-in names Newcomer for everyone).
    const FIRST_OPEN = {
        balance_c: 0, floor_c: 0, usableFloor_c: 0, liveOffers: 0, activated: false, frozen: false, creditFrozen: false, knownFrozen: false, knownGrant_c: 0,
        tier: { name: 'Newcomer', emoji: '🌱' }, tierCredit_c: null, earnedCredit_c: 0, qualifiedValue_c: 0, avgRating: 0, reviewCount: 0, commons_c: 0,
        trustStats: null, lineKnown: false,
    };
    type Standing = 'its read failed' | 'first open, none of the node\'s figures here' | 'read';
    const of = (id: string) => byTestId(id)?.textContent ?? null;
    // [what, how it is read, unread, read]. Unread: every figure a dash, no level claimed; read: the node's.
    const LEVELS: Array<[string, () => string | null, string | null, string | null]> = [
        ["the page header's level chip", () => of('ledger-tier-chip'), null, '🌱Newcomer'],
        ["the trust card's level", () => of('ledger-level-name'), '—', 'Newcomer'],
        ["the trust card's line", () => of('ledger-level-line'), null, 'Level 1 of 4'],
        ['the trust points', () => of('ledger-trust-points'), null, '3 trust points'],
        ['the way to the next level', () => of('ledger-trust-to-go'), null, '197 more to 🏠 Resident'],
        ['"You are here"', () => of('level-here'), null, 'You are here'],
        ['the next level card', () => (text().includes('To reach') ? 'shown' : null), null, 'shown'],
    ];
    const TILES: Array<[string, () => string | null, string | null, string | null]> = [
        ['the Credit line on the Wallet strip', () => of('ledger-metric-credit-line'), '—', '150'],
        ['its size in help', () => of('ledger-credit-size'), null, 'about 4 hours of help'],
        ['the Commons figure', () => (text().includes('12.50') ? 'shown' : null), null, 'shown'],
    ];
    // The whole screen, less the one place that lists every level by name as a catalogue (the four levels), names no level while the standing is unread: a level claimed anywhere else (a header, a card, a line
    // added later) fails here, not only the ones listed above.
    const LEVEL_NAME = /Newcomer|Resident|Steward|Elder/;
    const claims = () => {
        const copy = host.cloneNode(true) as HTMLElement;
        for (const id of ['levels-list']) copy.querySelector(`[data-testid="${id}"]`)?.remove();
        return copy.textContent ?? '';
    };
    for (const standing of ['its read failed', 'first open, none of the node\'s figures here', 'read'] as Standing[]) {
        const unread = standing !== 'read';
        it(unread ? `${standing}: every figure a dash, no level claimed anywhere on the screen` : 'read: the node\'s figures and level', async () => {
            node.balanceFails = standing === 'its read failed';
            if (standing === 'first open, none of the node\'s figures here') {
                const answer = net.answer!;
                net.answer = (name, args) => (name === 'getBalance' ? Promise.resolve(FIRST_OPEN) : answer(name, args));
            }
            await render();
            await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Levels')!, 'Levels');
            expect(byTestId('levels-list'), 'the list is drawn (so the whole-screen check is not vacuous)').toBeTruthy();
            for (const [what, get, unreadReads, readReads] of LEVELS) expect(get(), what).toBe(unread ? unreadReads : readReads);
            if (unread) {
                expect(claims(), 'the Levels tab, outside the list of levels').not.toMatch(LEVEL_NAME);
                expect(of('ledger-trust-card') ?? '').not.toMatch(/credit line \d|\b0 Beans/);
            } else {
                expect(claims(), 'the Levels tab claims the level read').toMatch(LEVEL_NAME);
            }
            await click(byTestId('ledger-wallet-tab'), 'Wallet');
            for (const [what, get, unreadReads, readReads] of TILES) expect(get(), what).toBe(unread ? unreadReads : readReads);
            if (unread) expect(claims(), 'the Wallet tab').not.toMatch(LEVEL_NAME);
            else expect(of('ledger-tier-chip'), 'the chip stays on the Wallet tab').toBe('🌱Newcomer');
        });
    }
});

describe('a received row reads what arrived on the phone too (owed web walk, 25 Dec 2026, Also seen 3)', () => {
    it('a "+1 trust payout" that brought 0.99 reads +0.99 with its fee in small words; a send reads what left', async () => {
        const PAYOUT = { id: 'payout', type: 'credit', peer_pubkey: 'escrow_deal-1', peer: 'Held in trust', amount_c: 100, fee_c: 1, memo: 'trust payout', timestamp: '2026-12-25T01:18:00.000Z' };
        const SENT = { id: 'sent', type: 'debit', peer_pubkey: 'mia-key', peer: 'Mia', peer_callsign: 'Mia', amount_c: 50, fee_c: 0, memo: 'walk test', timestamp: '2026-12-25T01:19:00.000Z' };
        const answer = net.answer!;
        net.answer = (name, args) => (name === 'getTransactions' ? Promise.resolve([SENT, PAYOUT]) : answer(name, args));
        await openWallet();
        expect(text()).toContain('+0.99');
        expect(text()).not.toMatch(/\+1(?![\d.,])/);
        expect(text()).toContain('−0.50 Beans');
        expect(Array.from(host.querySelectorAll('[data-testid="ledger-row-fee"]')).map((n) => n.textContent)).toEqual(['0.01 fee to the Commons']);
    });
});

describe('Send after "may have gone through": the form waits for the Ledger (walk of 26 Dec 2026, "Also seen" 2)', () => {
    const ME = me.identity.publicKey;
    const LOST = new Error('Network request failed');
    const NOT_THERE = 'Your Ledger doesn’t show this payment, so it didn’t go through. You can pay again now.';
    const sentRow = (o: Record<string, unknown> = {}) => ({ id: 'sent-1', from_pubkey: ME, to_pubkey: 'mia-key', amount_c: 2000, timestamp: new Date().toISOString(), ...o });
    const amount = () => (byLabel('Amount to send') as HTMLInputElement | null)?.value;
    const confirm = () => byTestId('send-confirm');
    async function sendTwentyLost() {
        node.thrown = LOST;
        await openWallet();
        await click(byLabel('Send Beans'), 'Send Beans');
        await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('Select recipient...')), 'Select recipient');
        await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').startsWith('Mia')), 'Mia');
        await type(byLabel('Amount to send'), '20');
        await click(confirm(), 'Confirm');
        expect(node.sends).toHaveLength(1);
        node.thrown = null;
    }
    /** A tap on Confirm: whether it sent a second payment. */
    async function tapConfirm(): Promise<boolean> {
        const before = node.sends.length;
        await act(async () => { (confirm() as HTMLElement).click(); });
        await settle(4);
        return node.sends.length > before;
    }

    // [the node's Ledger read(s), the rows the copy held at the press] → what the form does.
    type Want = { sentLine: boolean; notThere: boolean; held: boolean; checkAgain: boolean; amountKept: boolean; secondTapPays: boolean };
    const ROWS: Array<[string, Array<unknown[] | null>, string[], Want]> = [
        ['the Ledger shows it', [[sentRow()]], [], { sentLine: true, notThere: false, held: false, checkAgain: false, amountKept: false, secondTapPays: false }],
        ["a read that answered doesn't show it", [[]], [], { sentLine: false, notThere: true, held: false, checkAgain: false, amountKept: true, secondTapPays: true }],
        ['the only such row is one the copy held before the press', [[sentRow()]], ['sent-1'], { sentLine: false, notThere: true, held: false, checkAgain: false, amountKept: true, secondTapPays: true }],
        ['no answer', [null], [], { sentLine: false, notThere: false, held: true, checkAgain: true, amountKept: true, secondTapPays: false }],
        ['still reading', [], [], { sentLine: false, notThere: false, held: true, checkAgain: false, amountKept: true, secondTapPays: false }],
    ];
    for (const [name, ledger, copyIds, want] of ROWS) {
        it(name, async () => {
            node.ledger = [...ledger];
            node.copyIds = copyIds;
            await sendTwentyLost();
            expect(node.ledgerReads, 'the Ledger was read again').toBe(1);
            expect(byTestId('send-ok')?.textContent === '✓ Sent 20 Beans to Mia', 'the Sent line').toBe(want.sentLine);
            expect(text().includes(NOT_THERE), 'not there').toBe(want.notThere);
            expect(!!byTestId('send-held'), 'held').toBe(want.held);
            if (want.held) {
                expect(byTestId('send-held')?.textContent).toContain(PAY_UNANSWERED);
                expect(!!byTestId('send-held-checking'), 'Checking your Ledger…').toBe(!want.checkAgain);
            }
            expect(!!byTestId('send-held-check-again'), 'Check again').toBe(want.checkAgain);
            expect(amount() === '20', 'the amount typed').toBe(want.amountKept);
            // Never the plain line's "try again", and never the platform's words.
            expect(text()).not.toContain("Couldn't reach your community. Check your connection and try again.");
            expect(text()).not.toContain('Network request failed');
            if (!want.sentLine) expect(await tapConfirm(), 'a second tap pays').toBe(want.secondTapPays);
        });
    }

    it('no answer, then Check again: the Ledger shows it, so it says Sent and the form clears', async () => {
        node.ledger = [null];
        await sendTwentyLost();
        expect(await tapConfirm()).toBe(false);
        node.ledger = [[sentRow()]];
        await click(byTestId('send-held-check-again'), 'Check again');
        expect(node.ledgerReads).toBe(2);
        expect(byTestId('send-ok')?.textContent).toBe('✓ Sent 20 Beans to Mia');
        expect(byTestId('send-held')).toBeNull();
        expect(node.sends).toHaveLength(1);
    });

    // Review of #3476's class (ledger.tsx:653): a payment held after an earlier one of the same amount never reads the
    // earlier one as itself. A Send held and then found is on the node but not yet in the phone's copy (sendTransfer never
    // wrote it, and the Wallet hasn't read again), so the rows the first read was handed count as seen at the next press.
    it('a Send held and then found, then a second of the same amount held, lost and not gone: it says it didn\'t go, never Sent', async () => {
        node.ledger = [[sentRow()]];
        await sendTwentyLost();
        expect(byTestId('send-ok')?.textContent).toBe('✓ Sent 20 Beans to Mia');
        // The second: the node's Ledger holds only the first, which the copy still doesn't.
        node.thrown = LOST;
        node.ledger = [[sentRow()]];
        await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('Select recipient...')), 'Select recipient');
        await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').startsWith('Mia')), 'Mia');
        await type(byLabel('Amount to send'), '20');
        await click(confirm(), 'Confirm');
        expect(node.sends).toHaveLength(2);
        expect(node.ledgerReads).toBe(2);
        expect(byTestId('send-ok'), 'no Sent line for a payment that never went').toBeNull();
        expect(text()).toContain(NOT_THERE);
        expect(amount()).toBe('20');
    });

    // Review of #3477 (the web's TreasuryDetailPage.tsx:598), its class on the phone's Send: every row of the member's from
    // before a press is known before it pays. The node's answer to the Wallet's own read (db.ts getTransactions' onNodeRows)
    // makes them known; when the node gave that read no answer (a restart with the copy behind, a dead spot), the press reads
    // them first, and an earlier Send of the same amount (held and found before a restart, so not in the copy) is never
    // taken for this one.
    describe('the Wallet\'s read of the node got no answer: the press reads the member\'s rows before it pays', () => {
        const NOT_READ = 'Your community’s server didn’t answer, so nothing was sent. Try again when you have signal.';
        // The clock read once per case (`now`), each row its own time: this Send's row now, the earlier one a minute before.
        const earlier = (now: number) => sentRow({ id: 'sent-before-restart', timestamp: new Date(now - 60_000).toISOString() });
        const mine = (now: number) => sentRow({ timestamp: new Date(now).toISOString() });
        type Then = { sends: number; reads: number; sent: boolean; notRead: boolean; notThere: boolean };
        // [the case, the press's read, the Send's answer lost, the hold's reads] → what the form does.
        const CASES: Array<[string, (now: number) => unknown[] | null, boolean, (now: number) => Array<unknown[] | null>, Then]> = [
            ['the press\'s read answers, and the Send is answered', () => [], false, () => [], { sends: 1, reads: 1, sent: true, notRead: false, notThere: false }],
            ['the press\'s read gets no answer: nothing is sent', () => null, false, () => [], { sends: 0, reads: 1, sent: false, notRead: true, notThere: false }],
            ['an earlier Send of the same amount is there, and this one is lost and never went', (now) => [earlier(now)], true, (now) => [[earlier(now)]], { sends: 1, reads: 2, sent: false, notRead: false, notThere: true }],
            ['an earlier Send of the same amount is there, and this one is lost and went', (now) => [earlier(now)], true, (now) => [[mine(now), earlier(now)]], { sends: 1, reads: 2, sent: true, notRead: false, notThere: false }],
        ];
        for (const [name, pressRead, lost, holdReads, want] of CASES) {
            it(name, async () => {
                const now = Date.now();
                node.list = 'rows, node missed first';
                node.ledger = [pressRead(now), ...holdReads(now)];
                node.thrown = lost ? LOST : null;
                await openWallet();
                await click(byLabel('Send Beans'), 'Send Beans');
                await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('Select recipient...')), 'Select recipient');
                await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').startsWith('Mia')), 'Mia');
                await type(byLabel('Amount to send'), '20');
                await click(confirm(), 'Confirm');
                await settle(4);
                expect(node.sends, 'Sends that went to the node').toHaveLength(want.sends);
                expect(node.ledgerReads, 'reads of the node\'s Ledger').toBe(want.reads);
                expect(byTestId('send-ok')?.textContent === '✓ Sent 20 Beans to Mia', 'the Sent line').toBe(want.sent);
                expect(text().includes(NOT_READ), 'nothing was sent').toBe(want.notRead);
                expect(text().includes(NOT_THERE), 'not there').toBe(want.notThere);
                if (!want.sent) expect(amount(), 'the amount typed').toBe('20');
            });
        }
    });

    it('closed and opened again while held: the amount, the lost-answer line and the off button are all still there', async () => {
        await sendTwentyLost();
        await click(byLabel('Cancel'), 'Cancel');
        expect(byTestId('send-held')).toBeNull();
        await click(byLabel('Send Beans'), 'Send Beans');
        expect(byTestId('send-held')?.textContent).toContain(PAY_UNANSWERED);
        expect(amount()).toBe('20');
        expect(await tapConfirm()).toBe(false);
    });
});

const STALE = "Couldn't update your balance.";
const UNREAD = 'Your credit line couldn’t be read just now.';
const NODE_ANSWERS = () => Promise.resolve(HOLDER as unknown);
const NO_ANSWER = () => Promise.resolve(null as unknown);
const reload = async () => { await act(async () => { for (const fn of [...(emitter.subs.get('sync_data_updated') ?? [])]) fn(); }); await settle(); };
/** A promise a test ends when it says. */
const held = <T,>() => { let end!: (v: T) => void; const wait = new Promise<T>((r) => { end = r; }); return { wait, end }; };

describe('a balance that couldn\'t be updated says so under the last figure ("phone stale balance", 27 Dec 2026; core walletBalanceView, the web\'s words)', () => {
    // [the phone's copy, the node's answer] → the figure, the line under it, the credit card's own "couldn't be read".
    type Copy = 'a figure' | 'none of the node\'s figures (first open)' | 'cleared, the line kept';
    const COPY: Record<Copy, unknown> = {
        'a figure': HOLDER,
        'none of the node\'s figures (first open)': { ...HOLDER, balance_c: 0, lineKnown: false, balanceKnown: false },
        // The copy was made again (an update, another community's file): the line's figures are kept apart from it, the balance isn't.
        'cleared, the line kept': { ...HOLDER, balance_c: 0, lineKnown: true, balanceKnown: false },
    };
    const CASES: Array<[Copy, string, () => Promise<unknown>, { figure: string; stale: boolean; unread: boolean }]> = [
        ['a figure', 'answers', NODE_ANSWERS, { figure: '+120', stale: false, unread: false }],
        ['a figure', 'gives no answer', NO_ANSWER, { figure: '+120', stale: true, unread: false }],
        ['a figure', 'throws', () => Promise.reject(new Error('Network request failed')), { figure: '+120', stale: true, unread: false }],
        ['a figure', 'answers with no balance in it', () => Promise.resolve({ callsign: 'Ana' }), { figure: '+120', stale: true, unread: false }],
        ['a figure', 'has not answered yet', () => new Promise(() => {}), { figure: '+120', stale: false, unread: false }],
        ['none of the node\'s figures (first open)', 'gives no answer', NO_ANSWER, { figure: '—', stale: false, unread: true }],
        ['none of the node\'s figures (first open)', 'has not answered yet', () => new Promise(() => {}), { figure: '—', stale: false, unread: false }],
        ['cleared, the line kept', 'gives no answer', NO_ANSWER, { figure: '—', stale: false, unread: true }],
        ['cleared, the line kept', 'has not answered yet', () => new Promise(() => {}), { figure: '—', stale: false, unread: false }],
    ];
    for (const [copy, how, balance, want] of CASES) {
        it(`the copy: ${copy}; the node ${how}`, async () => {
            node.balance = balance;
            const answer = net.answer!;
            net.answer = (name, args) => (name === 'getBalance' ? Promise.resolve(COPY[copy]) : answer(name, args));
            await render();
            expect(text(), 'the figure').toContain(want.figure);
            if (want.figure === '—') expect(text(), 'never a 0 nobody read').not.toMatch(/\+0(?!\.)/);
            expect(byTestId('ledger-balance-stale')?.textContent ?? null, 'the line under it').toBe(want.stale ? `${STALE}Try again` : null);
            expect(text().includes(UNREAD), 'the credit card\'s own line').toBe(want.unread);
            // Quiet: no pop-up, whichever way it ended.
            expect(alerts.said).toEqual([]);
        });
    }

    it('the copy is asked for alone, so the node is asked for the balance once a load, not twice', async () => {
        const asked: unknown[][] = [];
        const answer = net.answer!;
        net.answer = (name, args) => { if (name === 'getBalance') asked.push(args); return answer(name, args); };
        await render();
        expect(asked).toEqual([[me.identity.publicKey, { copyOnly: true }]]);
        expect(net.calls.filter((c) => c === 'db.refreshBalanceFromServer')).toHaveLength(1);
    });

    it('stays through another read that fails, and goes at the next that answers', async () => {
        await render();
        expect(byTestId('ledger-balance-stale')).toBeNull();
        node.balance = NO_ANSWER;
        await reload();
        expect(byTestId('ledger-balance-stale')).toBeTruthy();
        // Still being read again: the old figure isn't fresh yet, so the line stays.
        node.balance = () => new Promise(() => {});
        await reload();
        expect(byTestId('ledger-balance-stale')).toBeTruthy();
        node.balance = NODE_ANSWERS;
        await reload();
        expect(byTestId('ledger-balance-stale')).toBeNull();
        expect(text()).toContain('+120');
    });

    // Two reads out at once (a Send's reload while an older one is still out): the later one asked has the say.
    for (const [older, newer, stale] of [['answers', 'fails', true], ['fails', 'answers', false]] as const) {
        it(`an older read that ${older} late, after a newer one ${newer}: ${stale ? 'the line stays' : 'no line'}`, async () => {
            const slow = held<unknown>();
            node.balance = () => slow.wait;
            await render();
            node.balance = newer === 'fails' ? NO_ANSWER : NODE_ANSWERS;
            await reload();
            await act(async () => { slow.end(older === 'fails' ? null : HOLDER); });
            await settle();
            expect(!!byTestId('ledger-balance-stale')).toBe(stale);
        });
    }

    it('Try again is the pull: its spinner turns while it reads, and the answer takes the line away', async () => {
        node.balance = NO_ANSWER;
        await render();
        const slow = held<unknown>();
        node.balance = () => slow.wait;
        await click(byTestId('ledger-balance-retry'), 'Try again');
        expect(byTestId('pull')?.getAttribute('data-refreshing')).toBe('true');
        expect(byTestId('ledger-balance-stale'), 'the figure isn\'t fresh yet').toBeTruthy();
        await act(async () => { slow.end(HOLDER); });
        await settle();
        expect(byTestId('pull')?.getAttribute('data-refreshing')).toBe('false');
        expect(byTestId('ledger-balance-stale')).toBeNull();
    });
});

describe('the pull on the Wallet (slice P1, S10): its spinner turns until every read has ended', () => {
    const spins = () => byTestId('pull')?.getAttribute('data-refreshing') === 'true';
    const pull = async () => { await act(async () => { (byTestId('pull') as HTMLElement).click(); }); await settle(4); };

    // The one read still out when the others have ended, and how it ends. A read that fails ends it too.
    const WAITS: Array<[string, (wait: Promise<unknown>) => void, unknown]> = [
        ['the balance', (wait) => { node.balance = () => wait; }, HOLDER],
        ['the balance, which fails', (wait) => { node.balance = () => wait; }, null],
        ['the node\'s list behind the phone\'s copy', (wait) => {
            const answer = net.answer!;
            net.answer = (name, args) => {
                if (name === 'getTransactions') (args as any[])[1]?.onNodeBehind?.(wait);
                return answer(name, args);
            };
        }, undefined],
        ['the sync', (wait) => { sync.next = wait as Promise<void>; }, undefined],
    ];
    for (const [what, hold, answer] of WAITS) {
        it(`waits for ${what}`, async () => {
            await openWallet();
            expect(spins(), 'no spinner before a pull').toBe(false);
            const slow = held<unknown>();
            hold(slow.wait);
            await pull();
            expect(spins()).toBe(true);
            await act(async () => { slow.end(answer); });
            await settle();
            expect(spins()).toBe(false);
        });
    }

    it('reads the balance, the list and the sync, once each; a second pull while it runs starts nothing', async () => {
        await openWallet();
        net.calls.length = 0;
        const slow = held<void>();
        sync.next = slow.wait;
        await pull();
        await pull();
        for (const read of ['db.refreshBalanceFromServer', 'db.getTransactions']) expect(net.calls.filter((c) => c === read), read).toHaveLength(1);
        expect(sync.asked).toBe(1);
        await act(async () => { slow.end(); });
        await settle();
        await pull();
        expect(sync.asked).toBe(2);
    });

    // #3476: only a read of the Ledger for that payment lets its form go. A pull whose list already shows the payment, one
    // that answers without it, and one that gets no answer all leave it held, and what the pull was handed never hides the
    // payment from Check again.
    const row = () => ({ id: 'sent-1', from_pubkey: me.identity.publicKey, to_pubkey: 'mia-key', amount_c: 2000, timestamp: new Date().toISOString() });
    for (const [name, handed] of [['shows the payment', () => [row()]], ['doesn\'t show it', () => []], ['gets no answer', () => null]] as Array<[string, () => unknown[] | null]>) {
        it(`a payment that "may have gone through" stays held after a pull whose list ${name}`, async () => {
            node.ledger = [null];
            node.thrown = new Error('Network request failed');
            await openWallet();
            await click(byLabel('Send Beans'), 'Send Beans');
            await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('Select recipient...')), 'Select recipient');
            await click(Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').startsWith('Mia')), 'Mia');
            await type(byLabel('Amount to send'), '20');
            await click(byTestId('send-confirm'), 'Confirm');
            node.thrown = null;
            const answer = net.answer!;
            net.answer = (call, args) => {
                if (call !== 'getTransactions') return answer(call, args);
                const rows = handed();
                if (rows) (args as any[])[1].onNodeRows(rows); else (args as any[])[1].onNodeMissed();
                return Promise.resolve([OLD_ROW]);
            };
            node.balance = handed() ? NODE_ANSWERS : NO_ANSWER;
            await pull();
            expect(spins()).toBe(false);
            expect(byTestId('send-held')?.textContent, 'still held').toContain(PAY_UNANSWERED);
            expect(byTestId('send-ok')).toBeNull();
            expect((byLabel('Amount to send') as HTMLInputElement).value).toBe('20');
            await act(async () => { (byTestId('send-confirm') as HTMLElement).click(); });
            await settle(4);
            expect(node.sends, 'no second payment').toHaveLength(1);
            // Its own read of the Ledger still finds it.
            node.ledger = [[row()]];
            await click(byTestId('send-held-check-again'), 'Check again');
            expect(byTestId('send-ok')?.textContent).toBe('✓ Sent 20 Beans to Mia');
            expect(node.sends).toHaveLength(1);
        });
    }
});

describe('How Beans work at the foot of the phone\'s Wallet (DESIGN-money-words §2.5)', () => {
    it('is a quiet door under the list, shut until tapped: the six short lines, and Got it shuts them', async () => {
        await openWallet();
        const door = byTestId('ledger-how-beans');
        expect(door?.textContent).toBe('How Beans work ›');
        expect(byTestId('how-beans-sheet')).toBeNull();
        await click(door, 'How Beans work');
        expect(byTestId('how-beans-sheet')?.textContent).toContain('Beans are a record of help.');
        expect(byTestId('how-beans-held')).not.toBeNull();
        await click(byTestId('how-beans-got-it'), 'Got it');
        expect(byTestId('how-beans-sheet')).toBeNull();
    });
});
