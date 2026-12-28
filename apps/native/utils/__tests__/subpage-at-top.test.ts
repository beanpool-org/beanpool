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
import { useStepAtTop, useSubpageAtTop } from '../subpage-at-top';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Mode = 'menu' | 'notifications' | 'advanced' | 'app' | 'legal';
const SECTIONS = ['app', 'legal'] as const;
const scrolls: number[] = [];
const view = { scrollTo: ({ y }: { y: number }) => { scrolls.push(y); } };
let onScroll: (e: { nativeEvent: { contentOffset: { y: number } } }) => void = () => {};
let scrollTo: (y: number) => void = () => {};
function Probe({ mode }: { mode: Mode }) {
    const s = useSubpageAtTop<typeof view, Mode>(mode, 'menu', SECTIONS);
    s.ref.current = view;
    onScroll = s.onScroll;
    scrollTo = s.scrollTo;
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

    it('a section: from the index it opens at its top each time; a page opened from it comes back to where it was left', async () => {
        await show('menu');
        scrolledTo(300);
        await show('app');
        scrolledTo(520);
        await show('notifications');
        scrolledTo(90);
        await show('app');
        await frame();
        expect(scrolls).toEqual([0, 0, 520, 520]);
        await show('menu');
        await frame();
        expect(scrolls.slice(4)).toEqual([300, 300]);
        await show('app');
        await frame();
        expect(scrolls.slice(6), 'opened again from the index: its top').toEqual([0]);
        // Nothing scrolled in it since: a page and back is its top, not where it was the time before.
        await show('notifications');
        await show('app');
        await frame();
        expect(scrolls.slice(7)).toEqual([0, 0]);
    });

    it("a page's link to a row of a section (the delete page's Holiday Mode): the section stays there, not where it was left", async () => {
        await show('menu');
        await show('app');
        scrolledTo(520);
        await show('advanced');
        await show('app');
        // The row is laid out before the next frame, when the section's own place would have been set once more.
        scrollTo(640);
        await frame();
        expect(scrolls).toEqual([0, 0, 520, 640]);
        scrollTo(-80);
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
        expect(src).toContain("useSubpageAtTop<KeyboardAwareScrollViewRef, SettingsPart>(at, 'index', SETTINGS_SECTIONS)");
        // The delete page's Holiday Mode link: App settings, its row brought into view as it is laid out.
        expect(src).toContain('onHoliday={openHoliday}');
        expect(src.match(/onLayout=\{\(e\) => landOnHoliday\(\{ (?:group|row): e\.nativeEvent\.layout\.y \}\)\}/g)).toHaveLength(2);
        expect(src).toContain('ref={settingsScroll.ref}');
        expect(src).toContain('onScroll={settingsScroll.onScroll}');
    });
});

/** Settings' card holds the sign-out sheet, then its question in the same place, under the identity card (walk of 1.4.12, A8). */
describe('phone Settings: the sign-out question opens with its title in sight', () => {
    type Step = 'closed' | 'sheet' | 'question' | 'delete';
    const card = { y: 0 };
    const seen = { current: view };
    function Steps({ step }: { step: Step }) {
        useStepAtTop(seen, step, (s) => (s === 'question' ? card.y - 16 : null));
        return null;
    }
    const at = async (step: Step) => { await act(async () => { root.render(createElement(Steps, { step }) as any); }); };

    it('the question scrolls to its card, not to the identity card above it; the sheet, Go back and Cancel scroll nothing', async () => {
        await at('closed');
        await at('sheet');
        card.y = 520;
        expect(scrolls).toEqual([]);
        await at('question');
        expect(scrolls).toEqual([504]);
        // Drawn again on the same step (the phone's lock comes up, the facts are read): it stays where the member has it.
        await at('question');
        await at('sheet');
        await at('closed');
        expect(scrolls).toEqual([504]);
        card.y = 640;
        await at('question');
        expect(scrolls, 'the card where it is now').toEqual([504, 624]);
    });

    it('never above the top', async () => {
        card.y = 4;
        await at('sheet');
        await at('question');
        expect(scrolls).toEqual([0]);
    });

    it('the Settings screen measures the card and wires the question to it', () => {
        const src = fs.readFileSync(path.resolve(__dirname, '../../app/(tabs)/settings.tsx'), 'utf-8');
        expect(src).toContain("useStepAtTop(settingsScroll.ref, signOutStep, (step) => (step === 'question' ? signOutCardY.current - 16 : null));");
        const sheet = src.slice(src.indexOf("{mode === 'signOut' && identity && ("), src.indexOf('<SignOutSheet'));
        expect(sheet).toContain('onLayout={(e) => { signOutCardY.current = e.nativeEvent.layout.y; }}');
    });
});
