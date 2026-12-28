/**
 * How a chat message is pressed to open its menu (slice CH8, DESIGN-chat-whatsapp-2612-fable.md §5.3 point 2).
 *
 * - **Touch:** a press and hold anywhere on it, or a tap on its words. A link, a photo, a voice message's play or a quoted
 *   line keeps its own tap; a hold on one opens the menu, as on the phone.
 * - **Mouse:** a right-click. A plain click does nothing, so words can still be selected (the arrow is the bubble's button).
 *
 * A hold is timed here because Safari on iPhone tells a page of none; Android's own (`contextmenu`) opens it too, whichever
 * comes first. A finger that moves is scrolling. index.css (.bp-line) stops a touch screen selecting the words under a hold.
 */
import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

/** How long a finger rests before it is a hold: Android's own long press. */
export const HOLD_MS = 500;
/** How far it may drift and still be resting, in px. */
const DRIFT = 10;
/** What has a tap of its own inside a message. */
const OWN_TAP = 'a, button, input, audio, [role="button"], [role="slider"], [data-own-tap]';

export interface PressPoint { x: number; y: number }

/** Where a button was pressed. Enter or Space on it is a click too, but of no place (`detail` 0): the button's own corner. */
export function clickPoint(e: MouseEvent): PressPoint {
    if (e.detail > 0) return { x: e.clientX, y: e.clientY };
    const { left, bottom } = e.currentTarget.getBoundingClientRect();
    return { x: left, y: bottom + 4 };
}

/**
 * The finger that held is still down as the menu opens over it. Some browsers make a click of its lift, or a long press of
 * their own after ours: neither may land on the menu it has just opened.
 */
function dropWhatTheLiftMakes() {
    const drop = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
    let lifted: ReturnType<typeof setTimeout> | undefined;
    const done = () => {
        clearTimeout(lifted);
        for (const type of ['click', 'contextmenu']) window.removeEventListener(type, drop, true);
        for (const type of ['pointerdown', 'keydown']) window.removeEventListener(type, done, true);
        for (const type of ['pointerup', 'pointercancel']) window.removeEventListener(type, lift, true);
    };
    const lift = () => { lifted = setTimeout(done, 400); };
    for (const type of ['click', 'contextmenu']) window.addEventListener(type, drop, true);
    for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, done, true);
    for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, lift, true);
}

/** The handlers for a message's bubble. `open` is told where it was pressed, or null where that was its arrow, by keyboard. */
export function useMessagePress(open: (at: PressPoint | null) => void) {
    const latest = useRef(open);
    latest.current = open;
    const finger = useRef(false);
    const from = useRef<PressPoint>({ x: 0, y: 0 });
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const stop = () => clearTimeout(timer.current);
    useEffect(() => stop, []);
    return {
        onPointerDown: (e: PointerEvent) => {
            stop();
            finger.current = e.pointerType === 'touch' || e.pointerType === 'pen';
            if (!finger.current || !e.isPrimary) return;
            from.current = { x: e.clientX, y: e.clientY };
            timer.current = setTimeout(() => { dropWhatTheLiftMakes(); latest.current(from.current); }, HOLD_MS);
        },
        onPointerMove: (e: PointerEvent) => { if (Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > DRIFT) stop(); },
        onPointerUp: stop,
        onPointerCancel: stop,
        onContextMenu: (e: MouseEvent) => {
            e.preventDefault();
            stop();
            if (finger.current) dropWhatTheLiftMakes();
            latest.current((e.target as Element).closest('[data-message-arrow]') ? null : { x: e.clientX, y: e.clientY });
        },
        onClick: (e: MouseEvent) => {
            if (!finger.current || (e.target as Element).closest(OWN_TAP)) return;
            latest.current({ x: e.clientX, y: e.clientY });
        },
    };
}
