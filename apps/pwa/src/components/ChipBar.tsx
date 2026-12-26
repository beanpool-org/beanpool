import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * One line of chips that never wraps (design §2 rule 2, the phone's components/FilterChipRow.tsx FilterChipBar): what does not
 * fit scrolls sideways, and a "›" at the edge says there is more. The chips keep their height at every text size.
 */
export function ChipBar({ children, label, testId, selected, className = '' }: {
    children: ReactNode;
    /** What the row is, for a screen reader. */
    label?: string;
    testId?: string;
    /** Changes when another chip is lit: the lit one (aria-pressed) is brought into view, so a choice is never off the edge. */
    selected?: string;
    className?: string;
}) {
    const row = useRef<HTMLDivElement | null>(null);
    const [more, setMore] = useState(false);
    const measure = useCallback(() => {
        const el = row.current;
        if (el) setMore(el.scrollWidth - Math.abs(el.scrollLeft) - el.clientWidth > 4);
    }, []);
    // After every draw: a chip's words change with a choice or the language. The state only moves when the answer does.
    useEffect(measure);
    useEffect(() => {
        window.addEventListener('resize', measure);
        const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
        if (row.current) watcher?.observe(row.current);
        return () => { window.removeEventListener('resize', measure); watcher?.disconnect(); };
    }, [measure]);
    useEffect(() => {
        const el = row.current;
        const lit = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
        if (!el || !lit) return;
        const box = el.getBoundingClientRect();
        const chip = lit.getBoundingClientRect();
        if (chip.left < box.left) el.scrollLeft += chip.left - box.left;
        else if (chip.right > box.right) el.scrollLeft += chip.right - box.right + 24;
    }, [selected]);
    return (
        <div className={`relative min-w-0 rounded-[24px] border border-border-primary bg-bg-card overflow-hidden ${className}`}>
            <div
                ref={row}
                role="group"
                aria-label={label}
                data-testid={testId}
                onScroll={measure}
                className="flex flex-nowrap items-center gap-0.5 px-0.5 overflow-x-auto overscroll-x-contain"
                style={{ scrollbarWidth: 'none' }}
            >
                {children}
            </div>
            {more && (
                <span aria-hidden="true" data-testid={testId ? `${testId}-more` : undefined}
                    className="absolute inset-y-0 end-0 w-7 flex items-center justify-center rtl:-scale-x-100 pointer-events-none text-lg font-extrabold text-text-secondary bg-gradient-to-r from-transparent to-bg-card to-45%">
                    ›
                </span>
            )}
        </div>
    );
}

/** A chip in the bar: 44 px high or more, one line, at every text size. `grow` fills the row where they all fit. */
const CHIP = 'shrink-0 min-w-[44px] px-3 rounded-full border-0 text-xs font-extrabold whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-bp-accent-fill';
export const BAR_CHIP = `min-h-[44px] ${CHIP}`;
/** Under Events: the map's date chips, at the map's height. */
export const BAR_CHIP_TALL = `min-h-[48px] ${CHIP}`;
export const BAR_CHIP_OFF = 'bg-transparent text-text-secondary hover:text-text-primary';
/** A chip whose filter is on. */
export const BAR_CHIP_SET = 'bg-bp-chip-ok-tint text-bp-chip-ok-ink';
