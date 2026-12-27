/**
 * The words on the Offer / Need form's button are one rule in core (postButton), used by both apps
 * (DESIGN-market-small-screens-2612 §5.3): over every state of missing fields, the phone's button (utils/market-global.ts
 * postFormButton) and the web's (apps/pwa/src/lib/offer-need-submit.ts offerNeedSubmit) say the same words and are grey at
 * the same moments, and the words name the first thing missing from the top of the form down.
 */
import { describe, expect, it } from 'vitest';
import { postFormButton, type PostFormState } from '../market-global';
import { offerNeedSubmit } from '../../../pwa/src/lib/offer-need-submit';

/** Each field of the form from the top: what is missing, and what the button says while it is the first. */
const ORDER = [
    ['title', 'Add a title'],
    ['category', 'Pick a category'],
    ['description', 'Add a description'],
    ['photo', 'Add a photo'],
    ['place', 'Say where'],
    ['price', 'Set a price'],
] as const;

const LOCAL = { beans: true } as any;
const GLOBAL = { beans: false } as any;

describe('the button says the same on the phone and on the web, in every state', () => {
    it('every set of missing fields, Offer and Need, with a price asked and without, going or not', () => {
        let states = 0;
        for (const type of ['offer', 'need'] as const) for (const beans of [true, false]) for (const posting of [false, true])
            for (let mask = 0; mask < 1 << ORDER.length; mask++) for (const blank of ['', '  ']) {
                const gone = new Set(ORDER.filter((_, i) => mask & (1 << i)).map(([field]) => field));
                const title = gone.has('title') ? blank : 'Bread';
                const description = gone.has('description') ? blank : 'Baked Saturday';
                const category = gone.has('category') ? '' : 'food';
                const photoCount = gone.has('photo') ? 0 : 1;
                const hasLocation = !gone.has('place');
                const credits = gone.has('price') ? '' : '12';
                const phone: PostFormState = { posting, postType: type, category, hasLocation, photoCount, photoRequired: true, priceText: credits, title, description };
                const fromPhone = postFormButton(phone, beans ? LOCAL : GLOBAL);
                const fromWeb = offerNeedSubmit({ type, category, title, description, credits, priceMarked: !beans, hasLocation, photoCount, photoRequired: true, posting });

                const first = ORDER.find(([field]) => gone.has(field) && (field !== 'price' || beans));
                const words = posting ? 'Posting...' : first ? first[1] : type === 'offer' ? 'Post Offer' : 'Post Need';
                const at = `${type} beans=${beans} posting=${posting} missing=${[...gone].join(',')}`;
                expect(fromPhone.label, at).toBe(words);
                expect(fromWeb.label, at).toBe(words);
                expect(fromPhone.disabled, at).toBe(posting || !!first);
                expect(fromWeb.disabled, at).toBe(fromPhone.disabled);
                states++;
            }
        expect(states).toBe(2 * 2 * 2 * 64 * 2);
    });

    it('where a photo is optional, neither asks for one', () => {
        const base = { posting: false, category: 'food', hasLocation: true, photoCount: 0, photoRequired: false, title: 'Bread', description: 'Fresh' };
        expect(postFormButton({ ...base, postType: 'need', priceText: '1' }, LOCAL).label).toBe('Post Need');
        expect(offerNeedSubmit({ ...base, type: 'need', credits: '1', priceMarked: false }).label).toBe('Post Need');
    });

    it('the field a tap goes to is the one the words name', () => {
        const all: PostFormState = { posting: false, postType: 'offer', category: '', hasLocation: false, photoCount: 0, photoRequired: true, priceText: '', title: '', description: '' };
        const steps: Array<[Partial<PostFormState>, string]> = [
            [{}, 'title'], [{ title: 'Bread' }, 'category'], [{ category: 'food' }, 'description'], [{ description: 'Fresh' }, 'photos'],
            [{ photoCount: 1 }, 'location'], [{ hasLocation: true }, 'price'],
        ];
        let state = all;
        for (const [filled, field] of steps) {
            state = { ...state, ...filled };
            expect(postFormButton(state, LOCAL).missing).toBe(field);
        }
        expect(postFormButton({ ...state, priceText: '3' }, LOCAL).missing).toBeNull();
    });
});
