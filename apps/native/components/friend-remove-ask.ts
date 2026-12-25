/**
 * Removing a friend on the phone: asked first, then the community removes them, then this phone's list
 * (utils/db.ts removeFriendOnNode). One way for every place that offers it (People → Friends ✕, Community's "✓ Added", a
 * profile's "✓ Friend"), in the web's words (apps/pwa/src/pages/PeoplePage.tsx): "Remove {name} from your friends?".
 * A removal that didn't go through is said, and they stay a friend. Settings → Manage Blocked Users asks in its own words,
 * since the block stays (components/BlockedFriendRemove.tsx), and removes the same way.
 */
// Closes the keyboard first (People's search can be up) and drops a double tap's second dialog.
import { Alert } from '../utils/keyboard-alert';
import { t } from '@beanpool/core';
import { removeFriendOnNode } from '../utils/db';
import { failedTitle, signedRequestWords } from './signed-request-lines';

/** What a removal that didn't go through says: the community's words or db.ts's sentence, else ours. */
export function friendNotRemovedWords(e: unknown): string {
    const message = (e as { message?: unknown } | null)?.message;
    return typeof message === 'string' && message
        ? signedRequestWords(message)
        : t('That did not go through, so they are still your friend. Please try again.');
}

/**
 * Ask "Remove {name} from your friends?" and, on Remove, remove them through the community. `onRemoved` runs once they
 * are off; a removal that didn't go through shows "Not removed" with why, and nothing changes; one whose answer was lost,
 * which the community may have taken, shows "No answer" over its line (failedTitle), never "Not removed". Cancel does nothing.
 */
export function askRemoveFriend(opts: { myKey: string; friendKey: string; name: string; onRemoved: () => void; onBusy?: (busy: boolean) => void }): void {
    const { myKey, friendKey, name, onRemoved, onBusy } = opts;
    Alert.alert(t('Remove Friend'), t('Remove {name} from your friends?', { name }), [
        { text: t('Cancel'), style: 'cancel' },
        {
            text: t('Remove'),
            style: 'destructive',
            onPress: async () => {
                onBusy?.(true);
                try {
                    await removeFriendOnNode(myKey, friendKey);
                    onRemoved();
                } catch (e) {
                    const line = friendNotRemovedWords(e);
                    Alert.alert(failedTitle(line, t('Not removed')), line);
                } finally {
                    onBusy?.(false);
                }
            },
        },
    ]);
}
