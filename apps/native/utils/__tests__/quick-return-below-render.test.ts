// @vitest-environment jsdom
/**
 * The panel that opens under a page's controls (components/QuickReturn.tsx `below`: the Market's category tiles) can be
 * scrolled on Android, which gives a drag only to a view inside its parent's bounds (walk of 1.4.12, A2: at 320dp and 1.3x
 * text the last six categories were out of reach). So it is drawn beside the block, in a layer that fills the container, and
 * moves as the block does. The real component, on stand-ins that keep each view's style.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => {
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(5).filter((x) => x && typeof x === 'object'));
    const View = ({ children, style, testID, pointerEvents }: Record<string, any>) => createElement('div', {
        'data-testid': testID, 'data-touch': pointerEvents, 'data-style': JSON.stringify(flat(style)),
    }, children);
    return {
        View, Text: View, Pressable: View,
        Animated: { View, Value: class {}, event: () => () => {}, timing: () => ({ start() {} }) },
        Easing: { out: () => 0, cubic: 0 },
        AccessibilityInfo: { addEventListener: () => ({ remove() {} }), isScreenReaderEnabled: async () => false, isReduceMotionEnabled: async () => false },
        StyleSheet: { create: (s: unknown) => s },
    };
});
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return { useTheme: () => ({ theme: 'light', colors: lightColors }) };
});

import { QuickReturnBlock, type QuickReturn } from '../../components/QuickReturn';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement('div'); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); });

const styleOf = (el: Element) => JSON.parse(el.getAttribute('data-style')!);
const byId = (id: string) => host.querySelector(`[data-testid="${id}"]`)!;
const qr = (over: Partial<QuickReturn> = {}) => ({ translateY: -44, docked: false, hidden: false, onTitleLayout() {}, onControlsLayout() {}, ...over }) as unknown as QuickReturn;
const view = (testID: string) => createElement('i', { 'data-testid': testID });
const draw = (q: QuickReturn, below?: unknown) => act(() => {
    root.render(createElement(QuickReturnBlock as any, { qr: q, title: view('title'), below }, view('controls')) as any);
});

describe('a panel under the controls', () => {
    it.each([['over the list', false], ['docked above it, with a screen reader', true]] as const)('%s: beside the block, in a layer that fills the container and moves with the block', (_way, docked) => {
        draw(qr({ docked }), view('panel'));
        const [block, layer, ...more] = Array.from(host.children);
        expect(more).toHaveLength(0);
        expect(block.contains(byId('title')) && block.contains(byId('controls'))).toBe(true);
        expect(block.contains(byId('panel')), 'inside the block it hangs out of its bounds').toBe(false);
        expect(layer.contains(byId('panel'))).toBe(true);
        expect(styleOf(layer)).toMatchObject({ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 });
        expect(styleOf(layer).transform).toEqual(styleOf(block).transform);
        expect(layer.getAttribute('data-touch'), 'a touch beside the panel goes to the list').toBe('box-none');
        expect(styleOf(layer).zIndex, 'over the list, as the block is').toBe(styleOf(block).zIndex);
    });

    it('a page with no panel (Chat, the Pulse) has no layer', () => {
        draw(qr());
        expect(host.children).toHaveLength(1);
    });
});
