/**
 * A tap that opens a chat with one person: Message on a friend, on a listing, on a deal's or an offer's row (sweep 23 Dec
 * 2026, S9). Asking the community for the chat can take seconds on a slow line, and those taps showed nothing meanwhile:
 * a second tap asked again and stacked the same chat twice, so Back landed on it again, and offline the alert showed the
 * request's raw error. The member directory's 💬 already did it right; this is its guard, its busy state and its words, for
 * every such tap.
 *
 * `openDm(key, ask, opened)`: one chat at a time (a ref, so a tap before the re-render is stopped too); `openingKey` names
 * the button that is waiting, for its spinner; a chat the community didn't give, or a failure, is said, never nothing.
 */
import { useCallback, useRef, useState } from 'react';
import { t } from '@beanpool/core';
import { Alert } from './keyboard-alert';
import { signedRequestWords } from '../components/signed-request-lines';

const OFFLINE = /off-grid|network|fetch failed|failed to fetch|offline|timeout|abort/i;

/** What the member reads when a chat could not be opened: that the phone isn't connected, else the community's own words. */
export function openDmFailedWords(e: unknown): string {
    const said = (e as { message?: unknown } | null)?.message;
    if (typeof said !== 'string' || !said || OFFLINE.test(said)) return t('Connect to your community to start a chat.');
    return signedRequestWords(said);
}

/** The community's answer to "a chat with them": createConversationApi's. */
export type ChatAnswer = { id?: string | number | null } | null | undefined;

export function useOpenDm() {
    const opening = useRef(false);
    const [openingKey, setOpeningKey] = useState<string | null>(null);
    const openDm = useCallback(async (key: string, ask: () => Promise<ChatAnswer>, opened: (id: string) => void): Promise<boolean> => {
        if (opening.current) return false;
        opening.current = true;
        setOpeningKey(key);
        try {
            const conv = await ask();
            if (conv?.id == null || conv.id === '') {
                Alert.alert(t('Error'), t('The chat could not be opened.'));
                return false;
            }
            opened(String(conv.id));
            return true;
        } catch (e) {
            Alert.alert(t('Error'), openDmFailedWords(e));
            return false;
        } finally {
            opening.current = false;
            setOpeningKey(null);
        }
    }, []);
    return { openingKey, openDm };
}
