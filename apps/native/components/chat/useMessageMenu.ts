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
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardController } from 'react-native-keyboard-controller';

/** Longer than the keyboard takes to go, or to come back. */
const KEYBOARD_MOVE_MS = 400;
/** Longer than the sheet's window takes to go once it is off the screen's tree (its fade is about 300 ms). */
export const SHEET_GONE_MS = 400;

export function useMessageMenu() {
    const [openId, setOpenId] = useState<string | null>(null);
    const keepPlaceRef = useRef(false);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

    // Read once as the menu opens, before the keyboard is closed: a second tap while it closes must not read it as down.
    const opening = useRef(false);
    const keyboardWasUp = useRef(false);
    /** What gives the box the cursor again, once Reply or Edit has asked and the sheet is gone. */
    const boxAfterSheet = useRef<(() => void) | null>(null);

    const open = useCallback(async (id: string) => {
        if (timer.current) clearTimeout(timer.current);
        if (!opening.current) keyboardWasUp.current = KeyboardController.isVisible();
        opening.current = true;
        // Nothing asked before this menu is its own: a line removed under an open menu leaves that menu's state behind.
        boxAfterSheet.current = null;
        keepPlaceRef.current = true;
        await Promise.race([KeyboardController.dismiss(), new Promise(r => setTimeout(r, KEYBOARD_MOVE_MS))]);
        opening.current = false;
        setOpenId(id);
        timer.current = setTimeout(() => { keepPlaceRef.current = false; }, KEYBOARD_MOVE_MS);
    }, []);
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
            keepPlaceRef.current = true;
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => { keepPlaceRef.current = false; }, KEYBOARD_MOVE_MS);
            focus();
        }, SHEET_GONE_MS);
        return () => clearTimeout(wait);
    }, [openId]);

    return { openId, open, close, backToBox, keepPlaceRef };
}
