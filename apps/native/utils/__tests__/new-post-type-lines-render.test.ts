// @vitest-environment jsdom
/**
 * Where a member picks what kind of post to make, the phone says plainly what each kind is (core post-type-lines.ts; Marty, 9 Nov:
 * "should it have been a need or an offer? and is it free? its confusing?"): the chooser behind every + (components/NewPostTypeSheet.tsx)
 * draws one short line under each choice, an Offer "Something you'll give or do for others" and a Need "Something you're looking
 * for", with the Poll and Event lines it already had, and the new-listing form's own toggle (app/new-listing.tsx) says the same two.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const sent = vi.hoisted(() => ({ identity: true, closed: 0, picked: [] as string[], learn: 'hidden' as 'live' | 'preview' | 'hidden' | undefined }));
vi.mock('../use-learn-mode', () => ({ useLearnMode: () => sent.learn }));
vi.mock('react-native', async () => {
    // Modal and Platform are the shared harness's: iOS's dismissals are `modalControl`'s (profile-events-words-harness.ts).
    const { modalStandIn, platformStandIn } = await import('./profile-events-words-harness');
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, accessibilityLabel, testID, numberOfLines, onLayout, onContentSizeChange } = props;
        // The sheet's scroll: told its room, then each height its content takes as lines give way.
        // The room's event before the content's, the order that could mislead.
        useEffect(() => {
            if (!onContentSizeChange) return;
            if (measured.rooms.length) onLayout?.({ nativeEvent: { layout: { height: measured.rooms.shift() } } });
            if (measured.content.length) onContentSizeChange(280, measured.content.shift());
        });
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (numberOfLines) attrs['data-lines'] = String(numberOfLines);
        if (onPress) attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {} }); };
        return createElement(tag, attrs, children);
    };
    return {
        Modal: modalStandIn, Platform: platformStandIn(),
        Dimensions: { get: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }) },
        Pressable: el('button'), Text: el('span'), View: el('div'), ScrollView: el('div'),
        StyleSheet: { create: (s: unknown) => s },
    };
});
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 48, left: 0, right: 0 }) }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return { useStyles: (make: (t: { theme: string; colors: unknown }) => unknown) => make({ theme: 'light', colors: lightColors }) };
});
vi.mock('../use-in-screen-back', () => ({ useInScreenBack: () => {} }));
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: sent.identity ? { publicKey: 'me', callsign: 'Ana', privateKey: 'p' } : null }) }));
vi.mock('../look-door', () => ({ openLookDoor: () => {} }));

import { pseudoLocalise, setLanguage } from '@beanpool/core';
import { NewPostChooser } from '../../components/NewPostTypeSheet';
import { modalControl } from './profile-events-words-harness';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); sent.identity = true; sent.picked.length = 0; sent.closed = 0; sent.learn = 'hidden'; measured.rooms = []; measured.content = []; });
afterEach(() => { modalControl.reset(); act(() => root.unmount()); host.remove(); setLanguage('en'); });

const show = async () => { await act(async () => { root.render(createElement(NewPostChooser as any, { onClose: () => { sent.closed++; }, onPick: (t: string) => { sent.picked.push(t); } }) as any); }); };
/** The choice rows: the buttons whose screen-reader label is "Title: line" (not the backdrop, the sheet itself or Cancel). */
const rows = () => Array.from(host.querySelectorAll('button')).filter((b) => b.getAttribute('aria-label')?.includes(': '));

describe('the + chooser: one short line under each choice', () => {
    it('Offer says what you give or do, Need says what you are looking for, and Poll and Event keep their lines', async () => {
        await show();
        expect(rows().map((r) => r.getAttribute('aria-label'))).toEqual([
            "Offer: Something you'll give or do for others",
            "Need: Something you're looking for",
            'Community Poll: Ask a question with 2–4 options in the feed',
            'Event: A gathering with a time and a place',
        ]);
        expect(rows().map((r) => Array.from(r.querySelectorAll('span')).map((s) => s.textContent).filter((x) => x && x.length > 3))).toEqual([
            ['Offer', "Something you'll give or do for others"],
            ['Need', "Something you're looking for"],
            ['Community Poll', 'Ask a question with 2–4 options in the feed'],
            ['Event', 'A gathering with a time and a place'],
        ]);
    });

    it('a line wraps whole (no line limit), so at 320 dp with 1.3x text nothing is cut', async () => {
        await show();
        for (const line of Array.from(host.querySelectorAll('button span')).filter((s) => /^Something |^Ask a question|^A gathering/.test(s.textContent ?? ''))) {
            expect(line.getAttribute('data-lines'), line.textContent ?? '').toBeNull();
        }
    });

    it('every line comes through t(): in the pseudo-locale each is the pseudo-localised English', async () => {
        setLanguage('xx');
        await show();
        const text = host.textContent ?? '';
        for (const line of ["Something you'll give or do for others", "Something you're looking for", 'Ask a question with 2–4 options in the feed', 'A gathering with a time and a place']) {
            expect(text, line).toContain(pseudoLocalise(line));
        }
        expect(text).not.toContain("Something you'll give");
    });

    it('choosing a row still opens that kind', async () => {
        await show();
        await act(async () => { rows()[1].click(); });
        expect(sent.picked).toEqual(['need']);
    });

    it('a visitor with no account sees no rows: Join to post, as before', async () => {
        sent.identity = false;
        await show();
        expect(host.querySelector('[data-testid="new-post-join"]')).not.toBeNull();
        expect(host.textContent).not.toContain("Something you'll give");
    });
});

describe('the fifth row, 📖 Local knowledge (slice K4): only where Learn is live here', () => {
    it('where Learn is live it comes after Event, in the same words as the web, and choosing it opens that kind', async () => {
        sent.learn = 'live';
        await show();
        expect(rows().map((r) => r.getAttribute('aria-label'))).toEqual([
            "Offer: Something you'll give or do for others",
            "Need: Something you're looking for",
            'Community Poll: Ask a question with 2–4 options in the feed',
            'Event: A gathering with a time and a place',
            'Local knowledge: Something worth knowing about this place',
        ]);
        expect(rows()[4].textContent).toContain('📖');
        await act(async () => { rows()[4].click(); });
        expect(sent.picked).toEqual(['knowledge']);
    });

    for (const mode of ['hidden', 'preview', undefined] as const) {
        it(`not where Learn is ${mode ?? 'not known yet'}: four rows, as before`, async () => {
            sent.learn = mode;
            await show();
            expect(rows()).toHaveLength(4);
            expect(host.textContent).not.toContain('Local knowledge');
        });
    }

    it('a visitor with no account never sees it, even where Learn is live', async () => {
        sent.identity = false;
        sent.learn = 'live';
        await show();
        expect(host.textContent).not.toContain('Local knowledge');
    });

    it('in the pseudo-locale its name and line come through t()', async () => {
        sent.learn = 'live';
        setLanguage('xx');
        await show();
        expect(host.textContent).toContain(pseudoLocalise('Something worth knowing about this place'));
        expect(host.textContent).toContain(pseudoLocalise('Local knowledge'));
    });

    it('on iOS too it is handed over at once: there is no window to wait for', async () => {
        sent.learn = 'live';
        modalControl.ios = true;
        await show();
        await act(async () => { rows()[4].click(); });
        expect(sent.picked).toEqual(['knowledge']);
    });
});

/** The chooser's sheet measures what it holds against the room it has: here, told both. */
const measured = vi.hoisted(() => ({ rooms: [] as number[], content: [] as number[] }));
/** Shows the chooser and lets it compare its sizes, a frame after each step. */
const settle = async () => {
    await show();
    for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 40)); });
};

describe('at 320 dp with 1.3x text every choice and Cancel show: the lines give way a step at a time (A12)', () => {
    const lines = () => rows().map((r) => r.textContent!.includes('Something') || /Ask a question|A gathering/.test(r.textContent!));

    it('with room for all of it, every line shows', async () => {
        measured.rooms = [400]; measured.content = [380];
        await settle();
        expect(lines()).toEqual([true, true, true, true]);
    });

    it('too tall: Poll\'s and Event\'s lines give way first; Offer\'s and Need\'s stay', async () => {
        measured.rooms = [300]; measured.content = [380, 290];
        await settle();
        expect(lines()).toEqual([true, true, false, false]);
        expect(rows()[2].getAttribute('aria-label'), 'a screen reader still hears it').toBe('Community Poll: Ask a question with 2–4 options in the feed');
    });

    it('the sheet shrinking with its list is not a second step: its new height can arrive before the list\'s', async () => {
        measured.rooms = [300, 290]; measured.content = [380, 290];
        await settle();
        expect(lines()).toEqual([true, true, false, false]);
    });

    it('still too tall: every line goes, and every name is still there', async () => {
        measured.rooms = [200]; measured.content = [380, 290, 190];
        await settle();
        expect(lines()).toEqual([false, false, false, false]);
        expect(rows()).toHaveLength(4);
        expect(host.querySelector('[aria-label="Cancel"]')).not.toBeNull();
    });
});

describe('choosing a row: it arrives at once on every platform (the chooser is no window of its own)', () => {
    for (const ios of [true, false]) {
        for (const [label, kind] of [['Offer', 'offer'], ['Need', 'need'], ['Community Poll', 'poll'], ['Event', 'event']] as const) {
            it(`${ios ? 'iOS' : 'Android'}: ${label} hands over ${kind} with nothing to wait for`, async () => {
                modalControl.ios = ios;
                await show();
                expect(host.querySelector('[data-modal]'), 'no Modal').toBeNull();
                await act(async () => { rows().find((b) => b.getAttribute('aria-label')?.startsWith(`${label}:`))!.click(); });
                expect(sent.picked).toEqual([kind]);
            });
        }
    }

    it('Cancel, or a tap outside the sheet, picks nothing and says so', async () => {
        await show();
        await act(async () => { host.querySelector<HTMLElement>('[aria-label="Cancel"]')!.click(); });
        await act(async () => { host.querySelector<HTMLElement>('[aria-label="Close create post sheet"]')!.click(); });
        expect(sent.picked).toEqual([]);
        expect(sent.closed).toBe(2);
    });
});

describe('the new-listing form: its Offer / Need switch is one line (source check)', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../app/new-listing.tsx'), 'utf-8');

    it('each button holds its dot and its word only: the chooser has just said what each is', () => {
        for (const kind of ['offer', 'need'] as const) {
            expect(src).toContain(`<DotMark color={postType === '${kind}' ? undefined : colors.market.${kind}.fg} /> {t('${kind === 'offer' ? 'Offer' : 'Need'}')}</Text>`);
        }
        expect(src).not.toContain('POST_TYPE_LINES');
        expect(src).not.toContain('typeBtnHint');
        expect(src).toContain('typeBtn: { flex: 1, minHeight: 48,');
    });
});
