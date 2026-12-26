/**
 * Which line's menu is open, for every chat screen (the sheet itself is ChatMessageRow's, ChatMessageMenu.tsx).
 *
 * A sheet is a Modal, a window of its own: keyboard-controller only hears the main window, so the keyboard is closed before
 * the sheet mounts, or the chat would stay padded for a keyboard that has gone. `keepPlaceRef` is up while that happens, so
 * the thread does not follow the closing keyboard down to the newest message and lose the line the member is reading.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardController } from 'react-native-keyboard-controller';

/** Longer than the keyboard takes to go. */
const KEYBOARD_GONE_MS = 400;

export function useMessageMenu() {
    const [openId, setOpenId] = useState<string | null>(null);
    const keepPlaceRef = useRef(false);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

    const open = useCallback(async (id: string) => {
        if (timer.current) clearTimeout(timer.current);
        keepPlaceRef.current = true;
        await Promise.race([KeyboardController.dismiss(), new Promise(r => setTimeout(r, KEYBOARD_GONE_MS))]);
        setOpenId(id);
        timer.current = setTimeout(() => { keepPlaceRef.current = false; }, KEYBOARD_GONE_MS);
    }, []);
    const close = useCallback(() => setOpenId(null), []);

    return { openId, open, close, keepPlaceRef };
}
