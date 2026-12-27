// @vitest-environment jsdom
/**
 * Small-phone slips from the 1.4.11 walk (Android 8, 320 dp, font 1.3, soft navigation bar; 27 Dec 2026):
 * the "what the card shows" sheet ran under the navigation bar, "Processing..." broke in two on the Pay now sheet, and the
 * join step's name placeholder was cut off, and the Ledger's balance drew over the level chip. Each check names what it holds.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const phone = vi.hoisted(() => ({ insets: { top: 24, bottom: 48, left: 0, right: 0 } }));
vi.mock('react-native', async () => {
    const { createElement: h } = await import('react');
    const flat = (style: unknown): Record<string, unknown> => Object.assign({}, ...[style].flat(4).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, testID, onPress } = props;
        const attrs: Record<string, unknown> = { 'data-style': JSON.stringify(flat(props.style)) };
        if (testID) attrs['data-testid'] = testID;
        if (onPress) attrs.onClick = () => onPress();
        return h(tag, attrs, children);
    };
    return {
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), TextInput: el('input'), Image: { getSize: (_u: string, ok: (w: number, h: number) => void) => ok(4, 3) },
        StyleSheet: { create: (s: unknown) => s, flatten: flat },
    };
});
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => phone.insets }));
vi.mock('expo-image', () => ({ Image: () => createElement('img') }));
vi.mock('../../components/LightBarModal', () => ({ LightBarModal: ({ children }: { children?: unknown }) => createElement('section', null, children as any) }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return {
        useTheme: () => ({ theme: 'light', colors: lightColors }),
        useStyles: (make: (t: { theme: string; colors: unknown }) => unknown) => make({ theme: 'light', colors: lightColors }),
    };
});
vi.mock('../../components/signed-request-lines', () => ({ signedRequestWords: (s: string) => s }));
vi.mock('expo-crypto', () => ({ getRandomBytes: vi.fn((len: number) => new Uint8Array(len)) }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) },
}));

import { PhotoFocusAdjust } from '../../components/PhotoFocusAdjust';
import { PayNow } from '../../components/PayNow';
import { takeUpUnansweredBook } from '@beanpool/core';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });
async function draw(node: unknown) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root!.render(node as any); });
}
const style = (el: Element) => JSON.parse(el.getAttribute('data-style') || '{}') as Record<string, any>;
const q = (id: string) => host!.querySelector(`[data-testid="${id}"]`)!;

describe('the "what the card shows" sheet stays above the navigation bar', () => {
    it.each([[48, 24], [0, 0]] as Array<[number, number]>)('bar %i dp: the sheet keeps the bar below it (and the status bar above it)', async (bottom, top) => {
        phone.insets = { top, bottom, left: 0, right: 0 };
        await draw(createElement(PhotoFocusAdjust, { visible: true, uri: 'file:///p.jpg', focus: null, onDone: () => {}, onCancel: () => {} }));
        // The overlay is the sheet's parent: its padding is the room the sheet (maxHeight 100%) keeps clear.
        const overlay = q('photo-focus-done').closest('section')!.firstElementChild!;
        expect(style(overlay).paddingBottom).toBe(24 + bottom);
        expect(style(overlay).paddingTop).toBeGreaterThanOrEqual(Math.max(24, top));
    });
});

describe('Pay now: its two buttons take a second row before a word is broken', () => {
    it('the row wraps and neither button is held to half of it, so "Processing..." keeps one line', async () => {
        await draw(createElement(PayNow, {
            listing: { id: 'p1', type: 'offer', price_type: 'each', price_c: 100, units_left: 9, status: 'active', author_pubkey: 'alice', title: 'Lemons' },
            postId: 'p1', me: 'me', sellerName: 'Alice', send: async () => ({ success: true }), onDone: () => {}, unanswered: takeUpUnansweredBook(),
        }));
        await act(async () => { (q('pay-now') as HTMLElement).click(); });
        const confirm = q('pay-now-confirm');
        const cancel = q('pay-now-cancel');
        const row = style(confirm.parentElement!);
        expect(row.flexWrap).toBe('wrap');
        for (const button of [confirm, cancel]) {
            const s = style(button);
            expect(s.flex).toBeUndefined();
            expect(s.flexGrow).toBe(1);
        }
    });
    it('the enterprise take-up sheet, the same two buttons, is laid out the same way', () => {
        const src = fs.readFileSync(path.resolve(__dirname, '../../components/EnterpriseTakeUp.tsx'), 'utf8');
        expect(src).toMatch(/row: \{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 \}/);
        expect(src).not.toMatch(/(cancel|confirm): \{ flex: 1,/);
    });
});

describe('the join steps ask for a name in words that fit the box', () => {
    // Android breaks a long one-line placeholder onto a second line the box cuts ("Your name or / …" on an old phone).
    // At 320 dp × 1.3 the welcome box holds about 190 dp of 20.8 sp text, "Your name" about 100 dp.
    it.each(['app/welcome.tsx', 'app/join-open-door.tsx'])('%s draws "Your name" as the placeholder, the long words only for a screen reader', (file) => {
        const src = fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8');
        expect(src).not.toContain("placeholder={t('Your name or nickname')}");
        expect(src).toContain("placeholder={t('Your name')}");
    });
});

describe('the Ledger header: the balance never draws over the level chip', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../app/(tabs)/ledger.tsx'), 'utf8');
    const rule = (name: string) => src.match(new RegExp(`\\n\\s+${name}: \\{([^\\n]*)\\},`))?.[1] ?? '';

    it('lets the balance take its own line, against the right edge', () => {
        expect(rule('topBar')).toContain("flexWrap: 'wrap'");
        expect(rule('balanceChunk')).toContain("marginLeft: 'auto'");
    });

    it('keeps the name and chip at their own width until the row wraps, and lets a long name shrink', () => {
        // The row's one child that both grows and shrinks (flex: 1, or the two by name) gets a width of nothing to start from
        // in Yoga (CalculateLayout.cpp, singleFlexChild), so the row would never wrap.
        expect(rule('profileChunk')).not.toMatch(/\bflex(Grow)?:/);
        expect(rule('profileChunk')).toContain('flexShrink: 1');
        expect(rule('profileText')).toContain('flexShrink: 1');
        expect(src).toContain('<View style={styles.profileText}>');
    });
});
