// @vitest-environment jsdom
/**
 * "Not sure? Ask {name} ›" from the ideas sheet that Your deals → Bills opens (components/BillsGift.tsx; review of #3435,
 * item 1). Bills is drawn inside Your deals, a React Native Modal (components/MyDealsSheet.tsx): a chat pushed while it is up
 * opens behind it, and the tap looks dead. Every way out of Bills closes it first (`leave`), as its own Message does: so does
 * Ask, once the chat with the giver is made, and just before it opens. Drawn here with the real ideas sheet
 * (components/GiftSheets.tsx useGiftIdeas, components/home/StarterOffersSheet.tsx) and the real chatWithGiver; the bill
 * panel is a stand-in (bills-gift-tab.test.ts covers the rest of the wiring).
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => {
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, testID, accessibilityRole, accessibilityLabel } = props;
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress) attrs.onClick = () => onPress();
        if (accessibilityRole === 'button') attrs.role = 'button';
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        return createElement(tag, attrs, children);
    };
    const ScrollView = ({ children }: Record<string, any>) => createElement('div', null, children);
    const Modal = ({ children, visible }: Record<string, any>) => (visible === false ? null : createElement('div', { 'data-testid': 'modal' }, children));
    return {
        Platform: { OS: 'android' }, StyleSheet: { create: <T,>(s: T) => s, hairlineWidth: 1 },
        View: el('div'), Text: el('span'), Pressable: el('div'), ScrollView, Modal,
        DeviceEventEmitter: { addListener: () => ({ remove() {} }), emit() {} },
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 }) }));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: () => null }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return { useTheme: () => ({ theme: 'light', colors: lightColors }) };
});
const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('expo-router', () => ({ router: nav }));
// The bill panel, as a stand-in that hands back what BillsGiftTab gave it ("Post my Offer" opens the ideas).
const tab = vi.hoisted(() => ({ props: null as null | Record<string, any> }));
vi.mock('../../components/Bills', () => ({ BillsTab: (props: Record<string, any>) => { tab.props = props; return null; } }));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => null }));
const net = vi.hoisted(() => ({ chat: vi.fn(async (..._a: unknown[]) => ({ id: 'c1' })) }));
vi.mock('../db', () => ({ createConversationApi: net.chat, getMemberProfile: async () => null }));
vi.mock('../nodes', () => ({ getSavedNodes: async () => [{ url: 'https://riverside.example', alias: 'Riverside' }] }));
vi.mock('../starter-offers', () => ({ readPricingGuide: async () => null }));
vi.mock('../node-post', () => ({ anchorUrl: async () => 'https://riverside.example' }));
const MARTY = { pubkey: 'a'.repeat(64), name: 'Marty' };
vi.mock('../home-store', () => ({ readStoredHome: async () => ({ answer: { me: { gift: { state: 'waiting', amount_c: 10_000, from: [MARTY], community: false } } } }) }));
vi.mock('../use-node-profile', () => ({ useNodeProfile: () => ({ profile: 'local', features: { beans: true } }) }));

import { setLanguage } from '@beanpool/core';
import { BillsGiftTab } from '../../components/BillsGift';

const KIM = 'b'.repeat(64);

let host: HTMLDivElement;
let root: Root;
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const byId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
beforeEach(() => {
    setLanguage('en');
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    tab.props = null;
    nav.push.mockReset();
    net.chat.mockReset();
    net.chat.mockImplementation(async () => ({ id: 'c1' }));
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

/** Bills drawn in Your deals, and its "Post my Offer" tapped: the ideas sheet is up, with "Not sure? Ask Marty ›". */
async function ideasFromABill() {
    const leave = vi.fn();
    await act(async () => { root.render(createElement(BillsGiftTab, { me: KIM, leave }) as unknown as Parameters<Root['render']>[0]); });
    await settle();
    await act(async () => { tab.props!.gift.onPostMine(); });
    await settle();
    expect(byId('starter-offers-ask')?.textContent).toBe('Not sure? Ask Marty ›');
    return leave;
}

describe('"Not sure? Ask {name} ›" from the ideas Bills opens', () => {
    it('makes the chat with the giver, closes Your deals, then opens the chat: on top, never behind it', async () => {
        const leave = await ideasFromABill();
        await act(async () => { byId('starter-offers-ask')!.click(); });
        await settle();
        expect(net.chat).toHaveBeenCalledWith('dm', [KIM, MARTY.pubkey], KIM);
        expect(leave).toHaveBeenCalledTimes(1);
        expect(nav.push).toHaveBeenCalledWith('/chat/c1');
        expect(leave.mock.invocationCallOrder[0]).toBeLessThan(nav.push.mock.invocationCallOrder[0]);
        expect(byId('starter-offers-sheet'), 'the ideas sheet is closed').toBeNull();
    });

    it('no chat could be made (offline): Your deals stays, and nothing opens behind it', async () => {
        net.chat.mockImplementation(async () => { throw new Error('offline'); });
        const leave = await ideasFromABill();
        await act(async () => { byId('starter-offers-ask')!.click(); });
        await settle();
        expect(net.chat).toHaveBeenCalledTimes(1);
        expect(leave).not.toHaveBeenCalled();
        expect(nav.push).not.toHaveBeenCalled();
    });
});
