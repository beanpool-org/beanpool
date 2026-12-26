import { useEffect, useLayoutEffect, useState } from 'react';
import { MARKET_CATEGORIES, t, word } from '@beanpool/core';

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

/** The smallest a tile's name is drawn before it may break: the phone's own floor (native CategoryPickerSheet, minimumFontScale). */
export const TILE_LABEL_MIN_SCALE = 0.7;

/**
 * A name with a word wider than its tile is drawn smaller until the word fits, down to TILE_LABEL_MIN_SCALE; only a word still
 * too wide there may break. A name that fits is never touched, and one of several words still wraps between them.
 */
function fitTileLabels(grid: HTMLElement): void {
    for (const label of grid.querySelectorAll<HTMLElement>('[data-tile-label]')) {
        label.style.removeProperty('--tile-label-scale');
        label.style.removeProperty('overflow-wrap');
        const need = label.scrollWidth;
        const room = label.clientWidth;
        if (!(room > 0) || need <= room) continue;
        // Letters don't shrink exactly with their size: from the size the sum gives, a step at a time until the word is whole.
        for (let scale = room / need; ; scale -= 0.02) {
            label.style.setProperty('--tile-label-scale', String(Math.max(TILE_LABEL_MIN_SCALE, scale)));
            if (scale <= TILE_LABEL_MIN_SCALE || label.scrollWidth <= label.clientWidth) break;
        }
        if (label.scrollWidth > label.clientWidth) label.style.setProperty('overflow-wrap', 'anywhere');
    }
}

/** The tiles. `all` adds the "All" tile (a filter has one, a post's own category does not). */
export function CategoryTiles({ selected, onSelect, all = true }: { selected: string; onSelect: (categoryId: string) => void; all?: boolean }) {
    const tiles = all ? TILES : TILES.slice(1);
    // The names as drawn: another language while the tiles are on screen is another set of widths, so they are fitted again.
    const names = tiles.map((c) => t(c.label)).join('\n');
    const [grid, setGrid] = useState<HTMLElement | null>(null);
    useLayoutEffect(() => {
        if (!grid) return;
        fitTileLabels(grid);
        let live = true;
        const again = () => { if (live) fitTileLabels(grid); };
        window.addEventListener('resize', again);
        document.fonts?.ready.then(again);
        return () => { live = false; window.removeEventListener('resize', again); };
    }, [grid, names]);
    return (
        <div ref={setGrid} className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
            {tiles.map(cat => {
                const isActive = selected === cat.id;
                return (
                    <button
                        key={cat.id}
                        type="button"
                        data-category={cat.id}
                        aria-pressed={isActive}
                        onClick={() => onSelect(cat.id)}
                        className={`flex flex-col items-center justify-center min-w-0 min-h-[56px] px-0.5 py-2 rounded-2xl border-[1.5px] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                            isActive
                                ? 'bg-indigo-50 dark:bg-indigo-900/30 border-indigo-400 dark:border-indigo-600'
                                : 'bg-nature-50 dark:bg-nature-900 border-nature-200 dark:border-nature-800 hover:bg-nature-100 dark:hover:bg-nature-800'
                        }`}
                    >
                        <span className="text-2xl mb-1" aria-hidden="true">{cat.emoji}</span>
                        <span data-tile-label style={{ fontSize: 'calc(0.6875rem * var(--tile-label-scale, 1))' }} className={`w-full text-center font-bold ${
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

    // From the panel's top to the bottom bar's: the room it has, and no more.
    const [panel, setPanel] = useState<HTMLElement | null>(null);
    const [room, setRoom] = useState<number | null>(null);
    useLayoutEffect(() => {
        if (!panel) return;
        const measure = () => setRoom(window.innerHeight - panel.getBoundingClientRect().top);
        measure();
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
    }, [panel]);

    if (!visible) return null;

    return (
        <div
            ref={setPanel}
            id="market-category-panel"
            role="group"
            aria-label={t('Category')}
            data-testid="market-category-panel"
            className="mt-1.5 p-1.5 w-full sm:max-w-md rounded-2xl border border-solid border-border-primary bg-bg-card shadow-soft overflow-y-auto overscroll-contain"
            style={{ maxHeight: room === null ? undefined : `max(${PANEL_MIN_PX}px, calc(${Math.round(room)}px - var(--bottom-nav-offset, 0px) - 8px))` }}
        >
            <CategoryTiles selected={selected} onSelect={(id) => { onSelect(id); onClose(); }} />
        </div>
    );
}
