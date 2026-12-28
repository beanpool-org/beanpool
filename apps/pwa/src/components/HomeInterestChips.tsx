/**
 * The chips of "What are you into?": eight, the member's stars first, then More, which opens the rest in place (small-screens
 * design §6, slice SM7; the rule is core's foldInterestChips, the phone's too).
 */
import { useEffect, useRef, useState } from 'react';
import { foldInterestChips, t, type Interest } from '@beanpool/core';

// A card too narrow for its words as pills (a small phone, or big text: 17rem follows the text size) draws them as tiles,
// three across with the picture over the word, so eight and More are three rows.
const row = 'flex flex-wrap gap-1.5 [@container(max-width:17rem)]:grid [@container(max-width:17rem)]:grid-cols-3 [@container(max-width:17rem)]:gap-1';
const chip = 'min-h-[44px] max-w-full min-w-0 px-2.5 rounded-full text-sm font-semibold border cursor-pointer break-words text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 '
    + '[@container(max-width:17rem)]:flex [@container(max-width:17rem)]:flex-col [@container(max-width:17rem)]:items-center [@container(max-width:17rem)]:justify-center [@container(max-width:17rem)]:px-0.5 [@container(max-width:17rem)]:py-0.5 [@container(max-width:17rem)]:rounded-xl [@container(max-width:17rem)]:text-center [@container(max-width:17rem)]:text-[length:max(11px,0.65rem)] [@container(max-width:17rem)]:leading-tight';
// A long word in a narrow tile breaks rather than spilling over its edge.
const word = 'max-w-full [overflow-wrap:anywhere]';

export function HomeInterestChips({ chips, picked, onToggle }: { chips: readonly Interest[]; picked: readonly string[]; onToggle: (id: string) => void }) {
    // The stars the card opened with lead it; a tap after that stars a chip where it stands.
    const [first] = useState<readonly string[]>(() => [...picked]);
    // A chip tapped here stays on the card even when its star comes off again.
    const [tapped, setTapped] = useState<readonly string[]>([]);
    const [more, setMore] = useState(false);
    const at = foldInterestChips(chips, first, more ? first : [...picked, ...tapped]);
    const drawn = more ? [...at.shown, ...at.rest] : at.shown;

    // More goes as it is pressed: focus moves to the first chip it opened, never to the page.
    const opened = useRef<HTMLButtonElement | null>(null);
    useEffect(() => { if (more) opened.current?.focus(); }, [more]);

    return (
        <div className={row} role="group" aria-label={t('Things you like')}>
            {drawn.map((item, i) => {
                const on = picked.includes(item.id);
                return (
                    <button key={item.id} ref={i === at.shown.length ? opened : undefined} type="button" aria-pressed={on} data-testid={`home-interest-${item.id}`}
                        onClick={() => { setTapped(was => [...was, item.id]); onToggle(item.id); }}
                        className={`${chip} ${on
                            ? 'bg-bp-commit-fill border-bp-commit-fill text-bp-commit-on'
                            : 'bg-transparent border-nature-300 dark:border-nature-700 text-nature-900 dark:text-nature-100'}`}>
                        <span className="emoji-disc" aria-hidden="true">{item.emoji}</span> <span className={word}>{t(item.short)}</span>
                    </button>
                );
            })}
            {!more && at.rest.length > 0 && (
                <button type="button" aria-expanded={false} data-testid="home-interest-more" onClick={() => setMore(true)}
                    className={`${chip} border-dashed bg-transparent border-nature-400 dark:border-nature-600 text-text-secondary`}>
                    <span>{t('More')} <span aria-hidden="true">›</span></span>
                </button>
            )}
        </div>
    );
}
