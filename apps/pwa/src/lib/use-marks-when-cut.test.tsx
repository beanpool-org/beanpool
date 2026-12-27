/**
 * A one-line row's buttons turn to marks by the room the row has left, not by the screen's width (owed web walk 27 Dec 2026:
 * German names read "Wal…" at 360 px while 320 showed them whole). jsdom lays nothing out, so the widths are given here;
 * e2e/people-row-shots.mjs measures the real page in a browser.
 */
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMarksWhenCut } from './use-marks-when-cut';

function Row({ name }: { name: string }) {
    const { ref, marks } = useMarksWhenCut(name);
    return (
        <div ref={ref} data-testid="row">
            <span data-fits>{name}</span>
            <button type="button">{marks ? '✕' : 'Remove'}</button>
        </div>
    );
}

/** A name needs its length × 10 px and has 60. */
function lay() {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(60);
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: Element) { return (this.textContent ?? '').length * 10; });
}

afterEach(() => vi.restoreAllMocks());

describe('useMarksWhenCut', () => {
    it('keeps the words where the name shows whole', () => {
        lay();
        render(<Row name="Tess" />);
        expect(screen.getByRole('button')).toHaveTextContent('Remove');
    });

    it('turns the buttons to marks where the words would cut the name, and measures again when the words change', () => {
        lay();
        const { rerender } = render(<Row name="Walk1411" />);
        expect(screen.getByRole('button')).toHaveTextContent('✕');
        rerender(<Row name="Jo" />);
        expect(screen.getByRole('button')).toHaveTextContent('Remove');
    });
});
