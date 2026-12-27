/**
 * The Map composer's unfinished Offer or Need, kept in this browser (scratch/fable-design/DESIGN-credit-unlock-offer-fable.md
 * §2.6, the follow-up FO4 left; the phone keeps one too, apps/native/app/new-listing.tsx `beanpool_offer_draft`). The page
 * unmounts when the member leaves the Map tab, and with it what they typed: kept here as they write, it is in the composer
 * again when they come back, with "Unfinished post · Start fresh" over it (pages/MapPage.tsx).
 *
 * One post, for the community and the account it was written in (the phone's rule): another community's or account's page
 * finds nothing. Best effort: a browser that can't keep it (a private window, a full store) keeps the words without the
 * photos, or nothing, and the composer works as before. The member's own words and pin: sign-out clears it with the rest of
 * localStorage (lib/device-prefs.ts clearAccountStorage).
 */
import { getNodeApiUrl } from './api';

export const COMPOSER_DRAFT_KEY = 'beanpool_composer_draft';

/**
 * The post's pin as the member left it, at the precision they chose: an Approximate pin is kept rounded, as it would be
 * sent, and never the exact spot behind it (the phone's draft keeps its postLat and postLng the same way, as placed).
 */
export interface KeptPin {
    lat: number;
    lng: number;
    approximate: boolean;
}

/**
 * Who a post is for. A group whose id is '' is one that can't be named: what is kept says nothing of who it was for, so it is
 * never read as Everyone, and the member is asked (pages/MapPage.tsx THE AUDIENCE).
 */
export interface PostAudience {
    scope: 'public' | 'group';
    /** The group, '' for Everyone. */
    groupId: string;
}
export const EVERYONE: PostAudience = { scope: 'public', groupId: '' };

/**
 * What is kept of the post being written: its kind, words, who it is for, category, tags, price, photos and their focus, its
 * pin, and the forum topic it was made from.
 */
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
    /**
     * Still as a door put it (a tool's or an idea's draft), not changed by the member since: another door replaces it without
     * asking, as the phone's idea door does over its own untouched draft (apps/native/tools/doors.ts unopenedStarterDraft).
     */
    door: boolean;
    /**
     * The forum topic a Need was made from (Make this a Need), so it is still linked there once it posts after the page went
     * (review of #3435: "See my Offer" leaves the Map); null for any other post. Held as the page holds it, from that draft
     * to its post: the composer closed lets it go ({@link keptPostClosed}), and it goes with the post.
     */
    topic: string | null;
    /**
     * Where it is (KeptPin), so a post that comes back (a Need put back after its Offer, the page gone since: "See my Offer"
     * leaves the Map) doesn't ask for its location again; null when no pin was placed. A composer closed lets it go
     * ({@link keptPostClosed}), as its ✕ takes the pin off the map.
     */
    pin: KeptPin | null;
    /** Who it was being written for, so words meant for a group never come back in a form set to Everyone. */
    audience: PostAudience;
}

/** The community and account a kept post belongs to. */
function here(author: string): string {
    const node = getNodeApiUrl() || (typeof window !== 'undefined' ? window.location.origin : '');
    return `${node}|${author}`;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** A kept pin as read back: both numbers on the globe, or none at all. */
function keptPin(v: unknown): KeptPin | null {
    if (!v || typeof v !== 'object') return null;
    const { lat, lng, approximate } = v as Record<string, unknown>;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng, approximate: approximate === true };
}

/** Who a kept post was for, as read back: Everyone only when it says so; anything else is a group, named or not. */
function keptAudience(v: unknown): PostAudience {
    const { scope, groupId } = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    return scope === 'public' ? EVERYONE : { scope: 'group', groupId: scope === 'group' && typeof groupId === 'string' ? groupId : '' };
}

/** What the member could change of a post, in one string: the same post written twice reads the same (its focus aside). */
export function keptPostPrint(p: Omit<KeptPost, 'door' | 'focus'>): string {
    const pin = p.pin ? [p.pin.lat, p.pin.lng, p.pin.approximate] : null;
    return JSON.stringify([p.type, p.title, p.description, p.category, p.tags, p.freeTags, p.credits, p.priceType, p.repeatable, p.cashAlsoNeeded, p.photos, pin, p.audience.scope, p.audience.groupId]);
}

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
            // None picked yet stays none: the form asks for one, and never fills in General for the member (P6).
            category: typeof p.category === 'string' ? p.category : '',
            tags: strings(p.tags),
            freeTags: strings(p.freeTags),
            credits: typeof p.credits === 'string' ? p.credits : '',
            priceType: typeof p.priceType === 'string' && p.priceType ? p.priceType : 'fixed',
            repeatable: p.repeatable === true,
            cashAlsoNeeded: p.cashAlsoNeeded === true,
            photos: strings(p.photos).slice(0, 5),
            focus: p.focus ?? null,
            door: p.door === true,
            topic: typeof p.topic === 'string' && p.topic ? p.topic : null,
            pin: keptPin(p.pin),
            audience: keptAudience(p.audience),
        };
        return keptPostHasWords(post) ? post : null;
    } catch {
        return null;
    }
}

/**
 * The composer closed: the post kept for this community and account stays, but no longer goes to the topic it was made from,
 * as the page lets go of it (MapPage's draftTopicRef, one-shot), and its pin goes, as the ✕ takes the pin off the map. Best
 * effort, like the rest.
 */
export function keptPostClosed(author: string): void {
    try {
        const kept = JSON.parse(localStorage.getItem(COMPOSER_DRAFT_KEY) ?? 'null') as { here?: unknown; post?: Record<string, unknown> } | null;
        if (!kept || kept.here !== here(author) || !kept.post || typeof kept.post !== 'object' || (kept.post.topic == null && kept.post.pin == null)) return;
        localStorage.setItem(COMPOSER_DRAFT_KEY, JSON.stringify({ ...kept, post: { ...kept.post, topic: null, pin: null } }));
    } catch { /* best effort */ }
}

/**
 * The post went up, the member started fresh or took every word out: nothing is kept any more. With `author`, only a post
 * kept for this community and that account goes; another's stays for them.
 */
export function dropComposerPost(author?: string): void {
    try {
        if (author !== undefined) {
            const kept = JSON.parse(localStorage.getItem(COMPOSER_DRAFT_KEY) ?? 'null') as { here?: unknown } | null;
            if (kept?.here !== here(author)) return;
        }
        localStorage.removeItem(COMPOSER_DRAFT_KEY);
    } catch { /* best effort */ }
}
