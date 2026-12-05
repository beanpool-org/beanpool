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
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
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
