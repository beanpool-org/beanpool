import { useEffect, useLayoutEffect, useState } from 'react';
import { MARKET_CATEGORIES, t, word } from '@beanpool/core';

/**
 * CategoryPickerModal — Grid-based category picker for PWA
 *
 * Web equivalent of Native CategoryPickerSheet.
 * Bottom-sheet on mobile, centered modal on desktop.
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

interface CategoryPickerModalProps {
    visible: boolean;
    selected: string;
    onSelect: (categoryId: string) => void;
    onClose: () => void;
}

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

    // The grid mounts when the sheet opens; fitted again when it changes width and when the font arrives.
    const [grid, setGrid] = useState<HTMLElement | null>(null);
    useLayoutEffect(() => {
        if (!grid) return;
        fitTileLabels(grid);
        let live = true;
        const again = () => { if (live) fitTileLabels(grid); };
        window.addEventListener('resize', again);
        document.fonts?.ready.then(again);
        return () => { live = false; window.removeEventListener('resize', again); };
    }, [grid]);

    if (!visible) return null;

    return (
        <div
            className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-sm animate-in fade-in duration-200"
            role="dialog"
            aria-modal="true"
            aria-labelledby="category-picker-title"
            onClick={onClose}
        >
            <div
                className="bg-white dark:bg-nature-950 w-full sm:w-[90vw] sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl p-6 pb-10 sm:pb-6 max-h-[60vh] overflow-y-auto animate-in slide-in-from-bottom-full sm:slide-in-from-bottom-10 duration-300"
                onClick={e => e.stopPropagation()}
            >
                {/* Handle bar (mobile) */}
                <div className="w-10 h-1 rounded-full bg-nature-300 dark:bg-nature-700 mx-auto mb-4 sm:hidden" />

                <div className="flex justify-between items-center mb-5">
                    <h3 id="category-picker-title" className="text-lg font-black text-nature-900 dark:text-white text-center flex-1">{t('Category')}</h3>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label={t('Close category picker')}
                        className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-nature-100 dark:bg-nature-800 flex items-center justify-center text-nature-500 dark:text-nature-200 hover:bg-nature-200 dark:hover:bg-nature-700 transition-colors font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                        ✕
                    </button>
                </div>

                <div ref={setGrid} className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                    {TILES.map(cat => {
                        const isActive = selected === cat.id;
                        return (
                            <button
                                key={cat.id}
                                type="button"
                                aria-pressed={isActive}
                                onClick={() => { onSelect(cat.id); onClose(); }}
                                className={`flex flex-col items-center justify-center min-w-0 px-0.5 py-3 rounded-2xl border-[1.5px] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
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
            </div>
        </div>
    );
}
