// @vitest-environment jsdom
/**
 * Your deals → Bills while credit someone gave the payer waits (components/BillsGift.tsx; DESIGN-credit-unlock-offer-fable.md
 * §2.7, the follow-up FO3 split off): what the screens' Bills hands the bill sheet. The panel itself is bills-render.test.ts;
 * the gift's sheets are components/GiftSheets.tsx (gift-card-320-render.test.ts). Here, the wiring between them:
 *  - the bill's line names the giver from Home's me.gift as the phone keeps it (readStoredHome), with the community's name;
 *  - a refusal with bill_gift_waiting draws core's giftSpendSheet (its title from the refusal's gift), any other is left to the bill;
 *  - "Post my Offer" (the sheet's, or the bill's own) opens the ideas; a row closes Your deals first, then opens the Offer form
 *    filled in, which comes back after Post; Something else the same with a blank Offer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => ({ Platform: { OS: 'android' }, StyleSheet: { create: (s: unknown) => s } }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return { useTheme: () => ({ theme: 'light', colors: lightColors }) };
});
const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('expo-router', () => ({ router: nav }));
// The bill panel, as a stand-in that hands back what BillsGiftTab gave it.
const tab = vi.hoisted(() => ({ props: null as null | Record<string, any> }));
vi.mock('../../components/Bills', () => ({ BillsTab: (props: Record<string, any>) => { tab.props = props; return null; } }));
// The gift's sheets, as stand-ins: the spending sheet draws its title and Post my Offer; the ideas door is captured.
const ideas = vi.hoisted(() => ({ args: null as null | Record<string, any>, open: vi.fn(), chat: vi.fn(async () => undefined) }));
vi.mock('../../components/GiftSheets', async () => {
    const { createElement: h } = await import('react');
    return {
        useCommunityHere: () => 'Riverside',
        chatWithGiver: ideas.chat,
        useGiftIdeas: (args: Record<string, any>) => { ideas.args = args; return { open: ideas.open, sheet: null }; },
        GiftSpendSheetView: ({ sheet, onPost, onClose }: { sheet: { title: string | null } | null; onPost: () => void; onClose: () => void }) => (sheet
            ? h('div', { 'data-testid': 'gift-spend-sheet' }, h('h2', null, sheet.title), h('button', { 'data-testid': 'gift-spend-post', onClick: onPost }), h('button', { 'data-testid': 'gift-spend-not-now', onClick: onClose }))
            : null),
    };
});
vi.mock('../node-post', () => ({ anchorUrl: async () => 'https://riverside.example' }));
const home = vi.hoisted(() => ({ stored: null as unknown, asked: [] as unknown[][] }));
vi.mock('../home-store', () => ({ readStoredHome: async (...a: unknown[]) => { home.asked.push(a); return home.stored; } }));
vi.mock('../use-node-profile', () => ({ useNodeProfile: () => ({ profile: 'local', features: { beans: true } }) }));
const doors = vi.hoisted(() => ({ openStarterOffer: vi.fn(async () => true) }));
vi.mock('../../tools/doors', () => doors);

import { BillsGiftTab } from '../../components/BillsGift';

const KIM = 'b'.repeat(64);
const MARTY = { pubkey: 'a'.repeat(64), name: 'Marty' };
const HOME_GIFT = { state: 'waiting', amount_c: 10_000, from: [MARTY], community: false };

let host: HTMLDivElement;
let root: Root;
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); }); };
const byId = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    tab.props = null;
    ideas.args = null;
    ideas.open.mockReset();
    ideas.chat.mockClear();
    nav.push.mockReset();
    doors.openStarterOffer.mockClear();
    home.stored = { answer: { me: { gift: HOME_GIFT } } };
    home.asked = [];
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

async function draw(leave = vi.fn()) {
    await act(async () => { root.render(createElement(BillsGiftTab, { me: KIM, leave }) as unknown as Parameters<Root['render']>[0]); });
    await settle();
    return leave;
}

describe('Bills with credit someone gave the payer', () => {
    it('hands the bill sheet who gave it, from Home\'s kept answer for this member and community, with the community\'s name', async () => {
        await draw();
        expect(home.asked).toEqual([[KIM, 'https://riverside.example']]);
        expect(tab.props!.gift.giftWho).toEqual({ gift: HOME_GIFT, community: 'Riverside' });
        // Nothing kept: no names, and the node's own line stays on the bill (bills-render.test.ts).
        home.stored = null;
        act(() => root.unmount());
        root = createRoot(host);
        await draw();
        expect(tab.props!.gift.giftWho).toEqual({ gift: null, community: 'Riverside' });
    });

    it('a Pay refused with bill_gift_waiting draws core\'s spending sheet from the refusal\'s gift; any other refusal is the bill\'s to say', async () => {
        await draw();
        expect(byId('gift-spend-sheet')).toBeNull();
        let drawn = false;
        await act(async () => {
            drawn = tab.props!.gift.onGiftRefused(Object.assign(new Error('x'), {
                code: 'bill_gift_waiting', gift: { held_c: 5_000, open: false, from: [{ pubkey: 'c'.repeat(64), name: 'Ana' }], community: false },
            }));
        });
        expect(drawn).toBe(true);
        expect(byId('gift-spend-sheet')?.textContent).toBe('Your 50 Beans from Ana are waiting');
        // The refusal's gift (newer than Home's copy) is the one the ideas' "Not sure? Ask {name} ›" reads.
        expect(ideas.args!.gift).toMatchObject({ from: [{ name: 'Ana' }] });
        await act(async () => { byId('gift-spend-post')!.click(); });
        expect(byId('gift-spend-sheet')).toBeNull();
        expect(ideas.open).toHaveBeenCalledTimes(1);
        for (const other of [{ code: 'bill_withdrawn' }, { code: 'bill_gift_waiting', gift: { held_c: 5_000, open: true, from: [], community: false } }, null]) {
            expect(tab.props!.gift.onGiftRefused(other), JSON.stringify(other)).toBe(false);
        }
    });

    it('"Post my Offer" on the bill opens the ideas; a row closes Your deals first, then opens that Offer filled in, back here after Post; Something else a blank one', async () => {
        const leave = await draw();
        expect(tab.props!.gift.onPostMine).toBe(ideas.open);
        expect(ideas.args).toMatchObject({ beans: true, me: KIM, gift: HOME_GIFT });
        const row = { opening: { title: 'A lift into town', description: 'I can drive you', category: 'transport', credits: null, priceType: 'fixed' } };
        await act(async () => { ideas.args!.pick(row); });
        await settle();
        expect(leave).toHaveBeenCalledTimes(1);
        expect(doors.openStarterOffer).toHaveBeenCalledWith(row.opening, { back: true });
        expect(leave.mock.invocationCallOrder[0]).toBeLessThan(doors.openStarterOffer.mock.invocationCallOrder[0]);
        await act(async () => { ideas.args!.other(); });
        expect(leave).toHaveBeenCalledTimes(2);
        expect(nav.push).toHaveBeenCalledWith({ pathname: '/new-listing', params: { newPost: 'offer', after: 'back' } });
        // "Not sure? Ask {name} ›": the chat with the giver, closing Your deals once it is made (bills-gift-ask-render.test.ts
        // draws it with the real sheet and chat).
        await act(async () => { ideas.args!.ask(MARTY.pubkey); });
        expect(ideas.chat).toHaveBeenCalledWith(KIM, MARTY.pubkey, leave);
    });
});
