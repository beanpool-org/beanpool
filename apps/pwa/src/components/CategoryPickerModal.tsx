import { useEffect, useLayoutEffect, useState } from 'react';
import { MARKET_CATEGORIES, t, word } from '@beanpool/core';
import { fitWords, useFit } from '../lib/fit-words';

/**
 * The Market's category panel: "All" and core's 17, in place under the filter row, as the phone's (#895). No sheet over the page:
 * it stops above the bottom bar and scrolls inside (DESIGN-market-small-screens-2612-fable.md §3.1).
 * `CategoryTiles` is the tiles alone, for a screen that frames them another way.
 * Emoji + label per category: three across on a phone, four from 640 px (design §11: "if one is cut, three across").
 */

/** "All", then core's one list. */
const TILES = [
    { id: 'all', emoji: '🏷️', label: word('All') },
    ...MARKET_CATEGORIES.map(c => ({ id: c.id as string, emoji: c.emoji, label: c.short })),
];

const fitTileLabels = (grid: HTMLElement) => { grid.querySelectorAll<HTMLElement>('[data-tile-label]').forEach(fitWords); };

/** The tiles. `all` adds the "All" tile (a filter has one, a post's own category does not). */
export function CategoryTiles({ selected, onSelect, all = true }: { selected: string; onSelect: (categoryId: string) => void; all?: boolean }) {
    const tiles = all ? TILES : TILES.slice(1);
    // The names as drawn: another language while the tiles are on screen is another set of widths, so they are fitted again.
    const names = tiles.map((c) => t(c.label)).join('\n');
    const grid = useFit(fitTileLabels, names);
    return (
        <div ref={grid} className="grid grid-cols-3 sm:grid-cols-4 gap-[4px]">
            {tiles.map(cat => {
                const isActive = selected === cat.id;
                return (
                    <button
                        key={cat.id}
                        type="button"
                        data-category={cat.id}
                        aria-pressed={isActive}
                        onClick={() => onSelect(cat.id)}
                        className={`flex flex-col items-center justify-center min-w-0 min-h-[56px] px-0 py-2 rounded-2xl border-[1.5px] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                            isActive
                                ? 'bg-indigo-50 dark:bg-indigo-900/30 border-indigo-400 dark:border-indigo-600'
                                : 'bg-nature-50 dark:bg-nature-900 border-nature-200 dark:border-nature-800 hover:bg-nature-100 dark:hover:bg-nature-800'
                        }`}
                    >
                        <span className="emoji-disc text-2xl mb-1" aria-hidden="true">{cat.emoji}</span>
                        <span data-tile-label style={{ fontSize: 'calc(0.6875rem * var(--fit-scale, 1))' }} className={`w-full text-center font-bold ${
                            isActive
                                ? 'text-indigo-700 dark:text-indigo-300'
                                : 'text-nature-500 dark:text-nature-400'
                        }`}>
                            {t(cat.label)}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}

interface CategoryPickerModalProps {
    visible: boolean;
    selected: string;
    onSelect: (categoryId: string) => void;
    onClose: () => void;
}

/** The least the panel keeps when the window is very short (a phone on its side): the page scrolls there. */
const PANEL_MIN_PX = 168;

export function CategoryPickerModal({ visible, selected, onSelect, onClose }: CategoryPickerModalProps) {
    useEffect(() => {
        if (!visible) return;
        function handleKeyDown(e: KeyboardEvent) {
            if (e.key === 'Escape') {
                onClose();
            }
        }
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [visible, onClose]);

    // From the panel's top to the bottom bar's: the room it has, and no more. Its top with the page scrolled back up, where it sits
    // lowest: opened part-way down and measured there, the last row went under the bar on the way up.
    const [panel, setPanel] = useState<HTMLElement | null>(null);
    const [room, setRoom] = useState<number | null>(null);
    useLayoutEffect(() => {
        if (!panel) return;
        const measure = () => {
            let top = panel.getBoundingClientRect().top;
            for (let at = panel.parentElement; at; at = at.parentElement) top += at.scrollTop;
            setRoom(window.innerHeight - top);
        };
        measure();
        window.addEventListener('resize', measure);
        // A row that comes or goes above it ("Save this search to Home" as words are typed) moves it with no resize of the window.
        const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
        if (panel.parentElement) watcher?.observe(panel.parentElement);
        return () => { window.removeEventListener('resize', measure); watcher?.disconnect(); };
    }, [panel]);

    if (!visible) return null;

    return (
        <div
            ref={setPanel}
            id="market-category-panel"
            role="group"
            aria-label={t('Category')}
            data-testid="market-category-panel"
            className="mt-[6px] p-[4px] w-full sm:max-w-md rounded-2xl border border-solid border-border-primary bg-bg-card shadow-soft overflow-y-auto overscroll-contain"
            style={{ maxHeight: room === null ? undefined : `max(${PANEL_MIN_PX}px, calc(${Math.round(room)}px - var(--bottom-nav-offset, 0px) - 8px))` }}
        >
            <CategoryTiles selected={selected} onSelect={(id) => { onSelect(id); onClose(); }} />
        </div>
    );
}
