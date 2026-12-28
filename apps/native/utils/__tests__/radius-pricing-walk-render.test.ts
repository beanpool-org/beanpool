// @vitest-environment jsdom
/**
 * Small faults of the phone walks of app 1.4.12 (28 Dec), drawn for real with React Native's host components as plain tags:
 * the radius picker (Apply above Android's three-button bar, readable status icons), and the Pricing Guide (a matched
 * listing's picture is a path on the community; the price bracket's bean never lies over the price).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
import Module from 'node:module';
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const phone = vi.hoisted(() => ({ os: 'android', theme: 'light', bars: [] as string[], barsAtOpen: null as string[] | null, errors: {} as Record<string, () => void> }));
vi.mock('react-native', async () => {
    const native = (await import('./profile-events-words-harness')).nativeMock({ said: [], buttons: [] }, { styles: true }) as Record<string, any>;
    const Image = (props: Record<string, any>) => {
        if (props.testID) phone.errors[props.testID] = props.onError;
        return createElement('img', { 'data-testid': props.testID, 'data-uri': props.source?.uri });
    };
    const Modal = ({ visible, children }: { visible: boolean; children?: ReactNode }) => {
        // What the phone's bar held as the Modal first showed: an Android Modal copies it then, once.
        if (visible && phone.barsAtOpen === null) phone.barsAtOpen = [...phone.bars];
        return visible ? createElement('div', { 'data-modal': 'true' }, children) : null;
    };
    return {
        ...native, Image, Modal,
        Platform: { get OS() { return phone.os; }, select: (o: Record<string, unknown>) => o[phone.os] ?? o.default },
        StatusBar: {
            pushStackEntry: ({ barStyle }: { barStyle: string }) => { phone.bars.push(barStyle); return barStyle; },
            popStackEntry: (e: string) => { phone.bars.splice(phone.bars.lastIndexOf(e), 1); },
        },
    };
});
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return {
        useTheme: () => ({ theme: phone.theme, colors: lightColors }),
        useStyles: (make: (t: { theme: string; colors: unknown }) => unknown) => make({ theme: phone.theme, colors: lightColors }),
    };
});
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 24, bottom: 48, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children?: ReactNode }) => createElement('div', null, children),
}));
vi.mock('react-native-maps', () => ({ default: () => createElement('div'), Marker: () => null, Circle: () => null, PROVIDER_DEFAULT: null }));
vi.mock('@react-native-community/slider', () => ({ default: () => createElement('div') }));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: () => createElement('i') }));
vi.mock('expo-location', () => ({}));
vi.mock('expo-haptics', () => ({ selectionAsync: async () => {}, notificationAsync: async () => {}, NotificationFeedbackType: {} }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => 'https://riverside.example/', setItem: async () => {} } }));
vi.mock('../../components/useModalKeyboardLift', () => ({ useModalKeyboardLift: () => ({}) }));
vi.mock('../../components/useScrollFieldIntoView', () => ({ useScrollFieldIntoView: () => ({ scrollRef: { current: null }, scrollProps: {}, onFocusField: () => {} }) }));
vi.mock('../../components/InfoModal', () => ({
    InfoModal: ({ tabs }: { tabs: Array<{ id: string; content: ReactNode }> }) => createElement('div', null, tabs.map((x) => createElement('div', { key: x.id }, x.content))),
}));

import { DEFAULT_PRICING_CATALOG } from '@beanpool/core';
import { RadiusPickerModal } from '../../components/RadiusPickerModal';
import { PricingGuideModal } from '../../components/PricingGuideModal';
import { PricingInfoModal } from '../../components/info-content/PricingInfoModal';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    Object.assign(phone, { os: 'android', theme: 'light', barsAtOpen: null, errors: {} });
    phone.bars.length = 0;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const show = async (el: unknown) => { await act(async () => { root.render(el as any); }); await settle(); };
const styleOf = (el: Element) => JSON.parse(el.getAttribute('data-style') ?? '{}');
const radius = (visible = true) => createElement(RadiusPickerModal, { visible, initialRadius: 25, initialLat: -28.5, initialLng: 153.5, onApply() {}, onCancel() {}, onReset() {} });

describe('the radius picker on Android with a three-button bar', () => {
    it('keeps its bottom panel, and so Apply, clear of the bar', async () => {
        await show(radius());
        expect(styleOf(host.querySelector('[data-testid="radius-bottom-panel"]')!).paddingBottom).toBe(64);
    });

    it.each([['light', 'dark-content'], ['dark', 'light-content']])('in the %s look the bar is %s before the sheet shows, and is given back', async (theme, bar) => {
        phone.theme = theme;
        await show(radius());
        expect(phone.barsAtOpen).toEqual([bar]);
        await show(radius(false));
        expect(phone.bars).toEqual([]);
    });

    it('an iPhone keeps the bar of the screen behind its page sheet', async () => {
        phone.os = 'ios';
        await show(radius());
        expect(phone.barsAtOpen).toEqual([]);
    });
});

describe('the Pricing Guide', () => {
    const lemons = { ...DEFAULT_PRICING_CATALOG.find((i) => i.category === 'food')!, id: 'citrus', thumbnailUrl: '/api/marketplace/posts/p1/photos/0' };
    const guide = (isOpen: boolean) => createElement(PricingGuideModal, { isOpen, onClose() {} });
    const open = async () => {
        globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ items: [lemons] }), { status: 200 })) as typeof fetch;
        await show(guide(true));
        const tile = host.querySelector('[data-testid="pricing-tile-food"], [data-testid="category-tile-food"]') ?? Array.from(host.querySelectorAll('button')).find((b) => /Food/.test(b.getAttribute('aria-label') ?? b.textContent ?? ''));
        await act(async () => { (tile as HTMLElement).click(); });
        await settle();
    };

    it('shows the status icons dark in the light look', async () => {
        await open();
        expect(phone.barsAtOpen).toEqual(['dark-content']);
    });

    it('puts a matched listing\'s picture on the community\'s address', async () => {
        await open();
        expect(host.querySelector('[data-testid="pricing-thumb-citrus"]')!.getAttribute('data-uri')).toBe('https://riverside.example/api/marketplace/posts/p1/photos/0');
    });

    it('draws the item\'s own picture where that one won\'t load', async () => {
        await open();
        await act(async () => { phone.errors['pricing-thumb-citrus'](); });
        expect(host.querySelector('[data-testid="pricing-thumb-citrus"]')).toBeNull();
        expect(host.querySelector('[data-testid="pricing-picture-citrus"]')!.textContent).toBe(lemons.emoji);
    });

    // Settings and New Post keep the guide mounted while it is closed: one failed load must not last until a restart.
    it('tries a failed picture again when the guide is closed and opened again', async () => {
        await open();
        await act(async () => { phone.errors['pricing-thumb-citrus'](); });
        await show(guide(false));
        await open();
        expect(host.querySelector('[data-testid="pricing-thumb-citrus"]')).not.toBeNull();
    });
});

describe('the Pricing & Fees brackets', () => {
    it('give the price column room for its bean at large text: a least width, never a fixed one', async () => {
        await show(createElement(PricingInfoModal, { isOpen: true, onClose() {}, initialTab: 'guide', onOpenFullCatalog() {} }));
        const price = Array.from(host.querySelectorAll('span')).find((s) => s.textContent === '40–100')!;
        const column = styleOf(price.parentElement!);
        expect(column.width).toBeUndefined();
        expect(column.minWidth).toBeGreaterThanOrEqual(96);
    });
});
