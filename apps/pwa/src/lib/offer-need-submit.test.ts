import { describe, it, expect } from 'vitest';
import { offerNeedSubmit, type OfferNeedForm } from './offer-need-submit';

const filled: OfferNeedForm = {
    type: 'offer', category: 'skills', title: 'Vibe coding', description: 'Vibe coding for your project', credits: '',
    priceMarked: true, hasLocation: true, photoCount: 1, posting: false,
};

describe('posting an Offer or Need from the map', () => {
    it('on the global node (Beans marked, no price box) a filled Offer can be posted with no price', () => {
        expect(offerNeedSubmit(filled)).toEqual({ disabled: false, label: 'Post Offer' });
    });

    it('in a local community (Beans on) the price is still required', () => {
        expect(offerNeedSubmit({ ...filled, priceMarked: false })).toEqual({ disabled: true, label: 'Set a price' });
        expect(offerNeedSubmit({ ...filled, priceMarked: false, credits: '0' })).toEqual({ disabled: false, label: 'Post Offer' });
    });

    // P6 (23 Dec sweep): the web form started on General and never asked; the phone starts with none and asks first.
    it('the button names the first thing still missing, from the top of the form down (core postButton, the phone\'s too)', () => {
        const none = { ...filled, title: ' ', category: '', description: '', photoCount: 0, hasLocation: false, priceMarked: false };
        expect(offerNeedSubmit(none)).toEqual({ disabled: true, label: 'Add a title' });
        expect(offerNeedSubmit({ ...none, title: 'Bread' }).label).toBe('Pick a category');
        expect(offerNeedSubmit({ ...none, title: 'Bread', posting: true }).label).toBe('Posting...');
    });

    // P6 (23 Dec sweep): the web form started on General and never asked; the phone starts with none and asks.
    it('none picked keeps Post shut', () => {
        expect(offerNeedSubmit({ ...filled, category: '' })).toEqual({ disabled: true, label: 'Pick a category' });
        expect(offerNeedSubmit({ ...filled, type: 'need', category: '' })).toEqual({ disabled: true, label: 'Pick a category' });
    });

    it('title, description, location and a photo are still required everywhere', () => {
        expect(offerNeedSubmit({ ...filled, title: ' ' }).disabled).toBe(true);
        expect(offerNeedSubmit({ ...filled, description: '' }).label).toBe('Add a description');
        expect(offerNeedSubmit({ ...filled, hasLocation: false }).label).toBe('Say where');
        expect(offerNeedSubmit({ ...filled, photoCount: 0 })).toEqual({ disabled: true, label: 'Add a photo' });
    });

    it('every Need carries at least one photo; Submit stays disabled with "Add a photo" until one is picked', () => {
        const need: OfferNeedForm = { ...filled, type: 'need', photoCount: 0 };
        expect(offerNeedSubmit(need)).toEqual({ disabled: true, label: 'Add a photo' });
        expect(offerNeedSubmit({ ...need, photoRequired: true })).toEqual({ disabled: true, label: 'Add a photo' });
        expect(offerNeedSubmit({ ...need, photoCount: 1 })).toEqual({ disabled: false, label: 'Post Need' });
    });

    // D1 (Marty, 5 Dec 2026): the old "Offer first" block went. A Need is the node's to decide (a GIFT_WAITING or OFFER_FIRST
    // refusal opens the gift's sheet); the form itself never holds a filled-in Need back.
    it('a filled-in Need with its photo can always be posted: no "List an Offer first" (D1)', () => {
        expect(offerNeedSubmit({ ...filled, type: 'need' })).toEqual({ disabled: false, label: 'Post Need' });
    });
});

describe('the button in the member\'s language', () => {
    it('in Portuguese where the catalog has the label, in the pseudo-locale bracketed, in English as before', async () => {
        const { setLanguage } = await import('@beanpool/core');
        try {
            setLanguage('pt', [{ 'Post Offer': 'Publicar Oferta', 'Say where': 'Diz onde' }]);
            expect(offerNeedSubmit(filled).label).toBe('Publicar Oferta');
            expect(offerNeedSubmit({ ...filled, hasLocation: false }).label).toBe('Diz onde');
            setLanguage('xx');
            for (const f of [filled, { ...filled, type: 'need' as const }, { ...filled, posting: true }, { ...filled, photoCount: 0 }, { ...filled, title: '' }]) {
                expect(offerNeedSubmit(f).label).toMatch(/^\[.*\]$/);
            }
        } finally {
            setLanguage('en');
        }
        expect(offerNeedSubmit({ ...filled, type: 'need' }).label).toBe('Post Need');
    });
});
