/**
 * Back closes an open chat (slice CH3, DESIGN-chat-whatsapp-2612-fable.md §5.1 rule 4). On a phone-width screen a chat is
 * the whole screen, with no tab bar to leave it by, so the browser's Back and the phone's Back button have to.
 *
 * A chat standing open is one entry in the browser's history, the same address with a mark in its state. Back leaves that
 * entry, and the chat closes. Closed any other way (the arrow, another tab), the entry is taken out again, so a later Back
 * never does nothing. Something drawn over the chat (a photo, a sheet, a profile) is closed first and the chat stays.
 */
import { useEffect, useRef } from 'react';

const MARK = 'bpChat';

let chats = 0;
/** history.back() asked for, its popstate not here yet: nothing is pushed or popped until it is. */
let travelling = false;
let closeChat: () => void = () => {};
/** What is drawn over the chat, newest last. */
const over: Array<{ current: () => void }> = [];
let listening = false;

const marked = () => !!(window.history.state && (window.history.state as Record<string, unknown>)[MARK]);

/** Makes the history match: one marked entry while a chat is open, none once it is closed. */
function settle() {
    if (travelling) return;
    if (chats > 0 && !marked()) {
        window.history.pushState({ ...(window.history.state as object | null), [MARK]: true }, '');
    } else if (chats === 0 && marked()) {
        travelling = true;
        window.history.back();
    }
}

function onPopState() {
    if (travelling) { travelling = false; settle(); return; }
    // Forward onto a chat's old entry, with none open: nothing to open again.
    if (chats === 0 || marked()) return;
    const top = over[over.length - 1];
    if (top) { top.current(); settle(); return; }
    closeChat();
}

/** `open`: a chat is on the screen. `close`: what Back does to it. */
export function useChatBack(open: boolean, close: () => void) {
    const latest = useRef(close);
    latest.current = close;
    useEffect(() => {
        if (!open) return;
        if (!listening) { window.addEventListener('popstate', onPopState); listening = true; }
        closeChat = () => latest.current();
        chats += 1;
        settle();
        return () => { chats -= 1; settle(); };
    }, [open]);
}

/** While `open`, Back closes this (with `close`) before it closes the chat under it. */
export function useOverChat(open: boolean, close: () => void) {
    const latest = useRef(close);
    latest.current = close;
    useEffect(() => {
        if (!open) return;
        const entry = { current: () => latest.current() };
        over.push(entry);
        return () => { const at = over.indexOf(entry); if (at >= 0) over.splice(at, 1); };
    }, [open]);
}
