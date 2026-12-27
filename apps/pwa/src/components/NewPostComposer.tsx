/**
 * The web's New Post (DESIGN-market-small-screens-2612 §5): the frame the composer is drawn in, and the pieces only it has.
 * Full screen on a phone, a centred panel from 768 px, with the header at the top, the fields scrolling and the button held
 * at the bottom. "Drop a pin" is a step of its own: the form is put away, the map takes the tap, and Cancel or Confirm
 * brings the form back. The form's fields and their state are MapPage's; this draws what is around them.
 */
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MARKET_CATEGORIES, t } from '@beanpool/core';
import { CategoryTiles } from './CategoryPickerModal';

interface FrameProps {
    title: string;
    /** Behind a page drawn over the map, or put away for the pin step: kept, not shown. */
    hidden: boolean;
    onClose: () => void;
    /** Back to the chooser; left out where the form's kind can't change (the chooser itself, an edit, a copy). */
    onBack?: () => void;
    /** The button, held at the bottom; left out where there is none. */
    footer?: ReactNode;
    /** It is being sent: what the form shows is what goes, so its fields hold still (✕ and Back don't) until the answer. */
    still?: boolean;
    /** The surface the form sits on. Written where the fields are, so dark-class-check measures them against it. */
    className: string;
    children: ReactNode;
}

export function NewPostFrame({ title, hidden, onClose, onBack, footer, still, className, children }: FrameProps) {
    const icon = 'bg-transparent border-none text-nature-600 dark:text-nature-300 hover:text-nature-800 dark:hover:text-nature-100 text-2xl leading-none cursor-pointer w-[44px] h-[44px] shrink-0 flex items-center justify-center rounded-full hover:bg-nature-50 dark:hover:bg-nature-800';
    return (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center md:bg-black/40" style={hidden ? { display: 'none' } : undefined}>
            <div
                data-testid="map-new-post-panel"
                className={`flex flex-col w-full h-full min-w-0 md:w-[30rem] md:max-w-[calc(100vw-2rem)] md:h-auto md:max-h-[90vh] md:rounded-3xl md:border md:border-nature-200 md:dark:border-nature-800 shadow-soft ${className}`}
                style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
            >
                <div className="flex items-center gap-1 px-4 py-[2px] shrink-0">
                    {onBack && <button type="button" onClick={onBack} aria-label={t('Back')} className={`${icon} -ml-2`}>‹</button>}
                    <span className="flex-1 min-w-0 truncate font-bold text-lg text-nature-950 dark:text-white tracking-tight">{title}</span>
                    <button type="button" onClick={onClose} aria-label={t('Close new post')} className={`${icon} -mr-2`}>✕</button>
                </div>
                <div data-testid="new-post-body" className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-3"><div inert={still}>{children}</div></div>
                {footer && (
                    <div className="shrink-0 px-4 pt-2 pb-3 border-t border-nature-200 dark:border-nature-800" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.75rem)' }}>
                        {footer}
                    </div>
                )}
            </div>
        </div>
    );
}

/** The pin step: under the map, over everything the map has. The form is kept, hidden, until Cancel or Confirm. */
export function PinStepBar({ placed, hidden, onCancel, onConfirm }: { placed: boolean; hidden: boolean; onCancel: () => void; onConfirm: () => void }) {
    return (
        <div
            data-testid="new-post-pin-step"
            className="fixed left-3 right-3 md:left-[16.75rem] md:right-auto md:w-[30rem] z-[1000] p-3 rounded-2xl bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 shadow-soft"
            style={{ bottom: 'calc(var(--bottom-nav-offset, 0px) + 0.5rem)', ...(hidden ? { display: 'none' } : {}) }}
        >
            <p role="status" className="m-0 mb-2 text-sm font-semibold text-center text-nature-800 dark:text-nature-100">
                {placed ? t('✓ Location set') : t('Tap the map to place your pin')}
            </p>
            <div className="flex gap-2">
                <button type="button" onClick={onCancel}
                    className="flex-1 min-w-0 min-h-[48px] rounded-xl border border-nature-300 dark:border-nature-600 bg-white dark:bg-nature-800 font-bold text-nature-800 dark:text-nature-100">
                    {t('Cancel')}
                </button>
                <button type="button" onClick={onConfirm} disabled={!placed}
                    className="flex-1 min-w-0 min-h-[48px] rounded-xl border-none font-bold bg-nature-600 text-white disabled:bg-oat-200 disabled:text-oat-500 dark:disabled:bg-nature-800 dark:disabled:text-nature-400">
                    {t('Confirm')}
                </button>
            </div>
        </div>
    );
}

/**
 * The post's category: nothing until the member picks, then tiles in a sheet with no "All" (design §4). On document.body, as
 * the tag picker's sheet, so it is never clipped by the form's scrolling.
 */
export function CategoryField({ value, invalid, open, onOpen, onClose, onSelect }: {
    value: string; invalid: boolean; open: boolean; onOpen: () => void; onClose: () => void; onSelect: (id: string) => void;
}) {
    const picked = MARKET_CATEGORIES.find(c => c.id === value);
    return (
        <>
            <button
                type="button"
                data-testid="new-post-category"
                data-value={value}
                aria-haspopup="dialog"
                aria-expanded={open}
                onClick={onOpen}
                className={`w-full mb-3 min-h-[48px] py-2 px-3 rounded-xl border bg-white dark:bg-nature-800 text-left text-[15px] flex items-center gap-2 shadow-sm cursor-pointer ${
                    picked ? 'text-nature-900 dark:text-white' : 'text-nature-600 dark:text-nature-300'
                } ${invalid ? 'border-red-400 ring-1 ring-red-400' : 'border-nature-200 dark:border-nature-700'}`}
            >
                <span className="flex-1 min-w-0 break-words">{picked ? t('{emoji} {label}', { emoji: picked.emoji, label: t(picked.short) }) : t('📂 Select a category')}</span>
                <span aria-hidden="true">▾</span>
            </button>
            {open && createPortal(
                <div className="fixed inset-0 z-[1100] flex items-end sm:items-center justify-center bg-black/50" onClick={onClose}
                    onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
                    <div role="dialog" aria-modal="true" aria-label={t('Category')} data-testid="new-post-category-sheet" onClick={(e) => e.stopPropagation()}
                        className="w-full sm:max-w-md max-h-[85vh] overflow-y-auto overscroll-contain p-3 rounded-t-3xl sm:rounded-3xl bg-bg-card border border-border-primary">
                        <div className="flex items-center justify-between mb-2">
                            <span className="font-bold text-text-primary">{t('Category')}</span>
                            <button type="button" autoFocus onClick={onClose} aria-label={t('Close')}
                                className="w-11 h-11 bg-transparent border-none text-xl text-text-secondary cursor-pointer">✕</button>
                        </div>
                        <CategoryTiles all={false} selected={value} onSelect={onSelect} />
                    </div>
                </div>,
                document.body,
            )}
        </>
    );
}

/** A label over a field of the form, which the button can take the member to (`data-field`). */
export function PostFieldBox({ field, label, required, children }: { field: string; label?: string; required?: boolean; children: ReactNode }) {
    return (
        <div data-field={field} className="min-w-0 scroll-mt-2">
            {label && (
                <span className="block text-xs font-bold text-nature-700 dark:text-nature-300 uppercase tracking-wider mb-1">
                    {label}{required && <span className="text-bp-ink-danger"> *</span>}
                </span>
            )}
            {children}
        </div>
    );
}

/** Takes the member to a field: in view, and the cursor in its first control, or where the field says to start (`data-field-start`). */
export function goToPostField(field: string) {
    const box = document.querySelector<HTMLElement>(`[data-testid="map-new-post-panel"] [data-field="${field}"]`);
    if (!box) return;
    box.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    (box.querySelector<HTMLElement>('[data-field-start]') ?? box.querySelector<HTMLElement>('input:not([type="file"]), textarea, button, select'))
        ?.focus({ preventScroll: true });
}

/** After a press that was refused: to the first field, as the form lays them out, that holds one of these errors. */
export function goToFirstError(errors: ReadonlySet<string>) {
    const first = [...document.querySelectorAll<HTMLElement>('[data-testid="map-new-post-panel"] [data-field]')]
        .map(box => box.dataset.field!)
        .find(field => errors.has(field === 'price' ? 'credits' : field));
    if (first) goToPostField(first);
}

/** The category sheet's open state, held here so MapPage's composer only says when to open it. */
export function useCategorySheet() {
    const [open, setOpen] = useState(false);
    return { open, show: () => setOpen(true), hide: () => setOpen(false) };
}
