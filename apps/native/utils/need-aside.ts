/**
 * The Need set aside at the Need door (DESIGN-credit-unlock-offer-fable.md §2.7, slice FO3). When the node refuses a Need
 * (OFFER_FIRST, GIFT_WAITING), the member writes an Offer in the same form (app/new-listing.tsx), and the Need waits here, in
 * its own key beside the form's draft: the form's autosave writes the Offer to the draft key, so the Need cannot live there.
 * It is kept on the phone, not only in the screen, so Close, Back or the app being shut never lose it: the form's next open
 * offers it as the unfinished post (or, opened by an idea, posts that Offer first and comes back to it). It goes once the Need
 * is back in the form, or when the member starts fresh. Its photos keep the focus the member chose, and a Need made from a
 * forum topic keeps that topic, so the Need, never the Offer, is the one linked to it.
 *
 * One per phone, for the community it was written on (the draft's own rule): another community's open finds nothing here.
 * Once the node would take the Need (an Offer of theirs counts by now, posted elsewhere, or the Beans they hold cover it:
 * {@link needAsideComesBack}), it waits no longer: the form's Continue and a tool's Need door bring it back.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isHundredths, parseHundredths } from '@beanpool/core';
import type { NeedSeed } from './forum-need';

export const NEED_ASIDE_KEY = 'beanpool_need_aside';

export interface NeedAside {
    /** The form as its draft keeps it (app/new-listing.tsx formNow): the Need's type, title, words, photos, place and the rest. */
    form: Record<string, unknown>;
    /** Each of `form.postPhotos`' focus, as the form sends it (usePhotoFocusList forPhotos); null when none has one. */
    focus: unknown[] | null;
    /** The forum topic the Need was made from (Make this a Need), linked once the Need posts; null for any other Need. */
    seed: NeedSeed | null;
}

/** A topic seed as kept, or null: anything else is not one. */
function seedOf(v: unknown): NeedSeed | null {
    if (!v || typeof v !== 'object') return null;
    const s = v as Record<string, unknown>;
    return typeof s.topicId === 'string' && s.topicId && typeof s.title === 'string' && typeof s.words === 'string'
        ? { topicId: s.topicId, title: s.title, words: s.words }
        : null;
}

/** The Need kept for community `anchorUrl`, read from what the key holds; null for none, another community's, or a broken one. */
export function needAsideFrom(raw: string | null, anchorUrl: string | null): NeedAside | null {
    if (!raw) return null;
    try {
        const kept = JSON.parse(raw) as Record<string, unknown> | null;
        if (!kept || typeof kept !== 'object' || kept.anchorUrl !== anchorUrl) return null;
        const form = kept.form;
        if (!form || typeof form !== 'object' || Array.isArray(form)) return null;
        return { form: form as Record<string, unknown>, focus: Array.isArray(kept.focus) ? kept.focus : null, seed: seedOf(kept.seed) };
    } catch {
        return null;
    }
}

/** Keeps the Need set aside on this phone, for the community the member is in. Best effort: the screen still holds it. */
export async function keepNeedAside(aside: NeedAside): Promise<void> {
    try {
        const anchorUrl = await AsyncStorage.getItem('beanpool_anchor_url');
        await AsyncStorage.setItem(NEED_ASIDE_KEY, JSON.stringify({ anchorUrl, ...aside, savedAt: Date.now() }));
    } catch { /* kept in the screen as well */ }
}

/** The Need set aside on this community, if one is waiting. */
export async function readNeedAside(anchorUrl: string | null): Promise<NeedAside | null> {
    try {
        return needAsideFrom(await AsyncStorage.getItem(NEED_ASIDE_KEY), anchorUrl);
    } catch {
        return null;
    }
}

/** The Need is back in the form (or the member started fresh): nothing waits any more. */
export async function dropNeedAside(): Promise<void> {
    try { await AsyncStorage.removeItem(NEED_ASIDE_KEY); } catch { /* best effort */ }
}

/**
 * Whether the node would now take the Need set aside (its needCheck, apps/server/src/engine/credit-unlock.ts): an Offer of
 * the member's counts by now (posted from a group's form, on the web, or here: the balance answer's `gift.open`, which is
 * the node's sharedOffer whatever the gift), or the Beans they hold cover the Need's price (one unit's, as typed). Read from
 * the node's own balance answer, never guessed: no answer, and the Need waits on as before.
 */
export function needAsideTakenNow(aside: NeedAside, read: unknown): boolean {
    if (!read || typeof read !== 'object') return false;
    const r = read as { gift?: unknown; balance_c?: unknown };
    if (r.gift && typeof r.gift === 'object' && (r.gift as { open?: unknown }).open === true) return true;
    if (!isHundredths(r.balance_c)) return false;
    const price = parseHundredths(typeof aside.form.postCredits === 'string' ? aside.form.postCredits : '');
    return r.balance_c >= Math.max(0, price.ok ? price.value : 0);
}

/** How long the form's open, or a tool's Need door, waits for the node's balance answer before the Need waits on as before. */
export const NEED_ASIDE_READ_MS = 3_000;

/**
 * {@link needAsideTakenNow} from the node's balance answer for `publicKey`, read now (utils/db.ts refreshBalanceFromServer,
 * loaded when asked so this file stays light for the tool doors). False when it can't be read within
 * {@link NEED_ASIDE_READ_MS}: offline, the Need simply waits on. An answer in time stops the wait's timer.
 */
export async function needAsideComesBack(aside: NeedAside, publicKey: string | null | undefined): Promise<boolean> {
    if (!publicKey) return false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        const { refreshBalanceFromServer } = await import('./db');
        const read = await Promise.race([
            refreshBalanceFromServer(publicKey),
            new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), NEED_ASIDE_READ_MS); }),
        ]);
        return needAsideTakenNow(aside, read);
    } catch {
        return false;
    } finally {
        clearTimeout(timer);
    }
}
