/**
 * The one list of Market categories (DESIGN-market-small-screens-2612 §4, slice SM0). Every screen on both apps, the manager
 * and the server read it: nothing else holds a category's name or picture (__tests__/categories.test.ts scans for that).
 *
 * The id is what a post, a saved choice and the node store, and never changes. `short` is the name everywhere; `full` is
 * only the Pricing Guide's heading. Each picture draws on Android 8.
 *
 * Reads only words.js and own-key.js, so any module in core can read it.
 */

import { own } from './own-key.js';
import { word, type WordKey } from './words.js';

export type MarketCategoryId =
    | 'food'
    | 'services'
    | 'labour'
    | 'tools'
    | 'goods'
    | 'garden'
    | 'housing'
    | 'transport'
    | 'education'
    | 'arts'
    | 'health'
    | 'care'
    | 'animals'
    | 'tech'
    | 'energy'
    | 'mindset'
    | 'general';

export interface MarketCategory {
    readonly id: MarketCategoryId;
    readonly emoji: string;
    /** A word() key: "Food". The name on every chip, tile and card. */
    readonly short: WordKey;
    /** A word() key: "Food & Produce". A Pricing Guide heading only. */
    readonly full: WordKey;
    /** One line about what belongs in it. */
    readonly description: string;
}

function category(id: MarketCategoryId, emoji: string, short: WordKey, full: WordKey, description: string): MarketCategory {
    return Object.freeze({ id, emoji, short, full, description });
}

/** The 17, in the order the filters and composers list them. General is last. */
export const MARKET_CATEGORIES: readonly MarketCategory[] = Object.freeze([
    category('food', '🥕', word('Food'), word('Food & Produce'), 'Fresh farm produce, eggs, honey, bread, pantry staples, and prepared meals'),
    category('services', '🤝', word('Services'), word('Services & Trade'), 'Plumbing, electrical, carpentry, repairs, fabrication, and professional services'),
    category('labour', '👷', word('Labour'), word('Labour & Help'), 'Gardening help, property sitting, firewood splitting, and heavy lifting'),
    category('tools', '🛠️', word('Tools'), word('Tools & Hardware'), 'Tool hire, power equipment, garden machinery, and workshop gear'),
    category('goods', '📦', word('Goods'), word('Goods & Materials'), 'Homewares, kitchenware, furniture, building supplies, and clothing'),
    category('garden', '🌻', word('Garden'), word('Plants & Garden'), 'Seedlings, fruit trees, compost, mulch, seeds, and cuttings'),
    category('housing', '🏠', word('Housing'), word('Housing & Space'), 'Guest rooms, shed storage, campsite, and workshop bench access'),
    category('transport', '🚲', word('Transport'), word('Transport & Rides'), 'Rides, trailer hire, deliveries, and vehicle/cargo bike share'),
    category('education', '📚', word('Education'), word('Education & Lessons'), 'Music lessons, tutoring, design consults, and classes'),
    category('arts', '🎨', word('Arts'), word('Arts & Crafts'), 'Handmade crafts, pottery, sewing, painting, and creative work'),
    category('health', '🌿', word('Health'), word('Health & Wellness'), 'Herbal remedies, natural care, wellness consults, and bodywork'),
    category('care', '❤️', word('Care'), word('Care & Family'), 'Babysitting, child care, prams, baby gear, and elder support'),
    category('animals', '🐾', word('Animals'), word('Animals & Pets'), 'Poultry, hay, pet sitting, dog walking, and animal care'),
    category('tech', '💻', word('Tech'), word('Tech & Digital'), 'Phone repair, computing, home WiFi, 3D printing, and digital support'),
    category('energy', '☀️', word('Energy'), word('Energy & Firewood'), 'Firewood, kindling, solar consults, and off-grid power solutions'),
    category('mindset', '📜', word('Mindset'), word('Mindset & Wisdom'), 'Philosophy, mutual aid, community mindset'),
    category('general', '🌱', word('General'), word('General & Community'), 'Event gear, venue space, marquee, sound hire, and community items'),
]);

export const MARKET_CATEGORY_IDS: readonly MarketCategoryId[] = Object.freeze(MARKET_CATEGORIES.map((c) => c.id));

/** By id, own keys only (read it through marketCategoryById): "constructor" is not a category. */
const BY_ID: Readonly<Record<string, MarketCategory>> = Object.freeze(
    Object.fromEntries(MARKET_CATEGORIES.map((c) => [c.id, c])),
);

/** The category with exactly this id, or undefined. An older alias is normalizeCategory's job (pricing-catalog.ts). */
export function marketCategoryById(id: string | null | undefined): MarketCategory | undefined {
    return typeof id === 'string' ? own(BY_ID, id) : undefined;
}
