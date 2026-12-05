/**
 * Credit someone gave you, over whatever screen is open (scratch/fable-design/DESIGN-credit-unlock-offer-fable.md §2.6-§2.8,
 * slice FO4; the phone's FO3 the same): the spending sheet at a spending door, the ideas sheet it opens, and the thank-you
 * right after the Post that opened the gift. A screen hands the node's answer here; App's GiftMomentHost
 * (components/GiftCard.tsx) draws it from core's giftSpendSheet / giftIdeasSheet / giftCard, never a hand-written copy.
 */
import { useSyncExternalStore } from 'react';
import { giftFactsOf, giftSpendSheet } from '@beanpool/core';
import { getMarketplacePosts } from './api';

export type GiftMoment =
    /** The node refused a spend (or a Need) for the gift: its refusal, `code` and `gift` beside the sentence. */
    | { kind: 'spend'; refusal: unknown }
    /** "Post my Offer" or "More ideas ›": the five ideas; `gift` for "Not sure? Ask {name} ›". */
    | { kind: 'ideas'; gift: unknown }
    /** The Post answer's `giftOpened`, and the Offer it made. */
    | { kind: 'thanks'; opened: unknown; postId: string | null };

let current: GiftMoment | null = null;
/** The community's name as Home's answer gives it, and as App's health answer does: Home's when it has drawn, else App's. */
let community = '';
let appCommunity = '';
let stars: readonly unknown[] | null = null;
let homeGift: unknown = null;
/** A thank-you closed away from Home: Home writes it into the layout's `dismissed` the next time it is drawn. */
let thankedAt: string | null = null;
const listeners = new Set<() => void>();
const tell = () => { for (const l of listeners) l(); };

export function showGiftMoment(moment: GiftMoment | null): void {
    current = moment;
    tell();
}

/** What is up now, read once (a screen's test, or code outside React). */
export function peekGiftMoment(): GiftMoment | null {
    return current;
}

export function useGiftMoment(): GiftMoment | null {
    return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => current, () => null);
}

/**
 * What Home knows for the sheets drawn over other screens: the community's own name, as the node gives it (never written in
 * code; the sentences name it when it gave part), what the member starred (the ideas sheet's last rows), and Home's own
 * `me.gift` (who gave it, for a bill's line and "Not sure? Ask {name} ›").
 */
export function noteGiftContext(ctx: { community?: string | null; stars?: readonly unknown[] | null; gift?: unknown }): void {
    if (typeof ctx.community === 'string' && ctx.community.trim()) community = ctx.community.trim();
    if (ctx.stars !== undefined) stars = ctx.stars;
    if (ctx.gift !== undefined) homeGift = ctx.gift;
}

/**
 * App's name for the community (its health answer, `nodeName`), noted by App's GiftMomentHost: a door opened before Home has
 * drawn in this visit (a shared link, the bell, a push, the listing someone came for after joining) still names the community
 * when only it gave. Home's own name, once noted, comes first.
 */
export function noteAppCommunity(name: string | null | undefined): void {
    appCommunity = typeof name === 'string' ? name.trim() : '';
}

export function giftContext(): { community: string; stars: readonly unknown[] | null; gift: unknown } {
    return { community: community || appCommunity, stars, gift: homeGift };
}

/**
 * A spending door's refusal: true when it is the gift's (GIFT_WAITING, a bill's bill_gift_waiting, or OFFER_FIRST at the
 * Need door) and the sheet is now up; false for any other, which the screen says as it always has.
 */
export function giftSheetFor(e: unknown): boolean {
    if (!giftSpendSheet(e, giftContext().community)) return false;
    showGiftMoment({ kind: 'spend', refusal: e });
    return true;
}

/** After a Post: true when it opened the gift, and the thank-you is up. */
export function giftThanksFor(answer: { giftOpened?: unknown; post?: { id?: unknown } } | null | undefined): boolean {
    if (!giftFactsOf(answer?.giftOpened, true)) return false;
    const id = answer?.post?.id;
    showGiftMoment({ kind: 'thanks', opened: answer!.giftOpened, postId: typeof id === 'string' ? id : null });
    return true;
}

export function noteGiftThanked(at: string): void {
    thankedAt = at;
}

/** The thank-you closed away from Home, once: Home takes it and keeps it on the account. */
export function takeGiftThanked(): string | null {
    const at = thankedAt;
    thankedAt = null;
    return at;
}

export function peekGiftThanked(): string | null {
    return thankedAt;
}

/**
 * Home's thank-you names no Offer: the node's `me.gift` says when the Offer that opened it was posted (`openedAt`, the earliest
 * of theirs that counts, server state-engine.ts sharedOfferAt), not which. "See my Offer" reads their own Offers and opens the
 * one posted then (the nearest to it; the newest when no time is known). null when none is read: the Market opens as it is.
 */
export async function offerThatOpened(author: string, openedAt: string | null): Promise<string | null> {
    if (!author) return null;
    const at = openedAt ? Date.parse(openedAt) : NaN;
    try {
        const posts = await getMarketplacePosts({ author, type: 'offer' });
        let best: { id: string; off: number } | null = null;
        for (const p of Array.isArray(posts) ? posts : []) {
            if (p?.authorPublicKey !== author || p.type !== 'offer' || typeof p.id !== 'string') continue;
            const made = Date.parse(p.createdAt);
            if (!Number.isFinite(made)) continue;
            const off = Number.isFinite(at) ? Math.abs(made - at) : -made;
            if (!best || off < best.off) best = { id: p.id, off };
        }
        return best?.id ?? null;
    } catch {
        return null;
    }
}
