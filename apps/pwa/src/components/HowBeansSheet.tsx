/**
 * How Beans work (DESIGN-money-words-2612-fable.md §2.5, slice MW4): six short lines for whoever asks, the phone's
 * components/HowBeansSheet.tsx from the same core words (`howBeansCard`). It opens only from a tap (the welcome tile's
 * Beans line, the foot of the Wallet), never by itself, and nobody has to read it to go on.
 */
import { useEffect, useId, useRef } from 'react';
import { HOW_BEANS_GUIDE, HOW_BEANS_WORDS, howBeansCard, t } from '@beanpool/core';

export function HowBeansSheet({ deals, onClose, onGuide }: {
    /** Whether this community has deals on: "Held in trust." is left out where it has none. */
    deals: boolean;
    onClose: () => void;
    /** "More in the guide ›": the guide's page, inside the app. */
    onGuide?: (slug: string) => void;
}) {
    const titleId = useId();
    const titleRef = useRef<HTMLHeadingElement>(null);
    // Escape closes it; focus goes to its title, and back to what opened it when it goes.
    const close = useRef(onClose);
    close.current = onClose;
    useEffect(() => {
        const opener = document.activeElement as HTMLElement | null;
        titleRef.current?.focus();
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
        window.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('keydown', onKey);
            if (opener?.isConnected) opener.focus();
        };
    }, []);
    // Offered only where there are Beans: the doors aren't drawn elsewhere.
    const card = howBeansCard({ beans: true, deals });
    if (!card) return null;
    return (
        <div className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center" onClick={onClose}
            role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="how-beans-sheet">
            <div className="absolute inset-0 bg-black/60" />
            <div onClick={(e) => e.stopPropagation()}
                className="relative flex flex-col w-full sm:max-w-md max-h-[92dvh] rounded-t-2xl sm:rounded-2xl bg-bg-card">
                <h2 id={titleId} ref={titleRef} tabIndex={-1} className="m-0 px-5 pt-4 pb-1 text-lg font-extrabold text-nature-950 dark:text-white break-words focus:outline-none">
                    {card.title}
                </h2>
                <div className="min-h-0 overflow-y-auto px-5 pt-2" data-testid="how-beans-lines">
                    {card.lines.map((line) => (
                        <p key={line.id} data-testid={`how-beans-${line.id}`} className="m-0 mb-3 text-sm leading-relaxed text-nature-800 dark:text-nature-200 break-words">
                            <strong className="block text-nature-950 dark:text-white">{line.heading}</strong>
                            {line.text}
                        </p>
                    ))}
                </div>
                <div className="px-5 pt-2 pb-4">
                    <button type="button" onClick={onClose} data-testid="how-beans-got-it"
                        className="w-full min-h-[48px] rounded-xl border-0 bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on text-base font-extrabold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                        {t(HOW_BEANS_WORDS.gotIt)}
                    </button>
                    {onGuide && (
                        <button type="button" onClick={() => { onClose(); onGuide(HOW_BEANS_GUIDE); }} data-testid="how-beans-more"
                            className="w-full min-h-[44px] mt-1 bg-transparent border-0 rounded-lg text-sm font-bold text-emerald-800 dark:text-emerald-300 cursor-pointer break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                            {t(HOW_BEANS_WORDS.more)}
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
