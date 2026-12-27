/**
 * Back closes an open chat (slice CH3, DESIGN-chat-whatsapp-2612-fable.md §5.1 rule 4). On a phone-width screen a chat is
 * the whole screen, with no tab bar to leave it by, so the browser's Back and the phone's Back button have to.
 *
 * A chat standing open is one entry in the browser's history, the same address with its depth in the state (1), and each thing
 * drawn over it (a photo, a sheet, a profile) is one more (2, 3 …), put on when that thing opens. Back takes the top entry, and
 * what it stood for closes. Closed any other way (the arrow, its own button, another tab), its entry is taken out again, so a
 * later Back never does nothing.
 *
 * Nothing is put on from a Back itself. Chrome skips an entry whose page added another with no tap since, so a chat put on
 * again as its photo closed made the next Back jump past the list and out of the app (review of #3532).
 */
import { useEffect, useRef } from 'react';

const DEPTH = 'bpChat';

let chats = 0;
/** history.go() asked for, its popstate not here yet: nothing is pushed or popped until it is. */
let travelling = false;
let closeChat: () => void = () => {};
/** What is drawn over the chat, newest last. */
const over: Array<{ current: () => void }> = [];
let listening = false;
let settling = false;

/** How deep the history stands: 0 on the app's own entry. */
const depth = () => Number((window.history.state as Record<string, unknown> | null)?.[DEPTH]) || 0;
/** How deep it should: the chat, and what is over it. */
const wanted = () => (chats > 0 ? 1 + over.length : 0);

/** Makes the history match: one entry for the chat and one for each thing over it, none once it is closed. */
function settle() {
    if (travelling) return;
    const have = depth();
    const want = wanted();
    if (have > want) {
        travelling = true;
        window.history.go(want - have);
        return;
    }
    for (let d = have + 1; d <= want; d += 1) window.history.pushState({ ...(window.history.state as object | null), [DEPTH]: d }, '');
}

/** Once everything drawn at the same moment has said so: a menu that closes as its sheet opens is one thing over the chat, not a step back and one on. */
function settleSoon() {
    if (settling) return;
    settling = true;
    queueMicrotask(() => { settling = false; settle(); });
}

function onPopState() {
    if (travelling) { travelling = false; settle(); return; }
    const have = depth();
    // Forward, onto the entry of something closed already: nothing to open again, so back to where it was.
    if (have >= wanted()) { settle(); return; }
    // Newest first, as many as Back went: one, or more by the browser's own list of pages.
    for (const layer of over.slice(Math.max(0, have - 1)).reverse()) layer.current();
    if (have === 0) closeChat();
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
        settleSoon();
        return () => { chats -= 1; settleSoon(); };
    }, [open]);
}

/** While `open`, Back closes this (with `close`) before it closes the chat under it. One for each thing that closes by itself. */
export function useOverChat(open: boolean, close: () => void) {
    const latest = useRef(close);
    latest.current = close;
    useEffect(() => {
        if (!open) return;
        const entry = { current: () => latest.current() };
        over.push(entry);
        settleSoon();
        return () => { const at = over.indexOf(entry); if (at >= 0) over.splice(at, 1); settleSoon(); };
    }, [open]);
}
