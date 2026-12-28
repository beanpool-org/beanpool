// @vitest-environment jsdom
/**
 * The rest of words sweep B11 in the member's language: the Community Pricing Guide (components/PricingGuideModal.tsx),
 * the Ledger's credit bar (components/CreditBar.tsx) and repayment card (components/RepaymentCard.tsx), Pay the Commons
 * (app/pay-commons.tsx, with components/repayment-lines.ts), a group's invite landing (app/group/[id].tsx), the "?" sheet
 * (components/HelpSheet.tsx), "one way back" (components/OneWayBackCard.tsx), the saved-communities picker
 * (components/SavedNodePicker.tsx) and the sync badge (components/SyncStatus.tsx), drawn for real inside the real
 * LanguageProvider. React Native's host components are plain tags (profile-events-words-harness.ts); the node and the
 * phone's stores are stubbed at their modules.
 *
 * In the pseudo-locale (`xx`: every sentence accented, padded ~35 % and bracketed) any text, screen-reader label, hint,
 * placeholder or alert with letters outside a bracket bypassed t(). What members and communities wrote is shown as written
 * (a group's name and text, names, a community's address); so is the pricing catalog's own list (core or the node's).
 *
 * The lower layers that sign never reach the words layer, so their sentences are worded again where shown: each is held
 * here to the English its source writes (utils/names-debts.ts REPAYMENT_COPY for every variant, utils/one-way-back.ts
 * ONE_WAY_BACK_TEXT).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { phoneCatalog } from './phone-catalog';
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
// SavedNodePicker writes JSX with no React in scope (the app's Babel adds it); this runner's transform needs it global.
(globalThis as any).React = React;

const alerts = vi.hoisted(() => ({ said: [] as string[], buttons: [] as Array<{ text?: string; onPress?: () => unknown }> }));
const shared = vi.hoisted(() => ({ messages: [] as string[] }));
// The text boxes' room. The harness reports 280 dp once, the room a box has on a 320 dp phone; `widenBoxes` reports a wider
// one to every box drawn, as a tablet gives it, so a box that picks its placeholder by its room (utils/words-that-fit.ts)
// shows its long words too.
const boxes = vi.hoisted(() => ({ layouts: new Set<{ current?: (e: unknown) => void }>() }));
const sheets = vi.hoisted(() => ({ close: null as null | (() => void) }));
vi.mock('react-native', async () => {
    const native = (await import('./profile-events-words-harness')).nativeMock(alerts);
    const { createElement: h, useEffect: effect, useRef: ref } = await import('react');
    function TextInput(props: Record<string, any>) {
        const onLayout = ref<((e: unknown) => void) | undefined>(props.onLayout);
        onLayout.current = props.onLayout;
        effect(() => { boxes.layouts.add(onLayout); return () => { boxes.layouts.delete(onLayout); }; }, []);
        return h(native.TextInput, props);
    }
    // What the phone asks of the sheet that is up: Android's Back, or an iPhone's sheet pulled down.
    function Modal(props: Record<string, any>) {
        if (props.visible) sheets.close = props.onRequestClose ?? null;
        return h(native.Modal, props as any);
    }
    return { ...native, TextInput, Modal, Share: { share: async (c: { message?: string }) => { if (c.message) shared.messages.push(c.message); return {}; } } };
});
vi.mock('react-native-safe-area-context', async () => {
    const { createElement: h } = await import('react');
    return { SafeAreaView: ({ children }: { children?: unknown }) => h('div', null, children as any), useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }) };
});
vi.mock('react-native-keyboard-controller', async () => {
    const { createElement: h } = await import('react');
    const pass = ({ children }: { children?: unknown }) => h('div', null, children as any);
    return { KeyboardAwareScrollView: pass, KeyboardAvoidingView: pass, useKeyboardState: (pick: (s: { height: number; isVisible: boolean }) => unknown) => pick({ height: 0, isVisible: false }) };
});
const nav = vi.hoisted(() => ({ params: {} as Record<string, string>, pushed: [] as unknown[] }));
vi.mock('expo-router', async () => {
    const { useEffect: effect } = await import('react');
    return {
        router: { push: (to: unknown) => nav.pushed.push(to), replace: (to: unknown) => nav.pushed.push(to), back: () => {}, canGoBack: () => true },
        useLocalSearchParams: () => nav.params,
        useFocusEffect: (cb: () => void | (() => void)) => effect(() => cb() ?? undefined, [cb]),
        ErrorBoundary: () => null,
    };
});
vi.mock('@expo/vector-icons', async () => {
    const { createElement: h } = await import('react');
    return { MaterialCommunityIcons: ({ name }: { name: string }) => h('i', { 'data-icon': name }) };
});
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('expo-haptics', () => ({ selectionAsync: async () => {}, impactAsync: async () => {}, notificationAsync: async () => {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
vi.mock('expo-crypto', async () => {
    const { randomBytes } = await import('node:crypto');
    return { getRandomBytes: (len: number) => new Uint8Array(randomBytes(len)), randomUUID: () => '00000000-0000-4000-8000-000000000001' };
});
vi.mock('expo-secure-store', () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6, getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} }));
const store = vi.hoisted(() => ({ map: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => store.map.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => { store.map.set(k, v); }),
        removeItem: vi.fn(async (k: string) => { store.map.delete(k); }),
    },
}));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    const { onboardingColors } = await import('../onboarding-colors');
    const ctx = { colors: lightColors, theme: 'light' };
    return { useTheme: () => ctx, useStyles: (make: (t: unknown) => unknown) => make(ctx), useOnboardingColors: () => onboardingColors('light') };
});
const who = vi.hoisted(() => ({ identity: { publicKey: '9'.repeat(64), privateKey: '8'.repeat(64), callsign: 'Wren' } }));
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: who.identity }) }));
vi.mock('../node-post', async (importOriginal) => ({ ...(await importOriginal<object>()), anchorUrl: async () => 'https://mullum.example' }));
/** The node, for Pay the Commons and the repayment card. */
const debt = vi.hoisted(() => ({ repayment: null as any, pay: null as any }));
vi.mock('../names-debts', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    fetchMyRepayment: vi.fn(async () => ({ ok: true, value: debt.repayment })),
    payTheCommons: vi.fn(async () => debt.pay),
}));
/** The node, for a group's landing. */
const grp = vi.hoisted(() => ({ group: undefined as any, members: [] as any[], error: null as null | Error, joinError: null as null | Error, left: [] as string[][], leaveGate: null as null | Promise<void> }));
vi.mock('../db', () => ({
    getGroupForLanding: vi.fn(async () => { if (grp.error) throw grp.error; return grp.group; }),
    getGroupActiveMembers: vi.fn(async () => grp.members),
    joinGroupApi: vi.fn(async () => { if (grp.joinError) throw grp.joinError; return {}; }),
    leaveGroupApi: vi.fn(async (groupId: string, pk: string) => { grp.left.push([groupId, pk]); if (grp.leaveGate) await grp.leaveGate; return true; }),
    getMyPosts: vi.fn(async () => []),
}));
vi.mock('../../components/useYourGroups', () => ({ yourGroupsStore: { refresh: () => {} } }));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => null }));
vi.mock('../haptics', () => ({ hapticSuccess: () => {}, hapticTick: () => {} }));
/** "One way back": the phone's record, and whether the key vault keeps a copy. */
const oneWay = vi.hoisted(() => ({ record: null as any, vault: false }));
vi.mock('../one-way-back', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    readOneWayBack: vi.fn(async () => oneWay.record),
    readOneWayBackAsked: vi.fn(async () => null),
    oneWayBackCommunity: () => null,
    oneWayBackPlace: () => 'card',
    withAccountDismissal: (found: unknown) => found,
    dismissOneWayBack: vi.fn(async () => {}),
    finishOneWayBack: vi.fn(async () => {}),
}));
vi.mock('../vault', () => ({
    hasVault: () => false, vaultCopyKnowledge: async () => 'none', vaultSignInCopyKnown: vi.fn(async () => oneWay.vault),
    vaultStatus: async () => { throw new Error('a build without a key vault asks none'); },
}));
/** The communities, asked what they keep for this account: nothing, so Home's card is due (utils/way-back-answer.ts). */
const nothingKept = async (url: unknown) => {
    const path = new URL(String(url)).pathname;
    if (path === '/api/recovery/shares/status') return new Response(JSON.stringify({ enrolledSso: [], generation: 1 }), { status: 200 });
    if (path !== '/api/home') throw new TypeError('offline');
    const me = { standing: 'member', joinedAt: '2026-11-01T00:00:00Z', wayBack: 'words', wordsKept: false };
    return new Response(JSON.stringify({ generatedAt: '', profile: 'local', features: {}, cards: {}, layout: null, me }), { status: 200 });
};
// The sign-in sheet is the key sweep's.
vi.mock('../../components/LinkSignInSheet', () => ({ LinkSignInSheet: () => null }));
vi.mock('../../services/pillar-sync', () => ({ getLastSyncTime: async () => Date.now() - 90_000 }));

import { Platform } from 'react-native';
import { beansAmount, DEFAULT_PRICING_CATALOG, MARKET_CATEGORIES, PRICING_CATEGORIES, WAY_BACK_WORDS, pseudoLocalise, setLanguage, type UiLang } from '@beanpool/core';
import { LanguageProvider, DrawnInLanguage } from '../../components/LanguageProvider';
import { LanguagePickerSheet } from '../../components/LanguagePicker';
import { PricingGuideModal } from '../../components/PricingGuideModal';
import { CreditBar } from '../../components/CreditBar';
import { RepaymentCard } from '../../components/RepaymentCard';
import { PayCommonsRow } from '../../components/PayCommonsRow';
import PayCommonsScreen from '../../app/pay-commons';
import GroupInviteLanding from '../../app/group/[id]';
import { HelpSheet } from '../../components/HelpSheet';
import { OneWayBackCard, ONE_WAY_BACK_LINES } from '../../components/OneWayBackCard';
import { GLOBAL_NODE_URL } from '../global-node-url';
import { SavedNodePicker } from '../../components/SavedNodePicker';
import { SyncStatus } from '../../components/SyncStatus';
import { beansWords, linkLeftWords, paidWords, payConfirmWords, repaymentBannerWords, repaymentLineWords, REPAYMENT_LINES } from '../../components/repayment-lines';
import { DEBT_UNREACHABLE, PAY_REFUSED_UNSAID, PAY_UNANSWERED_RETRY, REPAYMENT_COPY, debtBeans } from '../names-debts';
import { ONE_WAY_BACK_TEXT } from '../one-way-back';
import { lightColors } from '../../constants/colors';
import { bypassing, bracketed, unfit } from './profile-events-words-harness';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    alerts.said.length = 0;
    alerts.buttons = [];
    shared.messages.length = 0;
    nav.params = {};
    nav.pushed.length = 0;
    store.map.clear();
    store.map.set('beanpool_anchor_url', 'https://mullum.example');
    debt.repayment = null;
    debt.pay = { ok: true, value: { transactionId: 'tx-42', amount_c: 1250 } };
    grp.group = undefined;
    grp.members = [];
    grp.error = null;
    grp.joinError = null;
    grp.left = [];
    grp.leaveGate = null;
    // The global community's 12-words door: the one place its card says "one way back" (DESIGN-home-default-fable.md §2.5).
    oneWay.record = { url: GLOBAL_NODE_URL, joinedAt: Date.now() - 86_400_000, done: null };
    oneWay.vault = false;
    globalThis.fetch = vi.fn(async () => { throw new TypeError('offline'); }) as typeof fetch;
});
afterEach(() => { act(() => root.unmount()); host.remove(); setLanguage('en'); });

const settle = async (n = 8) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
/** Until something is drawn: Home's card asks its keepers first, which takes a busy machine more turns than {@link settle} gives. */
const drawn = async () => { for (let i = 0; i < 500 && !host.textContent; i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); }); };
async function renderIn(lang: UiLang, element: unknown) {
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: lang }, element as any) as any); });
    await settle();
}
const xx = (s: string) => pseudoLocalise(s);
const byLabel = (shown: string) => host.querySelector(`[aria-label="${shown.replace(/"/g, '\\"')}"]`);
const buttonReading = (shown: string) => Array.from(host.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes(shown)) ?? null;
const click = async (el: Element | null | undefined, what: string) => {
    expect(el, what).toBeTruthy();
    await act(async () => { (el as HTMLElement).click(); });
    await settle(6);
};
const type = async (el: Element | null | undefined, text: string) => {
    expect(el).toBeTruthy();
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el as HTMLInputElement, text);
        (el as HTMLInputElement).dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle(2);
};
const widenBoxes = async (width: number) => {
    await act(async () => { for (const l of boxes.layouts) l.current?.({ nativeEvent: { layout: { x: 0, y: 0, width, height: 40 } } }); });
    await settle(2);
};
const pressAlert = async (shown: string) => {
    const b = alerts.buttons.find((x) => x.text === shown);
    expect(b, shown).toBeTruthy();
    await act(async () => { await b!.onPress?.(); });
    await settle();
};

/**
 * Words someone else wrote that the guide shows as written: none of the catalog's own (core pricingItemWords draws each
 * through t(), sweep B18 T4), so a catalog name, description, season hint or unit left in English fails `bypassing`.
 */
const CATALOG: string[] = [];

/** The guide opens on tiles: a category's page is behind its tile, and back behind the header's arrow. */
const tile = (lang: 'en' | 'xx', id: string) => {
    const name = MARKET_CATEGORIES.find((c) => c.id === id)!.short;
    return byLabel(lang === 'xx' ? xx(name) : name);
};
const openCategory = (lang: 'en' | 'xx', id: string) => click(tile(lang, id), id);
const back = (lang: 'en' | 'xx' = 'en') => click(byLabel(lang === 'xx' ? xx('All Categories') : 'All Categories'), 'back');
const rows = () => Array.from(host.querySelectorAll('[data-testid^="pricing-row-"]'));
const row = (id: string) => host.querySelector(`[data-testid="pricing-row-${id}"]`);

describe('the Community Pricing Guide opens on the categories (design SM8)', () => {
    const guide = (props: Record<string, unknown> = {}) => createElement(PricingGuideModal, { isOpen: true, onClose() {}, ...props });

    it('17 category tiles and no items', async () => {
        await renderIn('en', guide());
        for (const c of MARKET_CATEGORIES) expect(tile('en', c.id), c.id).not.toBeNull();
        expect(rows()).toHaveLength(0);
    });

    it('every item of the catalog is on exactly one category\'s page, at its price and unit, under the category\'s full name', async () => {
        await renderIn('en', guide());
        const seen: string[] = [];
        for (const c of MARKET_CATEGORIES) {
            await openCategory('en', c.id);
            expect(host.querySelector('[role="heading"]')!.textContent).toBe(`${c.emoji} ${c.full}`);
            for (const el of rows()) {
                const id = el.getAttribute('data-testid')!.slice('pricing-row-'.length);
                const item = DEFAULT_PRICING_CATALOG.find((i) => i.id === id)!;
                seen.push(id);
                expect(item.category, id).toBe(c.id);
                expect(el.textContent, id).toContain(item.name);
                expect(el.querySelector(`[aria-label="${item.priceBeans} Beans"]`), id).not.toBeNull();
                expect(el.textContent, id).toContain(`/${item.unit}`);
                expect(el.querySelector('[data-lines]'), `${id}: no line limit cuts a name`).toBeNull();
            }
            await back();
        }
        expect(seen.sort()).toEqual(DEFAULT_PRICING_CATALOG.map((i) => i.id).sort());
    });

    it('a search looks through every category; an item of no known category is under General', async () => {
        const salad = DEFAULT_PRICING_CATALOG.find((i) => i.id === 'fp-007')!;
        const odd = { ...salad, id: 'custom-1', name: 'Odd one', category: 'from-another-age' };
        globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ items: [salad, odd] }) })) as unknown as typeof fetch;
        await renderIn('en', guide());
        await openCategory('en', 'general');
        expect(rows().map((r) => r.getAttribute('data-testid'))).toEqual(['pricing-row-custom-1']);
        await type(host.querySelector('[placeholder="Search"]'), salad.name.slice(0, 8));
        expect(row('fp-007')).not.toBeNull();
        await type(host.querySelector('[placeholder="Search"]'), '');
        expect(row('custom-1'), 'the page the search started from').not.toBeNull();
    });

    it('a category with nothing in it says so', async () => {
        await renderIn('en', guide());
        await openCategory('en', 'mindset');
        expect(rows()).toHaveLength(0);
        expect(host.textContent).toContain('Nothing to show now');
    });

    it('read-only, a tap on a row shows its description; picking for an Offer, it picks', async () => {
        const first = DEFAULT_PRICING_CATALOG[0] as any;
        await renderIn('en', guide());
        await openCategory('en', first.category);
        expect(host.textContent).not.toContain(first.description);
        const words = () => row(first.id)!.querySelector('button:not([aria-label]):not([data-testid])');
        const picture = () => row(first.id)!.querySelector(`[data-testid="pricing-picture-${first.id}"]`);
        await click(words(), 'the row');
        expect(host.textContent).toContain(first.description);
        await click(picture(), 'its picture');
        expect(host.textContent, 'the picture does what the row does').not.toContain(first.description);

        const picked = vi.fn();
        await renderIn('en', guide({ onSelectOfferItem: picked, key: 'offer' }));
        await openCategory('en', first.category);
        // By the attribute itself: jsdom's selector engine misses a label holding the bean.
        const select = Array.from(host.querySelectorAll('button')).find((b) => b.getAttribute('aria-label') === `Select ${first.name} for ${beansAmount(Math.round(first.priceBeans * 100))}`);
        await click(select, 'the row');
        expect(picked).toHaveBeenCalledWith(expect.objectContaining({ id: first.id }), first.priceBeans);
        await click(picture(), 'its picture');
        expect(picked, 'the picture picks too').toHaveBeenCalledTimes(2);
        expect(picked.mock.calls[1]).toEqual(picked.mock.calls[0]);
    });

    it("Android's Back goes a step at a time; an iPhone's sheet pulled down closes from anywhere", async () => {
        const { Platform } = await import('react-native');
        const was = Platform.OS;
        const pull = async () => { await act(async () => { sheets.close!(); }); await settle(2); };
        try {
            for (const os of ['android', 'ios'] as const) {
                Platform.OS = os;
                const closed = vi.fn();
                await renderIn('en', guide({ onClose: closed, key: os }));
                await openCategory('en', 'food');
                await type(host.querySelector('[placeholder="Search"]'), 'bread');
                await pull();
                if (os === 'ios') { expect(closed, os).toHaveBeenCalledTimes(1); continue; }
                expect(closed, 'the search first').not.toHaveBeenCalled();
                await pull();
                expect(closed, 'then the tiles').not.toHaveBeenCalled();
                expect(tile('en', 'food')).not.toBeNull();
                await pull();
                expect(closed, 'then out').toHaveBeenCalledTimes(1);
            }
        } finally { Platform.OS = was; }
    });

    it('opened again, it is back on the tiles', async () => {
        await renderIn('en', guide());
        await openCategory('en', 'food');
        expect(rows().length).toBeGreaterThan(0);
        await renderIn('en', guide({ isOpen: false }));
        await renderIn('en', guide());
        expect(tile('en', 'food')).not.toBeNull();
        expect(rows()).toHaveLength(0);
    });
});

describe('the Community Pricing Guide in the pseudo-locale', () => {
    it('the header, the count, the search, the category tiles, the tip, the items\' labels and the report sheet', async () => {
        await renderIn('xx', createElement(PricingGuideModal, { isOpen: true, onClose() {}, onSelectOfferItem() {} }));
        expect(host.textContent).toContain(xx('💡 Community Pricing Guide'));
        expect(host.textContent).toContain(xx('{n} items & services benchmarked').replace('{n}', String(DEFAULT_PRICING_CATALOG.length)));
        // The search box on its one line: the short words in the room a 320 dp phone gives it, the long ones where the box
        // has room for them (utils/words-that-fit.ts); both in the member's language.
        expect(host.querySelector(`[placeholder="${xx('Search')}"]`)).not.toBeNull();
        expect(host.querySelector(`[placeholder="${xx('Search produce, services, trades...')}"]`)).toBeNull();
        await widenBoxes(800);
        expect(host.querySelector(`[placeholder="${xx('Search produce, services, trades...')}"]`)).not.toBeNull();
        expect(host.querySelector(`[placeholder="${xx('Search')}"]`)).toBeNull();
        expect(host.textContent).toContain(xx('Tap any item to auto-fill your offer listing with community price estimates.'));
        for (const c of MARKET_CATEGORIES) expect(tile('xx', c.id), c.id).not.toBeNull();
        expect(bypassing(host, CATALOG, alerts.said)).toEqual([]);
        const first = DEFAULT_PRICING_CATALOG[0] as any;
        await openCategory('xx', first.category);
        const heading = PRICING_CATEGORIES.find((c) => c.id === first.category)!;
        expect(host.textContent).toContain(xx('{emoji} {name}').replace('{emoji}', heading.emoji).replace('{name}', xx(heading.label)));
        expect(host.textContent).toContain(xx(first.name));
        expect(row(first.id)!.querySelector(`[data-hint="${xx(first.description)}"]`), 'the description, read out').not.toBeNull();
        expect(byLabel(xx('Report price estimate for {name}').replace('{name}', xx(first.name)))).not.toBeNull();
        expect(bypassing(host, CATALOG, alerts.said)).toEqual([]);
        await click(byLabel(xx('Report price estimate for {name}').replace('{name}', xx(first.name))), 'Report');
        expect(host.textContent).toContain(xx('🚩 Report Price: {name}').replace('{name}', xx(first.name)));
        expect(host.textContent).toContain(xx('📈 Too High'));
        expect(host.textContent).toContain(xx('Submit Feedback'));
        expect(bypassing(host, CATALOG, alerts.said)).toEqual([]);
    });

    it('a picture newer than Android 8: that phone draws the catalog\'s own, a newer phone the one the community sent', async () => {
        const salad = DEFAULT_PRICING_CATALOG.find((i) => i.id === 'fp-007')!;
        globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ items: [{ ...salad, emoji: '🥬' }] }) })) as unknown as typeof fetch;
        const phone = Platform as unknown as { OS: string; Version: unknown };
        const was = { OS: phone.OS, Version: phone.Version };
        try {
            for (const [api, drawn, not] of [[26, salad.emoji, '🥬'], [34, '🥬', salad.emoji]] as const) {
                Object.assign(phone, { OS: 'android', Version: api });
                await renderIn('en', createElement(PricingGuideModal, { isOpen: true, onClose() {}, key: api }));
                await openCategory('en', 'food');
                expect(host.textContent, `Android API ${api}`).toContain(salad.name);
                expect(host.textContent, `Android API ${api}`).toContain(drawn);
                expect(host.textContent, `Android API ${api}`).not.toContain(not);
            }
        } finally { Object.assign(phone, was); }
    });

    it('the price is said in Beans: the bean is a picture a screen reader skips, and the row has no label of its own here', async () => {
        const salad = DEFAULT_PRICING_CATALOG.find((i) => i.id === 'fp-007')!;
        const hour = { ...salad, id: 'custom-1', name: 'One thing', priceBeans: 1 };
        globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ items: [salad, hour] }) })) as unknown as typeof fetch;
        await renderIn('en', createElement(PricingGuideModal, { isOpen: true, onClose() {} }));
        await openCategory('en', 'food');
        expect(byLabel(`${salad.priceBeans} Beans`)).not.toBeNull();
        expect(byLabel('1 Bean')).not.toBeNull();
    });

    it('a search with no matches', async () => {
        await renderIn('xx', createElement(PricingGuideModal, { isOpen: true, onClose() {} }));
        expect(host.textContent).toContain(xx('Community estimates based on local marketplace trades and seasonal averages.'));
        // The box as a 320 dp phone draws it: its short words.
        await type(host.querySelector(`[placeholder="${xx('Search')}"]`), 'zzzz');
        expect(host.textContent).toContain(xx('No items match "{query}"').replace('{query}', 'zzzz'));
        expect(bypassing(host, [...CATALOG, 'zzzz'], alerts.said)).toEqual([]);
    });
});

describe('the credit card in the pseudo-locale, and its English word for word (slice R1: the words are core\'s)', () => {
    const bar = (answer: Record<string, unknown>) => createElement(CreditBar, { colors: lightColors, set: 'light', answer } as any);

    it('the headline, the sentence, the label, the marks, the note and the parts line', async () => {
        // Whole hundredths of a Bean, as the node sends them (balance_c …): 12.50 Beans held, a line of 100 of which one
        // live Offer opens 25.
        await renderIn('xx', bar({ balance_c: 1250, floor_c: -10000, usableFloor_c: -2500, liveOffers: 1, knownGrant_c: 0, earnedCredit_c: 10000 }));
        expect(host.querySelector('[data-testid="credit-bar-label"]')!.textContent).toBe(xx('{amount} Beans').replace('{amount}', '+12.50'));
        for (const english of ['your limit', 'balanced', 'fee starts']) expect(host.textContent, english).toContain(xx(english));
        for (const old of ['sweet spot', 'fee-free', '← carry credit', 'hold credit →']) expect(host.textContent, old).not.toContain(old);
        expect(bypassing(host)).toEqual([]);
    });

    it('in English: the sentences of core, the closed part and its note', async () => {
        await renderIn('en', bar({ balance_c: -1000, floor_c: -10000, usableFloor_c: -2500, liveOffers: 1, knownGrant_c: 0, earnedCredit_c: 10000 }));
        expect(host.querySelector('[data-testid="credit-headline"]')!.textContent).toBe('You owe 10 Beans');
        expect(host.querySelector('[data-testid="credit-sentence"]')!.textContent).toBe('You can spend 15 more: your live Offer opens 25 of your 100 credit line.');
        expect(host.querySelector('[data-testid="credit-note"]')!.textContent).toBe('🔒75 is closed for now. One more live Offer opens all of it.');
        act(() => root.unmount());
        root = createRoot(host);
        await renderIn('en', bar({ balance_c: 0, floor_c: -10000, usableFloor_c: 0, liveOffers: 0, knownGrant_c: 0, earnedCredit_c: 10000 }));
        expect(host.querySelector('[data-testid="credit-note"]')!.textContent).toBe('🔒Your 100 credit line is asleep. Post one Offer and all of it opens.');
        expect(host.querySelector('[data-testid="credit-bar-label"]')!.textContent).toBe('0 Beans');
        expect(bracketed(host)).toBe(0);
    });
});

describe('Pay the Commons and the repayment card in the pseudo-locale', () => {
    it('the form, a bad amount, the question before paying, the payment and its reference', async () => {
        await renderIn('xx', createElement(PayCommonsScreen));
        expect(host.textContent).toContain(xx(REPAYMENT_LINES.payTitle));
        expect(host.textContent).toContain(xx(REPAYMENT_LINES.payIntro));
        expect(host.textContent).toContain(xx('BEANS'));
        expect(host.querySelector(`[placeholder="${xx('For example {amount}').replace('{amount}', '12.50')}"]`)).not.toBeNull();
        expect(byLabel(xx('The pay-back code an admin gave you'))).not.toBeNull();
        expect(bypassing(host, [], alerts.said)).toEqual([]);
        await click(buttonReading(xx(REPAYMENT_LINES.payTitle)), 'Pay the Commons');
        expect(host.textContent).toContain(xx(REPAYMENT_COPY.badAmount));
        await type(byLabel(xx('How many Beans')), '12.50');
        await click(buttonReading(xx(REPAYMENT_LINES.payTitle)), 'Pay the Commons');
        expect(alerts.said).toEqual([xx(REPAYMENT_LINES.payTitle), xx('Pay {amount} to the Commons? This can’t be undone.').replace('{amount}', xx('{amount} Beans').replace('{amount}', '12.50')), xx('Cancel'), xx('Pay')]);
        await pressAlert(xx('Pay'));
        expect(host.textContent).toContain(xx('Paid {amount} to the Commons.').replace('{amount}', xx('{amount} Beans').replace('{amount}', '12.50')));
        await click(buttonReading(xx('Share the reference')), 'Share');
        expect(shared.messages).toEqual([xx('My payment to the Commons: {ref}').replace('{ref}', 'tx-42')]);
        expect(bypassing(host, ['tx-42'], alerts.said)).toEqual([]);
    });

    it('a lost answer, kept for Try again', async () => {
        debt.pay = { ok: false, status: 0, message: '' };
        await renderIn('xx', createElement(PayCommonsScreen));
        await type(byLabel(xx('How many Beans')), '5');
        await click(buttonReading(xx(REPAYMENT_LINES.payTitle)), 'Pay the Commons');
        await pressAlert(xx('Pay'));
        expect(host.textContent).toContain(xx(PAY_UNANSWERED_RETRY));
        expect(buttonReading(xx('Try again'))).not.toBeNull();
        expect(bypassing(host, [], alerts.said)).toEqual([]);
    });

    it("a refusal without the node's words (a proxy's 429 page): nothing was paid, in the member's language", async () => {
        // What payTheCommons answers a wordless 429 (names-debts.test.ts holds it to that): not unanswered, so no Try again.
        debt.pay = { ok: false, status: 429, message: PAY_REFUSED_UNSAID };
        await renderIn('xx', createElement(PayCommonsScreen));
        await type(byLabel(xx('How many Beans')), '5');
        await click(buttonReading(xx(REPAYMENT_LINES.payTitle)), 'Pay the Commons');
        await pressAlert(xx('Pay'));
        expect(host.textContent).toContain(xx(PAY_REFUSED_UNSAID));
        expect(host.textContent).not.toContain(PAY_REFUSED_UNSAID);
        expect(buttonReading(xx('Try again'))).toBeNull();
        expect(bypassing(host, [], alerts.said)).toEqual([]);
    });

    it('the repayment card: what is left, and the way to pay', async () => {
        // The node's figures are whole hundredths: 200 Beans owed, 50 repaid, 150 left.
        debt.repayment = { amount_c: 20000, repaid_c: 5000, left_c: 15000, debtId: 'a'.repeat(32) };
        await renderIn('xx', createElement(RepaymentCard));
        expect(host.textContent).toContain(repaymentBannerWords({ amount_c: 20000, left_c: 15000 }));
        expect(host.textContent).toContain(xx('{amount} Beans').replace('{amount}', '150'));
        expect(host.textContent).toMatch(/^\[/);
        // Credit bar R3: the notice holds one real button, Pay back now.
        expect(buttonReading(xx(REPAYMENT_LINES.payBackNow))).not.toBeNull();
        expect(buttonReading(xx(REPAYMENT_LINES.payTitle))).toBeNull();
        expect(bypassing(host)).toEqual([]);
    });

    it('no debt: the card above the tabs draws nothing; the Wallet\'s row is Pay the Commons with its line', async () => {
        debt.repayment = null;
        await renderIn('xx', createElement(RepaymentCard));
        expect(host.textContent).toBe('');
        expect(host.querySelector('button')).toBeNull();
        await renderIn('xx', createElement(PayCommonsRow));
        expect(buttonReading(xx(REPAYMENT_LINES.payTitle))).not.toBeNull();
        expect(host.textContent).toContain(xx(REPAYMENT_LINES.payRowLine));
        expect(host.querySelector(`[data-hint="${xx(REPAYMENT_LINES.payRowLine)}"]`)).not.toBeNull();
        expect(bypassing(host)).toEqual([]);
    });

    it("the sentences are names-debts.ts's, word for word in English, for every variant", () => {
        // Whole hundredths of a Bean (core debtBeans): 0.50, 1, 12, 12.50, 300 and 1,234.56 Beans, and one hundredth.
        for (const n of [50, 100, 1200, 1250, 30000, 123456, 1]) expect(beansWords(n), String(n)).toBe(debtBeans(n));
        expect([1, 4925, 50000].map(beansWords)).toEqual(['0.01 Beans', '49.25 Beans', '500 Beans']);
        const r = { amount_c: 20000, repaid_c: 0, left_c: 20000, debtId: 'x' };
        expect(repaymentBannerWords(r)).toBe(REPAYMENT_COPY.banner(r));
        expect(linkLeftWords(30000)).toBe(REPAYMENT_COPY.linkLeft(30000));
        expect(String(REPAYMENT_LINES.payTitle)).toBe(REPAYMENT_COPY.payTitle);
        expect(String(REPAYMENT_LINES.payIntro)).toBe(REPAYMENT_COPY.payIntro);
        for (const forDebt of [false, true]) {
            for (const sharedLeft of [null, 8000]) {
                for (const openDebt of [false, true]) {
                    expect(payConfirmWords(20000, forDebt, sharedLeft, openDebt), `${forDebt} ${sharedLeft} ${openDebt}`).toBe(REPAYMENT_COPY.payConfirm(20000, forDebt, sharedLeft, openDebt));
                }
            }
        }
        for (const forDebt of [false, true]) {
            for (const answer of [{}, { settled: true }, { leftAfter_c: 4000 }]) {
                for (const openDebt of [false, true]) {
                    expect(paidWords(20000, 'tx-9', forDebt, answer, openDebt), `${forDebt} ${JSON.stringify(answer)} ${openDebt}`).toBe(REPAYMENT_COPY.paid(20000, 'tx-9', forDebt, answer, openDebt));
                }
            }
        }
        for (const s of [DEBT_UNREACHABLE, PAY_UNANSWERED_RETRY, PAY_REFUSED_UNSAID, REPAYMENT_COPY.badAmount, REPAYMENT_COPY.badCode]) {
            expect(repaymentLineWords(s)).toBe(s);
            setLanguage('xx');
            expect(repaymentLineWords(s)).toMatch(/^\[.*\]$/s);
            setLanguage('en');
        }
        expect(repaymentLineWords('The Commons is closed today.')).toBe('The Commons is closed today.');
    });
});

describe("a group's invite landing in the pseudo-locale", () => {
    const GROUP = { id: 'g1', name: 'Seed Savers', category: 'garden', joinPolicy: 'invite_only', memberCount: 4, viewerStatus: 'invited',
        description: 'We swap seeds every spring.', viewerInvitedBy: { pubkey: '1'.repeat(64), callsign: 'Rosa', avatarUrl: null } };
    const MEMBERS = ['Rosa', 'Kofi', 'Ana', 'Lee'].map((callsign, i) => ({ memberPubkey: String(i + 1).repeat(64), callsign, role: i === 0 ? 'convenor' : 'member', avatarUrl: null }));
    const WRITTEN = ['Seed Savers', 'We swap seeds every spring.', 'Rosa', 'Kofi', 'Ana', 'Lee'];

    it('invited: who asked, the facts, the members and the convenor, the notice, Join, Not now', async () => {
        nav.params = { id: 'g1', invited: '1' };
        grp.group = GROUP;
        grp.members = MEMBERS;
        await renderIn('xx', createElement(GroupInviteLanding));
        expect(host.textContent).toContain(xx('**{name}** invited you to join').replace(/\*\*/g, '').replace('{name}', 'Rosa'));
        expect(host.textContent).toContain(xx("The group chat is visible to its members and this node's operator. Private things belong in a direct message."));
        expect(host.textContent).toContain(xx('Not now'));
        expect(bypassing(host, WRITTEN, alerts.said)).toEqual([]);
    });

    it("a join the node refused without its words, or the group's keys couldn't be read: the phone's sentences worded, the node's as given", async () => {
        nav.params = { id: 'g1', invited: '1' };
        grp.group = GROUP;
        grp.members = MEMBERS;
        await renderIn('xx', createElement(GroupInviteLanding));
        const cases: Array<[string, string]> = [
            ['The node answered 502.', xx('The node answered {status}.').replace('{status}', '502')],
            ["This phone couldn't check who is in this group just now. Nothing was sent; try again in a moment.",
                xx("This phone couldn't check who is in this group just now. Nothing was sent; try again in a moment.")],
            ['This node is serving an older key than one this app already holds.', xx('This node is serving an older key than one this app already holds.')],
            ['This group is full.', 'This group is full.'],
        ];
        for (const [thrown, body] of cases) {
            grp.joinError = new Error(thrown);
            alerts.said.length = 0;
            await click(byLabel(xx('Join the group')), 'Join the group');
            expect(alerts.said, thrown).toEqual([xx('Could not join'), body]);
        }
        expect(bypassing(host, WRITTEN, alerts.said.slice(0, -1))).toEqual([]);
    });

    it('an open invitation can be declined: asked once in words, then the member\'s own row goes and the landing closes', async () => {
        nav.params = { id: 'g1', invited: '1' };
        grp.group = GROUP;
        grp.members = MEMBERS;
        await renderIn('xx', createElement(GroupInviteLanding));
        const decline = host.querySelector('[data-testid="invite-landing-decline"]');
        expect(decline?.textContent).toBe(xx('Decline invitation'));
        await click(decline, 'Decline invitation');
        expect(alerts.said).toEqual([xx('Decline the invitation?'),
            xx('You will not join {name}. Whoever invited you can invite you again.').replace('{name}', 'Seed Savers'), xx('Cancel'), xx('Decline')]);
        expect(grp.left).toEqual([]);
        await act(async () => { await alerts.buttons.find(b => b.text === xx('Decline'))?.onPress?.(); });
        expect(grp.left).toEqual([['g1', who.identity.publicKey]]);
        expect(bypassing(host, WRITTEN, alerts.said)).toEqual([]);
        // Only an open invitation: a member's own landing (they are in) has no Decline.
        act(() => root.unmount());
        root = createRoot(host);
        grp.group = { ...GROUP, viewerStatus: 'active' };
        await renderIn('xx', createElement(GroupInviteLanding));
        expect(host.querySelector('[data-testid="invite-landing-decline"]')).toBeNull();
    });

    it('while a decline is on its way, Decline shows it and Join is only held, never shown as joining', async () => {
        nav.params = { id: 'g1', invited: '1' };
        grp.group = GROUP;
        grp.members = MEMBERS;
        let let_go!: () => void;
        grp.leaveGate = new Promise<void>((r) => { let_go = r; });
        await renderIn('xx', createElement(GroupInviteLanding));
        await click(host.querySelector('[data-testid="invite-landing-decline"]'), 'Decline invitation');
        let sent!: Promise<void>;
        await act(async () => { sent = Promise.resolve(alerts.buttons.find(b => b.text === xx('Decline'))?.onPress?.()).then(() => {}); });
        expect(grp.left).toEqual([['g1', who.identity.publicKey]]);
        const decline = host.querySelector('[data-testid="invite-landing-decline"]')!;
        const join = host.querySelector('[data-testid="invite-landing-join"]')!;
        // The spinner is on Decline, the button that was tapped; Join keeps its words and is held.
        expect(decline.querySelector('[data-spinner]')).not.toBeNull();
        expect(join.querySelector('[data-spinner]')).toBeNull();
        expect(join.textContent).not.toBe('');
        const { joinGroupApi } = await import('../db');
        const joinsBefore = vi.mocked(joinGroupApi).mock.calls.length;
        await act(async () => { (join as HTMLElement).click(); });
        expect(vi.mocked(joinGroupApi).mock.calls.length).toBe(joinsBefore);
        await act(async () => { let_go(); await sent; });
    });

    it('the states that are not the group: unreachable, unavailable, an invitation withdrawn', async () => {
        nav.params = { id: 'g1' };
        grp.error = new Error('');
        await renderIn('xx', createElement(GroupInviteLanding));
        expect(host.textContent).toContain(xx("Couldn't open this group"));
        expect(host.textContent).toContain(xx('Try again'));
        expect(bypassing(host, WRITTEN, alerts.said)).toEqual([]);
        act(() => root.unmount());
        root = createRoot(host);
        grp.error = null;
        grp.group = null;
        await renderIn('xx', createElement(GroupInviteLanding));
        expect(host.textContent).toContain(xx("This group isn't available"));
        expect(bypassing(host, WRITTEN, alerts.said)).toEqual([]);
        act(() => root.unmount());
        root = createRoot(host);
        nav.params = { id: 'g1', invited: '1' };
        grp.group = { ...GROUP, viewerStatus: null, viewerInvitedBy: null };
        await renderIn('xx', createElement(GroupInviteLanding));
        expect(host.textContent).toContain(xx('This invitation is no longer open'));
        expect(host.textContent).toContain(xx('{name} is invite only, and your invitation was withdrawn. Ask whoever invited you to invite you again.').replace('{name}', 'Seed Savers'));
        expect(bypassing(host, WRITTEN, alerts.said)).toEqual([]);
    });

    it('in English, word for word: the inviter in bold inside the sentence, the members, the convenor', async () => {
        nav.params = { id: 'g1', invited: '1' };
        grp.group = { ...GROUP, joinPolicy: 'open' };
        grp.members = MEMBERS;
        await renderIn('en', createElement(GroupInviteLanding));
        expect(host.textContent).toContain('Rosa invited you to join');
        expect(host.textContent).toMatch(/Rosa, Kofi, Ana and 1 more\nConvenor: /);
        expect(bracketed(host)).toBe(0);
    });

    it('at 320 dp with 1.3× text, nothing too wide; a language picked while it is open redraws it', async () => {
        nav.params = { id: 'g1', invited: '1' };
        grp.group = GROUP;
        grp.members = MEMBERS;
        await renderIn('xx', createElement(GroupInviteLanding));
        expect(unfit(host, 320 - 40, WRITTEN)).toEqual([]);
        act(() => root.unmount());
        root = createRoot(host);
        const fr = phoneCatalog('fr') as Record<string, unknown>;
        await act(async () => {
            root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'] },
                createElement(DrawnInLanguage, null, createElement(GroupInviteLanding)),
                createElement(LanguagePickerSheet, { visible: true, onClose() {} })) as any);
        });
        await settle();
        expect(byLabel('Close')).not.toBeNull();
        await click(host.querySelector('[data-testid="language-fr"]'), 'Français');
        await settle();
        expect(typeof fr.Close).toBe('string');
        expect(byLabel(fr.Close as string)).not.toBeNull();
        expect(host.textContent).toContain(fr['Not now'] as string);
    });
});

describe('the small ones in the pseudo-locale', () => {
    it('the "?" sheet: its stand-in title, Close, and its rows (the guide\'s words are its own)', async () => {
        await renderIn('xx', createElement(HelpSheet, {
            visible: true, sheet: { title: null, text: null, slug: 'market', section: null } as any, tourOpen: false, canTour: true, colors: lightColors,
            onReadPage() {}, onSearch() {}, onTour() {}, onClose() {},
        }));
        expect(host.textContent).toContain(xx('Help'));
        expect(byLabel(xx('Close help'))).not.toBeNull();
        expect(host.textContent).toContain(xx('Read the guide page ›'));
        expect(host.textContent).toContain(xx('Search the guide'));
        expect(host.textContent).toContain(xx('Take the tour again'));
        expect(bypassing(host)).toEqual([]);
    });

    it('"one way back", in Settings: the card and, on "Your way back in", the quiet line', async () => {
        await renderIn('xx', createElement(OneWayBackCard, { place: 'settings', colors: lightColors }));
        expect(host.textContent).toContain(xx(ONE_WAY_BACK_LINES.body));
        expect(byLabel(xx(ONE_WAY_BACK_LINES.body))).not.toBeNull();
        expect(host.textContent).toContain(xx(ONE_WAY_BACK_LINES.addSignIn));
        expect(host.querySelector(`[data-hint="${xx('Says you checked you still have your 12 words written down')}"]`)).not.toBeNull();
        expect(bypassing(host)).toEqual([]);
        act(() => root.unmount());
        root = createRoot(host);
        oneWay.record = { ...oneWay.record, done: 'checked' };
        await renderIn('xx', createElement(OneWayBackCard, { place: 'screen', colors: lightColors }));
        expect(host.textContent).toContain(xx('A sign-in can be a second way back, and it lifts the limits on new 12-words accounts.'));
        expect(bypassing(host)).toEqual([]);
    });

    it('a local community\'s 12-words door: the one sentence, its name for TalkBack the same, on Home with I still have my 12 words', async () => {
        oneWay.record = { url: 'https://mullum.example', joinedAt: Date.now() - 86_400_000, done: null };
        globalThis.fetch = nothingKept as typeof fetch;
        await renderIn('xx', createElement(OneWayBackCard, { place: 'landing', colors: lightColors }));
        await drawn();
        expect(host.textContent).toContain(xx(ONE_WAY_BACK_LINES.body));
        expect(byLabel(xx(ONE_WAY_BACK_LINES.body))).not.toBeNull();
        expect(host.textContent).toContain(xx(ONE_WAY_BACK_LINES.addSignIn));
        expect(host.textContent).toContain(xx(ONE_WAY_BACK_LINES.checked));
        expect(bypassing(host)).toEqual([]);
    });

    it('back at the first Beans (B1): the fact through t(), its amount in the Beans\' own words', async () => {
        oneWay.record = { url: 'https://riverside.example', joinedAt: Date.now() - 5 * 86_400_000, dismissedAt: Date.now() - 4 * 86_400_000, beansAt: Date.now() - 60_000 };
        globalThis.fetch = nothingKept as typeof fetch;
        await renderIn('xx', createElement(OneWayBackCard, { place: 'landing', colors: lightColors, toLose: { balance_c: 4000, holds: false } }));
        await drawn();
        const fact = xx(WAY_BACK_WORDS.beans).replace('{amount}', xx('{n} Beans').replace('{n}', '40'));
        expect(host.textContent).toContain(fact);
        expect(byLabel(fact)).not.toBeNull();
        expect(host.textContent).not.toContain(xx(ONE_WAY_BACK_LINES.body));
        expect(bypassing(host)).toEqual([]);
    });

    it('"one way back"\'s words are utils/one-way-back.ts\'s, word for word', () => {
        for (const k of Object.keys(ONE_WAY_BACK_TEXT) as Array<keyof typeof ONE_WAY_BACK_TEXT>) expect(String(ONE_WAY_BACK_LINES[k]), k).toBe(ONE_WAY_BACK_TEXT[k]);
        expect(Object.keys(ONE_WAY_BACK_LINES).sort()).toEqual(Object.keys(ONE_WAY_BACK_TEXT).sort());
    });

    it('the saved-communities picker\'s spoken row, and the sync badge', async () => {
        await renderIn('xx', createElement(SavedNodePicker, {
            nodes: [{ url: 'https://lismore.example', alias: 'Lismore Commons' }] as any, onPick() {}, label: xx('Your communities'), actionLabel: xx('Switch to'),
        }));
        expect(byLabel(xx('{action} {name}').replace('{action}', xx('Switch to')).replace('{name}', 'Lismore Commons'))).not.toBeNull();
        expect(bypassing(host, ['Lismore Commons', 'lismore.example'])).toEqual([]);
        act(() => root.unmount());
        root = createRoot(host);
        await renderIn('xx', createElement(SyncStatus));
        expect(host.textContent).toContain(xx('Online'));
        expect(host.querySelector('[aria-label]')!.getAttribute('aria-label')).toBe(xx('Sync status: Online, last synced {ago}').replace('{ago}', xx('{n}m ago').replace('{n}', '1')));
        expect(bypassing(host)).toEqual([]);
    });
});
