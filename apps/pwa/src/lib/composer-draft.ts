/**
 * The Map composer's unfinished Offer or Need, kept in this browser (scratch/fable-design/DESIGN-credit-unlock-offer-fable.md
 * §2.6, the follow-up FO4 left; the phone keeps one too, apps/native/app/new-listing.tsx `beanpool_offer_draft`). The page
 * unmounts when the member leaves the Map tab, and with it what they typed: kept here as they write, it is in the composer
 * again when they come back, with "Unfinished post · Start fresh" over it (pages/MapPage.tsx).
 *
 * One post, for the community and the account it was written in (the phone's rule): another community's or account's page
 * finds nothing. Best effort: a browser that can't keep it (a private window, a full store) keeps the words without the
 * photos, or nothing, and the composer works as before. The member's own words: sign-out clears it with the rest of
 * localStorage (lib/device-prefs.ts clearAccountStorage).
 */
import { getNodeApiUrl } from './api';

export const COMPOSER_DRAFT_KEY = 'beanpool_composer_draft';

/** What is kept of the post being written: its kind, words, category, tags, price, photos and their focus. Never its pin. */
export interface KeptPost {
    type: 'offer' | 'need';
    title: string;
    description: string;
    category: string;
    tags: string[];
    freeTags: string[];
    credits: string;
    priceType: string;
    repeatable: boolean;
    cashAlsoNeeded: boolean;
    photos: string[];
    focus: unknown;
}

/** The community and account a kept post belongs to. */
function here(author: string): string {
    const node = getNodeApiUrl() || (typeof window !== 'undefined' ? window.location.origin : '');
    return `${node}|${author}`;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Whether a post holds anything worth keeping: a title, words or a photo (the phone's isRestorableDraft). */
export function keptPostHasWords(p: Pick<KeptPost, 'title' | 'description' | 'photos'>): boolean {
    return !!(p.title.trim() || p.description.trim() || p.photos.length > 0);
}

/** Keeps the post being written for this community and account; without its photos if the store can't hold them. */
export function keepComposerPost(author: string, post: KeptPost): void {
    const write = (p: KeptPost) => localStorage.setItem(COMPOSER_DRAFT_KEY, JSON.stringify({ here: here(author), post: p, savedAt: Date.now() }));
    try {
        write(post);
    } catch {
        try { write({ ...post, photos: [], focus: null }); } catch { /* not kept: the page still holds it */ }
    }
}

/** The post kept for this community and account, if one is there and holds anything; null otherwise. */
export function readComposerPost(author: string): KeptPost | null {
    try {
        const kept = JSON.parse(localStorage.getItem(COMPOSER_DRAFT_KEY) ?? 'null') as { here?: unknown; post?: Record<string, unknown> } | null;
        const p = kept?.post;
        if (!kept || kept.here !== here(author) || !p || typeof p !== 'object') return null;
        const post: KeptPost = {
            type: p.type === 'offer' ? 'offer' : 'need',
            title: typeof p.title === 'string' ? p.title : '',
            description: typeof p.description === 'string' ? p.description : '',
            category: typeof p.category === 'string' && p.category ? p.category : 'general',
            tags: strings(p.tags),
            freeTags: strings(p.freeTags),
            credits: typeof p.credits === 'string' ? p.credits : '',
            priceType: typeof p.priceType === 'string' && p.priceType ? p.priceType : 'fixed',
            repeatable: p.repeatable === true,
            cashAlsoNeeded: p.cashAlsoNeeded === true,
            photos: strings(p.photos).slice(0, 5),
            focus: p.focus ?? null,
        };
        return keptPostHasWords(post) ? post : null;
    } catch {
        return null;
    }
}

/** The post went up, or the member started fresh: nothing is kept any more. */
export function dropComposerPost(): void {
    try { localStorage.removeItem(COMPOSER_DRAFT_KEY); } catch { /* best effort */ }
}
