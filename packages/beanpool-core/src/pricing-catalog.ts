/**
 * Community Beans Pricing Catalog & Utilities (#206).
 *
 * Provides a standardized catalog of ~500 community goods and services,
 * baseline pricing guidelines, category taxonomy, outlier safety filters,
 * and multiplier calculations.
 */

import { own } from './own-key.js';
import { t, word, type WordKey } from './words.js';

export type PricingCategory =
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

export interface PricingCategoryMeta {
    id: PricingCategory;
    /** A word() key: an app shows it through t() (the node and the web send and show it as written). */
    label: WordKey;
    emoji: string;
    description: string;
}

export const PRICING_CATEGORIES: PricingCategoryMeta[] = [
    { id: 'food', label: word('Food & Produce'), emoji: '🥕', description: 'Fresh farm produce, eggs, honey, bread, pantry staples, and prepared meals' },
    { id: 'services', label: word('Services & Trade'), emoji: '🤝', description: 'Plumbing, electrical, carpentry, repairs, fabrication, and professional services' },
    { id: 'labour', label: word('Labour & Help'), emoji: '👷', description: 'Gardening help, property sitting, firewood splitting, and heavy lifting' },
    { id: 'tools', label: word('Tools & Hardware'), emoji: '🛠️', description: 'Tool hire, power equipment, garden machinery, and workshop gear' },
    { id: 'goods', label: word('Goods & Materials'), emoji: '📦', description: 'Homewares, kitchenware, furniture, building supplies, and clothing' },
    { id: 'garden', label: word('Plants & Garden'), emoji: '🌻', description: 'Seedlings, fruit trees, compost, mulch, seeds, and cuttings' },
    { id: 'housing', label: word('Housing & Space'), emoji: '🏠', description: 'Guest rooms, shed storage, campsite, and workshop bench access' },
    { id: 'transport', label: word('Transport & Rides'), emoji: '🚗', description: 'Rides, trailer hire, deliveries, and vehicle/cargo bike share' },
    { id: 'education', label: word('Education & Lessons'), emoji: '📚', description: 'Music lessons, tutoring, design consults, and classes' },
    { id: 'arts', label: word('Arts & Crafts'), emoji: '🎨', description: 'Handmade crafts, pottery, sewing, painting, and creative work' },
    { id: 'health', label: word('Health & Wellness'), emoji: '🌿', description: 'Herbal remedies, natural care, wellness consults, and bodywork' },
    { id: 'care', label: word('Care & Family'), emoji: '❤️', description: 'Babysitting, child care, prams, baby gear, and elder support' },
    { id: 'animals', label: word('Animals & Pets'), emoji: '🐾', description: 'Poultry, hay, pet sitting, dog walking, and animal care' },
    { id: 'tech', label: word('Tech & Digital'), emoji: '💻', description: 'Phone repair, computing, home WiFi, 3D printing, and digital support' },
    { id: 'energy', label: word('Energy & Firewood'), emoji: '☀️', description: 'Firewood, kindling, solar consults, and off-grid power solutions' },
    { id: 'mindset', label: word('Mindset & Wisdom'), emoji: '📜', description: 'Philosophy, mutual aid, community mindset' },
    { id: 'general', label: word('General & Community'), emoji: '🌱', description: 'Event gear, venue space, marquee, sound hire, and community items' },
];

export const LEGACY_CATEGORY_ALIASES: Record<string, PricingCategory> = {
    food_produce: 'food',
    prepared_meals: 'food',
    tools_hardware: 'tools',
    labour_services: 'labour',
    skilled_trade: 'services',
    tech_digital: 'tech',
    transport_vehicles: 'transport',
    housing_space: 'housing',
    education_arts: 'education',
    household_goods: 'goods',
    kids_baby: 'care',
    animals_pet: 'animals',
    plants_garden: 'garden',
    events_community: 'general',
    raw_materials: 'goods',
};

export function normalizeCategory(category: string | undefined | null): PricingCategory {
    if (!category) return 'general';
    const trimmed = category.trim().toLowerCase();
    // Own keys only: "constructor" or "__proto__" (any member's category) is not an alias (Object.prototype's names).
    const alias = own(LEGACY_CATEGORY_ALIASES, trimmed);
    if (alias) return alias;
    const valid = PRICING_CATEGORIES.some(c => c.id === trimmed);
    if (valid) return trimmed as PricingCategory;
    return 'general';
}

export type PricingTrend = 'up' | 'down' | 'stable';
export type PricingConfidence = 'high' | 'medium' | 'low'; // 🟢 high (3+), 🟡 medium (1-2), 🔴 low (0 / default)

export interface PricingGuideItem {
    id: string;
    category: PricingCategory;
    emoji: string;
    name: string;
    description: string;
    priceBeans: number; // Base reference price
    unit?: string;      // e.g. "dozen", "hr", "day", "kg", "tray", "load"
    isPinned?: boolean;
    confidenceCount?: number;
    trend?: PricingTrend;
    seasonalityHint?: string;
    thumbnailUrl?: string;
    updatedAt?: string;
}

export interface PricingReport {
    id: string;
    itemId: string;
    reporterPubkey?: string;
    reportType: 'too_high' | 'too_low' | 'other';
    comment?: string;
    createdAt: string;
}

export interface PricingConfig {
    dataSource: 'local' | 'federation' | 'all';
    showSeasonality: boolean;     // default: true
}

export const DEFAULT_PRICING_CONFIG: PricingConfig = {
    dataSource: 'local',
    showSeasonality: true,
};


/**
 * Filters out joke or outlier prices:
 * Ignores any price that is <= 0 or > 5x the baseline reference price.
 */
export function filterPriceOutliers(prices: number[], baselinePrice: number): number[] {
    if (prices.length === 0) return [];
    const maxAllowed = Math.max(baselinePrice * 5, 10);
    const minAllowed = Math.max(1, Math.round(baselinePrice * 0.1));
    return prices.filter(p => p >= minAllowed && p <= maxAllowed);
}

/**
 * Calculates trimmed average or median from a set of observed prices.
 */
export function aggregateObservedPrice(prices: number[], baselinePrice: number): {
    price: number;
    count: number;
    confidence: PricingConfidence;
} {
    const valid = filterPriceOutliers(prices, baselinePrice);
    if (valid.length === 0) {
        return { price: baselinePrice, count: 0, confidence: 'low' };
    }

    // Sort to compute median / trimmed mean
    valid.sort((a, b) => a - b);
    const count = valid.length;

    let aggregate: number;
    if (count === 1) {
        // Blend single observation with baseline to prevent 1 listing from swinging price excessively
        aggregate = Math.round((valid[0] + baselinePrice) / 2);
    } else if (count === 2) {
        aggregate = Math.round((valid[0] + valid[1]) / 2);
    } else {
        // Trim 1 highest and 1 lowest if 4 or more
        const trimmed = count >= 4 ? valid.slice(1, -1) : valid;
        const sum = trimmed.reduce((acc, v) => acc + v, 0);
        aggregate = Math.round(sum / trimmed.length);
    }

    const confidence: PricingConfidence = count >= 3 ? 'high' : count >= 1 ? 'medium' : 'low';
    return { price: Math.max(1, aggregate), count, confidence };
}

/**
 * Words too common in listings' names to say what a thing is ("cordless" in a drill and a saw, "hire" in every hire):
 * a name matches a guide item only on a word left after these.
 */
const HINT_STOP_WORDS = new Set([
    'and', 'the', 'with', 'for', 'set', 'hire', 'day', 'days', 'week', '24hr', 'electric', 'petrol', 'cordless', 'heavy', 'duty',
    'small', 'large', 'big', 'old', 'new', 'standard', 'whole', 'fresh', 'local', 'my', 'our',
]);
const hintWords = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}]+/u)
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .filter((w) => w.length >= 3 && !HINT_STOP_WORDS.has(w)));

/** How a guide item's unit prices it, as a listing's price type: per day, week, hour or month, else one price. */
function priceTypeOfUnit(unit: string | undefined): 'daily' | 'weekly' | 'hourly' | 'monthly' | 'fixed' {
    switch (unit) {
        case 'day': return 'daily';
        case 'week': return 'weekly';
        case 'hr': return 'hourly';
        case 'month': return 'monthly';
        default: return 'fixed';
    }
}

/**
 * The community's price guide on one thing a member names (`words`, in their own words, in `category`): the item whose
 * name shares the most telling words with it (a tie goes to the item in the same category, then to the first), as its
 * price in Beans and the price type its unit means. Null when no item shares a telling word: a guess from the category
 * alone would say a drill costs what a saw does. A hint to show, never a price set for the member.
 */
export function pricingHintFor(
    items: readonly PricingGuideItem[], category: string | null | undefined, words: string,
): { credits: number; priceType: 'daily' | 'weekly' | 'hourly' | 'monthly' | 'fixed' } | null {
    const item = pricingItemFor(items, category, words);
    return item ? { credits: item.priceBeans, priceType: priceTypeOfUnit(item.unit) } : null;
}

/**
 * The guide item `pricingHintFor` reads its figure from: the same match, as the item itself (its own unit, not the price
 * type the unit is turned into). A unit the composer has no price type for ("night") comes out of `pricingHintFor` as one
 * price; whoever shows the figure beside a word like "per night" needs the unit to say so.
 */
export function pricingItemFor(
    items: readonly PricingGuideItem[], category: string | null | undefined, words: string,
): PricingGuideItem | null {
    const wanted = hintWords(words);
    if (wanted.size === 0) return null;
    const cat = category ? normalizeCategory(category) : null;
    let best: { item: PricingGuideItem; score: number; sameCategory: boolean } | null = null;
    for (const item of items) {
        if (!item || typeof item.name !== 'string' || typeof item.priceBeans !== 'number' || !Number.isFinite(item.priceBeans) || item.priceBeans <= 0) continue;
        let score = 0;
        for (const w of hintWords(item.name)) if (wanted.has(w)) score++;
        if (score === 0) continue;
        const sameCategory = cat !== null && item.category === cat;
        if (!best || score > best.score || (score === best.score && sameCategory && !best.sameCategory)) best = { item, score, sameCategory };
    }
    return best ? best.item : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Default Seed Catalog (~500 items across 15 categories)
// ─────────────────────────────────────────────────────────────────────────────

export const DEFAULT_PRICING_CATALOG: PricingGuideItem[] = [
    // 🥕 Food & Produce
    { id: 'fp-001', category: 'food', emoji: '🥚', name: word('Free-range Eggs (Dozen)'), description: word('Fresh farm eggs from pasture-raised hens'), priceBeans: 6, unit: 'dozen' },
    { id: 'fp-002', category: 'food', emoji: '🍞', name: word('Artisan Sourdough Loaf'), description: word('Naturally leavened fresh whole wheat or white sourdough'), priceBeans: 8, unit: 'loaf' },
    { id: 'fp-003', category: 'food', emoji: '🍯', name: word('Raw Bush Honey (500g)'), description: word('Cold-extracted unpasteurized local wildflower honey'), priceBeans: 12, unit: 'jar' },
    { id: 'fp-004', category: 'food', emoji: '🥕', name: word('Seasonal Veggie Box (Standard)'), description: word('Mixed seasonal greens, roots, and brassicas for 2-4 people'), priceBeans: 35, unit: 'box' },
    { id: 'fp-005', category: 'food', emoji: '🥑', name: word('Organic Hass Avocados (1kg)'), description: word('Tree-ripened creamy local avocados'), priceBeans: 9, unit: 'kg' },
    { id: 'fp-006', category: 'food', emoji: '🍓', name: word('Fresh Strawberries (500g)'), description: word('Sweet freshly picked chemical-free berries'), priceBeans: 7, unit: 'punnet' },
    { id: 'fp-007', category: 'food', emoji: '🥬', name: word('Crisp Garden Salad Greens (250g)'), description: word('Washed baby lettuce, rocket, and mizuna blend'), priceBeans: 5, unit: 'bag' },
    { id: 'fp-008', category: 'food', emoji: '🧄', name: word('Heritage Purple Garlic (500g)'), description: word('Locally cured pungent heritage garlic bulbs'), priceBeans: 14, unit: 'bunch' },
    { id: 'fp-009', category: 'food', emoji: '🍄', name: word('Fresh Oyster Mushrooms (300g)'), description: word('Grown on local hardwood sawdust / straw'), priceBeans: 10, unit: 'punnet' },
    { id: 'fp-010', category: 'food', emoji: '🍅', name: word('Heirloom Tomatoes (1kg)'), description: word('Sun-ripened heritage varieties (brandywine, cherokee)'), priceBeans: 8, unit: 'kg', seasonalityHint: word('Plentiful & cheaper in summer/autumn') },
    { id: 'fp-011', category: 'food', emoji: '🌿', name: word('Fresh Culinary Herbs Bundle'), description: word('Rosemary, thyme, mint, or basil fresh cut bunch'), priceBeans: 4, unit: 'bunch' },
    { id: 'fp-012', category: 'food', emoji: '🍊', name: word('Citrus Box (5kg Oranges/Lemons)'), description: word('Juicy backyard Meyer lemons or Valencia oranges'), priceBeans: 15, unit: 'box', seasonalityHint: word('High abundance in winter') },
    { id: 'fp-013', category: 'food', emoji: '🫒', name: word('Cold Pressed Extra Virgin Olive Oil (1L)'), description: word('Locally grown and cold pressed olive oil'), priceBeans: 24, unit: 'bottle' },
    { id: 'fp-014', category: 'food', emoji: '🫑', name: word('Sweet Bell Peppers (1kg)'), description: word('Red, yellow, and green garden capsicums'), priceBeans: 7, unit: 'kg' },
    { id: 'fp-015', category: 'food', emoji: '🥔', name: word('Dutch Cream / Sebago Potatoes (5kg)'), description: word('Freshly dug unwashed cooking potatoes'), priceBeans: 12, unit: 'sack' },
    { id: 'fp-016', category: 'food', emoji: '🧅', name: word('Brown / Red Cooking Onions (2kg)'), description: word('Cured sweet storage onions'), priceBeans: 6, unit: 'bag' },
    { id: 'fp-017', category: 'food', emoji: '🎃', name: word('Kent / Butternut Pumpkin (Whole)'), description: word('Sweet roasting pumpkin (~3-4kg)'), priceBeans: 8, unit: 'each' },
    { id: 'fp-018', category: 'food', emoji: '🍎', name: word('Crisp Orchard Apples (2kg)'), description: word('Pink Lady, Gala, or Granny Smith apples'), priceBeans: 9, unit: 'bag' },
    { id: 'fp-019', category: 'food', emoji: '🫐', name: word('Fresh Blueberries (250g)'), description: word('Sweet freshly picked organic blueberries'), priceBeans: 8, unit: 'punnet' },
    { id: 'fp-020', category: 'food', emoji: '🥒', name: word('Lebanese Cucumbers (1kg)'), description: word('Crisp greenhouse or garden cucumbers'), priceBeans: 5, unit: 'kg' },

    // 🍽️ Prepared Meals (Food)
    { id: 'pm-001', category: 'food', emoji: '🍲', name: word('Hearty Soup / Stew (1L Jar)'), description: word('Nutritious lentil, pumpkin, or bone broth batch meal'), priceBeans: 12, unit: 'jar' },
    { id: 'pm-002', category: 'food', emoji: '🍕', name: word('Wood-fired Sourdough Pizza'), description: word('Freshly baked 12-inch pizza with local garden toppings'), priceBeans: 16, unit: 'each' },
    { id: 'pm-003', category: 'food', emoji: '🥧', name: word('Family Size Savory Pie'), description: word('Rich beef & mushroom or roasted vegetable family pie'), priceBeans: 22, unit: 'each' },
    { id: 'pm-004', category: 'food', emoji: '🧁', name: word('Fresh Baked Muffin Batch (6x)'), description: word('Blueberry, choc chip, or apple cinnamon muffins'), priceBeans: 14, unit: 'pack' },
    { id: 'pm-005', category: 'food', emoji: '🎂', name: word('Custom Celebration Cake'), description: word('Decorated birthday or gathering sponge/choc cake'), priceBeans: 45, unit: 'each' },
    { id: 'pm-006', category: 'food', emoji: '🍱', name: word('Community Lunch Plate'), description: word('Single portion hot lunch with salad and grain'), priceBeans: 10, unit: 'plate' },
    { id: 'pm-007', category: 'food', emoji: '🫙', name: word('Homemade Fermented Kimchi (500ml)'), description: word('Traditional spicy probiotic fermented cabbage'), priceBeans: 10, unit: 'jar' },
    { id: 'pm-008', category: 'food', emoji: '🥟', name: word('Handmade Dumplings (Pack of 12)'), description: word('Pork & chive or mushroom & ginger dumplings'), priceBeans: 15, unit: 'pack' },
    { id: 'pm-009', category: 'food', emoji: '🫓', name: word('Homemade Sourdough Focaccia (Tray)'), description: word('Rosemary, sea salt, and olive oil focaccia sheet'), priceBeans: 14, unit: 'tray' },
    { id: 'pm-010', category: 'food', emoji: '🍪', name: word('Choc Chunk Cookie Batch (10x)'), description: word('Chewy bakery style sourdough chocolate cookies'), priceBeans: 12, unit: 'pack' },
    { id: 'pm-011', category: 'food', emoji: '🥘', name: word('Family Lasagna Tray (Serves 6)'), description: word('Slow cooked ragu or ricotta roasted veggie lasagna'), priceBeans: 32, unit: 'tray' },
    { id: 'pm-012', category: 'food', emoji: '🧃', name: word('Live Kombucha (1L Bottle)'), description: word('Ginger, berry, or lemon myrtle sparkling kombucha'), priceBeans: 8, unit: 'bottle' },

    // 🔧 Tools & Hardware
    { id: 'th-001', category: 'tools', emoji: '🪚', name: word('Cordless Circular Saw Hire (24hr)'), description: word('18V cordless saw with charged battery and blade'), priceBeans: 15, unit: 'day' },
    { id: 'th-002', category: 'tools', emoji: '🪜', name: word('Extension Ladder Hire (6m / Day)'), description: word('Heavy-duty aluminium telescopic extension ladder'), priceBeans: 12, unit: 'day' },
    { id: 'th-003', category: 'tools', emoji: '🚜', name: word('Petrol Post Hole Digger (Day Hire)'), description: word('2-man petrol auger for fencing and tree planting'), priceBeans: 35, unit: 'day' },
    { id: 'th-004', category: 'tools', emoji: '🚿', name: word('High Pressure Washer (24hr Hire)'), description: word('Petrol or electric washer for driveways and decks'), priceBeans: 20, unit: 'day' },
    { id: 'th-005', category: 'tools', emoji: '🪵', name: word('Chainsaw Hire (Petrol 18-inch)'), description: word('Sharp chain, bar oil, and safety helmet included'), priceBeans: 30, unit: 'day' },
    { id: 'th-006', category: 'tools', emoji: '🌾', name: word('Petrol Brushcutter / Whipper Snipper'), description: word('Heavy duty cord and brush blade attachment'), priceBeans: 20, unit: 'day' },
    { id: 'th-007', category: 'tools', emoji: '🧱', name: word('Cement Mixer Hire (Electric)'), description: word('Portable barrel mixer for concrete and mortar jobs'), priceBeans: 25, unit: 'day' },
    { id: 'th-008', category: 'tools', emoji: '🦽', name: word('Heavy Duty Wheelbarrow'), description: word('Steel tray puncture-proof tire garden wheelbarrow'), priceBeans: 8, unit: 'day' },
    { id: 'th-009', category: 'tools', emoji: '🪛', name: word('Socket & Mechanic Tool Set (48hr)'), description: word('Complete metric and imperial ratchet and wrench set'), priceBeans: 10, unit: 'hire' },
    { id: 'th-010', category: 'tools', emoji: '🧯', name: word('Carpet & Upholstery Cleaner Machine'), description: word('Deep extraction cleaner with pet spot nozzle'), priceBeans: 25, unit: 'day' },

    // 👷 Labour & Help
    { id: 'ls-001', category: 'care', emoji: '👶', name: word('Babysitting / Child Care (per hr)'), description: word('Experienced and attentive local child care support'), priceBeans: 18, unit: 'hr' },
    { id: 'ls-002', category: 'labour', emoji: '🌿', name: word('Lawn Mowing & Edge Trimming (Std Yard)'), description: word('Mow front & back lawn with clippings mulched/removed'), priceBeans: 30, unit: 'job' },
    { id: 'ls-003', category: 'labour', emoji: '🧹', name: word('General House Cleaning (per hr)'), description: word('Thorough dusting, vacuuming, mopping, bathroom clean'), priceBeans: 22, unit: 'hr' },
    { id: 'ls-004', category: 'energy', emoji: '🪵', name: word('Firewood Splitting & Stacking (2hr)'), description: word('Splitting rounds and stacking cords for winter seasoning'), priceBeans: 45, unit: 'session' },
    { id: 'ls-005', category: 'labour', emoji: '🏡', name: word('House / Property Sitting (per night)'), description: word('Feed animals, water plants, collect mail, stay overnight'), priceBeans: 25, unit: 'night' },
    { id: 'ls-006', category: 'labour', emoji: '🌱', name: word('Garden Weeding & Mulching (per hr)'), description: word('Bed weeding, pruning, spreading mulch, soil turning'), priceBeans: 20, unit: 'hr' },
    { id: 'ls-007', category: 'labour', emoji: '🧽', name: word('Window Cleaning (Full House Exterior)'), description: word('Wash external glass and wipe frames on single storey'), priceBeans: 40, unit: 'job' },
    { id: 'ls-008', category: 'labour', emoji: '📦', name: word('Moving & Heavy Lifting Help (per hr)'), description: word('Assisting with loading trucks, furniture, or bulky items'), priceBeans: 25, unit: 'hr' },
    { id: 'ls-009', category: 'labour', emoji: '🍂', name: word('Gutter Cleaning (Single Storey)'), description: word('Clear leaves and flush downpipes before fire season'), priceBeans: 35, unit: 'job' },

    // 🤝 Services & Trade
    { id: 'st-001', category: 'services', emoji: '🚰', name: word('Plumbing Repair / Callout (1 hr)'), description: word('Fix leaking taps, unblock drains, toilet cistern valve'), priceBeans: 45, unit: 'hr' },
    { id: 'st-002', category: 'services', emoji: '⚡', name: word('Electrical Work / Callout (1 hr)'), description: word('Power point replacement, light fixture wiring, switchboard'), priceBeans: 50, unit: 'hr' },
    { id: 'st-003', category: 'services', emoji: '🪚', name: word('Carpentry & Handyman Work (per hr)'), description: word('Decking repairs, door hanging, shelving, custom timber'), priceBeans: 35, unit: 'hr' },
    { id: 'st-004', category: 'services', emoji: '🚲', name: word('Bicycle Full Tune-up & Service'), description: word('Brake adjust, gear indexing, wheel true, chain lube'), priceBeans: 25, unit: 'service' },
    { id: 'st-005', category: 'services', emoji: '🔪', name: word('Kitchen Knife / Tool Sharpening (3x)'), description: word('Whetstone precision edge restoration for 3 blades'), priceBeans: 12, unit: 'set' },
    { id: 'st-006', category: 'services', emoji: '👨‍🏭', name: word('Welding & Steel Fabrication (1 hr)'), description: word('MIG / Arc welding gate repair, bracket fabrication'), priceBeans: 40, unit: 'hr' },
    { id: 'st-007', category: 'services', emoji: '⛓️', name: word('Chainsaw Chain Machine Sharpening'), description: word('Precision angle ground chain teeth and depth gauges'), priceBeans: 8, unit: 'chain' },
    { id: 'st-008', category: 'services', emoji: '🎨', name: word('Interior Wall Painting (Room)'), description: word('Patching, priming, and 2 top coats on standard room'), priceBeans: 80, unit: 'room' },

    // 💻 Tech & Digital
    { id: 'td-001', category: 'tech', emoji: '📱', name: word('Phone Screen Replacement (Labour)'), description: word('Fit replacement glass/OLED screen (parts supplied/separate)'), priceBeans: 30, unit: 'repair' },
    { id: 'td-002', category: 'tech', emoji: '💻', name: word('Computer Cleanup / Fresh OS Install'), description: word('Virus removal, backup, SSD upgrade or fresh OS setup'), priceBeans: 35, unit: 'service' },
    { id: 'td-003', category: 'tech', emoji: '📡', name: word('Home WiFi & Mesh Network Setup'), description: word('Configure router, extenders, eliminate dead zones'), priceBeans: 30, unit: 'job' },
    { id: 'td-004', category: 'tech', emoji: '🖨️', name: word('3D Printing Service (Standard Part)'), description: word('PETG / PLA custom bracket or replacement gear print'), priceBeans: 12, unit: 'part' },
    { id: 'td-005', category: 'tech', emoji: '🌐', name: word('Basic Community Website / Portfolio'), description: word('Simple 3-page mobile-friendly website setup'), priceBeans: 75, unit: 'project' },
    { id: 'td-006', category: 'tech', emoji: '📻', name: word('Audio / PA Sound Setup for Event'), description: word('Cabling, mixer equalization, microphones, and speakers'), priceBeans: 40, unit: 'event' },

    // 🚗 Transport & Vehicles
    { id: 'tv-001', category: 'transport', emoji: '🚙', name: word('Airport / City Return Ride'), description: word('Direct pickup and dropoff with luggage capacity'), priceBeans: 40, unit: 'trip' },
    { id: 'tv-002', category: 'transport', emoji: '🚚', name: word('Box Trailer Hire (8x5 High Cage / Day)'), description: word('Roadworthy caged trailer for green waste or furniture'), priceBeans: 20, unit: 'day' },
    { id: 'tv-003', category: 'transport', emoji: '🛻', name: word('Ute Transport Run (Town & Back)'), description: word('Driver + utility tray for bulky store pickups'), priceBeans: 30, unit: 'trip' },
    { id: 'tv-004', category: 'transport', emoji: '🚲', name: word('Electric Cargo Bike Hire (24hr)'), description: word('Includes panniers, child seat option, and charger'), priceBeans: 25, unit: 'day' },
    { id: 'tv-005', category: 'transport', emoji: '🐴', name: word('Horse Float / Stock Trailer Hire'), description: word('Dual axle partitioned livestock or horse trailer'), priceBeans: 45, unit: 'day' },

    // 🏠 Housing & Space
    { id: 'hs-001', category: 'housing', emoji: '🛏️', name: word('Guest Room for Night'), description: word('Cozy private bedroom with clean linen and shared amenities'), priceBeans: 35, unit: 'night' },
    { id: 'hs-002', category: 'housing', emoji: '🏕️', name: word('Tent Campsite on Acreage (per night)'), description: word('Quiet secluded grass camp spot with access to water/toilet'), priceBeans: 15, unit: 'night' },
    { id: 'hs-003', category: 'housing', emoji: '🏚️', name: word('Dry Shed Storage (Pallet Space / Month)'), description: word('Secure weather-tight storage space for boxes or gear'), priceBeans: 20, unit: 'month' },
    { id: 'hs-004', category: 'housing', emoji: '🪵', name: word('Workshop Bench Access (Day)'), description: word('Access to workbench, vice, and communal hand tools'), priceBeans: 18, unit: 'day' },
    { id: 'hs-005', category: 'housing', emoji: '🐎', name: word('Paddock Grazing / Agistment (Month)'), description: word('Fenced pasture with automatic water trough for horse/sheep'), priceBeans: 60, unit: 'month' },

    // 📚 Education & Lessons
    { id: 'ea-001', category: 'education', emoji: '🎸', name: word('Guitar / Ukulele Lesson (1 hr)'), description: word('Beginner or intermediate chords, fingerstyle, rhythm'), priceBeans: 25, unit: 'hr' },
    { id: 'ea-002', category: 'education', emoji: '🎹', name: word('Piano / Keyboard Lesson (1 hr)'), description: word('Music theory, classical or contemporary song playing'), priceBeans: 30, unit: 'hr' },
    { id: 'ea-003', category: 'education', emoji: '📐', name: word('Maths / Science High School Tutoring'), description: word('Exam preparation, homework help, and fundamentals'), priceBeans: 28, unit: 'hr' },
    { id: 'ea-004', category: 'education', emoji: '🌱', name: word('Permaculture Garden Design Consult (2hr)'), description: word('Property walk, water flow analysis, planting zone map'), priceBeans: 55, unit: 'session' },
    { id: 'ea-005', category: 'arts', emoji: '🧵', name: word('Sewing & Garment Mending Class (2hr)'), description: word('Learn machine basics, hemming, patching, zipper replacement'), priceBeans: 35, unit: 'class' },
    { id: 'ea-006', category: 'arts', emoji: '🎨', name: word('Botanical Watercolour Workshop'), description: word('All materials provided for a 2-hour guided painting circle'), priceBeans: 30, unit: 'seat' },

    // 📦 Goods & Materials
    { id: 'hg-001', category: 'goods', emoji: '🍳', name: word('Restored Vintage Cast Iron Skillet'), description: word('Cleaned, stripped, and 3x seasoned ready to cook'), priceBeans: 25, unit: 'each' },
    { id: 'hg-002', category: 'goods', emoji: '☕', name: word('Handmade Ceramic Coffee Mug'), description: word('Wheel-thrown stoneware pottery mug by local artisan'), priceBeans: 15, unit: 'each' },
    { id: 'hg-003', category: 'goods', emoji: '🫙', name: word('Mason Preserving Jars Lot (Pack of 12)'), description: word('1L glass jars with clean airtight sealing bands and lids'), priceBeans: 18, unit: 'box' },
    { id: 'hg-004', category: 'goods', emoji: '🪑', name: word('Solid Timber Kitchen Chair'), description: word('Sturdy sanded and oiled hardwood or pine chair'), priceBeans: 20, unit: 'each' },
    { id: 'hg-005', category: 'goods', emoji: '🧺', name: word('Hand-woven Cane Laundry Basket'), description: word('Durable natural woven basket with carry handles'), priceBeans: 22, unit: 'each' },
    { id: 'rm-002', category: 'goods', emoji: '🪵', name: word('Milled Hardwood Timber Slab (2.4m x 0.4m)'), description: word('Kiln dried rough sawn timber slab for bench or tabletop'), priceBeans: 60, unit: 'slab' },

    // ❤️ Care & Family
    { id: 'kb-001', category: 'care', emoji: '🚼', name: word('All-Terrain 3-Wheel Running Pram'), description: word('Inflatable tires, parent brake, good suspension'), priceBeans: 65, unit: 'each' },
    { id: 'kb-002', category: 'care', emoji: '👕', name: word('Baby Clothes Bundle (0–12 Months, 20pcs)'), description: word('Clean washed organic cotton onesies, rompers, and socks'), priceBeans: 25, unit: 'bundle' },
    { id: 'kb-003', category: 'care', emoji: '🪵', name: word('Montessori Wooden Toy / Block Set'), description: word('Natural unvarnished hardwood blocks, stacking rings'), priceBeans: 18, unit: 'set' },
    { id: 'kb-004', category: 'care', emoji: '🚲', name: word('Toddler Balance Bike'), description: word('Puncture proof tires with adjustable saddle and handlebars'), priceBeans: 30, unit: 'each' },

    // 🐾 Animals & Pets
    { id: 'ap-001', category: 'animals', emoji: '🐔', name: word('Point-of-lay Heritage Hen (Isa Brown / Australorp)'), description: word('Healthy vaccinated young hen ready to lay eggs daily'), priceBeans: 20, unit: 'hen' },
    { id: 'ap-002', category: 'animals', emoji: '🌾', name: word('Prime Lucerne / Pasture Hay Bale'), description: word('Tight weed-free green square bale for goats, sheep, horses'), priceBeans: 16, unit: 'bale' },
    { id: 'ap-003', category: 'animals', emoji: '🐕', name: word('Dog Walking (45 min Pack Walk)'), description: word('Exercise and social stimulation in local park/trails'), priceBeans: 15, unit: 'walk' },
    { id: 'ap-004', category: 'animals', emoji: '🐝', name: word('Nucleus Bee Colony (5-Frame Nuc)'), description: word('Laying queen with brood, honey stores, and working bees'), priceBeans: 140, unit: 'nuc' },

    // 🌻 Plants & Garden
    { id: 'pg-001', category: 'garden', emoji: '🌱', name: word('Heritage Heirloom Seedling Punnet (6x)'), description: word('Kale, silverbeet, cos lettuce, or broccoli seedlings'), priceBeans: 6, unit: 'punnet' },
    { id: 'pg-002', category: 'garden', emoji: '🌳', name: word('Grafted Fruit Tree Sapling (in 5L Pot)'), description: word('Apple, citrus, fig, or plum established rootstock'), priceBeans: 35, unit: 'tree' },
    { id: 'pg-003', category: 'garden', emoji: '🪱', name: word('Compost Worm Starter Colony (1,000+ worms)'), description: word('Red wigglers with active castings and bedding'), priceBeans: 20, unit: 'bucket' },
    { id: 'pg-004', category: 'garden', emoji: '🧪', name: word('Aerated Compost Tea Brew (10L Drum)'), description: word('Biologically rich liquid fertilizer for garden soil'), priceBeans: 12, unit: 'drum' },
    { id: 'rm-004', category: 'garden', emoji: '🪨', name: word('Aged Mushroom Compost (Trailer Load ~0.7 m³)'), description: word('Rich organic matter for soil conditioning and vegetable beds'), priceBeans: 35, unit: 'trailer' },

    // ☀️ Energy & Firewood
    { id: 'rm-001', category: 'energy', emoji: '🪵', name: word('Dry Split Hardwood Firewood (1 m³)'), description: word('Seasoned ironbark/box hardwood, ready for slow burning'), priceBeans: 85, unit: 'm³', seasonalityHint: word('High demand in autumn/winter') },
    { id: 'rm-003', category: 'energy', emoji: '🪵', name: word('Kindling Sack (Heavy Duty Bag)'), description: word('Dry pine and hardwood offcuts for easy fire starting'), priceBeans: 10, unit: 'bag' },

    // 🌱 General & Community
    { id: 'ec-001', category: 'general', emoji: '🎪', name: word('Party Marquee Gazebo (3m x 6m Hire)'), description: word('Waterproof pop-up canopy with sidewalls and weights'), priceBeans: 40, unit: 'event' },
    { id: 'ec-002', category: 'general', emoji: '🪑', name: word('Foldable Trestle Tables (Set of 4)'), description: word('Heavy-duty 1.8m plastic fold-in-half tables'), priceBeans: 18, unit: 'day' },
    { id: 'ec-003', category: 'general', emoji: '📽️', name: word('Outdoor Movie Projector + 100" Screen'), description: word('HD projector with HDMI inputs and collapsible canvas screen'), priceBeans: 35, unit: 'night' },
];

/**
 * What a guide price is per, as the catalog spells it ("hr", "dozen"): each a word() key, shown after a "/" beside the
 * price. A unit a community typed itself is shown as written.
 */
const PRICING_UNIT_WORDS: Readonly<Record<string, WordKey>> = {
    bag: word('bag', 'pricing guide: a price per …'), bale: word('bale', 'pricing guide: a price per …'),
    bottle: word('bottle', 'pricing guide: a price per …'), box: word('box', 'pricing guide: a price per …'),
    bucket: word('bucket', 'pricing guide: a price per …'), bunch: word('bunch', 'pricing guide: a price per …'),
    bundle: word('bundle', 'pricing guide: a price per …'), chain: word('chain', 'pricing guide: a price per … (a chainsaw chain)'),
    class: word('class', 'pricing guide: a price per …'), day: word('day', 'pricing guide: a price per …'),
    dozen: word('dozen', 'pricing guide: a price per …'), drum: word('drum', 'pricing guide: a price per …'),
    each: word('each', 'pricing guide: a price per …'), event: word('event', 'pricing guide: a price per …'),
    hen: word('hen', 'pricing guide: a price per …'), hire: word('hire', 'pricing guide: a price per …'),
    hr: word('hr', 'pricing guide: a price per … (hour)'), jar: word('jar', 'pricing guide: a price per …'),
    job: word('job', 'pricing guide: a price per …'), kg: word('kg', 'pricing guide: a price per …'),
    loaf: word('loaf', 'pricing guide: a price per …'), 'm³': word('m³', 'pricing guide: a price per … (cubic metre)'),
    month: word('month', 'pricing guide: a price per …'), night: word('night', 'pricing guide: a price per …'),
    nuc: word('nuc', 'pricing guide: a price per … (a small bee colony)'), pack: word('pack', 'pricing guide: a price per …'),
    part: word('part', 'pricing guide: a price per …'), plate: word('plate', 'pricing guide: a price per …'),
    project: word('project', 'pricing guide: a price per …'), punnet: word('punnet', 'pricing guide: a price per …'),
    repair: word('repair', 'pricing guide: a price per …'), room: word('room', 'pricing guide: a price per …'),
    sack: word('sack', 'pricing guide: a price per …'), seat: word('seat', 'pricing guide: a price per …'),
    service: word('service', 'pricing guide: a price per …'), session: word('session', 'pricing guide: a price per …'),
    set: word('set', 'pricing guide: a price per …'), slab: word('slab', 'pricing guide: a price per …'),
    trailer: word('trailer', 'pricing guide: a price per … (a trailer load)'), tray: word('tray', 'pricing guide: a price per …'),
    tree: word('tree', 'pricing guide: a price per …'), trip: word('trip', 'pricing guide: a price per …'),
    walk: word('walk', 'pricing guide: a price per …'),
};

/** The catalog's own words by item id: each a word() key from the table above (so t() takes it). */
interface CatalogWords { name: WordKey; description: WordKey; seasonalityHint?: WordKey }
const CATALOG_WORDS: ReadonlyMap<string, CatalogWords> = new Map(DEFAULT_PRICING_CATALOG.map((item) => [item.id, {
    name: item.name as WordKey,
    description: item.description as WordKey,
    ...(item.seasonalityHint !== undefined ? { seasonalityHint: item.seasonalityHint as WordKey } : {}),
}]));

/** A guide item's words as a member reads them: what the Pricing Guide draws, and what a picked item fills an Offer with. */
export interface PricingItemWords {
    name: string;
    description: string;
    seasonalityHint?: string;
    unit?: string;
}

/**
 * A guide item's words in the member's language (sweep 23 Dec, B18 finding T4). The node serves the guide from its own
 * table, seeded from DEFAULT_PRICING_CATALOG: a field it sends exactly as the catalog wrote it for that id is the
 * catalog's word() key, shown through t(); a field a community changed, or an item it added, is its own words, shown as
 * written. A unit is shown through t() when the catalog knows it.
 */
export function pricingItemWords(item: Pick<PricingGuideItem, 'id' | 'name' | 'description' | 'seasonalityHint' | 'unit'>): PricingItemWords {
    const ours = CATALOG_WORDS.get(item.id);
    const unit = typeof item.unit === 'string' && Object.prototype.hasOwnProperty.call(PRICING_UNIT_WORDS, item.unit) ? t(PRICING_UNIT_WORDS[item.unit]) : item.unit;
    const hint = item.seasonalityHint === undefined ? undefined
        : ours?.seasonalityHint !== undefined && item.seasonalityHint === ours.seasonalityHint ? t(ours.seasonalityHint) : item.seasonalityHint;
    return {
        name: ours && item.name === ours.name ? t(ours.name) : item.name,
        description: ours && item.description === ours.description ? t(ours.description) : item.description,
        ...(hint !== undefined ? { seasonalityHint: hint } : {}),
        ...(unit !== undefined ? { unit } : {}),
    };
}
