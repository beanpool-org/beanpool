// @vitest-environment jsdom
/**
 * The Report and Block sheet (components/ReportBlockSheet.tsx) drawn for real, over utils/member-report.ts as it is; the
 * phone's block list and the node are stand-ins (parity slice R1, DESIGN-web-phone-parity-2612-fable.md §2.3). What a tap
 * sends from every door and tick, Child safety among them; what is said when a report or a block didn't go; the sentence
 * about a member who can read reports; and every word through t(). The doors themselves: profile-message-actions,
 * post-detail-words-render, event-report-render and enterprise-page-block-menu-render.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const alerts = vi.hoisted(() => ({ said: [] as string[], buttons: [] as any[] }));
const modal = vi.hoisted(() => ({ back: null as null | (() => void) }));
vi.mock('react-native', async () => {
    const mock = (await import('./profile-events-words-harness')).nativeMock(alerts);
    return { ...mock, Modal: ({ visible, onRequestClose, children }: any) => { modal.back = visible ? onRequestClose : null; return visible ? createElement('div', { 'data-modal': 'true' }, children) : null; } };
});
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }) }));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: ({ name }: { name: string }) => createElement('i', { 'data-icon': name }) }));
vi.mock('../../components/useModalKeyboardLift', () => ({ useModalKeyboardLift: () => ({ lift: 0, maxHeight: 500 }) }));
vi.mock('../haptics', () => ({ hapticTick: () => {} }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    const ctx = { colors: lightColors, theme: 'light' };
    return { useTheme: () => ctx, useStyles: (make: (t: unknown) => unknown) => make(ctx) };
});
const phone = vi.hoisted(() => ({
    sent: [] as unknown[][],
    /** What blockAndReport answers. */
    block: { made: true, report: 'sent' as string },
    onList: false,
    reportFails: null as Error | null,
    hold: null as Promise<void> | null,
    sees: null as boolean | null,
}));
vi.mock('../blocklist', () => ({
    blockAndReport: async (target: string, report: { reporterPubkey: string; reason: string } | null) => {
        await phone.hold;
        if (report) phone.sent.push(['report', report.reporterPubkey, target, report.reason]);
        phone.sent.push(['block', target]);
        return { made: phone.block.made, report: report ? phone.block.report : 'none' };
    },
    isUserBlocked: async () => phone.onList,
}));
vi.mock('../db', () => ({
    reportAbuse: async (...args: unknown[]) => {
        await phone.hold;
        if (phone.reportFails) throw phone.reportFails;
        phone.sent.push(['report', ...args]);
        return { success: true };
    },
}));
vi.mock('../members-lookup', () => ({ memberSeesReports: async () => phone.sees }));

import { pseudoLocalise, REPORT_REASONS, reportKind, setLanguage } from '@beanpool/core';
import { ReportBlockSheet, type ReportBlockView } from '../../components/ReportBlockSheet';
import { bypassing } from './profile-events-words-harness';

const ME = '1'.repeat(64);
const SAM = '5'.repeat(64);
let host: HTMLDivElement;
let root: Root;
const ways = { closed: 0, blocked: 0, unblocked: 0 };
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    Object.assign(phone, { sent: [], block: { made: true, report: 'sent' }, onList: false, reportFails: null, hold: null, sees: null });
    Object.assign(ways, { closed: 0, blocked: 0, unblocked: 0 });
    alerts.said.length = 0;
});
afterEach(() => { act(() => root.unmount()); host.remove(); setLanguage('en'); });

const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const open = async (view: ReportBlockView, over: Record<string, unknown> = {}) => {
    await act(async () => {
        root.render(createElement(ReportBlockSheet, {
            open: view, target: SAM, name: 'Sam', me: ME, onClose: () => { ways.closed++; }, onBlocked: () => { ways.blocked++; }, onUnblock: () => { ways.unblocked++; }, ...over,
        }) as any);
    });
    await settle();
};
const byId = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null;
const text = (id: string) => byId(id)?.textContent ?? null;
const tap = async (id: string) => {
    expect(byId(id), id).toBeTruthy();
    await act(async () => { byId(id)!.click(); });
    await settle();
};
const pick = async (reason: string) => {
    const chip = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === reason);
    expect(chip, reason).toBeTruthy();
    await act(async () => { chip!.click(); });
    await settle();
};
const write = async (words: string) => {
    const box = host.querySelector('input') as HTMLInputElement;
    expect(box, 'the words box').toBeTruthy();
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, words);
        box.dispatchEvent(new Event('input', { bubbles: true }));
    });
};

describe('what a tap sends, from each sheet and tick', () => {
    it('Block, the tick off: the block alone, at one tap', async () => {
        await open('block');
        expect(host.querySelector('input'), 'no reasons and no words box until asked for').toBeNull();
        await tap('member-sheet-submit');
        expect(phone.sent).toEqual([['block', SAM]]);
        expect(text('member-sheet-done')).toContain('Sam is blocked. You can unblock them in Settings, under Blocked members.');
    });

    for (const [view, also] of [['report', false], ['report', true], ['block', true]] as const) {
        it(`${view}${also ? ' with the tick on' : ''}: nothing until a reason is picked, then each reason goes first and as written, with the words after it`, async () => {
            for (const reason of REPORT_REASONS) for (const words of ['', ' he asked my son for photos ']) {
                phone.sent = [];
                await open(view);
                if (also) await tap('member-sheet-also');
                await tap('member-sheet-submit');
                expect(phone.sent, 'no reason picked').toEqual([]);
                await pick(reason);
                if (words) await write(words);
                await tap('member-sheet-submit');
                const goes = words ? `${reason}: ${words.trim()}` : reason;
                expect(phone.sent).toEqual([['report', ME, SAM, goes], ...(also ? [['block', SAM]] : [])]);
                // The node raises its urgent alert on what core's own rule reads (routes/community.ts noteNewReport).
                if (reason === 'Child safety') expect(reportKind(goes)).toBe('child safety');
                await act(async () => { root.render(null); });
            }
        });
    }

    it('a tick taken off again, with a reason left picked under it: the block alone', async () => {
        await open('block');
        await tap('member-sheet-also');
        await pick('Spam or scam');
        await tap('member-sheet-also');
        await tap('member-sheet-submit');
        expect(phone.sent).toEqual([['block', SAM]]);
    });

    it('both ticks start off each time the sheet opens, and the button says what it does', async () => {
        await open('block');
        expect(text('member-sheet-submit')).toBe('Block');
        await tap('member-sheet-also');
        expect(text('member-sheet-submit')).toBe('Block and report');
        await act(async () => { root.render(null); });
        await open('block');
        expect(byId('member-sheet-also')?.querySelector('i')?.getAttribute('data-icon')).toBe('checkbox-blank-outline');
        await open('report', { open: null });
        await open('report');
        expect(byId('member-sheet-also')?.querySelector('i')?.getAttribute('data-icon')).toBe('checkbox-blank-outline');
        expect(text('member-sheet-submit')).toBe('Submit report');
    });
});

describe('what is said of it', () => {
    it('a block with its report: both; closing leaves their page, by OK and by Android\'s back', async () => {
        for (const way of ['ok', 'back'] as const) {
            Object.assign(ways, { closed: 0, blocked: 0 });
            await open('block');
            await tap('member-sheet-also');
            await pick('Other');
            await tap('member-sheet-submit');
            expect(text('member-sheet-done')).toContain("Sam is blocked. You can unblock them in Settings, under Blocked members. Thanks. This community's moderators will take a look.");
            if (way === 'ok') await tap('member-sheet-ok');
            else await act(async () => { modal.back!(); });
            expect(ways).toMatchObject({ closed: 0, blocked: 1 });
            await act(async () => { root.render(null); });
        }
    });

    it('a report that did not go with the block is never said to have gone: kept, or not; Child safety adds what to do now', async () => {
        const again = "To send a report again, open the member's profile, tap ⋯ (More options), then Report.";
        for (const [report, reason, line] of [
            ['waiting', 'Other', 'Your report has not gone yet. This phone keeps trying for 7 days.'],
            // Tried for as long as it takes, so no end is named.
            ['waiting', 'Child safety', 'Your report has not gone yet. This phone keeps trying until it does.'],
            ['not sent', 'Other', `Your report could not be sent. ${again}`],
            ['not sent', 'Child safety', `Your report could not be sent. ${again}`],
        ]) {
            phone.block = { made: true, report };
            await open('block');
            await tap('member-sheet-also');
            await pick(reason);
            await tap('member-sheet-submit');
            const said = text('member-sheet-done')!;
            expect(said).toContain('Sam is blocked.');
            expect(said).toContain(line);
            expect(said).not.toContain('Thanks');
            expect(said.includes('If a child is in danger right now, call your local emergency number first.')).toBe(reason === 'Child safety');
            await act(async () => { root.render(null); });
        }
    });

    it('a block that did not happen says so, and whether its report went; the sheet stays with what was picked', async () => {
        phone.block = { made: false, report: 'sent' };
        await open('report');
        await tap('member-sheet-also');
        await pick('Child safety');
        await tap('member-sheet-submit');
        expect(text('member-sheet-error')).toBe('Reported, but not blocked. Please try again.');
        phone.block = { made: false, report: 'waiting' };
        await tap('member-sheet-submit');
        expect(text('member-sheet-error')).toBe('That did not go through. Please try again.');
        expect(host.textContent).toContain('✓ Child safety');
        // Not made because they were on the list already: they are blocked.
        phone.onList = true;
        phone.block = { made: false, report: 'sent' };
        await tap('member-sheet-submit');
        expect(text('member-sheet-done')).toContain('Sam is blocked.');
    });

    it('a report alone that failed: the node\'s words, with the reason and the words kept for another try', async () => {
        phone.reportFails = new Error('You have sent a lot of reports recently. Please try again in an hour.');
        await open('report');
        await pick('Child safety');
        await write('he asked my son for photos');
        await tap('member-sheet-submit');
        expect(text('member-sheet-error')).toBe('You have sent a lot of reports recently. Please try again in an hour.');
        expect((host.querySelector('input') as HTMLInputElement).value).toBe('he asked my son for photos');
        phone.reportFails = null;
        await tap('member-sheet-submit');
        expect(phone.sent).toEqual([['report', ME, SAM, 'Child safety: he asked my son for photos']]);
        await tap('member-sheet-ok');
        expect(ways).toMatchObject({ closed: 1, blocked: 0 });
    });

    it('while it sends, a second tap sends nothing and Android\'s back closes nothing', async () => {
        let answer!: () => void;
        phone.hold = new Promise<void>((r) => { answer = r; });
        await open('block');
        await tap('member-sheet-submit');
        await tap('member-sheet-submit');
        await act(async () => { modal.back!(); });
        expect(ways).toMatchObject({ closed: 0, blocked: 0 });
        answer();
        await settle();
        expect(phone.sent).toEqual([['block', SAM]]);
        expect(text('member-sheet-done')).toContain('Sam is blocked.');
    });
});

describe('what the member they name can see of a report', () => {
    const PROMISE = 'Sam is not told who sent it.';
    for (const [sees, line] of [
        [true, 'Sam helps run this community, so they may see this report.'],
        [false, PROMISE],
        [null, 'That includes Sam, if they help run this community.'],
    ] as const) {
        it(`${sees === null ? 'not known (offline, an enterprise)' : sees ? 'an owner, admin or moderator' : 'no role'}: the same sentence on both sheets, and the promise only where it holds`, async () => {
            phone.sees = sees;
            await open('report');
            expect(text('member-sheet-note')).toBe(`Your community's moderators read this and see it came from you. ${line}`);
            await act(async () => { root.render(null); });
            await open('block');
            expect(byId('member-sheet-note'), 'a block alone is no report').toBeNull();
            await tap('member-sheet-also');
            expect(text('member-sheet-note')).toBe(`Your community's moderators read this and see it came from you. ${line}`);
            if (sees !== false) expect(host.textContent).not.toContain(PROMISE);
        });
    }
});

describe('the sheet itself', () => {
    it('Cancel and the main button stay outside what scrolls, so a small screen always shows them', async () => {
        await open('block');
        await tap('member-sheet-also');
        const scrolls = host.querySelector('input')!.closest('[data-testid="member-sheet-block"] > div')!;
        expect(scrolls.contains(byId('member-sheet-also'))).toBe(true);
        expect(scrolls.contains(byId('member-sheet-cancel'))).toBe(false);
        expect(scrolls.contains(byId('member-sheet-submit'))).toBe(false);
    });

    it('every word is through t(), with a name and without one', async () => {
        setLanguage('xx' as never);
        for (const name of ['Sam', null]) for (const sees of [true, false, null]) {
            phone.sees = sees;
            await open('menu', { name });
            expect(bypassing(host, ['Sam'])).toEqual([]);
            for (const view of ['report', 'block'] as const) {
                await act(async () => { root.render(null); });
                await open(view, { name });
                await tap('member-sheet-also');
                expect(bypassing(host, ['Sam'])).toEqual([]);
                await pick(pseudoLocalise('Child safety'));
                phone.block = { made: true, report: 'waiting' };
                await tap('member-sheet-submit');
                expect(bypassing(host, ['Sam'])).toEqual([]);
            }
            await act(async () => { root.render(null); });
        }
        expect(alerts.said).toEqual([]);
    });
});
