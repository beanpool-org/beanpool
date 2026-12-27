// @vitest-environment jsdom
/**
 * The phone's Settings subpages open at their top, and Back puts the list where the member left it (sweep W31 = N13, the
 * web's opens-at-top test beside it: apps/pwa/src/pages/opens-at-top-and-says-failure.test.tsx). The scroll view is a
 * stand-in that records each scrollTo; its onScroll is fed what the phone would report.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';
import { useSubpageAtTop } from '../subpage-at-top';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Mode = 'menu' | 'notifications' | 'advanced';
const scrolls: number[] = [];
const view = { scrollTo: ({ y }: { y: number }) => { scrolls.push(y); } };
let onScroll: (e: { nativeEvent: { contentOffset: { y: number } } }) => void = () => {};
let landHomeAt: (y: number) => void = () => {};
function Probe({ mode }: { mode: Mode }) {
    const s = useSubpageAtTop<typeof view, Mode>(mode, 'menu');
    s.ref.current = view;
    onScroll = s.onScroll;
    landHomeAt = s.landHomeAt;
    return null;
}
let root: Root;
const show = async (mode: Mode) => { await act(async () => { root.render(createElement(Probe, { mode }) as any); }); };
const scrolledTo = (y: number) => onScroll({ nativeEvent: { contentOffset: { y } } });
const frame = () => act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });

beforeEach(() => { scrolls.length = 0; root = createRoot(document.createElement('div')); });
afterEach(async () => { await act(async () => { root.unmount(); }); });

describe('phone Settings: a subpage opens at its top; Back puts the list back (W31 = N13)', () => {
    it('the first draw scrolls nothing', async () => {
        await show('menu');
        expect(scrolls).toEqual([]);
    });

    it.each(['notifications', 'advanced'] as const)('the list scrolled to 1800, then %s: it opens at 0; Back: 1800 again', async (sub) => {
        await show('menu');
        scrolledTo(1800);
        await show(sub);
        expect(scrolls).toEqual([0]);
        // The shorter page lands: the phone reports the scroll it was cut to. That is the subpage's, not the list's.
        scrolledTo(240);
        await show('menu');
        await frame();
        expect(scrolls).toEqual([0, 1800, 1800]);
    });

    it("a page's link to a row of the list (the delete page's Holiday Mode): the list opens there, not where it was left", async () => {
        await show('menu');
        scrolledTo(1800);
        await show('advanced');
        landHomeAt(640);
        await show('menu');
        await frame();
        expect(scrolls).toEqual([0, 640, 640]);
        await show('advanced');
        landHomeAt(-80);
        await show('menu');
        await frame();
        expect(scrolls.at(-1)).toBe(0);
    });

    it('one subpage to another opens the next at its top too', async () => {
        await show('notifications');
        scrolledTo(300);
        await show('advanced');
        expect(scrolls).toEqual([0]);
    });

    it('the Settings screen wires its one scroll view to it', () => {
        const src = fs.readFileSync(path.resolve(__dirname, '../../app/(tabs)/settings.tsx'), 'utf-8');
        expect(src).toContain("useSubpageAtTop<KeyboardAwareScrollViewRef, SettingsMode>(mode, 'menu')");
        expect(src).toContain('ref={settingsScroll.ref}');
        expect(src).toContain('onScroll={settingsScroll.onScroll}');
    });
});
