/**
 * Tells the member, once, that a report of theirs did not go and how to send it again (core report-retry.ts), when the phone
 * has given it up (blocklist.ts notSentReports). app/_layout.tsx calls it after each retry that left one to tell. A retry in the
 * background leaves it for the next one with the app open, one behind App Lock waits for the app to show, and it stays kept
 * until the member presses OK, so an app closed under it or another dialog in its place never loses it.
 *
 * One dialog at a time: an iPhone draws each Alert over the one before, so a second would sit on top of one left open. From the
 * ask until the dialog has closed (AppLock.tsx `onClosed`, which hears a press App Lock ignores) no other is opened, however
 * long it stays; one that closed without OK comes back with the next retry.
 */
import { AppState, type AlertOptions } from 'react-native';
import { reportsNotSentWords, t } from '@beanpool/core';
import { whenAppShows } from './app-lock-screen';
import { notSentReports } from './blocklist';
import { Alert } from './keyboard-alert';

/** A dialog is up, or about to be. */
let up = false;
const closed = () => { up = false; };

export async function tellReportsNotSent(): Promise<void> {
    if (up || AppState.currentState !== 'active') return;
    up = true;
    await new Promise<void>((shows) => { whenAppShows(shows); });
    const notSent = await notSentReports().catch(() => null);
    if (!notSent) return closed();
    const { title, lines } = reportsNotSentWords(notSent.reports);
    const options: AlertOptions & { onClosed: () => void } = { onClosed: closed };
    Alert.alert(title, lines.join('\n\n'), [{ text: t('OK'), onPress: () => {
        notSent.told().catch((e) => console.error('[reports] Failed to note that the member was told', e));
    } }], options);
}
