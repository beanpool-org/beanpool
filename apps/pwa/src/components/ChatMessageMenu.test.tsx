/**
 * A message and its menu on the web (slice CH8; components/ChatMessageMenu.tsx, lib/message-press.ts): how a finger, a mouse and
 * a keyboard open it, what each row does to the menu and to the keys, and that Back closes it before the chat. What each chat
 * offers is held on the real screens (pages/MessagesPage.message-actions.test.tsx, OutsideChats.render.test.tsx), where it sits
 * and that the thread stays put in a real browser (e2e/message-menu-shots.mjs).
 */
import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MessageActions } from '@beanpool/core';
import { useChatBack } from '../lib/chat-back';
import { HOLD_MS } from '../lib/message-press';
import { messageArrow, messageOffers, openMessageMenu } from '../message-menu.test-support';
import { COPIED_CLOSE_MS, ChatMessage, type MessageMenu } from './ChatMessageMenu';

const NOTHING: MessageActions = { reply: false, react: false, copy: false, edit: false, delete: false, remove: false, report: false };
const ALL: MessageActions = { reply: true, react: true, copy: true, edit: true, delete: true, remove: true, report: true };
const did = vi.fn();
const leaveChat = vi.fn();
let menu: Partial<MessageMenu> = {};
let hasBox = true;

/** A chat of two: Bob's line, whose menu each test sets, and one that offers nothing. */
function Chat() {
    const box = useRef<HTMLTextAreaElement>(null);
    useChatBack(true, leaveChat);
    const toBox = (what: string) => () => { did(what); box.current?.focus(); };
    const say = (what: string) => () => { did(what, document.activeElement?.getAttribute('data-testid')); };
    return (
        <div>
            <ChatMessage
                testId="bubble"
                menu={{ actions: ALL, author: 'Bob', words: 'See the plan', copy: 'See the plan', onReply: toBox('reply'), onEdit: toBox('edit'), onDelete: say('delete'), onRemove: say('remove'), onReport: say('report'), onReact: (e) => did('react', e), ...menu }}
                after={(open) => <button type="button" data-testid="badge" onClick={open}>👍</button>}
            >
                <span>See the plan</span> <a href="https://riverside.example/beds" onClick={(e) => { did('link'); e.preventDefault(); }}>the beds</a>
            </ChatMessage>
            <ChatMessage testId="quiet" menu={{ actions: NOTHING, words: '' }}><span>Bob joined</span></ChatMessage>
            {hasBox && <textarea ref={box} data-testid="box" />}
        </div>
    );
}

beforeAll(() => {
    if (!('PointerEvent' in window)) {
        class FakePointerEvent extends MouseEvent {
            pointerId: number; isPrimary: boolean; pointerType: string;
            constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 1; this.isPrimary = init.isPrimary ?? true; this.pointerType = init.pointerType ?? 'mouse'; }
        }
        Object.defineProperty(window, 'PointerEvent', { configurable: true, value: FakePointerEvent });
    }
});
beforeEach(() => { menu = {}; hasBox = true; did.mockReset(); leaveChat.mockReset(); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(async () => {
    cleanup();
    // jsdom's history travels on a timer: run it out while the clock is still the test's, or the next chat waits for it for ever.
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const words = () => screen.getByText('See the plan', { selector: 'span' });
const link = () => screen.getByRole('link');
const open = () => screen.queryByTestId('message-menu');
const at = { pointerId: 1, isPrimary: true, clientX: 40, clientY: 60 };
const down = (el: Element, pointerType = 'touch') => fireEvent.pointerDown(el, { ...at, pointerType });
const up = (el: Element, pointerType = 'touch') => fireEvent.pointerUp(el, { ...at, pointerType });
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const tap = (el: Element, pointerType = 'touch') => { down(el, pointerType); up(el, pointerType); fireEvent.click(el, at); };
/** A press the browser would do something with of its own, unless it is prevented. */
const rightClick = (el: Element) => { const e = createEvent.contextMenu(el, at); fireEvent(el, e); return e.defaultPrevented; };

describe('nothing to press on a message until its menu is open', () => {
    it('a message has one button, its arrow, named and described; one that offers nothing has none, and keeps the browser\'s right-click', () => {
        render(<Chat />);
        const arrow = messageArrow(words())!;
        expect(within(screen.getByTestId('bubble')).queryAllByRole('button')).toHaveLength(0);
        expect(arrow).toHaveAccessibleName('Message menu');
        expect(arrow).toHaveAccessibleDescription('See the plan the beds');
        expect(arrow).toHaveAttribute('aria-expanded', 'false');
        expect(messageArrow(screen.getByText('Bob joined'))).toBeNull();
        expect(rightClick(screen.getByText('Bob joined'))).toBe(false);
        expect(open()).toBeNull();
    });

    it('the menu has the phone\'s rows, in its order and words, under a line quoting the message', () => {
        render(<Chat />);
        expect(messageOffers(words())).toEqual(['react', 'reply', 'copy', 'edit', 'delete', 'remove', 'report']);
        const box = openMessageMenu(words());
        expect([...box.querySelectorAll('[data-chat-menu-row]')].map((r) => r.textContent)).toEqual(['Reply', 'Copy', 'Edit', 'Delete', 'Remove', 'Report']);
        expect(box).toHaveAccessibleName('Bob: See the plan');
        expect(messageArrow(words())).toHaveAttribute('aria-expanded', 'true');
    });
});

describe('a finger', () => {
    it('taps the words: the menu opens', () => {
        render(<Chat />);
        tap(words());
        expect(open()).not.toBeNull();
    });

    it('taps a link: the link\'s own, and no menu', () => {
        render(<Chat />);
        tap(link());
        expect(did.mock.calls).toEqual([['link']]);
        expect(open()).toBeNull();
    });

    for (const [name, el] of [['the words', words], ['a link', link]] as const) {
        it(`holds ${name}: the menu opens as the hold is done, and the lift presses nothing in it`, () => {
            render(<Chat />);
            down(el());
            wait(HOLD_MS - 10);
            expect(open()).toBeNull();
            wait(10);
            expect(open()).not.toBeNull();
            // The finger is over the sheet now: some browsers make a click there of its lift, or a long press of their own.
            const reply = screen.getByTestId('message-menu-reply');
            expect(rightClick(reply)).toBe(true);
            up(reply);
            fireEvent.click(reply, at);
            expect(did).not.toHaveBeenCalled();
            expect(open()).not.toBeNull();
            // The next press is a press.
            tap(reply);
            expect(did.mock.calls).toEqual([['reply']]);
        });
    }

    it('scrolls: a finger that moves opens nothing, and one that drifts a little still holds', () => {
        render(<Chat />);
        down(words());
        fireEvent.pointerMove(words(), { ...at, clientY: 75, pointerType: 'touch' });
        wait(HOLD_MS * 2);
        expect(open()).toBeNull();
        down(words());
        fireEvent.pointerMove(words(), { ...at, clientY: 65, pointerType: 'touch' });
        wait(HOLD_MS);
        expect(open()).not.toBeNull();
    });

    it('scrolls and the browser takes it over (pointercancel): nothing opens', () => {
        render(<Chat />);
        down(words());
        fireEvent.pointerCancel(words(), { ...at, pointerType: 'touch' });
        wait(HOLD_MS * 2);
        expect(open()).toBeNull();
    });

    it('holds where the browser says so first (Android\'s contextmenu): one menu, and none of the browser\'s own', () => {
        render(<Chat />);
        down(words());
        wait(HOLD_MS - 100);
        expect(rightClick(words())).toBe(true);
        expect(screen.getAllByTestId('message-menu')).toHaveLength(1);
        wait(HOLD_MS);
        expect(screen.getAllByTestId('message-menu')).toHaveLength(1);
    });
});

describe('a mouse', () => {
    it('clicks, or presses and holds, to select the words: nothing opens', () => {
        render(<Chat />);
        tap(words(), 'mouse');
        down(words(), 'mouse');
        wait(HOLD_MS * 2);
        up(words(), 'mouse');
        expect(open()).toBeNull();
    });

    it('right-clicks the words, or a link in them: our menu, not the browser\'s', () => {
        render(<Chat />);
        for (const el of [words(), link()]) {
            down(el, 'mouse');
            expect(rightClick(el)).toBe(true);
            expect(open()).not.toBeNull();
            fireEvent.keyDown(window, { key: 'Escape' });
            expect(open()).toBeNull();
        }
    });

    it('clicks the reactions under the message: the same menu', () => {
        render(<Chat />);
        fireEvent.click(screen.getByTestId('badge'));
        expect(open()).toHaveAccessibleName('Bob: See the plan');
    });
});

describe('where the menu is on a wide screen', () => {
    const HIGH = 800, WIDE = 1280, MARGIN = 16;
    const rect = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h, width: w, height: h, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    /** A window of 1280 × 800, a menu `tall`, the message's arrow at `arrow` and its reactions' badge at `badge` (px from the window's top). */
    const layout = (tall: number, arrow: number, badge = 600) => {
        const html = document.documentElement;
        vi.spyOn(html, 'clientWidth', 'get').mockReturnValue(WIDE);
        vi.spyOn(html, 'clientHeight', 'get').mockReturnValue(HIGH);
        vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(tall - 2);
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(336);
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            if (this.hasAttribute('data-message-arrow')) return rect(500, arrow, 28, 28);
            return this.dataset.testid === 'badge' ? rect(300, badge, 40, 24) : rect(0, 0, 0, 0);
        });
    };
    const place = () => {
        const style = open()!.style;
        return { top: parseFloat(style.getPropertyValue('--chat-menu-top')), right: parseFloat(style.getPropertyValue('--chat-menu-right')) };
    };
    afterEach(() => { vi.restoreAllMocks(); });

    // Every way in × a message anywhere, in the window or scrolled out of it either way × a menu short, tall and taller than the window.
    const presses: Array<[string, (y: number) => void]> = [
        ['its arrow, or Enter on it', () => fireEvent.click(messageArrow(words())!)],
        ['a right-click', (y) => fireEvent.contextMenu(words(), { clientX: 40, clientY: y })],
        ['its badge, by mouse', (y) => fireEvent.click(screen.getByTestId('badge'), { detail: 1, clientX: 310, clientY: y })],
        ['its badge, by Enter', () => fireEvent.click(screen.getByTestId('badge'), { detail: 0 })],
    ];
    for (const [how, press] of presses) {
        it(`${how}: all of it in the window, wherever the message is`, () => {
            const out: string[] = [];
            for (const tall of [256, 332, 700, 1500]) {
                for (const y of [-5000, -799, -60, -29, 0, 15, 16, 300, 500, 760, 799, 830, 2400]) {
                    layout(tall, y, y);
                    const view = render(<Chat />);
                    press(Math.min(HIGH, Math.max(0, y)));
                    const { top } = place();
                    const bottom = top + Math.min(tall, HIGH - 2 * MARGIN);
                    if (!(top >= MARGIN && bottom <= HIGH - MARGIN)) out.push(`${tall} px menu, message at ${y}: ${top} to ${bottom}`);
                    view.unmount();
                    vi.restoreAllMocks();
                }
            }
            expect(out).toEqual([]);
        });
    }

    it('the badge of a message whose top is scrolled away: the menu opens where the badge was pressed, or by the badge from the keyboard', () => {
        layout(256, -799, 430);
        render(<Chat />);
        const badge = screen.getByTestId('badge');
        fireEvent.click(badge, { detail: 1, clientX: 310, clientY: 440 });
        expect(place()).toEqual({ top: 440, right: WIDE - 310 - 336 });
        fireEvent.keyDown(window, { key: 'Escape' });
        fireEvent.click(badge, { detail: 0 });
        expect(place()).toEqual({ top: 458, right: WIDE - 300 - 336 });
    });

    // The side menu is there from 768 px, 256 px wide (App.tsx, w-64), with the chat in <main> beside it. Every width × whose
    // message × how long it is × way in.
    const SIDE = 256, MENU = 336;
    const WIDTHS = [768, 834, 1024, 1280, 1440, 1920];
    it.each(WIDTHS)('at %i px it stays in the chat, never over the side menu, whoever wrote the message and however it is opened', (wide) => {
        const out: string[] = [];
        for (const mine of [false, true]) for (const long of [40, 120, 300, 480]) for (const [how, way] of presses) {
            const left = mine ? wide - 16 - long : SIDE + 16;
            layout(256, 300, 330);
            vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(wide);
            vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
                if (this.tagName === 'MAIN') return rect(SIDE, 0, wide - SIDE, HIGH);
                if (this.hasAttribute('data-message-arrow')) return rect(left + long - 28, 300, 28, 28);
                return this.dataset.testid === 'badge' ? rect(left, 330, 40, 24) : rect(0, 0, 0, 0);
            });
            const view = render(<main><Chat /></main>);
            for (const x of how === 'a right-click' ? [left, left + long - 1] : [left + 10]) {
                if (how === 'a right-click') fireEvent.contextMenu(words(), { clientX: x, clientY: 310 });
                else if (how === 'its badge, by mouse') fireEvent.click(screen.getByTestId('badge'), { detail: 1, clientX: x, clientY: 340 });
                else way(310);
                const right = wide - place().right;
                if (right - MENU < SIDE || right > wide) out.push(`${mine ? 'mine' : 'theirs'}, ${long} px, ${how} at ${x}: ${right - MENU} to ${right}`);
                fireEvent.keyDown(window, { key: 'Escape' });
            }
            view.unmount();
            vi.restoreAllMocks();
        }
        expect(out).toEqual([]);
    });

    it('in view, it is where it was: under the arrow, under the press, or above either where there is no room under', () => {
        for (const [arrow, want] of [[100, 132], [700, 700 - 256 - 4]]) {
            layout(256, arrow);
            const view = render(<Chat />);
            openMessageMenu(words());
            expect(place().top, `arrow at ${arrow}`).toBe(want);
            view.unmount();
            vi.restoreAllMocks();
        }
        layout(256, 100);
        render(<Chat />);
        for (const [y, want] of [[300, 300], [700, 700 - 256 - 4]]) {
            fireEvent.contextMenu(words(), { clientX: 40, clientY: y });
            expect(place().top, `pressed at ${y}`).toBe(want);
            fireEvent.keyDown(window, { key: 'Escape' });
        }
    });
});

describe('the keys', () => {
    it('go to the first row, and back to the message without scrolling to it, however the menu closes', () => {
        render(<Chat />);
        const arrow = messageArrow(words())!;
        const focus = vi.spyOn(HTMLElement.prototype, 'focus');
        const ways: Array<() => void> = [
            () => fireEvent.keyDown(window, { key: 'Escape' }),
            () => fireEvent.click(within(open()!).getByRole('button', { name: 'Close menu' })),
            () => fireEvent.click(open()!.parentElement!),
        ];
        for (const close of ways) {
            openMessageMenu(words());
            expect(document.activeElement).toBe(screen.getByTestId('message-menu-reply'));
            focus.mockClear();
            close();
            expect(open()).toBeNull();
            expect(document.activeElement).toBe(arrow);
            expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
        }
        focus.mockRestore();
    });

    it('Reply and Edit put them in the message box, where they stay; with no box they go back to the message', async () => {
        const first = render(<Chat />);
        for (const what of ['reply', 'edit']) {
            fireEvent.click(within(openMessageMenu(words())).getByTestId(`message-menu-${what}`));
            await act(async () => {});
            expect(open()).toBeNull();
            expect(document.activeElement).toBe(screen.getByTestId('box'));
        }
        first.unmount();
        hasBox = false;
        render(<Chat />);
        fireEvent.click(within(openMessageMenu(words())).getByTestId('message-menu-reply'));
        await act(async () => {});
        expect(document.activeElement).toBe(messageArrow(words()));
    });

    it('Delete, Remove and Report start with them on the message, so what each opens gives them back to it', () => {
        render(<Chat />);
        for (const what of ['delete', 'remove', 'report']) {
            fireEvent.click(within(openMessageMenu(words())).getByTestId(`message-menu-${what}`));
            expect(open()).toBeNull();
            expect(did).toHaveBeenLastCalledWith(what, 'message-menu-toggle');
        }
    });

    it('a greyed Edit says why, lights up under no mouse, and does nothing', () => {
        menu = { actions: { ...ALL, edit: false, editClosed: true } };
        render(<Chat />);
        expect(messageOffers(words())).toEqual(['react', 'reply', 'copy', 'editClosed', 'delete', 'remove', 'report']);
        const row = within(openMessageMenu(words())).getByTestId('message-menu-edit-closed');
        expect(row).toHaveAccessibleName('Edit You can edit a message for 15 minutes after sending it.');
        expect(row.className).not.toContain('hover:');
        expect(screen.getByTestId('message-menu-reply').className).toContain('hover:');
        fireEvent.click(row);
        expect(did).not.toHaveBeenCalled();
        expect(open()).not.toBeNull();
    });
});

describe('Copy and the reactions', () => {
    const clipboard = (writeText: () => Promise<void>) => vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });

    it('Copy says Copied on its row, and aloud, then the menu goes', async () => {
        const writeText = vi.fn(async () => {});
        clipboard(writeText);
        render(<Chat />);
        fireEvent.click(within(openMessageMenu(words())).getByTestId('message-menu-copy'));
        await act(async () => {});
        expect(writeText).toHaveBeenCalledWith('See the plan');
        expect(screen.getByTestId('message-menu-copy').textContent).toBe('Copied');
        expect(within(open()!).getByRole('status').textContent).toBe('Copied');
        wait(COPIED_CLOSE_MS - 1);
        expect(open()).not.toBeNull();
        wait(1);
        expect(open()).toBeNull();
        expect(document.activeElement).toBe(messageArrow(words()));
    });

    it('Copy that the browser refuses says so, and the menu stays', async () => {
        clipboard(async () => { throw new Error('no'); });
        render(<Chat />);
        fireEvent.click(within(openMessageMenu(words())).getByTestId('message-menu-copy'));
        await act(async () => {});
        expect(within(open()!).getByRole('status').textContent).toBe('Could not copy');
        wait(COPIED_CLOSE_MS * 3);
        expect(screen.getByTestId('message-menu-copy').textContent).toBe('Could not copy');
    });

    it('a reaction is sent and closes the menu; mine is marked', () => {
        menu = { reaction: '🙏' };
        render(<Chat />);
        const row = within(openMessageMenu(words())).getByTestId('message-menu-reactions');
        const seven = within(row).getAllByRole('button');
        expect(seven.map((b) => b.textContent)).toEqual(['👍', '❤️', '😂', '😮', '😢', '🙏', '😁']);
        expect(seven.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)).toEqual(['🙏']);
        fireEvent.click(seven[1]);
        expect(did.mock.calls).toEqual([['react', '❤️']]);
        expect(open()).toBeNull();
        expect(document.activeElement).toBe(messageArrow(words()));
    });
});

describe('the chat under it', () => {
    it('Back closes the menu and leaves the chat open; the next Back leaves the chat', async () => {
        const settled = () => act(async () => { await vi.advanceTimersByTimeAsync(100); });
        render(<Chat />);
        await settled();
        openMessageMenu(words());
        await settled();
        window.history.back();
        await settled();
        expect(open()).toBeNull();
        expect(leaveChat).not.toHaveBeenCalled();
        window.history.back();
        await settled();
        expect(leaveChat).toHaveBeenCalledTimes(1);
    });

    it('a message deleted while its menu is open takes the menu with it', () => {
        const view = render(<Chat />);
        openMessageMenu(words());
        menu = { actions: NOTHING };
        view.rerender(<Chat />);
        expect(open()).toBeNull();
        expect(messageArrow(words())).toBeNull();
    });
});
