/**
 * Pull to refresh whose spinner tells the truth (states audit of 23 Dec 2026, S10: Chat → Groups' was fixed to off, and the
 * Wallet and the chat list had none): it turns from the pull until `read` has ended, answered or failed, and never after.
 * One at a time: a second pull, or a Try again pressed while one runs, starts nothing, so the spinner is never put out by the
 * first of two. What a failed read says is the screen's own (the Wallet's line under the figure); the pull adds no words.
 *
 * Each list has its own: `<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />`.
 */
import { useRef, useState } from 'react';

export interface PullRefresh {
    refreshing: boolean;
    /** The pull, or a Try again that reads the same things. Never throws. */
    onRefresh: () => Promise<void>;
}

export function usePullRefresh(read: () => unknown): PullRefresh {
    const [refreshing, setRefreshing] = useState(false);
    const running = useRef(false);
    const onRefresh = async () => {
        if (running.current) return;
        running.current = true;
        setRefreshing(true);
        try {
            await read();
        } catch (e) {
            console.warn('[Refresh] A pull did not finish:', (e as Error)?.message ?? e);
        } finally {
            running.current = false;
            setRefreshing(false);
        }
    };
    return { refreshing, onRefresh };
}
