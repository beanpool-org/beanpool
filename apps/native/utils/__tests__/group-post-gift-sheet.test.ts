// @vitest-environment jsdom
/**
 * The group's Offer/Need form (app/group-post.tsx) at the Need door (DESIGN-credit-unlock-offer-fable.md §2.7, slice FO3; review
 * of #3432): a Need the node refuses until the member shares a first Offer shows the gift's sheet, drawn from the node's answer
 * (createPost keeps its `code` and `gift`), never an alert titled "Error Posting". Post my Offer opens the ideas, which come back
 * here after the Offer posts (`back`). Any other refusal is said as before, under "Error Posting".
 *
 * The screen is drawn for real; the sheets are stand-ins that show what they were given (their own drawing is
 * gift-card-320-render.test.ts's), and the sheet's rows are core's giftSpendSheet, read from the refusal.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { giftSpendSheet } from '@beanpool/core';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => {
    const el = (tag: string) => (props: Record<string, any>) => {
        const { children, onPress, accessibilityLabel, testID, placeholder, onChangeText, value } = props;
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (placeholder) attrs.placeholder = placeholder;
        if (onPress) attrs.onClick = () => onPress({ stopPropagation() {} });
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        return createElement(tag, attrs, children);
    };
    return {
        Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), TextInput: el('input'),
        ActivityIndicator: el('span'),
        Modal: ({ visible, children }: { visible: boolean; children?: unknown }) => (visible ? createElement('div', { 'data-modal': 'true' }, children as any) : null),
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {}, flatten: (s: unknown) => s },
        Alert: { alert() {} },
        Dimensions: { get: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }) },
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
vi.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: ({ children }: { children?: unknown }) => createElement('div', null, children as any), KeyboardAwareScrollView: ({ children }: { children?: unknown }) => createElement('div', null, children as any), KeyboardStickyView: ({ children }: { children?: unknown }) => createElement('div', null, children as any) }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children?: unknown }) => createElement('div', null, children as any), useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }) }));
vi.mock('expo-router', async () => {
    const { useEffect } = await import('react');
    return {
        router: { push() {}, back() {}, navigate() {} },
        useLocalSearchParams: () => ({ groupId: 'g1', groupName: 'Garden' }),
        ErrorBoundary: () => null,
        useFocusEffect: (cb: () => void | (() => void)) => useEffect(() => cb(), [cb]),
    };
});
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid', getRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: ({ name }: { name: string }) => createElement('span', { 'data-icon': name }) }));
const store = vi.hoisted(() => ({ map: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => store.map.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => { store.map.set(k, v); }),
        removeItem: vi.fn(async (k: string) => { store.map.delete(k); }),
    },
}));
const node = vi.hoisted(() => ({ refusal: null as unknown }));
vi.mock('../db', () => ({ createPost: vi.fn(async () => { if (node.refusal) throw node.refusal; return {}; }) }));
const alerts = vi.hoisted(() => ({ said: [] as Array<[string, string | undefined]> }));
vi.mock('../keyboard-alert', () => ({ Alert: { alert: (title: string, body?: string) => { alerts.said.push([title, body]); } } }));
vi.mock('../haptics', () => ({ hapticSuccess() {}, hapticWarning() {} }));
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: { publicKey: 'me', callsign: 'Sam' } }) }));
vi.mock('../../components/CategoryPickerSheet', () => ({ CategoryPickerSheet: () => null }));
vi.mock('../../components/PostPhotoRow', () => ({
    PostPhotoRow: ({ photos, onChange }: { photos: string[]; onChange: (next: string[]) => void }) =>
        createElement('button', { 'data-testid': 'add-photo', onClick: () => onChange([...photos, 'data:image/jpeg;base64,abc']) }, 'add photo'),
}));
// The sheets: what they were handed, and their two buttons. The ideas: whether they were opened, and with `back`.
const ideas = vi.hoisted(() => ({ opened: 0, args: [] as Array<Record<string, unknown>> }));
vi.mock('../../components/GiftSheets', () => ({
    useCommunityHere: () => 'Riverside',
    useGiftIdeas: (args: Record<string, unknown>) => { ideas.args.push(args); return { open: () => { ideas.opened++; }, sheet: null }; },
    GiftSpendSheetView: ({ sheet, onPost, onClose }: { sheet: { title: string | null; line: string; post: string; notNow: string } | null; onPost: () => void; onClose: () => void }) =>
        (sheet ? createElement('div', { 'data-testid': 'gift-spend-sheet' },
            createElement('span', { 'data-testid': 'gift-spend-title' }, sheet.title ?? ''),
            createElement('span', { 'data-testid': 'gift-spend-line' }, sheet.line),
            createElement('button', { 'data-testid': 'gift-spend-post', onClick: onPost }, sheet.post),
            createElement('button', { 'data-testid': 'gift-spend-not-now', onClick: onClose }, sheet.notNow)) : null),
}));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return {
        useTheme: () => ({ theme: 'light', colors: lightColors }),
        useStyles: (make: (t: { theme: string; colors: unknown }) => unknown) => make({ theme: 'light', colors: lightColors }),
    };
});

import GroupPostScreen from '../../app/group-post';

const NODE = 'https://riverside.example';
const MARTY = { pubkey: 'ab'.repeat(32), name: 'Marty' };
const GIFT = { held_c: 10_000, open: false, from: [MARTY], community: false };
const refusal = (code: string | undefined, message: string, gift?: unknown) => Object.assign(new Error(message), code ? { code } : {}, gift ? { gift } : {});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    store.map.clear();
    store.map.set('beanpool_anchor_url', NODE);
    store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile: 'local', features: { beans: true, escrow: true }, checkedAt: new Date().toISOString() } }));
    node.refusal = null;
    alerts.said = [];
    ideas.opened = 0;
    ideas.args = [];
    globalThis.fetch = vi.fn(async () => new Response('{}')) as typeof fetch;
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const byId = (id: string) => host.querySelector(`[data-testid="${id}"]`);
const click = async (el: Element | null) => { expect(el).toBeTruthy(); await act(async () => { (el as HTMLElement).click(); }); await settle(); };
const type = async (el: Element | null, text: string) => {
    expect(el).toBeTruthy();
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el as HTMLInputElement, text);
        (el as HTMLInputElement).dispatchEvent(new Event('input', { bubbles: true }));
    });
};
/** A Need written in the group's form (title, a photo, a price) and sent. */
async function postNeed() {
    await act(async () => { root.render(createElement(GroupPostScreen) as any); });
    await settle();
    await click(Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('Need')) ?? null);
    await type(host.querySelector('input[placeholder]'), 'Borrow a long ladder');
    await click(byId('add-photo'));
    const price = host.querySelector('input[placeholder="0"]');
    if (price) await type(price, '5');
    await click(Array.from(host.querySelectorAll('button')).find((b) => b.getAttribute('aria-label') === 'Post to Garden') ?? null);
}

describe('the group form at the Need door', () => {
    it('OFFER_FIRST: the gift\'s sheet (no title, the line as heading), never "Error Posting"; Post my Offer opens the ideas, back here after', async () => {
        node.refusal = refusal('OFFER_FIRST', 'Share one thing you could offer first.');
        await postNeed();
        expect(alerts.said.map(([title]) => title)).not.toContain('Error Posting');
        expect(alerts.said).toEqual([]);
        const want = giftSpendSheet(node.refusal, 'Riverside')!;
        expect(byId('gift-spend-sheet')).not.toBeNull();
        expect(byId('gift-spend-title')?.textContent).toBe('');
        expect(byId('gift-spend-line')?.textContent).toBe(want.line);
        await click(byId('gift-spend-post'));
        expect(byId('gift-spend-sheet')).toBeNull();
        expect(ideas.opened).toBe(1);
        expect(ideas.args.at(-1)).toMatchObject({ back: true, beans: true, me: 'me' });
        // The Need is still typed, for when the Offer has posted and the form is back.
        expect((host.querySelector('input[placeholder]') as HTMLInputElement).value).toBe('Borrow a long ladder');
    });

    it('GIFT_WAITING with the gift beside it: the sheet names the giver; the gift goes to the ideas for "Not sure? Ask Marty"; Not now closes it', async () => {
        node.refusal = refusal('GIFT_WAITING', 'Credit someone gave you waits for your first Offer.', GIFT);
        await postNeed();
        expect(alerts.said).toEqual([]);
        expect(byId('gift-spend-title')?.textContent).toBe(giftSpendSheet(node.refusal, 'Riverside')!.title);
        expect(byId('gift-spend-title')?.textContent).toContain('Marty');
        expect(ideas.args.at(-1)?.gift).toEqual(GIFT);
        await click(byId('gift-spend-not-now'));
        expect(byId('gift-spend-sheet')).toBeNull();
        expect(ideas.opened).toBe(0);
    });

    it('GIFT_WAITING with no giver to name: the node\'s sentence, with no "Error" over it', async () => {
        node.refusal = refusal('GIFT_WAITING', 'Credit someone gave you waits for your first Offer.');
        await postNeed();
        expect(byId('gift-spend-sheet')).toBeNull();
        expect(alerts.said).toEqual([['', 'Credit someone gave you waits for your first Offer.']]);
    });

    it('any other refusal: "Error Posting" with the node\'s words, as before', async () => {
        node.refusal = refusal(undefined, 'The group is closed.');
        await postNeed();
        expect(byId('gift-spend-sheet')).toBeNull();
        expect(alerts.said).toEqual([['Error Posting', 'The group is closed.']]);
    });
});
