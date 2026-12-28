// @vitest-environment jsdom
/**
 * The pull-to-refresh circle of a list under a QuickReturnBlock (the Market, Chat, the Pulse). Android keeps the hidden circle
 * in the list, 40dp high, resting just above `progressViewOffset`, and React Native gives it the taps that land there: with
 * the controls scrolled away, a tap on a card did nothing in the middle of the screen (walk of 1.4.12, part A). So it rests out
 * of the list while the list is scrolled, and below the controls at the list's top, where a pull starts. The real hook and
 * component, on a stand-in circle that says where it was put.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const phone = vi.hoisted(() => ({ os: 'android' }));
/** How often the circle, and the page around it, were drawn. */
const drawn = vi.hoisted(() => ({ circle: 0, page: 0 }));
vi.mock('react-native', () => {
    const View = ({ children }: Record<string, any>) => createElement('div', null, children);
    class Value { setValue() {} stopAnimation() {} interpolate() { return this; } }
    return {
        View, Text: View, Pressable: View,
        Platform: { get OS() { return phone.os; } },
        RefreshControl: (props: Record<string, any>) => { drawn.circle++; return createElement('i', { 'data-offset': props.progressViewOffset, 'data-turns': String(props.refreshing), onClick: props.onRefresh }); },
        Animated: { View, Value, add: () => 0, multiply: () => 0, event: (_: unknown, { listener }: any) => listener, timing: () => ({ start() {} }) },
        Easing: { out: () => 0, cubic: 0 },
        AccessibilityInfo: { addEventListener: () => ({ remove() {} }), isScreenReaderEnabled: async () => false, isReduceMotionEnabled: async () => false },
        StyleSheet: { create: (s: unknown) => s },
    };
});
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return { useTheme: () => ({ theme: 'light', colors: lightColors }) };
});

import { QuickReturnRefreshControl, useQuickReturn, type QuickReturn } from '../../components/QuickReturn';

const TITLE = 44;
const CONTROLS = 150;
const INSET = TITLE + CONTROLS;
/** The circle's height on Android (SwipeRefreshLayout), and where it rests: just above the offset it is given. */
const CIRCLE = 40;

let host: HTMLDivElement;
let root: Root;
let qr: QuickReturn;
const onRefresh = vi.fn();
function Page({ refreshing = false, view = 'list' }: { refreshing?: boolean; view?: string }) {
    drawn.page++;
    qr = useQuickReturn({ resetKey: view });
    return createElement(QuickReturnRefreshControl, { qr, refreshing, onRefresh });
}
const draw = (props: Record<string, unknown> = {}) => act(async () => { root.render(createElement(Page as any, props) as any); });
const laid = (height: number) => ({ nativeEvent: { layout: { height } } }) as any;
const scrollTo = (y: number) => act(() => { qr.listProps.onScroll({ nativeEvent: { contentOffset: { y }, contentSize: { height: 5000 }, layoutMeasurement: { height: 600 } } }); });
const circle = () => host.querySelector('i')!;
const offset = () => Number(circle().getAttribute('data-offset'));
/** Whether the resting circle is over any of the list a member can see and tap. */
const takesTaps = () => offset() > 0 && offset() - CIRCLE < 600;

beforeEach(async () => {
    phone.os = 'android';
    onRefresh.mockClear();
    host = document.createElement('div');
    root = createRoot(host);
    await draw();
    act(() => { qr.onTitleLayout(laid(TITLE)); qr.onControlsLayout(laid(CONTROLS)); });
});
afterEach(() => { act(() => root.unmount()); });

describe('the pull-to-refresh circle on Android', () => {
    it('at the top of the list: below the controls, which cover the spot it rests in', () => {
        expect(offset()).toBe(INSET);
        act(() => { circle().click(); });
        expect(onRefresh).toHaveBeenCalledTimes(1);
    });

    // The title may be gone while the controls are pinned, so only the very top has the spot covered.
    it.each([1, TITLE, INSET - 1, INSET, 2000])('scrolled %i down: out of the list, so every tap reaches a card', (y) => {
        scrollTo(y);
        expect(takesTaps()).toBe(false);
        scrollTo(y + 300);
        scrollTo(y + 100);
        expect(takesTaps(), 'the controls back over the list').toBe(false);
        scrollTo(0);
        expect(offset(), 'at the top again, ready for a pull').toBe(INSET);
    });

    it('while it turns it stays put, wherever the list goes: moving it would stop it', async () => {
        await draw({ refreshing: true });
        scrollTo(400);
        expect(offset()).toBe(INSET);
        await draw({ refreshing: false });
        expect(takesTaps(), 'done, and out of the way').toBe(false);
    });

    it('a list drawn afresh, or cut short by a search, is at its top', async () => {
        scrollTo(900);
        await draw({ view: 'grid' });
        expect(offset()).toBe(INSET);
        act(() => { qr.listProps.onLayout(laid(600)); });
        scrollTo(900);
        expect(takesTaps()).toBe(false);
        act(() => { qr.listProps.onContentSizeChange(320, 300); });
        expect(offset()).toBe(INSET);
    });

    it('leaving the top draws the circle again, not the page', () => {
        // React may draw a page once more before it skips a state set to what it was: let that pass first.
        scrollTo(0);
        const before = { ...drawn };
        scrollTo(20);
        scrollTo(60);
        expect(drawn.page).toBe(before.page);
        expect(drawn.circle).toBe(before.circle + 1);
    });
});

it('an iPhone keeps it below the controls throughout: its circle takes no taps', () => {
    phone.os = 'ios';
    scrollTo(900);
    scrollTo(0);
    scrollTo(900);
    expect(offset()).toBe(INSET);
});

it('no screen places the circle itself', () => {
    const app = path.resolve(__dirname, '../..');
    const files = (dir: string): string[] => readdirSync(path.join(app, dir), { withFileTypes: true }).flatMap((f) =>
        f.isDirectory() ? files(path.join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [path.join(dir, f.name)] : []);
    expect([...files('app'), ...files('components')].filter((f) => /progressViewOffset=/.test(readFileSync(path.join(app, f), 'utf8'))))
        .toEqual(['components/QuickReturn.tsx']);
});
