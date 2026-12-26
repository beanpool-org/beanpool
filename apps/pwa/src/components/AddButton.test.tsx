/** The floating add button (DESIGN-market-small-screens-2612-fable.md §3.4): round on a small screen, and never over something to tap. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AddButton, controlUnder } from './AddButton';

const BOX = { left: 248, top: 380, right: 304, bottom: 436 };
const WIDTH = window.innerWidth;

/** jsdom has no hit testing: what the browser would find at every point under the button, topmost first. */
function under(...found: Element[]) {
    (document as unknown as { elementsFromPoint: unknown }).elementsFromPoint = vi.fn(() => found);
}
function page(html: string): HTMLElement {
    const host = document.createElement('div');
    host.innerHTML = html;
    document.body.appendChild(host);
    return host;
}
const windowIs = (width: number) => { Object.defineProperty(window, 'innerWidth', { value: width, configurable: true }); };
const frame = () => act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });

afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
    delete (document as unknown as { elementsFromPoint?: unknown }).elementsFromPoint;
    windowIs(WIDTH);
});

describe('what counts as something to tap under the button', () => {
    it.each([
        ['a button', '<button data-hit>Vote</button>', true],
        ['the words inside a button', '<button><span data-hit>Vote</span></button>', true],
        ['a link', '<a href="/x" data-hit>See all</a>', true],
        ['a video', '<video data-hit></video>', true],
        ['a switch', '<div role="switch" data-hit></div>', true],
        ['a box to type in', '<input data-hit>', true],
        ['plain words', '<p data-hit>Older listings</p>', false],
        ['a feed\'s whole card, which opens wherever else it is tapped', '<div role="button" data-whole-card><p data-hit>A ladder</p></div>', false],
        ['a whole card that is a button', '<button data-whole-card><span data-hit>Working bee</span></button>', false],
        ['a vote inside a whole card', '<div role="button" data-whole-card><button data-hit>Yes</button></div>', true],
    ])('%s', (_name, html, counts) => {
        under(page(html).querySelector('[data-hit]')!);
        expect(controlUnder(BOX, null)).toBe(counts);
    });

    it('not the button itself', () => {
        const self = page('<button data-hit><span>+</span></button>').querySelector('button')!;
        under(self.firstElementChild!, self);
        expect(controlUnder(BOX, self)).toBe(false);
    });
});

describe('AddButton', () => {
    const draw = (onAdd = vi.fn()) => { render(<AddButton testId="add" words="+ ADD POST" name="Add a post" onAdd={onAdd} />); return onAdd; };

    it('at 320 px: a round "+", read out with its words, that adds', () => {
        windowIs(320);
        const onAdd = draw();
        const button = screen.getByRole('button', { name: 'Add a post' });
        expect(button).toHaveTextContent(/^\+$/);
        fireEvent.click(button);
        expect(onAdd).toHaveBeenCalledTimes(1);
    });

    it.each([360, 768, 1280])('at %i px: its words show', (width) => {
        windowIs(width);
        draw();
        expect(screen.getByRole('button', { name: '+ ADD POST' })).toBeInTheDocument();
    });

    it('steps aside while a button rests under it, and is back once the page scrolls it clear', async () => {
        draw();
        await frame();
        const button = screen.getByTestId('add');
        expect(button.style.visibility).toBe('');
        under(page('<button data-hit>Vote</button>').querySelector('[data-hit]')!);
        fireEvent.scroll(document.body);
        await frame();
        expect(button.style.visibility).toBe('hidden');
        under();
        fireEvent.scroll(document.body);
        await frame();
        expect(button.style.visibility).toBe('');
    });
});
