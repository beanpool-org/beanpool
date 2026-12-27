/**
 * Tells the member, once, that a report of theirs did not go and how to send it again (core report-retry.ts), when the phone
 * has given it up (blocklist.ts notSentReports). app/_layout.tsx calls it after each retry that left one to tell. A retry in the
 * background leaves it for the next one with the app open, and it stays kept until the member presses OK, so an app closed
 * under it, a lock screen or another dialog in its place never loses it.
 */
import { AppState } from 'react-native';
import { reportsNotSentWords, t } from '@beanpool/core';
import { notSentReports } from './blocklist';
import { Alert } from './keyboard-alert';

/** Under the 5 minutes between retries: the dialog still open is not opened twice, and one that was lost comes back. */
const ASK_AGAIN_AFTER_MS = 4 * 60 * 1000;
let openedAt: number | null = null;

export async function tellReportsNotSent(): Promise<void> {
    if (AppState.currentState !== 'active') return;
    if (openedAt !== null && Date.now() - openedAt < ASK_AGAIN_AFTER_MS) return;
    openedAt = Date.now();
    const notSent = await notSentReports().catch(() => null);
    if (!notSent) {
        openedAt = null;
        return;
    }
    const { title, lines } = reportsNotSentWords(notSent.reports);
    Alert.alert(title, lines.join('\n\n'), [{ text: t('OK'), onPress: () => {
        openedAt = null;
        notSent.told().catch((e) => console.error('[reports] Failed to note that the member was told', e));
    } }]);
}
