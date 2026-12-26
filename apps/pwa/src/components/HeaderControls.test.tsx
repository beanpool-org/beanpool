/**
 * useDotOnlyChip's wiring, with the layout stubbed (jsdom lays nothing out): a header that mounts after the first render
 * with the same title, as App's does after "Loading...", is measured, and the chip goes to its dot only where the title
 * wouldn't fit beside its words. The real layout at every width and text size is e2e/tour-check.mjs's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HeaderTitle, useDotOnlyChip } from './HeaderControls';
import { SyncChip } from './SyncChip';

/**
 * The title's words' width; the room beside the chip's words is 100 px (HeaderTitle's middle, which the needs-you icons
 * beside the title give way in, so they never count) and the words are 50.
 */
let wordsOfTitle = 0;
const rangeRect = Range.prototype.getBoundingClientRect;

beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const el = this as HTMLElement;
        const width = el.tagName === 'HEADER' ? 300 : el.dataset.chipWords !== undefined ? 50 : el.dataset.headerMiddle !== undefined ? 100 : 0;
        return { width, height: 20, top: 0, left: 0, right: width, bottom: 20, x: 0, y: 0, toJSON() {} } as DOMRect;
    });
    Range.prototype.getBoundingClientRect = function () {
        return { width: wordsOfTitle, height: 20, top: 0, left: 0, right: wordsOfTitle, bottom: 20, x: 0, y: 0, toJSON() {} } as DOMRect;
    };
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Range.prototype.getBoundingClientRect = rangeRect;
});

function Header({ ready, title }: { ready: boolean; title: string }) {
    const [ref, dotOnly] = useDotOnlyChip(title);
    if (!ready) return <p>Loading...</p>;
    return (
        <header ref={ref}>
            <SyncChip mode="online" ago={null} pulsing={false} stacked dotOnly={dotOnly} />
            <HeaderTitle title={title} />
        </header>
    );
}

describe('useDotOnlyChip', () => {
    it('measures a header that mounts after loading with the same title: too wide beside the words, the dot alone', () => {
        wordsOfTitle = 120; // + the title's 12 px of padding: 132 > 100
        const { rerender } = render(<Header ready={false} title="Commons" />);
        rerender(<Header ready title="Commons" />);
        expect(screen.getByTestId('sync-chip').dataset.dotOnly).toBe('true');
    });

    it('keeps the words where the title fits beside them', () => {
        wordsOfTitle = 60; // 72 <= 100
        render(<Header ready title="Home" />);
        expect(screen.getByTestId('sync-chip').dataset.dotOnly).toBe('false');
    });
});

describe('useDotOnlyChip beside the bell', () => {
    function WithBell() {
        const [ref, dotOnly] = useDotOnlyChip('Commons', { bell: true });
        return (
            <header ref={ref}>
                <SyncChip mode="online" ago={null} pulsing={false} stacked dotOnly={dotOnly} />
                <HeaderTitle title="Commons" />
            </header>
        );
    }

    it('keeps the smallest bell its 28 px: a title that fits beside the words but not beside them and the bell, the dot', () => {
        wordsOfTitle = 70; // 82 <= 100 on its own, 110 > 100 with the bell
        render(<WithBell />);
        expect(screen.getByTestId('sync-chip').dataset.dotOnly).toBe('true');
    });
});

describe("the map's logo makes room for the bell", () => {
    /** The chip's words 50 px; the bean 40, the word 160. The middle starts after the chip and ends at the pill. */
    function layout(row: number, left: number, right: number) {
        vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
            const el = this as HTMLElement;
            const [from, to] = el.tagName === 'HEADER' ? [0, row]
                : el.dataset.headerMiddle !== undefined ? [left, right]
                : el.dataset.chipWords !== undefined ? [0, 50]
                : el.dataset.logoWord !== undefined ? [0, 160]
                : el.tagName === 'IMG' ? [0, 40]
                : [0, 0];
            return { width: to - from, height: 20, top: 0, left: from, right: to, bottom: 20, x: from, y: 0, toJSON() {} } as DOMRect;
        });
    }

    function MapRow() {
        const [ref, dotOnly, logo] = useDotOnlyChip(null, { bell: true });
        return (
            <header ref={ref}>
                <SyncChip mode="online" ago={null} pulsing={false} stacked dotOnly={dotOnly} />
                <HeaderTitle title={null} />
                <div data-testid="header-logo">
                    <div>
                        <img alt="" />
                        <span data-logo-word>BeanPool</span>
                    </div>
                </div>
                <output>{`${logo.shift} ${logo.wordHidden ? 'bean' : 'word'} ${dotOnly ? 'dot' : 'words'}`}</output>
            </header>
        );
    }
    const fit = () => document.querySelector('output')!.textContent;

    it('stays where it is drawn where it is clear of the chip and leaves the bell its room', () => {
        layout(700, 110, 584);
        render(<MapRow />);
        expect(fit()).toBe('0 word words');
    });

    it('moves aside before it gives anything up', () => {
        // Usually 500/2 - 12 - 100 = 138 to 338; the bell needs it to end at 348 - 32 = 316, clear of 90 + 4.
        layout(500, 90, 348);
        render(<MapRow />);
        expect(fit()).toBe('-22 word words');
    });

    it('then the chip goes to its dot', () => {
        // Beside the words 94 to 268 is too little for 200; beside the dot, 44 to 268 holds it.
        layout(420, 90, 300);
        render(<MapRow />);
        expect(fit()).toBe('-30 word dot');
    });

    it('and on a phone the bean alone', () => {
        layout(320, 106, 204);
        render(<MapRow />);
        expect(fit()).toBe('0 bean words');
    });
});

describe('HeaderTitle', () => {
    it('renders with button role, tabIndex 0, and triggers onClick on Enter/Space keys when onClick is provided', () => {
        const handleClick = vi.fn();
        render(<HeaderTitle title="Commons" onClick={handleClick} />);

        const titleEl = screen.getByTestId('header-title');
        expect(titleEl.getAttribute('role')).toBe('button');
        expect(titleEl.getAttribute('tabindex')).toBe('0');

        fireEvent.keyDown(titleEl, { key: 'Enter' });
        expect(handleClick).toHaveBeenCalledTimes(1);

        fireEvent.keyDown(titleEl, { key: ' ' });
        expect(handleClick).toHaveBeenCalledTimes(2);
    });

    it('omits button role and tabIndex when onClick is not provided', () => {
        render(<HeaderTitle title="Commons" />);

        const titleEl = screen.getByTestId('header-title');
        expect(titleEl.getAttribute('role')).toBeNull();
        expect(titleEl.getAttribute('tabindex')).toBeNull();
    });
});
