/**
 * useDotOnlyChip's wiring, with the layout stubbed (jsdom lays nothing out): a header that mounts after the first render
 * with the same title, as App's does after "Loading...", is measured, and the chip goes to its dot only where the title
 * wouldn't fit beside its words. The real layout at every width and text size is e2e/tour-check.mjs's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HEADER_BELL_MIN_PX, HEADER_LOGO_CLEAR_PX, HEADER_LOGO_OFFSET_PX, HeaderTitle, useDotOnlyChip } from './HeaderControls';
import { SyncChip } from './SyncChip';
import { SyncStatus } from './SyncStatus';
import * as api from '../lib/api';
import * as identityLib from '../lib/identity';
import * as syncLib from '../lib/sync';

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

/**
 * SyncStatus draws its chip inside a button while the node refuses the account, and bare otherwise, so the chip is a new
 * element each time the sentence comes or goes. A header that kept the first one measured a chip no longer on the page and
 * went between the words and the dot on every frame (PR #3496's deciding review).
 */
describe('useDotOnlyChip when the chip is drawn anew under a header already on the screen', () => {
    /** Frames the page draws: ResizeObserver reports what changed size since (a removed element's is 0), then the frame's callbacks run. */
    let drawFrame: () => void;

    beforeEach(() => {
        const observers = new Set<{ report: () => void }>();
        vi.stubGlobal('ResizeObserver', class {
            private sizes = new Map<Element, number>();
            private self: { report: () => void };
            constructor(cb: () => void) {
                this.self = { report: () => {
                    let changed = false;
                    for (const [e, was] of this.sizes) {
                        const is = e.getBoundingClientRect().width;
                        if (is !== was) { this.sizes.set(e, is); changed = true; }
                    }
                    if (changed) cb();
                } };
                observers.add(this.self);
            }
            observe(e: Element) { this.sizes.set(e, -1); }
            unobserve(e: Element) { this.sizes.delete(e); }
            disconnect() { observers.delete(this.self); }
        });
        let queued = new Map<number, FrameRequestCallback>();
        let id = 0;
        vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { queued.set(++id, cb); return id; });
        vi.stubGlobal('cancelAnimationFrame', (n: number) => { queued.delete(n); });
        drawFrame = () => act(() => {
            const run = [...queued.values()];
            queued = new Map();
            run.forEach(cb => cb(0));
            [...observers].forEach(o => o.report());
        });
        // The row's middle has 100 px beside the chip's words (50 px) and 150 beside its dot. Off the page, nothing has a size.
        vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
            const el = this as HTMLElement;
            const dot = document.querySelector<HTMLElement>('[data-testid="sync-chip"]')?.dataset.dotOnly === 'true';
            const width = !el.isConnected ? 0
                : el.tagName === 'HEADER' ? 300
                : el.dataset.chipWords !== undefined ? 50
                : el.dataset.testid === 'sync-chip' ? (dot ? 30 : 80)
                : el.dataset.headerMiddle !== undefined ? (dot ? 150 : 100)
                : 0;
            return { width, height: 20, top: 0, left: 0, right: width, bottom: 20, x: 0, y: 0, toJSON() {} } as DOMRect;
        });
        vi.spyOn(identityLib, 'loadIdentity').mockResolvedValue({ publicKey: 'pk', privateKey: 'sk', callsign: 'Zara', createdAt: '2026-01-01T00:00:00.000Z' });
        vi.spyOn(syncLib, 'onSyncChange').mockImplementation((cb) => {
            cb({ connected: false, lastSyncTime: null, merkleRoot: null, accountCount: 0 });
            return () => {};
        });
    });

    function AppRow() {
        const [ref, dotOnly] = useDotOnlyChip('Commons', { bell: true });
        return (
            <header ref={ref}>
                <SyncStatus isMember stacked dotOnly={dotOnly} />
                <HeaderTitle title="Commons" />
            </header>
        );
    }
    const chip = () => screen.getByTestId('sync-chip');
    /** What the chip shows on each of the next ten frames. */
    const tenFrames = () => Array.from({ length: 10 }, () => { drawFrame(); return chip().dataset.dotOnly === 'true' ? 'dot' : 'words'; });
    const settled = (as: string) => Array.from({ length: 10 }, () => as);
    /** The probe again, as when the member comes back to the tab. */
    const probeAgain = async () => {
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        fireEvent(document, new Event('visibilitychange'));
        hidden.mockReturnValue(false);
        await act(async () => { fireEvent(document, new Event('visibilitychange')); });
    };

    it.each([
        // The title's words, and 12 px of padding and the bell's 28 beside them: 130 fits beside the dot alone, 95 beside the words.
        { titleWords: 90, shows: 'dot' },
        { titleWords: 55, shows: 'words' },
        // 170 fits beside neither: the title is cut.
        { titleWords: 130, shows: 'dot' },
    ])('$titleWords px of title: the chip stays at its $shows when the node refuses the account, and when it takes it back', async ({ titleWords, shows }) => {
        wordsOfTitle = titleWords;
        let refuse: (e: Error) => void = () => {};
        const probe = vi.spyOn(api, 'checkMembership').mockReturnValue(new Promise((_, no) => { refuse = no; }));
        await act(async () => { render(<AppRow />); });
        expect(tenFrames()).toEqual(settled(shows));
        const first = chip();
        expect(screen.queryByTestId('sync-note')).toBeNull();

        await act(async () => { refuse(Object.assign(new Error('closed'), { status: 403, code: 'account_closed' })); });
        expect(screen.getByTestId('sync-note')).toBeInTheDocument();
        const second = chip();
        expect(second).not.toBe(first);
        expect(tenFrames()).toEqual(settled(shows));

        probe.mockResolvedValue({ isMember: true, callsign: 'Zara' });
        await probeAgain();
        expect(screen.queryByTestId('sync-note')).toBeNull();
        expect(chip()).not.toBe(second);
        expect(tenFrames()).toEqual(settled(shows));
    });

    it('and the chip drawn anew is the one it follows: a title that stops fitting afterwards takes it to its dot', async () => {
        wordsOfTitle = 55;
        vi.spyOn(api, 'checkMembership').mockRejectedValue(Object.assign(new Error('closed'), { status: 403, code: 'account_closed' }));
        await act(async () => { render(<AppRow />); });
        expect(screen.getByTestId('sync-note')).toBeInTheDocument();
        expect(tenFrames()).toEqual(settled('words'));

        // The chip's own words grow (a larger text size): only the chip on the page reports it.
        wordsOfTitle = 90;
        const layout = vi.mocked(Element.prototype.getBoundingClientRect);
        const before = layout.getMockImplementation()!;
        layout.mockImplementation(function (this: Element) {
            const r = before.call(this);
            return (this as HTMLElement).dataset.chipWords !== undefined && this.isConnected ? { ...r, width: 51 } as DOMRect : r;
        });
        expect(tenFrames().slice(2)).toEqual(settled('dot').slice(2));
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
        // Usually 500/2 - 12 - 100 = 138 to 338; the bell needs it to end at 348 - 33 = 315, clear of 90 + 4.
        layout(500, 90, 348);
        render(<MapRow />);
        expect(fit()).toBe('-23 word words');
    });

    it('then the chip goes to its dot', () => {
        // Beside the words 94 to 267 is too little for 200; beside the dot, 44 to 267 holds it.
        layout(420, 90, 300);
        render(<MapRow />);
        expect(fit()).toBe('-31 word dot');
    });

    it('and on a phone the bean alone', () => {
        layout(320, 106, 204);
        render(<MapRow />);
        expect(fit()).toBe('0 bean words');
    });

    it('leaves the bell its 28 px at every width, though Safari draws the logo up to a pixel to the right of its place', () => {
        const short: string[] = [];
        for (let row = 320; row < 768; row++) {
            // The pill's 100 px and the row's 12 of padding to its right; the chip's 82 and the same to its left.
            const right = row - 112;
            layout(row, 94, right);
            const { unmount } = render(<MapRow />);
            const [shift, mark] = fit()!.split(' ');
            const logoRight = row / 2 + HEADER_LOGO_OFFSET_PX + (mark === 'bean' ? 40 : 200) / 2 + Number(shift);
            const room = right - (logoRight + 1) - HEADER_LOGO_CLEAR_PX;
            if (room < HEADER_BELL_MIN_PX) short.push(`${row} px: ${room}`);
            unmount();
        }
        expect(short).toEqual([]);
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
