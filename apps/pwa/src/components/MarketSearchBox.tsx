import { useCallback, useState } from 'react';
import { t } from '@beanpool/core';
import { fitWords, useFit } from '../lib/fit-words';
import { useSmallScreen } from '../lib/useSmallScreen';

/**
 * The Market's search box, never under 120 px wide. It says one word on a small screen, as the phone's (market.tsx
 * searchPlaceholder), and wherever the longer words would be cut in the member's language.
 */
export function MarketSearchBox({ value, onChange }: { value: string; onChange: (words: string) => void }) {
    const small = useSmallScreen();
    const [cut, setCut] = useState(false);
    const long = t('Search marketplace...');
    const measure = useCallback((ruler: HTMLElement) => {
        const box = ruler.parentElement?.querySelector('input');
        if (!box) return;
        const style = getComputedStyle(box);
        setCut(ruler.offsetWidth > box.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0));
    }, []);
    const ruler = useFit(measure, long);
    return (
        <div className="flex-1 min-w-[120px] relative">
            <span aria-hidden="true" className="absolute start-3 top-1/2 -translate-y-1/2 opacity-40 pointer-events-none text-nature-500 dark:text-nature-400" style={{ fontSize: 13 }}>🔍</span>
            <span ref={ruler} aria-hidden="true" data-words={long} className="absolute invisible pointer-events-none whitespace-nowrap text-[14px] font-medium before:content-[attr(data-words)]" />
            <input
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={small || cut ? t('Search') : long}
                aria-label={t('Search marketplace')}
                className="w-full h-[44px] ps-[34px] pe-[6px] rounded-full border border-nature-200 dark:border-nature-600 bg-white dark:bg-nature-900 text-nature-900 dark:text-white text-[14px] font-medium focus:outline-none focus:ring-2 focus:ring-terra-300 shadow-sm transition-all hover:shadow-md"
            />
        </div>
    );
}

/** Your deals: the picture over the words, as the phone's pill, so the search keeps its room. `waiting` is how many need this member. */
export function MarketDealsPill({ waiting, onOpen }: { waiting: number; onOpen: () => void }) {
    const words = t('Your deals');
    return (
        <button
            type="button"
            data-testid="market-deals-pill"
            onClick={onOpen}
            className="relative min-h-[44px] min-w-[44px] max-w-[112px] px-[10px] py-px rounded-full border border-amber-300 dark:border-amber-700 bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-400 font-black shadow-sm transition-all flex flex-col items-center justify-center hover:bg-amber-200 dark:hover:bg-amber-900/60 hover:shadow-md cursor-pointer"
        >
            <span aria-hidden="true" className="text-[15px] leading-none">🤝</span>
            {/* 11 px at every text size, as wide as the pill and no wider: a longer language takes two lines, never the search's room. */}
            <span ref={useFit(fitWords, words)} className="w-full text-center leading-[1.1]" style={{ fontSize: 'calc(11px * var(--fit-scale, 1))' }}>{words}</span>
            {waiting > 0 && (
                <span className="absolute -top-1 -end-1 bg-bp-danger-fill text-bp-danger-on text-[9px] font-black px-1.5 py-0.5 rounded-full shadow-sm">
                    {waiting}
                </span>
            )}
        </button>
    );
}
