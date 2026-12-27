/**
 * A chat thread stays at its newest line while something in it is still loading (the walk of 28 Dec: a chat with a photo
 * opened 201 px above its newest line, since the thread was scrolled before the photo had a height).
 *
 * It follows until the member scrolls up, and again once they are back at the end. A load then puts the end back in view;
 * a member reading higher up is never pulled down.
 */
import { useEffect, useRef, type SyntheticEvent, type UIEvent } from 'react';

/** As near the end as counts as at it, in px: a fraction of a line, for zoomed screens' half pixels. */
const AT_END = 8;

export function useChatFollowsEnd(chatId: string | null) {
    const follows = useRef(true);
    const lastTop = useRef(0);
    useEffect(() => { follows.current = true; lastTop.current = 0; }, [chatId]);
    return {
        /** The thread is being scrolled to its end (a new line): a load on the way belongs there too. */
        follow: () => { follows.current = true; },
        /** For the thread's scroller. A smooth scroll to the end only goes down, so it never stops the following. */
        onScroll: (e: UIEvent<HTMLElement>) => {
            const s = e.currentTarget;
            if (s.scrollHeight - s.scrollTop - s.clientHeight < AT_END) follows.current = true;
            else if (s.scrollTop < lastTop.current) follows.current = false;
            lastTop.current = s.scrollTop;
        },
        /** For the thread's scroller: an image's load doesn't bubble, so it is taken on the way down. To the very end, under the thread's own padding. */
        onLoadCapture: (e: SyntheticEvent<HTMLElement>) => { if (follows.current) e.currentTarget.scrollTop = e.currentTarget.scrollHeight; },
    };
}
