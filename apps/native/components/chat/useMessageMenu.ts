/**
 * Which line's menu is open, for every chat screen (the sheet itself is ChatMessageRow's, ChatMessageMenu.tsx).
 *
 * A sheet is a Modal, a window of its own: keyboard-controller only hears the main window, so the keyboard is closed before
 * the sheet mounts, or the chat would stay padded for a keyboard that has gone. `keepPlaceRef` is up while that happens, so
 * the thread does not follow the closing keyboard down to the newest message and lose the line the member is reading.
 *
 * Reply and Edit give the keyboard back (`backToBox`), only if it was up as the menu opened: the box takes the cursor again
 * once the sheet's window has gone, since a box in the main window cannot raise a keyboard while the sheet is over it.
 * `keepPlaceRef` is up again while that keyboard rises, so the thread stays on the line being answered; it is down once
 * the keyboard is back, so a later tap on the box shows the newest line, and a send never asks it.
 *
 * The keyboard itself ends each hold (`hold`), not a fixed time: an iPhone's says it has finished 750 to 794 ms after it was
 * asked (iOS 27 simulator), an Android's sooner. HOLD_CAP_MS ends it if the keyboard never says so.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardController, KeyboardEvents } from 'react-native-keyboard-controller';
import type { KeepPlace } from './ChatMessageList';

/** How long the sheet waits for the keyboard to go, and how long the thread's place is held after it has gone. */
const KEYBOARD_MOVE_MS = 400;
/** How long the thread's place is held after the keyboard is back: it says so in the same moment as its last movement. */
const KEYBOARD_BACK_MS = 100;
/** The longest the thread's place is held for a keyboard that never says it has moved. */
export const HOLD_CAP_MS = 1500;
/** Longer than the sheet's window takes to go once it is off the screen's tree (its fade is about 300 ms). */
export const SHEET_GONE_MS = 400;

export function useMessageMenu() {
    const [openId, setOpenId] = useState<string | null>(null);
    const keepPlaceRef: KeepPlace = useRef(false);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    /** The keyboard's word that it has finished moving, while a hold waits for it. */
    const finished = useRef<{ remove(): void } | null>(null);
    const stopWaiting = useCallback(() => {
        if (timer.current) clearTimeout(timer.current);
        finished.current?.remove();
        finished.current = null;
    }, []);
    useEffect(() => stopWaiting, [stopWaiting]);
    /** Holds the thread's place until `ms` after the keyboard says `event` (HOLD_CAP_MS if it never does), or for `ms` alone. */
    const hold = useCallback((event: 'keyboardDidShow' | 'keyboardDidHide' | null, ms: number) => {
        const letGoIn = (left: number) => {
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => { stopWaiting(); keepPlaceRef.current = false; }, left);
        };
        stopWaiting();
        keepPlaceRef.current = true;
        if (event) finished.current = KeyboardEvents.addListener(event, () => letGoIn(ms));
        letGoIn(event ? HOLD_CAP_MS : ms);
    }, [stopWaiting]);

    // Read once as the menu opens, before the keyboard is closed: a second tap while it closes must not read it as down.
    const opening = useRef(false);
    const keyboardWasUp = useRef(false);
    /** What gives the box the cursor again, once Reply or Edit has asked and the sheet is gone. */
    const boxAfterSheet = useRef<(() => void) | null>(null);

    const open = useCallback(async (id: string) => {
        if (!opening.current) {
            keyboardWasUp.current = KeyboardController.isVisible();
            // With the keyboard down already there is nothing to wait for.
            hold(keyboardWasUp.current ? 'keyboardDidHide' : null, KEYBOARD_MOVE_MS);
            if (keyboardWasUp.current) keepPlaceRef.keyboardCloses?.();
        }
        opening.current = true;
        // Nothing asked before this menu is its own: a line removed under an open menu leaves that menu's state behind.
        boxAfterSheet.current = null;
        await Promise.race([KeyboardController.dismiss(), new Promise(r => setTimeout(r, KEYBOARD_MOVE_MS))]);
        opening.current = false;
        setOpenId(id);
    }, [hold]);
    const close = useCallback(() => setOpenId(null), []);
    /** Reply or Edit: `focus` runs after the sheet has gone, if the keyboard was up as its menu opened. */
    const backToBox = useCallback((focus: () => void) => { if (keyboardWasUp.current) boxAfterSheet.current = focus; }, []);

    // With the menu closed (its Modal is off the tree by now): hand the cursor back if Reply or Edit asked for it.
    useEffect(() => {
        if (openId !== null) return;
        const focus = boxAfterSheet.current;
        boxAfterSheet.current = null;
        keyboardWasUp.current = false;
        if (!focus) return;
        const wait = setTimeout(() => {
            // The keyboard is about to rise: the thread holds its place through that too.
            hold('keyboardDidShow', KEYBOARD_BACK_MS);
            focus();
        }, SHEET_GONE_MS);
        return () => clearTimeout(wait);
    }, [openId, hold]);

    /**
     * An edit being saved keeps the thread on its line: the box empties and the Editing bar goes, and a keyboard that says it
     * moved then (an iPhone's, on any word of it) must not take the thread to the newest line. Answers what to call once saved.
     */
    const holdForSave = useCallback(() => {
        hold(null, HOLD_CAP_MS);
        return () => hold(null, KEYBOARD_MOVE_MS);
    }, [hold]);

    return { openId, open, close, backToBox, holdForSave, keepPlaceRef };
}
