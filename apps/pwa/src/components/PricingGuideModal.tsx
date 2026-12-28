/**
 * PricingGuideModal — Searchable, Auto-Adjusting Community Pricing Guide for PWA (#206).
 */

import React, { useState, useEffect, useRef } from 'react';
import {
    PRICING_CATEGORIES,
    DEFAULT_PRICING_CATALOG,
    DEFAULT_PRICING_CONFIG,
    formatNumber,
    normalizeCategory,
    pricingItemWords,
    t,
    tn,
    type PricingGuideItem,
    type PricingCategory,
    type PricingConfig,
} from '@beanpool/core';
import { getPricingGuideApi, submitPricingReportApi } from '../lib/api';
import { Sentence } from './Sentence';
import { CategoryTiles } from './CategoryPickerModal';

/*
 * It opens on core's 17 categories as tiles (the Market's own, short names); a tile opens that category's items as plain
 * rows under its full name (design SM8, DESIGN-market-small-screens-2612-fable.md §6). A search looks through every
 * category. An item whose category is none of the 17 is under the one normalizeCategory gives it, so none is out of reach.
 * The items (names, descriptions, units, season hints) come from the node's table: each field the node sends as core's
 * catalog wrote it is shown through t() (core pricingItemWords), and a community's own words as written.
 */

/** A price in Beans for a screen reader (the bean is hidden): "12 Beans", as the row always read. */
function beansWords(n: number): string {
    return tn(n, '{n} Bean', '{n} Beans');
}

/** The select control's whole name: the item (in the member's words, pricingItemWords), the price, its unit and the trend. */
function selectLabel(item: PricingGuideItem, price: number): string {
    const label = item.unit
        ? tn(price, 'Select {name} for offer at {n} Bean per {unit}', 'Select {name} for offer at {n} Beans per {unit}', { name: item.name, unit: item.unit })
        : tn(price, 'Select {name} for offer at {n} Bean', 'Select {name} for offer at {n} Beans', { name: item.name });
    if (item.trend === 'up') return t('{label}, price rising', { label });
    if (item.trend === 'down') return t('{label}, price falling', { label });
    return label;
}

interface Props {
    isOpen: boolean;
    onClose: () => void;
    onSelectOfferItem?: (item: PricingGuideItem, effectivePrice: number) => void;
    reporterPubkey?: string;
}

export function PricingGuideModal({ isOpen, onClose, onSelectOfferItem, reporterPubkey }: Props) {
    const [searchQuery, setSearchQuery] = useState('');
    /** The category whose page is open; null is the tiles. */
    const [selectedCategory, setSelectedCategory] = useState<PricingCategory | null>(null);
    /** Read-only rows: the one whose description is showing. */
    const [openItemId, setOpenItemId] = useState<string | null>(null);
    const [items, setItems] = useState<PricingGuideItem[]>(DEFAULT_PRICING_CATALOG);
    const [config, setConfig] = useState<PricingConfig>(DEFAULT_PRICING_CONFIG);
    const [loading, setLoading] = useState(false);

    // Reporting state
    const [reportingItem, setReportingItem] = useState<PricingGuideItem | null>(null);
    const [reportType, setReportType] = useState<'too_high' | 'too_low' | 'other'>('too_high');
    const [reportComment, setReportComment] = useState('');
    const [reportSubmitting, setReportSubmitting] = useState(false);
    const [reportSuccess, setReportSuccess] = useState(false);
    const reportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    // Bumped whenever the report form is opened, closed, or the modal closes or goes: a submit that comes back after
    // that touches nothing (no state, no timer).
    const reportRunRef = useRef(0);

    // A tile that was pressed is gone, so the focus goes to the way back. On the pick only: clearing a search inside a
    // category draws that button again, and the focus stays in the search box.
    const backRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (selectedCategory) backRef.current?.focus();
    }, [selectedCategory]);

    const handleCloseReport = () => {
        reportRunRef.current++;
        if (reportTimerRef.current) {
            clearTimeout(reportTimerRef.current);
            reportTimerRef.current = null;
        }
        setReportingItem(null);
        setReportSuccess(false);
        setReportComment('');
        setReportType('too_high');
        setReportSubmitting(false);
    };

    const handleOpenReport = (item: PricingGuideItem) => {
        reportRunRef.current++;
        if (reportTimerRef.current) {
            clearTimeout(reportTimerRef.current);
            reportTimerRef.current = null;
        }
        setReportSuccess(false);
        setReportComment('');
        setReportType('too_high');
        setReportSubmitting(false);
        setReportingItem(item);
    };

    // Clear reporting timer and reset reporting state when modal closes or unmounts
    useEffect(() => {
        if (!isOpen) {
            reportRunRef.current++;
            if (reportTimerRef.current) {
                clearTimeout(reportTimerRef.current);
                reportTimerRef.current = null;
            }
            setReportingItem(null);
            setReportSuccess(false);
            setReportComment('');
            setReportType('too_high');
            setReportSubmitting(false);
            // Opened again, it starts on the tiles.
            setSelectedCategory(null);
            setSearchQuery('');
            setOpenItemId(null);
        }
        return () => {
            reportRunRef.current++;
            if (reportTimerRef.current) {
                clearTimeout(reportTimerRef.current);
                reportTimerRef.current = null;
            }
        };
    }, [isOpen]);

    // Keyboard (Escape) & Modal Accessibility
    useEffect(() => {
        if (!isOpen) return;
        function handleKeyDown(e: KeyboardEvent) {
            if (e.key !== 'Escape') return;
            if (reportingItem) {
                handleCloseReport();
                return;
            }
            // A search first, then the category's page, then the guide.
            if (searchQuery) {
                setSearchQuery('');
                return;
            }
            if (selectedCategory) {
                setSelectedCategory(null);
                return;
            }
            onClose();
        }
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, reportingItem, searchQuery, selectedCategory, onClose]);

    useEffect(() => {
        if (!isOpen) return;

        let isMounted = true;
        async function fetchCatalog() {
            setLoading(true);
            try {
                const res = await getPricingGuideApi();
                if (!isMounted || !res) return;

                if (Array.isArray(res.items) && res.items.length > 0) {
                    setItems(res.items);
                }
                if (res.config) {
                    setConfig(res.config);
                }
            } catch (e) {
                console.warn('[PricingGuide] Using local fallback catalog:', e);
            } finally {
                if (isMounted) setLoading(false);
            }
        }

        fetchCatalog();
        return () => { isMounted = false; };
    }, [isOpen]);

    // The node's items in the member's language (core pricingItemWords), worked out on each draw so a change of language
    // shows at once: drawn, searched and picked for an Offer in those words.
    const query = searchQuery.trim().toLowerCase();
    const filteredItems = items.map((item) => ({ ...item, ...pricingItemWords(item) })).filter((item) => {
        if (!query) return normalizeCategory(item.category) === selectedCategory;
        return (
            item.name.toLowerCase().includes(query) ||
            item.description.toLowerCase().includes(query) ||
            item.category.toLowerCase().includes(query)
        );
    });

    /**
     * One item as a plain row: picture (the report flag under it), the whole name, the price at the right. The widths and
     * gaps are in px so that larger text takes the room from them, not from the name.
     */
    function renderRow(item: PricingGuideItem) {
        const effectivePrice = item.priceBeans;
        const confidenceDot =
            (item.confidenceCount || 0) >= 3 ? 'bg-emerald-500' : (item.confidenceCount || 0) >= 1 ? 'bg-amber-500' : 'bg-rose-400';
        const showSeasonality = Boolean(config.showSeasonality && item.seasonalityHint);
        const descriptionId = `pricing-item-desc-${item.id}`;
        const seasonalityId = `pricing-item-season-${item.id}`;
        const describedBy = showSeasonality ? `${descriptionId} ${seasonalityId}` : descriptionId;
        const open = !onSelectOfferItem && openItemId === item.id;

        return (
            <div
                key={item.id}
                data-testid={`pricing-row-${item.id}`}
                className="relative isolate flex items-start gap-[6px] min-h-[52px] px-[2px] py-[2px] cursor-pointer transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800/60"
            >
                {/*
                  The row's action is a real button covering the row, and a SIBLING of the Report button below — an
                  interactive control nested inside another one is flattened or skipped by screen readers. It picks the
                  item for an Offer, or (read-only) shows its description. Its aria-label stays short (name, price,
                  unit, trend) and the row's own description and seasonality hint are attached as the accessible
                  DESCRIPTION, so they are announced too: a label replaces the content, a description is read after it.
                */}
                <button
                    type="button"
                    onClick={() => {
                        if (!onSelectOfferItem) {
                            setOpenItemId(open ? null : item.id);
                            return;
                        }
                        onSelectOfferItem(item, effectivePrice);
                        onClose();
                    }}
                    className="absolute inset-0 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500"
                    aria-label={onSelectOfferItem ? selectLabel(item, effectivePrice) : item.name}
                    aria-describedby={describedBy}
                    aria-expanded={onSelectOfferItem ? undefined : open}
                />

                <div className="w-[28px] flex-shrink-0 flex flex-col items-center">
                    <div className="w-[28px] h-[24px] flex items-center justify-center text-[20px] leading-none overflow-hidden rounded-md" aria-hidden="true">
                        {item.thumbnailUrl ? (
                            <img src={item.thumbnailUrl} alt="" className="w-full h-full object-cover" />
                        ) : (
                            item.emoji
                        )}
                    </div>
                    {/* relative z-10 keeps this above the overlay spanning the row; the row's `isolate` keeps that z-10 local.
                        The ::after makes the 28 × 24 flag a 44 px target without making the row taller: down from the flag, never
                        up over the picture, whose tap is the row's. */}
                    <button
                        type="button"
                        onClick={() => handleOpenReport(item)}
                        className="relative z-10 w-[28px] h-[24px] flex items-center justify-center text-[12px] rounded-md text-text-muted dark:text-zinc-400 after:absolute after:-inset-x-[8px] after:top-0 after:-bottom-[20px] focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                        title={t('Report price feedback')}
                        aria-label={t('Report price for {name}', { name: item.name })}
                    >
                        <span aria-hidden="true">🚩</span>
                    </button>
                </div>

                <div className="flex-1 min-w-0">
                    <h4 data-pricing-name className="pr-[9px] text-[0.8125rem] font-bold leading-tight break-words text-zinc-900 dark:text-zinc-100">
                        {item.name}
                        {/* relative z-10 for the same reason as the Report button: the overlay is a positioned sibling, so it
                            would otherwise paint over this dot and swallow the hover its title tooltip needs. Its right margin
                            leaves it no width of its own, so it never wraps onto a line by itself (it sits in pr-[9px]). */}
                        <span
                            className={`relative z-10 inline-block w-[6px] h-[6px] ml-[3px] mr-[-9px] rounded-full ${confidenceDot}`}
                            title={tn(item.confidenceCount || 0, 'Confidence: {n} listing', 'Confidence: {n} listings')}
                        />
                    </h4>
                    <p id={descriptionId} className={open ? 'text-xs text-text-muted dark:text-zinc-400 mt-[2px]' : 'sr-only'}>{item.description}</p>
                    {showSeasonality && (
                        <p id={seasonalityId} className="text-[0.6875rem] leading-tight text-bp-ink-success dark:text-emerald-400 font-medium mt-[2px]">
                            <span aria-hidden="true">☀️</span> {item.seasonalityHint}
                        </p>
                    )}
                </div>

                <div className="flex flex-col items-end flex-shrink-0">
                    <div className="flex items-center gap-[2px] bg-bp-chip-ok-tint text-bp-chip-ok-ink px-[6px] py-[2px] rounded-lg text-xs font-bold whitespace-nowrap">
                        {/* The bean and the number are drawn; a screen reader hears the price as one sentence. */}
                        <span><span aria-hidden="true">🫘 {formatNumber(effectivePrice)}</span><span className="sr-only">{beansWords(effectivePrice)}</span></span>
                        {item.trend === 'up' && <><span className="text-bp-chip-ok-ink dark:text-emerald-500 text-[0.625rem]" aria-hidden="true">▲</span><span className="sr-only">{t(', price rising')}</span></>}
                        {item.trend === 'down' && <><span className="text-bp-ink-danger dark:text-rose-400 text-[0.625rem]" aria-hidden="true">▼</span><span className="sr-only">{t(', price falling')}</span></>}
                    </div>
                    {item.unit && <span data-pricing-unit className="mt-[2px] text-[0.625rem] leading-tight text-text-muted dark:text-zinc-400 whitespace-nowrap">/{item.unit}</span>}
                </div>
            </div>
        );
    }

    async function handleSubmitReport(e: React.FormEvent) {
        e.preventDefault();
        if (!reportingItem) return;

        const run = reportRunRef.current;
        setReportSubmitting(true);
        try {
            await submitPricingReportApi(reportingItem.id, reportType, reportComment.trim() || undefined, reporterPubkey);
            if (run !== reportRunRef.current) return;
            setReportSuccess(true);
            if (reportTimerRef.current) clearTimeout(reportTimerRef.current);
            reportTimerRef.current = setTimeout(() => {
                reportTimerRef.current = null;
                setReportingItem(null);
                setReportSuccess(false);
                setReportComment('');
                setReportType('too_high');
            }, 1200);
        } catch (err) {
            console.error('[PricingGuide] Failed to submit report:', err);
        } finally {
            if (run === reportRunRef.current) setReportSubmitting(false);
        }
    }

    if (!isOpen) return null;

    const category = PRICING_CATEGORIES.find((c) => c.id === selectedCategory);
    const showTiles = !query && !category;

    return (
        <div
            className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-[8px] sm:p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pricing-guide-title"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="relative w-full max-w-2xl bg-white dark:bg-zinc-900 rounded-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 flex flex-col max-h-[96vh] sm:max-h-[90vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                {/* Header */}
                <div className="flex items-center justify-between gap-[8px] px-[12px] py-[8px] sm:p-5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50">
                    {category && !query ? (
                        <div className="min-w-0 flex-1 flex items-center gap-[4px]">
                            <button
                                type="button"
                                ref={backRef}
                                onClick={() => setSelectedCategory(null)}
                                aria-label={t('All Categories')}
                                className="min-w-[36px] min-h-[44px] flex-shrink-0 flex items-center justify-center rounded-lg text-2xl font-bold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                            >
                                <span aria-hidden="true">‹</span>
                            </button>
                            <h2 id="pricing-guide-title" className="min-w-0 text-sm sm:text-xl font-extrabold leading-tight break-words text-zinc-900 dark:text-zinc-50">
                                <span aria-hidden="true">{category.emoji}</span> {t(category.label)}
                            </h2>
                        </div>
                    ) : (
                        <div className="min-w-0">
                            <h2 id="pricing-guide-title" className="text-base sm:text-xl font-extrabold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                                <span aria-hidden="true">💡</span> {t('Community Pricing Guide')}
                            </h2>
                            {showTiles && (
                                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                                    {tn(items.length, '{n} item or service benchmarked', '{n} items & services benchmarked')}
                                </p>
                            )}
                        </div>
                    )}
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-8 h-8 flex-shrink-0 rounded-full flex items-center justify-center text-text-muted dark:text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 transition-colors"
                        aria-label={t('Close pricing guide')}
                    >
                        ✕
                    </button>
                </div>

                {/* Search Bar */}
                <div className="px-[8px] py-[6px] sm:p-4 border-b border-zinc-200 dark:border-zinc-800">
                    <div className="relative flex items-center">
                        <span className="absolute left-3 text-zinc-400 text-sm" aria-hidden="true">🔍</span>
                        <input
                            type="text"
                            aria-label={t('Search community price catalog')}
                            placeholder={t('Search produce, services, trades, gear...')}
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pl-9 pr-10 py-2 text-sm rounded-xl bg-zinc-100 dark:bg-zinc-800 border-none text-zinc-900 dark:text-zinc-100 placeholder:text-text-muted dark:placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                aria-label={t('Clear search')}
                                onClick={() => setSearchQuery('')}
                                className="absolute right-1.5 p-1.5 min-w-[36px] min-h-[36px] flex items-center justify-center text-xs text-text-muted dark:text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 font-bold rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                            >
                                ✕
                            </button>
                        )}
                    </div>
                </div>

                {/* The tiles, or the rows. Keyed, so each page starts at its top. */}
                <div key={query ? 'search' : selectedCategory ?? 'tiles'} data-testid="pricing-scroll" className="flex-1 overflow-y-auto px-[6px] py-[4px] sm:px-4 sm:py-2">
                    {loading ? (
                        <div className="flex items-center justify-center py-12 text-text-muted dark:text-zinc-400 text-sm">
                            <span className="animate-spin mr-2" aria-hidden="true">⏳</span> {t('Loading community estimates...')}
                        </div>
                    ) : showTiles ? (
                        <div className="space-y-[8px] py-[4px]">
                            {/* Instructions Tip Banner */}
                            <div className="p-[8px] rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 flex items-center gap-[8px] text-xs text-emerald-800 dark:text-emerald-300 font-medium">
                                <span className="text-sm" aria-hidden="true">💡</span>
                                <span>
                                    {onSelectOfferItem
                                        ? t('Tap any item to auto-fill your offer listing with community price estimates.')
                                        : t('Community estimates based on local marketplace trades and seasonal averages.')}
                                </span>
                            </div>
                            <CategoryTiles all={false} selected="" onSelect={(id) => setSelectedCategory(id as PricingCategory)} />
                        </div>
                    ) : filteredItems.length === 0 ? (
                        <div className="py-12 text-center text-text-muted dark:text-zinc-400">
                            <p className="text-3xl mb-2" aria-hidden="true">🔍</p>
                            <p className="text-sm font-medium">
                                {query ? t('No items found matching "{query}"', { query: searchQuery }) : t('Nothing to show now')}
                            </p>
                        </div>
                    ) : (
                        <div className="divide-y divide-zinc-200 dark:divide-zinc-800">{filteredItems.map(renderRow)}</div>
                    )}
                </div>

                {/* Report Feedback Modal */}
                {reportingItem && (
                    <div
                        className="fixed inset-0 z-[1110] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="report-modal-title"
                        onClick={(e) => {
                            if (e.target === e.currentTarget) handleCloseReport();
                        }}
                    >
                        <div className="w-full max-w-sm bg-white dark:bg-zinc-900 rounded-2xl p-5 shadow-2xl border border-zinc-200 dark:border-zinc-800 animate-in fade-in zoom-in-95 duration-150">
                            {reportSuccess ? (
                                <div className="text-center py-6" role="status" aria-live="polite">
                                    <div className="text-4xl mb-2" aria-hidden="true">✨</div>
                                    <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100">{t('Feedback Submitted')}</h3>
                                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">{t('Thank you for helping keep community prices fair.')}</p>
                                </div>
                            ) : (
                                <form onSubmit={handleSubmitReport}>
                                    <h3 id="report-modal-title" className="text-base font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                                        <span aria-hidden="true">🚩</span> {t('Report Price')}
                                    </h3>
                                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 mb-4">
                                        {/* The item's name is the catalog's, as written; the bean and the number are drawn, and a
                                            screen reader hears the price as one sentence. */}
                                        <Sentence
                                            text={t('{name} • Current: {price}', { name: reportingItem.name })}
                                            parts={{
                                                price: (
                                                    <>
                                                        <span aria-hidden="true">🫘 {formatNumber(reportingItem.priceBeans)}</span>
                                                        <span className="sr-only">{beansWords(reportingItem.priceBeans)}</span>
                                                    </>
                                                ),
                                            }}
                                        />
                                    </p>

                                    <div className="grid grid-cols-3 gap-2 mb-3" role="radiogroup" aria-label={t('Feedback reason')}>
                                        <button
                                            type="button"
                                            role="radio"
                                            aria-checked={reportType === 'too_high'}
                                            onClick={() => setReportType('too_high')}
                                            className={`py-2 px-1 min-h-[44px] text-xs font-semibold rounded-xl border text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                                                reportType === 'too_high'
                                                    ? 'bg-bp-chip-ok-tint border-bp-chip-ok-ink text-bp-chip-ok-ink'
                                                    : 'bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                                            }`}
                                        >
                                            <span aria-hidden="true">📈</span> {t('Too High')}
                                        </button>
                                        <button
                                            type="button"
                                            role="radio"
                                            aria-checked={reportType === 'too_low'}
                                            onClick={() => setReportType('too_low')}
                                            className={`py-2 px-1 min-h-[44px] text-xs font-semibold rounded-xl border text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                                                reportType === 'too_low'
                                                    ? 'bg-bp-chip-ok-tint border-bp-chip-ok-ink text-bp-chip-ok-ink'
                                                    : 'bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                                            }`}
                                        >
                                            <span aria-hidden="true">📉</span> {t('Too Low')}
                                        </button>
                                        <button
                                            type="button"
                                            role="radio"
                                            aria-checked={reportType === 'other'}
                                            onClick={() => setReportType('other')}
                                            className={`py-2 px-1 min-h-[44px] text-xs font-semibold rounded-xl border text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                                                reportType === 'other'
                                                    ? 'bg-bp-chip-ok-tint border-bp-chip-ok-ink text-bp-chip-ok-ink'
                                                    : 'bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                                            }`}
                                        >
                                            <span aria-hidden="true">💬</span> {t('Other')}
                                        </button>
                                    </div>

                                    <textarea
                                        rows={3}
                                        aria-label={t('Additional feedback notes')}
                                        placeholder={t('Optional: Why is this estimate wrong?')}
                                        value={reportComment}
                                        onChange={(e) => setReportComment(e.target.value)}
                                        className="w-full text-xs p-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 border-none text-zinc-900 dark:text-zinc-100 placeholder:text-text-muted dark:placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 mb-4"
                                    />

                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            onClick={handleCloseReport}
                                            className="flex-1 py-2 min-h-[44px] rounded-xl text-xs font-semibold bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                                        >
                                            {t('Cancel')}
                                        </button>
                                        <button
                                            type="submit"
                                            disabled={reportSubmitting}
                                            className="flex-1 py-2 min-h-[44px] rounded-xl text-xs font-semibold bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50"
                                        >
                                            {reportSubmitting ? t('Submitting...') : t('Submit')}
                                        </button>
                                    </div>
                                </form>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
