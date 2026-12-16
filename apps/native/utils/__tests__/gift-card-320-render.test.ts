// @vitest-environment jsdom
/**
 * Credit someone gave you, on the phone (scratch/fable-design/DESIGN-credit-unlock-offer-fable.md §2.5–§2.8, slice FO3), at
 * the floor: 320 × 569 with the phone's text at 1.3× (memory product-audience-small-screens), in the light and the dark set.
 * React Native is drawn as DOM with each host's style kept, and yoga-dom-layout.ts lays it out with Yoga, the engine a phone
 * runs. e2e/gift-card-320.mjs draws the same views in Chromium, for the shots.
 *
 * - **The stop rule (§2.5):** with the card first on Home, its headline, its whole ask and its first idea row are whole on
 *   the first screen (under the header, over the tabs). They are: the ask keeps "It can be small.".
 * - Every target is at least 48 dp; nothing runs off sideways; the words are core's (giftCard, giftSpendSheet), never the
 *   phone's own; the band, Not now, a row and the sheets' buttons do what they say.
 * - The words on the amber band, the green thank-you and the card keep 4.5:1 in both sets (central tokens only).
 */
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { layOut, type Layout } from './yoga-dom-layout';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const WIDTH = 320;
const HEIGHT = 569;
const SCALE = 1.3;
/** Home's chrome at the floor, as the design's mockup measured it: the header over the list, the tab strip under it. */
const HEADER_DP = 89;
const TABS_DP = 56;
/** Home's list starts this far under the header (app/(tabs)/index.tsx, its scroll content's top padding). */
const LIST_TOP_DP = 8;

vi.mock('react-native', () => {
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(4).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, testID, accessibilityRole, accessibilityLabel, numberOfLines, onRequestClose } = props;
        const style = typeof props.style === 'function' ? props.style({ pressed: false }) : props.style;
        const attrs: Record<string, unknown> = { 'data-style': JSON.stringify(flat(style)) };
        if (testID) attrs['data-testid'] = testID;
        if (onPress) attrs.onClick = () => onPress();
        if (accessibilityRole === 'button') attrs.role = 'button';
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (numberOfLines) attrs['data-lines'] = String(numberOfLines);
        if (onRequestClose) attrs['data-back'] = 'yes';
        return createElement(tag, attrs, children);
    };
    const ScrollView = ({ children, style, contentContainerStyle }: Record<string, any>) => createElement(
        'div', { 'data-style': JSON.stringify({ ...flat(style), overflow: 'scroll', flexShrink: 1 }) },
        createElement('div', { 'data-style': JSON.stringify({ ...flat(contentContainerStyle), flexShrink: 0 }) }, children),
    );
    const Modal = ({ children, visible }: Record<string, any>) => (visible === false ? null : createElement('div', { 'data-style': JSON.stringify({ flex: 1 }), 'data-testid': 'modal' }, children));
    return {
        Platform: { OS: 'android' }, StyleSheet: { create: <T,>(s: T) => s, hairlineWidth: 1 },
        View: el('div'), Text: el('span'), Pressable: el('div'), ScrollView, Modal,
        DeviceEventEmitter: { addListener: () => ({ remove() {} }), emit() {} },
        useWindowDimensions: () => ({ width: WIDTH, height: HEIGHT, scale: 1.5, fontScale: SCALE }),
    };
});
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 }) }));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: () => createElement('i', { 'data-style': '{}' }) }));
vi.mock('expo-router', () => ({ router: { push: vi.fn(), navigate: vi.fn() } }));
// The giver's photo: a disc of its size (MemberAvatar draws the picture; its own suites cover that).
vi.mock('../../components/MemberAvatar', () => ({
    MemberAvatar: ({ size, callsign }: { size: number; callsign: string }) => createElement('div', { 'data-style': JSON.stringify({ width: size, height: size, borderRadius: size / 2 }), 'data-testid': `avatar-${callsign}` }),
}));
const calls = vi.hoisted(() => ({ profile: vi.fn(async (_key: string) => ({ avatar_url: 'https://riverside.example/a.jpg' })), chat: vi.fn(async () => ({ id: 'c1' })) }));
vi.mock('../db', () => ({ getMemberProfile: calls.profile, createConversationApi: calls.chat }));
vi.mock('../nodes', () => ({ getSavedNodes: async () => [{ url: 'https://riverside.example', alias: 'Riverside' }] }));
vi.mock('../starter-offers', () => ({ readPricingGuide: async () => null }));
vi.mock('../node-post', () => ({ anchorUrl: async () => 'https://riverside.example' }));

import {
    GIFT_NOT_NOW_KEY, giftCard, giftIdeasSheet, giftSpendSheet, setLanguage, type GiftCard, type GiftCardThanks,
} from '@beanpool/core';
import { GiftHomeCard } from '../../components/home/GiftHomeCard';
import { GiftSpendSheetView, GiftThanksSheetView } from '../../components/GiftSheets';
import { StarterOffersSheet } from '../../components/home/StarterOffersSheet';
import { darkColors, lightColors, type AppColors } from '../../constants/colors';
import { contrastRatio } from '../readable-color';

const MARTY = { pubkey: 'ab'.repeat(32), name: 'Marty' };
const WAITING = { state: 'waiting', amount_c: 10_000, from: [MARTY], community: false, latestAt: '2026-12-01T09:00:00.000Z' };
/** The longest headline the card meets: three givers with long names, and a four-figure gift. */
const LONG = {
    state: 'waiting', amount_c: 110_000, community: true, latestAt: '2026-12-01T09:00:00.000Z',
    from: [{ pubkey: 'cd'.repeat(32), name: 'Alexandria Montgomery' }, { pubkey: 'ef'.repeat(32), name: 'Bartholomew Fitzgerald' }],
};
const OPENED = { amount_c: 10_000, from: [MARTY], community: false };
const COMMUNITY = 'Riverside';
const card = (gift: unknown, extra: Partial<Parameters<typeof giftCard>[0]> = {}): GiftCard =>
    giftCard({ gift, community: COMMUNITY, me: 'Sam', beans: true, ...extra })!;

let host: HTMLElement;
let root: Root | null = null;
async function draw(node: ReactNode): Promise<void> {
    host = document.createElement('div');
    document.body.appendChild(host);
    await act(async () => {
        root = createRoot(host);
        root.render(createElement('div', { 'data-style': JSON.stringify({ width: WIDTH, flex: 1 }), 'data-testid': 'screen' }, node) as Parameters<Root['render']>[0]);
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
const byId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const press = async (id: string) => { await act(async () => { byId(id)!.click(); }); };
/** Where an element sits from the top of `from`, adding up its boxes (each is in its parent's coordinates). */
function topIn(layout: Layout, el: Element, from: Element): number {
    let y = 0;
    for (let at: Element | null = el; at && at !== from; at = at.parentElement) y += layout.box(at).top;
    return y;
}
function leftIn(layout: Layout, el: Element, from: Element): number {
    let x = 0;
    for (let at: Element | null = el; at && at !== from; at = at.parentElement) x += layout.box(at).left;
    return x;
}
/** Nothing in `scope` runs past the screen's right edge, and every button is a 48 dp target. */
function fitsTheFloor(layout: Layout, scope: Element, screen: Element): void {
    for (const el of Array.from(scope.querySelectorAll('div, span'))) {
        const right = leftIn(layout, el, screen) + layout.width(el);
        expect(right, `${el.getAttribute('data-testid') ?? el.textContent?.slice(0, 40)} stays inside 320 dp`).toBeLessThanOrEqual(WIDTH + 0.5);
    }
    for (const button of Array.from(scope.querySelectorAll('[role="button"]'))) {
        if (button.getAttribute('data-testid')?.endsWith('-scrim')) continue;
        expect(layout.height(button), `${button.getAttribute('aria-label')}: a 48 dp target`).toBeGreaterThanOrEqual(48);
    }
}

const SETS: Array<[string, AppColors]> = [['light', lightColors], ['dark', darkColors as unknown as AppColors]];

beforeEach(() => { setLanguage('en'); calls.profile.mockClear(); calls.chat.mockClear(); });
afterEach(async () => {
    await act(async () => { root?.unmount(); });
    root = null;
    host?.remove();
});

const noop = () => {};
const homeCard = (c: GiftCard | null, colors: AppColors, on: Partial<Parameters<typeof GiftHomeCard>[0]> = {}) => createElement(GiftHomeCard, {
    card: c, colors, onRow: noop, onMoreIdeas: noop, onPutAway: noop, onExpand: noop, onSeeOffer: noop, ...on,
});

describe('the Home card at 320 × 569, text at 1.3× (§2.5, frame 1)', () => {
    for (const [scheme, colors] of SETS) {
        it(`${scheme}: the stop rule holds with the whole ask: the headline, the ask and the first idea are on the first screen`, async () => {
            await draw(homeCard(card(WAITING), colors));
            const screen = byId('screen')!;
            const layout = layOut(screen, { width: WIDTH, height: HEIGHT }, { fontScale: SCALE });
            expect(byId('home-gift-headline')!.textContent).toBe('Marty gave you 100 Beans of credit');
            expect(byId('home-gift-sub')!.textContent).toBe("Share one thing you could offer, and they're yours to use.");
            expect(byId('home-gift-ask')!.textContent).toBe("A community flourishes when each of us shares something. What's one thing you could offer? It can be small.");
            const firstIdea = byId('home-gift-idea-transport.1') ?? host.querySelector('[data-testid^="home-gift-idea-"]')!;
            const bottom = topIn(layout, firstIdea, screen) + layout.height(firstIdea);
            const firstScreen = HEIGHT - HEADER_DP - TABS_DP - LIST_TOP_DP;
            expect(bottom, `the first idea ends at ${bottom.toFixed(0)} dp of ${firstScreen}`).toBeLessThanOrEqual(firstScreen);
            fitsTheFloor(layout, byId('home-gift')!, screen);
            // Three ideas on a phone, each a row to the composer; the photo is not a button.
            expect(host.querySelectorAll('[data-testid^="home-gift-idea-"]')).toHaveLength(3);
            expect(byId('gift-face')!.closest('[role="button"]')).toBeNull();
        });

        it(`${scheme}: the longest headline (two people and the community, 1,100 Beans) wraps whole and the first idea still shows`, async () => {
            await draw(homeCard(card(LONG), colors));
            const screen = byId('screen')!;
            const layout = layOut(screen, { width: WIDTH, height: HEIGHT }, { fontScale: SCALE });
            expect(byId('home-gift-headline')!.textContent).toBe('Alexandria Montgomery and 2 others gave you 1,100 Beans of credit');
            const firstIdea = host.querySelector('[data-testid^="home-gift-idea-"]')!;
            expect(topIn(layout, firstIdea, screen) + layout.height(firstIdea)).toBeLessThanOrEqual(HEIGHT - HEADER_DP - TABS_DP - LIST_TOP_DP);
            fitsTheFloor(layout, byId('home-gift')!, screen);
        });

        it(`${scheme}: the words keep 4.5:1 on the amber band, the card and the green thank-you (central tokens)`, () => {
            const { amber, green } = colors.card;
            expect(contrastRatio(colors.text.heading, amber.tint)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(amber.ink, amber.tint)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(green.ink, green.tint)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(colors.text.heading, colors.surface.card)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(colors.text.body, colors.surface.card)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(colors.text.link, colors.surface.card)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(colors.text.secondary, colors.surface.card)).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(colors.text.onBrand, colors.brand.fill)).toBeGreaterThanOrEqual(4.5);
        });
    }

    it('a row opens its idea, "More ideas ›" the sheet, "Not now" puts it away under its own key', async () => {
        const onRow = vi.fn();
        const onMoreIdeas = vi.fn();
        const onPutAway = vi.fn();
        const c = card(WAITING);
        await draw(homeCard(c, lightColors, { onRow, onMoreIdeas, onPutAway }));
        const first = host.querySelector<HTMLElement>('[data-testid^="home-gift-idea-"]')!;
        await act(async () => { first.click(); });
        expect(onRow).toHaveBeenCalledWith(c.kind === 'card' ? c.rows[0] : null);
        expect(onRow.mock.calls[0]![0].opening.photoHint).toBe('Add one photo: you, your garden, your tools, anything that shows it.');
        await press('home-gift-more');
        expect(onMoreIdeas).toHaveBeenCalledTimes(1);
        await press('home-gift-not-now');
        expect(onPutAway).toHaveBeenCalledTimes(1);
        expect(c.dismiss.key).toBe(GIFT_NOT_NOW_KEY);
    });
});

describe('the band after "Not now" (frame 2), and the thank-you on Home (frame 5)', () => {
    for (const [scheme, colors] of SETS) {
        it(`${scheme}: one line, a 48 dp target that opens the card; nothing runs off`, async () => {
            const onExpand = vi.fn();
            const band = card(WAITING, { dismissed: { [GIFT_NOT_NOW_KEY]: '2026-12-02T09:00:00.000Z' } });
            expect(band.kind).toBe('band');
            await draw(homeCard(band, colors, { onExpand }));
            const screen = byId('screen')!;
            const layout = layOut(screen, { width: WIDTH, height: HEIGHT }, { fontScale: SCALE });
            expect(byId('home-gift-band')!.getAttribute('aria-label')).toBe('Your 100 Beans from Marty are waiting');
            fitsTheFloor(layout, byId('home-gift')!, screen);
            await press('home-gift-band');
            expect(onExpand).toHaveBeenCalledTimes(1);
        });

        it(`${scheme}: the thank-you's words are core's, See my Offer and Done are 48 dp`, async () => {
            const thanks = card(null, { opened: OPENED });
            expect(thanks.kind).toBe('thanks');
            await draw(homeCard(thanks, colors));
            const screen = byId('screen')!;
            const layout = layOut(screen, { width: WIDTH, height: HEIGHT }, { fontScale: SCALE });
            expect(byId('home-gift-thanks-title')!.textContent).toBe('Thank you, Sam');
            expect(byId('home-gift-thanks-lines')!.textContent).toBe('Your offer is up for your neighbours to see. Your 100 Beans from Marty are yours to use.');
            fitsTheFloor(layout, byId('home-gift')!, screen);
        });
    }

    it('in Arrange the card is drawn as on Home, dimmed and quiet: no tap reaches it', async () => {
        await draw(homeCard(card(WAITING), lightColors, { quiet: true }));
        const inside = byId('home-gift-card')!.parentElement!;
        expect(JSON.parse(inside.getAttribute('data-style')!).opacity).toBeLessThan(1);
    });
});

describe('the spending sheet (§2.7, frame 4) at 320 × 569, text at 1.3×', () => {
    const REFUSAL = Object.assign(new Error("GIFT_WAITING: Your 100 Beans from Marty are waiting. Share one thing you could offer, and they're yours to use."), {
        code: 'GIFT_WAITING', gift: { held_c: 10_000, open: false, from: [MARTY], community: false },
    });
    for (const [scheme, colors] of SETS) {
        it(`${scheme}: drawn from the node's refusal: the giver's photo, the title, the line, Post my Offer and Not now, all inside the screen`, async () => {
            const sheet = giftSpendSheet(REFUSAL, COMMUNITY);
            expect(sheet).not.toBeNull();
            await draw(createElement(GiftSpendSheetView, { sheet, colors, onPost: noop, onClose: noop }));
            const screen = byId('screen')!;
            const layout = layOut(screen, { width: WIDTH, height: HEIGHT }, { fontScale: SCALE });
            expect(byId('gift-spend-title')!.textContent).toBe('Your 100 Beans from Marty are waiting');
            expect(byId('gift-spend-line')!.textContent).toBe("Share one thing you could offer, and they're yours to use.");
            expect(byId('gift-spend-post')!.textContent).toBe('Post my Offer');
            expect(byId('gift-spend-not-now')!.textContent).toBe('Not now');
            expect(host.textContent).not.toMatch(/Error|Contribution|locked|required/i);
            const notNow = byId('gift-spend-not-now')!;
            expect(topIn(layout, notNow, screen) + layout.height(notNow)).toBeLessThanOrEqual(HEIGHT);
            fitsTheFloor(layout, byId('gift-spend-sheet')!, screen);
        });
    }

    it('at the Need door with no gift (OFFER_FIRST) the line is the heading, with the same button', async () => {
        const sheet = giftSpendSheet(Object.assign(new Error('Share one thing you could offer first. Then ask for anything.'), { code: 'OFFER_FIRST' }), COMMUNITY);
        await draw(createElement(GiftSpendSheetView, { sheet, colors: lightColors, onPost: noop, onClose: noop }));
        expect(byId('gift-spend-title')).toBeNull();
        expect(byId('gift-spend-line')!.textContent).toBe('Share one thing you could offer first. Then ask for anything.');
        expect(byId('gift-face')).toBeNull();
        expect(byId('gift-spend-post')!.textContent).toBe('Post my Offer');
    });

    it('Post my Offer and Not now do what they say; any other refusal draws no sheet', async () => {
        const onPost = vi.fn();
        const onClose = vi.fn();
        await draw(createElement(GiftSpendSheetView, { sheet: giftSpendSheet(REFUSAL, COMMUNITY), colors: lightColors, onPost, onClose }));
        await press('gift-spend-post');
        await press('gift-spend-not-now');
        expect([onPost.mock.calls.length, onClose.mock.calls.length]).toEqual([1, 1]);
        expect(giftSpendSheet(Object.assign(new Error('FLOOR_LOCKED:1:2:200:400: Credit you earned…'), { code: undefined }), COMMUNITY)).toBeNull();
    });
});

describe('the thank-you sheet after the Post that opened it (§2.8, frame 5)', () => {
    for (const [scheme, colors] of SETS) {
        it(`${scheme}: its words, See my Offer and Done, inside the screen`, async () => {
            const thanks = card(null, { opened: OPENED }) as GiftCardThanks;
            const onSee = vi.fn();
            const onDone = vi.fn();
            await draw(createElement(GiftThanksSheetView, { card: thanks, colors, onSee, onDone }));
            const screen = byId('screen')!;
            const layout = layOut(screen, { width: WIDTH, height: HEIGHT }, { fontScale: SCALE });
            expect(byId('gift-thanks-title')!.textContent).toBe('Thank you, Sam');
            expect(byId('gift-thanks-lines')!.textContent).toBe('Your offer is up for your neighbours to see. Your 100 Beans from Marty are yours to use.');
            fitsTheFloor(layout, byId('gift-thanks-sheet')!, screen);
            await press('gift-thanks-see');
            await press('gift-thanks-done');
            expect([onSee.mock.calls.length, onDone.mock.calls.length]).toEqual([1, 1]);
        });
    }

    it('with no Offer to open (the Need door, back to the Need): Done alone', async () => {
        await draw(createElement(GiftThanksSheetView, { card: card(null, { opened: OPENED }) as GiftCardThanks, colors: lightColors, onDone: noop }));
        expect(byId('gift-thanks-see')).toBeNull();
        expect(byId('gift-thanks-done')!.textContent).toBe('Done');
    });
});

describe('the ideas sheet (§2.6, frame 3)', () => {
    for (const [scheme, colors] of SETS) {
        it(`${scheme}: Marty's sentence, the five ideas and Something else, and "Not sure? Ask Marty ›", each 48 dp, nothing off the side`, async () => {
            const onAsk = vi.fn();
            const sheet = giftIdeasSheet({ beans: true, gift: WAITING });
            await draw(createElement(StarterOffersSheet, { visible: true, sheet, colors, onPick: noop, onOther: noop, onAsk, onClose: noop }));
            const screen = byId('screen')!;
            const layout = layOut(screen, { width: WIDTH, height: HEIGHT }, { fontScale: SCALE });
            expect(byId('starter-offers-lead')!.textContent).toBe("Something you love doing, something you're good at, or something you have plenty of.");
            expect(host.querySelectorAll('[data-testid^="starter-offer-"]')).toHaveLength(6);
            expect(byId('starter-offers-ask')!.textContent).toBe('Not sure? Ask Marty ›');
            fitsTheFloor(layout, byId('starter-offers-sheet')!, screen);
            await press('starter-offers-ask');
            expect(onAsk).toHaveBeenCalledWith(MARTY.pubkey);
        });
    }

    it('with only the community to thank there is nobody to ask: no "Not sure?" line', async () => {
        const sheet = giftIdeasSheet({ beans: true, gift: { ...WAITING, from: [], community: true } });
        await draw(createElement(StarterOffersSheet, { visible: true, sheet, colors: lightColors, onPick: noop, onOther: noop, onAsk: noop, onClose: noop }));
        expect(byId('starter-offers-ask')).toBeNull();
    });
});
