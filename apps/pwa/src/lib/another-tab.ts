/**
 * Tests only: what another tab of this web address does to the storage both tabs share when it signs out or clears
 * (lib/device-prefs.ts `clearAccountStorage`, lib/home-cache.ts `clearHomeCache`), as this tab meets it. jsdom sends no
 * `storage` event for a change made in the same window, so it is sent here, as a browser sends it to every other tab.
 * The epoch's value is lib/account-epoch.ts's: `<count>.<sign-out token>.<clear token>`.
 */
import { ACCOUNT_EPOCH_CHANNEL, ACCOUNT_EPOCH_KEY } from './account-epoch';

let seq = 0;

function nextEpoch(end: 'signed-out' | 'cleared'): string {
    const [n = '0', signOut = '0'] = (localStorage.getItem(ACCOUNT_EPOCH_KEY) ?? '').split('.');
    const fresh = `other-tab-${++seq}`;
    return `${Number(n) + 1}.${end === 'signed-out' ? fresh : signOut || '0'}.${fresh}`;
}

/** Home's store emptied by the other tab, through a connection of its own, as clearHomeCache does first. */
async function emptyHomeStore(): Promise<void> {
    await new Promise<void>((resolve) => {
        if (typeof indexedDB === 'undefined' || !indexedDB) return resolve();
        const req = indexedDB.open('beanpool-home', 1);
        req.onupgradeneeded = () => { try { req.result.createObjectStore('answers'); } catch { /* there */ } };
        req.onsuccess = () => {
            const tx = req.result.transaction('answers', 'readwrite');
            tx.objectStore('answers').clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
            tx.onabort = () => resolve();
        };
        req.onerror = () => resolve();
    });
}

/**
 * How this tab meets another tab's sign-out or clear. `heard: false`: as a tab that hears nothing of it (no `storage`
 * event, no channel message; a frozen or busy tab may miss both), which finds out only when it next checks, inside its
 * own next read or write (lib/account-epoch.ts).
 */
export interface AnotherTab { heard?: boolean }

/**
 * Only the epoch's end, as this tab hears it: for a test that times it against something of this tab's own. A sign-out
 * there wipes localStorage too (the new epoch kept).
 */
export function epochEndsInAnotherTab(end: 'signed-out' | 'cleared', { heard = true }: AnotherTab = {}): void {
    const raw = nextEpoch(end);
    if (end === 'signed-out') localStorage.clear();
    localStorage.setItem(ACCOUNT_EPOCH_KEY, raw);
    if (heard) window.dispatchEvent(new StorageEvent('storage', { key: ACCOUNT_EPOCH_KEY, newValue: raw }));
}

/** Sign out of this browser in another tab: localStorage wiped (the new epoch kept), the event sent, Home's store emptied. */
export async function signOutInAnotherTab(tab: AnotherTab = {}): Promise<void> {
    epochEndsInAnotherTab('signed-out', tab);
    await emptyHomeStore();
}

/**
 * Force Clear & Re-Sync, or leaving a community, in another tab: the account stays, Home's kept copy goes. `leaving`:
 * the delete at the community the web app was pointed at (lib/delete-here.ts leaveThisCommunity), which first sends the
 * web app back to the page's own node (`bp_node_url` goes).
 */
export async function clearInAnotherTab({ leaving = false, ...tab }: AnotherTab & { leaving?: boolean } = {}): Promise<void> {
    if (leaving) localStorage.removeItem('bp_node_url');
    epochEndsInAnotherTab('cleared', tab);
    await emptyHomeStore();
}

/**
 * A sign-out in another tab heard on the channel alone (a browser whose storage this tab can't read), as a BroadcastChannel
 * of the other tab says it: sent at once, delivered a moment later.
 */
export function signOutOnChannelOnly(): void {
    const raw = nextEpoch('signed-out');
    const ch = new BroadcastChannel(ACCOUNT_EPOCH_CHANNEL);
    ch.postMessage(raw);
    ch.close();
}
