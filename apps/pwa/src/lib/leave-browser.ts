/**
 * What goes from this browser when the member leaves it: Settings' Sign out (pages/SettingsPage.tsx) and a delete the community
 * said yes to (lib/delete-run.ts). Neither belongs to a screen: a delete's answer can land after its screen has gone.
 */
import { getNodeApiUrl } from './api';
import { accountHere, leaveThisCommunity, type WebDeletePlan } from './delete-here';
import { clearAccountStorage } from './device-prefs';
import { wipeIdentity, type AccountHeld, type BeanPoolIdentity } from './identity';
import { forgetThisBrowserAtSignOut } from './outside-mail';
import { stopEveryTellMeAtHome, turnOffWebPush, webPushOrigin } from './web-push';

/**
 * Sign-out and delete-everything: this community lets go of this browser while the key is still here (web push W2). Where
 * the key leaves this browser (`keyGoes`), so does every community asked from Home and told to tell it (Tell me, global
 * yes Y2), and their registrations end: nothing for the account that has gone can arrive here. With the key, this
 * browser's mail from other communities goes too (X2b): its mail id is read before the store is cleared, and this
 * community is asked to forget it, 4 s at most, alongside the rest (lib/outside-mail.ts forgetThisBrowserForMail).
 * `stillOurs`: asked again before this browser's own subscription ends, which another tab's account may have by then.
 */
async function stopWebPushHere(identity: BeanPoolIdentity, keyGoes: boolean, stillOurs?: () => Promise<boolean>): Promise<void> {
    const origin = webPushOrigin(getNodeApiUrl());
    await Promise.all([
        origin ? turnOffWebPush(origin, identity, stillOurs).catch(() => {}) : undefined,
        keyGoes ? stopEveryTellMeAtHome(identity, origin).catch(() => {}) : undefined,
        keyGoes ? forgetThisBrowserAtSignOut(identity).then(({ done }) => done).catch(() => {}) : undefined,
    ]);
}

/** The key and all this browser keeps of the account go. The community lets go of this browser first, signed while the key is here. */
export async function signOutHere(identity: BeanPoolIdentity): Promise<void> {
    await stopWebPushHere(identity, true);
    await wipeIdentity();
    await clearAccountStorage();
}

/**
 * After the community's yes, and only then (lib/delete-here.ts purgeHere): what the delete panel said leaves this browser.
 * The page's own community keeps the key: back to it, key and settings kept, and Home's Tell me with them (the page's own
 * Home lets those go). At the last community, all of it goes.
 *
 * Only while this browser still holds that account: a yes can land after another tab has signed it out, or signed another in,
 * whose key, 12 words, storage and push are its own. Asked first, and again after the wait on the network (at the last
 * community, in the transaction that deletes the key). Returns whose it holds; but for 'same', nothing more goes.
 */
export async function leaveAfterDelete(identity: BeanPoolIdentity, plan: WebDeletePlan): Promise<AccountHeld> {
    const last = plan.kind === 'last';
    const here = () => accountHere(identity.publicKey);
    let held = await here();
    if (held !== 'same') return held;
    await stopWebPushHere(identity, last, async () => await here() !== 'another');
    held = last ? await wipeIdentity(identity.publicKey) : await here();
    if (held === 'same') await (last ? clearAccountStorage() : leaveThisCommunity());
    return held;
}
