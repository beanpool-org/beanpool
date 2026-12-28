/**
 * Whether an Offer or Need on the map's post form can be posted, and what its button says (MapPage).
 *
 * The words and their order are core's (postButton), so the web and the phone say the same: the first thing still missing,
 * in the order of the form. Where Beans are marked (the global node: no price box, the form says "In a local community this
 * is a price in Beans"), no price is asked and none is required — the post goes with credits 0, as handleCreatePost sends.
 * Every new Offer and Need carries at least one photo (Marty, 26 Oct: market-photo-required). The form starts with no
 * category, so a post never lands in General by accident (23 Dec sweep, P6).
 */
import { postButton, type PostField } from '@beanpool/core';

export type OfferNeedForm = {
    type: 'offer' | 'need';
    /** The category picked; '' while none is. */
    category: string;
    title: string;
    description: string;
    credits: string;
    priceMarked: boolean;
    hasLocation: boolean;
    photoCount: number;
    /** False where a photo is optional; left out, a photo is required. */
    photoRequired?: boolean;
    posting: boolean;
    /** The group it is for, as the form shows its name; none for Everyone. */
    groupName?: string | null;
};

export function offerNeedButton(f: OfferNeedForm): { disabled: boolean; label: string; missing: PostField | null } {
    return postButton({
        type: f.type,
        title: f.title,
        category: f.category,
        description: f.description,
        photoMissing: f.photoRequired !== false && f.photoCount === 0,
        hasLocation: f.hasLocation,
        priceMissing: !f.priceMarked && f.credits === '',
        posting: f.posting,
        groupName: f.groupName,
    });
}

export function offerNeedSubmit(f: OfferNeedForm): { disabled: boolean; label: string } {
    const { disabled, label } = offerNeedButton(f);
    return { disabled, label };
}
