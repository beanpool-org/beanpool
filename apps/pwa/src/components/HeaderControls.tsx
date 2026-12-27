import { useLayoutEffect, useState, type ReactNode } from 'react';
import { t } from '@beanpool/core';
import { openHelp } from '../lib/tour-store';

/**
 * The pill's width: profile, the "?" and Settings, a third each. Kept at 100 px when the icons grew (14 Oct 2026): three
 * 44 px wide targets would cut "Commons" at 320 px with 130% text (it had 10 px to spare), and put the map tab's "BeanPool"
 * under the pill from 360 to 412 px wide (32 px of it at 360), where it cleared the pill before. The targets grew in height.
 */
export const HEADER_PILL_PX = 100;

/**
 * The narrowest the header's bell goes: at 320 px with 130% text the tab's title gives way to it, never it to the title
 * (Marty's small-screen rule, 27 Dec 2026: the bell was not drawn at all on Home, Map, Commons and Chat).
 */
export const HEADER_BELL_MIN_PX = 28;
/** On the map: the room kept between the logo and the bell, and between the logo and the sync chip. */
export const HEADER_LOGO_CLEAR_PX = 4;
/**
 * And one more between the logo and the bell where the logo moves aside for it: Safari's engine draws the logo at a whole
 * device pixel, so it can sit a fraction to the right of the place worked out here, and the bell's room was then 27.9 px
 * and the bell not drawn (PR #3496's deciding review: iPhone widths, at a few text sizes).
 */
const HEADER_LOGO_SNAP_PX = 1;
/** The map's logo sits this far left of the header's centre where there is room for it there. */
export const HEADER_LOGO_OFFSET_PX = -12;

/** How the map's logo makes room: `shift` px from its usual place (0 where it fits there), and whether only the bean is drawn. */
export interface LogoFit { shift: number; wordHidden: boolean }
const LOGO_AS_DRAWN: LogoFit = { shift: 0, wordHidden: false };

/**
 * The mobile header's title: the tab's name in the middle of the room the row leaves between the sync chip and the pill
 * (the row's flexible middle, so the chip's real width counts: "● Online" is 82 px at 320 px with 130% text), never drawn
 * over either. Where the name wouldn't fit beside the chip's words and the bell the chip goes to its dot (useDotOnlyChip);
 * only where even that leaves too little room is the name cut, with an ellipsis (a screen reader still has it whole). Under
 * large text on a narrow phone the name is drawn smaller first (7vw), so "Commons" and "Gemeingut" fit at 320 px. The padding is
 * room for the words' glow (text-rainbow's shadow; the cut clips at the padding box), given back by the margins so the
 * words sit where they always did. `children`: what opens under the title (the community's status).
 *
 * `end`: what shares that room, at its right (the bell). By the row's own CSS and no measure: the name's box grows into
 * what `end` leaves (flex 1 1 auto), and `end` gives way first (its own far larger flex-shrink), down to its min-width, the
 * smallest bell; only then is the name cut. The room is the same whatever `end` draws, so the chip's choice doesn't depend
 * on it. `title`: null on the map, whose logo is drawn over the room (`end` alone); the same element either way, so `end`
 * stays mounted across tabs.
 */
export function HeaderTitle({ title, onClick, children, end }: { title: string | null; onClick?: () => void; children?: ReactNode; end?: ReactNode }) {
    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (!onClick) return;
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
        }
    };
    return (
        <div data-header-middle className="relative z-10 flex-1 min-w-0 flex justify-end items-center">
            {title !== null && (
                <div className="relative min-w-0 flex justify-center items-center" style={{ flex: '1 1 auto', maxWidth: '100%', padding: '0 6px' }}>
                    <span
                        data-testid="header-title"
                        className={`font-extrabold text-[length:min(1.4rem,7vw)] tracking-tight text-rainbow drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] pointer-events-auto text-center truncate ${
                            onClick ? 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-gold-fill rounded-lg' : ''
                        }`}
                        style={{ margin: '-2px -6px -10px', padding: '10px 6px' }}
                        onClick={onClick}
                        role={onClick ? 'button' : undefined}
                        tabIndex={onClick ? 0 : undefined}
                        onKeyDown={onClick ? handleKeyDown : undefined}
                    >
                        {title}
                    </span>
                    {children}
                </div>
            )}
            {end}
        </div>
    );
}

/**
 * Whether the header row's sync chip shows its dot alone, and on the map how the logo makes room.
 *
 * With a title: the dot where the tab's title, whole, wouldn't fit between the chip with its words and the pill beside the
 * smallest bell (`bell`: whether the row draws one). The room is HeaderTitle's whole middle, not the title's box, so
 * nothing the bell draws changes it. The chip at its dot alone keeps its words laid out but hidden (SyncChip), so the room
 * beside them is known either way; they come back only with a pixel to spare, so the chip can't flick between the two.
 *
 * With none (`title` null, the map): the logo stays where it is drawn if it is clear of the chip and leaves the smallest
 * bell its room. Else it moves aside; else the chip goes to its dot; else only the bean is drawn (the word stays laid out,
 * hidden, so its width is still known).
 *
 * Measured in the row as laid out, again whenever the row, the chip, the title or the logo changes size. What is measured is
 * looked up each time, never kept: SyncStatus draws its chip anew when the node's sentence comes or goes (a closed account),
 * and a chip kept from before stays as it was for good, which had the row change its mind on every frame. `wide`: the side
 * bar shows, and the chip is hidden beside it. Returns the ref for the header row (a callback, so a row that mounts after
 * the first render, as App's does after loading, is measured), whether the chip is at its dot alone, and the logo's fit.
 */
export function useDotOnlyChip(
    title: string | null,
    { bell = false, wide = false }: { bell?: boolean; wide?: boolean } = {},
): [(row: HTMLElement | null) => void, boolean, LogoFit] {
    const [el, setRow] = useState<HTMLElement | null>(null);
    const [dotOnly, setDotOnly] = useState(false);
    const [logoFit, setLogoFit] = useState<LogoFit>(LOGO_AS_DRAWN);
    useLayoutEffect(() => {
        if (!el || typeof ResizeObserver === 'undefined') {
            setDotOnly(false);
            setLogoFit(LOGO_AS_DRAWN);
            return;
        }
        /** The row's parts as they are in it now. */
        const parts = () => {
            const chip = el.querySelector<HTMLElement>('[data-testid="sync-chip"]');
            const words = chip?.querySelector<HTMLElement>('[data-chip-words]');
            const box = el.querySelector<HTMLElement>('[data-header-middle]');
            const span = title === null ? null : el.querySelector<HTMLElement>('[data-testid="header-title"]');
            const mark = title === null ? el.querySelector<HTMLElement>('[data-testid="header-logo"]')?.firstElementChild : null;
            const bean = mark?.querySelector<HTMLElement>('img');
            const word = mark?.querySelector<HTMLElement>('[data-logo-word]');
            return { chip, words, box, span, logo: mark && bean && word ? { mark, bean, word } : null };
        };
        // A frame later, not inside the observer: the chip's own change of size would loop it. A part taken out of the row is
        // reported too (its size is then nothing), so a chip drawn anew is found.
        let frame = 0;
        const observer = new ResizeObserver(() => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
        });
        let watched: Element[] = [];
        const watch = (now: Element[]) => {
            for (const e of watched) if (!now.includes(e)) observer.unobserve(e);
            for (const e of now) if (!watched.includes(e)) observer.observe(e);
            watched = now;
        };
        const measure = () => {
            const { chip, words, box, span, logo } = parts();
            watch([el, chip, words, span, box, logo?.bean, logo?.word].filter((e): e is HTMLElement => !!e));
            if (!box || !(title === null ? logo : chip && words && span)) {
                setDotOnly(false);
                setLogoFit(LOGO_AS_DRAWN);
                return;
            }
            const row = el.getBoundingClientRect();
            if (!row.width) return; // hidden (the md: layout)
            const now = chip?.dataset.dotOnly === 'true';
            // What the chip's words take beside its dot.
            const wordsRoom = chip && words ? words.getBoundingClientRect().width + (parseFloat(getComputedStyle(chip).columnGap) || 0) : 0;
            const room = box.getBoundingClientRect();
            if (span) {
                const cs = getComputedStyle(span);
                const range = document.createRange();
                range.selectNodeContents(span);
                // The words' own width (the span itself is clamped to the room), its padding (HeaderTitle's margins give it back),
                // and the smallest bell beside it.
                const need = range.getBoundingClientRect().width + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)
                    + (bell ? HEADER_BELL_MIN_PX : 0);
                const beside = room.width - (now ? wordsRoom : 0);
                setDotOnly(now ? need > beside - 1 : need > beside + 0.01);
                setLogoFit(LOGO_AS_DRAWN);
                return;
            }
            if (!logo) return;
            const beanWidth = logo.bean.getBoundingClientRect().width;
            const whole = beanWidth + (parseFloat(getComputedStyle(logo.mark).columnGap) || 0) + logo.word.getBoundingClientRect().width;
            const right = room.right - (bell ? HEADER_BELL_MIN_PX + HEADER_LOGO_CLEAR_PX + HEADER_LOGO_SNAP_PX : 0);
            const leftOfWords = room.left + (now ? wordsRoom : 0) + HEADER_LOGO_CLEAR_PX;
            const leftOfDot = leftOfWords - wordsRoom;
            const fitsBesideWords = (width: number) => width <= right - leftOfWords - (now ? 1 : 0);
            const wordHidden = !fitsBesideWords(whole) && whole > right - leftOfDot;
            const width = wordHidden ? beanWidth : whole;
            const dot = !fitsBesideWords(width);
            const usual = row.left + row.width / 2 + HEADER_LOGO_OFFSET_PX - width / 2;
            // Rounded down: a fraction to the right would take the bell's room.
            const shift = Math.floor(Math.max(dot ? leftOfDot : leftOfWords, Math.min(usual, right - width)) - usual);
            setDotOnly(dot);
            setLogoFit((was) => (was.shift === shift && was.wordHidden === wordHidden ? was : { shift, wordHidden }));
        };
        measure();
        let live = true;
        document.fonts?.ready.then(() => live && measure());
        return () => {
            live = false;
            observer.disconnect();
            cancelAnimationFrame(frame);
        };
    }, [el, title, bell, wide]);
    return [setRow, dotOnly, logoFit];
}

/** The "?" (DESIGN-getting-started-fable.md §4–§5): help for the screen you're on, in the pill and the sidebar. */
export function HelpIcon({ className, strokeWidth = 1.5 }: { className: string; strokeWidth?: number }) {
    return (
        <svg className={className} fill="none" viewBox="0 0 24 24" strokeWidth={strokeWidth} stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 5.25h.008v.008H12v-.008Z" />
        </svg>
    );
}

/** The person-plus icon (the web's equivalent of the phone's account-plus-outline): Invite friends. */
export function InviteIcon({ className, strokeWidth = 1.75 }: { className: string; strokeWidth?: number }) {
    return (
        <svg className={className} fill="none" viewBox="0 0 24 24" strokeWidth={strokeWidth} stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M18 7.5v3m0 0v3m0-3h3m-3 0h-3m-2.25-4.125a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0ZM3 19.235v-.11a6.375 6.375 0 0 1 12.75 0v.109A12.318 12.318 0 0 1 9.374 21c-2.331 0-4.512-.645-6.374-1.766Z" />
        </svg>
    );
}

/**
 * Each control in the pill: a 24 px icon in a target 44 px tall (it overhangs the 38 px pill by 3 px above and below, so the
 * header keeps its height). Gold (Marty, 14 Oct 2026: "maybe gold", over the header photo),
 * the library's gold fill, as the phone's selected Settings icon; lighter (the gold's own hover) under the pointer.
 */
const PILL_BUTTON = 'flex-1 min-w-0 h-[44px] -my-[4px] p-0 border-0 bg-transparent cursor-pointer flex items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-gold-fill';
const PILL_ICON = 'w-[24px] h-[24px] shrink-0';

/**
 * The mobile header's pill: your profile, the "?", Invite friends and Settings (its own file so its fit at 320 px can be measured alone).
 * Charcoal in both themes, the gold pair's own words colour, so the gold icons on it are the library's gold pair the other
 * way round (7.5:1) whatever the photo is under it. Above the header's dimming layer (in dark it is black at 50%, and the
 * pill sat under it, dimmed with the photo), still under the map tab's logo where they meet. Settings open: a gold disc with a charcoal icon in it (the pair as the
 * library draws it), so the open state is a filled shape and not a change of colour alone.
 */
export function HeaderControls({
    showSettings,
    setShowSettings,
    identityPubkey,
    onOpenProfile,
    onNavigate,
    isMember = true,
}: {
    showSettings: boolean;
    setShowSettings: (v: boolean) => void;
    identityPubkey?: string;
    onOpenProfile: (pk: string) => void;
    onNavigate?: (tab: string, ctxId?: string, txId?: string) => void;
    isMember?: boolean;
}) {
    return (
        <div data-testid="header-pill" className="relative z-[5] bg-bp-gold-on" style={{
            display: 'flex',
            alignItems: 'center',
            borderRadius: '9999px',
            border: '1px solid var(--border-secondary)',
            height: '38px',
            width: `${HEADER_PILL_PX}px`,
            flexShrink: 0,
            justifyContent: 'center',
        }}>
            <button
                onClick={() => identityPubkey && onOpenProfile(identityPubkey)}
                aria-label={t('My profile')}
                title={t('My profile')}
                data-testid="header-profile"
                className={`${PILL_BUTTON} text-bp-gold-fill hover:text-bp-gold-hover`}
            >
                <svg className={PILL_ICON} fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17.982 18.725A7.488 7.488 0 0 0 12 15.75a7.488 7.488 0 0 0-5.982 2.975m11.963 0a9 9 0 1 0-11.963 0m11.963 0A8.966 8.966 0 0 1 12 21a8.966 8.966 0 0 1-5.982-2.275M15 9.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                </svg>
            </button>

            <button
                onClick={openHelp}
                aria-label={t('Help for this screen')}
                title={t('Help for this screen')}
                data-testid="header-help"
                className={`${PILL_BUTTON} text-bp-gold-fill hover:text-bp-gold-hover`}
            >
                <HelpIcon className={PILL_ICON} strokeWidth={1.75} />
            </button>

            {isMember && (
                <button
                    onClick={() => {
                        setShowSettings(false);
                        onNavigate?.('people-invites');
                    }}
                    aria-label={t('Invite friends')}
                    title={t('Invite friends')}
                    data-testid="header-invite"
                    className={`${PILL_BUTTON} text-bp-gold-fill hover:text-bp-gold-hover`}
                >
                    <InviteIcon className={PILL_ICON} strokeWidth={1.75} />
                </button>
            )}

            <button
                onClick={() => setShowSettings(!showSettings)}
                aria-label={t('Settings')}
                aria-pressed={showSettings}
                title={t('Settings')}
                data-testid="header-settings"
                className={`${PILL_BUTTON} group ${showSettings ? 'text-bp-gold-on' : 'text-bp-gold-fill hover:text-bp-gold-hover'}`}
            >
                <span className={`w-[30px] h-[30px] rounded-full flex items-center justify-center shrink-0 ${showSettings ? 'bg-bp-gold-fill group-hover:bg-bp-gold-hover text-bp-gold-on' : ''}`}>
                    <svg className={PILL_ICON} fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 6h9.75M10.5 6a1.5 1.5 0 11-3 0m3 0a1.5 1.5 0 10-3 0M3.75 6H7.5m3 12h9.75m-9.75 0a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m-3.75 0H7.5m9-6h3.75m-3.75 0a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m-9.75 0h9.75" />
                    </svg>
                </span>
            </button>
        </div>
    );
}

/**
 * The sidebar's "?", Invite friends, and Settings (wide screens, beside the sync status), gold as the pill's: on the sidebar's own pale or
 * dark ground that is the library's gold for icons on a page (ink.warning: amber-800 in light, where the gold fill is only
 * 2.1:1 on the pale sidebar; amber-400 in dark). 24 px icons in 44 px targets. Settings open: the gold disc with a charcoal
 * icon, as the pill's.
 */
export function SidebarControls({
    showSettings,
    setShowSettings,
    onNavigate,
    isMember = true,
}: {
    showSettings: boolean;
    setShowSettings: (v: boolean) => void;
    onNavigate?: (tab: string, ctxId?: string, txId?: string) => void;
    isMember?: boolean;
}) {
    return (
        <>
            <button
                onClick={openHelp}
                aria-label={t('Help for this screen')}
                title={t('Help for this screen')}
                data-testid="sidebar-help"
                className="ml-auto min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg transition-colors cursor-pointer text-bp-ink-warning hover:bg-nature-200/60 dark:hover:bg-nature-800/60"
            >
                <HelpIcon className="w-6 h-6" strokeWidth={1.75} />
            </button>
            {isMember && (
                <button
                    onClick={() => {
                        setShowSettings(false);
                        onNavigate?.('people-invites');
                    }}
                    aria-label={t('Invite friends')}
                    title={t('Invite friends')}
                    data-testid="sidebar-invite"
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg transition-colors cursor-pointer text-bp-ink-warning hover:bg-nature-200/60 dark:hover:bg-nature-800/60"
                >
                    <InviteIcon className="w-6 h-6" strokeWidth={1.75} />
                </button>
            )}
            <button
                onClick={() => setShowSettings(!showSettings)}
                aria-label={t('Settings')}
                aria-pressed={showSettings}
                title={t('Settings')}
                data-testid="sidebar-settings"
                className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    showSettings ? 'bg-bp-gold-fill hover:bg-bp-gold-hover text-bp-gold-on' : 'text-bp-ink-warning hover:bg-nature-200/60 dark:hover:bg-nature-800/60'
                }`}
            >
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.281Z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                </svg>
            </button>
        </>
    );
}
