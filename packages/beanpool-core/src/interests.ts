/**
 * Interests a member can star (issue #3408; DESIGN-interests-beyond-market-fable.md §4 & §10, slice I1).
 *
 * Two lists with two jobs: the Market keeps its 17 categories (`PRICING_CATEGORIES`), while Interests
 * adds five cross-cutting themes matched to listings by their tags. One rule here answers "does this
 * listing belong to this interest?" for Home order, "a neighbour asked" notices, and Market For You.
 */

import { PRICING_CATEGORIES, normalizeCategory, type PricingCategory } from './pricing-catalog.js';
import { postTagsOf } from './tags/post-tags.js';
import { word, type WordKey } from './words.js';

export interface Interest {
    /** A Market category's id, or a theme's own id. */
    readonly id: string;
    readonly emoji: string;
    /** The chip's short word: "Food", "Music". */
    readonly short: WordKey;
    /** The full name: "Food & Produce", "Music & Performance". */
    readonly label: WordKey;
    /** Set when the interest is a Market category. */
    readonly category?: PricingCategory;
    /** A theme's tag roots; a tag equal to or under one belongs to this theme. */
    readonly tags?: readonly string[];
}

const CATEGORY_SHORT: Readonly<Record<PricingCategory, WordKey>> = Object.freeze({
    food: word('Food'),
    services: word('Services'),
    labour: word('Labour'),
    tools: word('Tools'),
    goods: word('Goods'),
    garden: word('Garden'),
    housing: word('Housing'),
    transport: word('Transport'),
    education: word('Education'),
    arts: word('Arts'),
    health: word('Health'),
    care: word('Care'),
    animals: word('Animals'),
    tech: word('Tech'),
    energy: word('Energy'),
    mindset: word('Mindset'),
    general: word('General'),
});

const CATEGORY_INTERESTS: readonly Interest[] = Object.freeze(
    PRICING_CATEGORIES.map((c) => Object.freeze({
        id: c.id,
        emoji: c.emoji,
        short: CATEGORY_SHORT[c.id],
        label: c.label,
        category: c.id,
    })),
);

const THEME_INTERESTS: readonly Interest[] = Object.freeze([
    Object.freeze({
        id: 'sport',
        emoji: '🏃',
        short: word('Sport'),
        label: word('Sport & Fitness'),
        tags: Object.freeze(['health.fitness', 'goods.outdoor', 'transport.bikes']),
    }),
    Object.freeze({
        id: 'music',
        emoji: '🎵',
        short: word('Music'),
        label: word('Music & Performance'),
        tags: Object.freeze(['arts.music', 'general.hire.sound-hire']),
    }),
    Object.freeze({
        id: 'fun',
        emoji: '🎲',
        short: word('Fun & Games'),
        label: word('Fun & Games'),
        tags: Object.freeze(['general.events.parties', 'general.hire', 'arts.music.dj']),
    }),
    Object.freeze({
        id: 'clothing',
        emoji: '👕',
        short: word('Clothing'),
        label: word('Clothing & Mending'),
        tags: Object.freeze([
            'goods.clothing',
            'services.sewing',
            'arts.crafts.weaving',
            'arts.crafts.knitting',
            'arts.crafts.crochet',
            'education.courses.sewing-classes',
            'care.children.baby-clothes',
        ]),
    }),
    Object.freeze({
        id: 'culture',
        emoji: '🗣️',
        short: word('Culture'),
        label: word('Language & Culture'),
        tags: Object.freeze(['education.lessons.languages', 'services.business.translation']),
    }),
]);

const PICKER_ORDER: readonly string[] = Object.freeze([
    'food', 'garden', 'music', 'sport', 'arts', 'clothing', 'fun', 'culture',
    'animals', 'health', 'care', 'education', 'tools', 'labour', 'services',
    'goods', 'housing', 'transport', 'tech', 'energy', 'mindset', 'general',
]);

const ALL_BY_ID = new Map<string, Interest>(
    [...CATEGORY_INTERESTS, ...THEME_INTERESTS].map((item) => [item.id, item]),
);

const ORDERED_INTERESTS: Interest[] = [];
for (const id of PICKER_ORDER) {
    const item = ALL_BY_ID.get(id);
    if (item) ORDERED_INTERESTS.push(item);
}
for (const item of CATEGORY_INTERESTS) {
    if (!ORDERED_INTERESTS.includes(item)) ORDERED_INTERESTS.push(item);
}

/** All 22 star-able interests in picker order (17 Market categories + 5 tag-matched themes). */
export const INTERESTS: readonly Interest[] = Object.freeze(ORDERED_INTERESTS);

/** All 22 interest ids in picker order. */
export const INTEREST_IDS: readonly string[] = Object.freeze(INTERESTS.map((i) => i.id));

/** The words wherever a member stars interests. */
export const INTERESTS_WORDS = {
    /**
     * What starring does, in one line: Home's "What are you into?" card and the Market's For You panel on both apps.
     * Never "categories": five of the 22 are themes, not Market categories.
     */
    line: word('Star what you like to see it first.'),
} as const;

const CATEGORY_INTERESTS_IN_PICKER_ORDER: readonly Interest[] = Object.freeze(
    INTERESTS.filter((i) => i.category !== undefined),
);

function tagMatchesRoot(tag: string, root: string): boolean {
    return tag === root || tag.startsWith(`${root}.`);
}

function matchesAnyRoot(tags: readonly string[], roots: readonly string[]): boolean {
    for (const tag of tags) {
        for (const root of roots) {
            if (tagMatchesRoot(tag, root)) return true;
        }
    }
    return false;
}

/**
 * The interest ids a listing belongs to, in `INTERESTS` order, each once: its normalised Market
 * category, plus every theme with a root that matches any of its tags (`t === root` or
 * `t.startsWith(root + '.')`). Does no tag-library lookup so tags from a newer library still match.
 */
export function interestsOf(
    category: string | null | undefined,
    tags?: readonly string[] | string | null,
): string[] {
    const rawCat = normalizeCategory(typeof category === 'string' ? category : undefined);
    const cat: PricingCategory = ALL_BY_ID.get(rawCat)?.category ?? 'general';
    const tagList = postTagsOf(tags);
    const out: string[] = [];
    for (const interest of INTERESTS) {
        if (interest.category !== undefined) {
            if (interest.category === cat) out.push(interest.id);
        } else if (interest.tags && tagList.length > 0 && matchesAnyRoot(tagList, interest.tags)) {
            out.push(interest.id);
        }
    }
    return out;
}

/** Whether a listing matches any of the member's starred interests. */
export function isStarred(
    starred: ReadonlySet<string>,
    category: string | null | undefined,
    tags?: readonly string[] | string | null,
): boolean {
    if (starred.size === 0) return false;
    for (const id of interestsOf(category, tags)) {
        if (starred.has(id)) return true;
    }
    return false;
}

/** Starred items first, the rest after, each part preserving the order it came in. */
export function starredFirst<T>(
    items: readonly T[],
    of: (item: T) => { category?: string | null; tags?: readonly string[] | string | null },
    starred: ReadonlySet<string> | readonly string[],
): T[] {
    const set = starred instanceof Set ? starred : new Set(starred);
    if (set.size === 0) return [...items];
    const hit: T[] = [];
    const rest: T[] = [];
    for (const item of items) {
        const { category, tags } = of(item);
        if (isStarred(set, category, tags)) hit.push(item);
        else rest.push(item);
    }
    return [...hit, ...rest];
}

/**
 * The interests an app shows for a server: when the server names no list (null/undefined/non-list),
 * the 17 Market category interests; when it names a list, `INTERESTS` filtered to it, in `INTERESTS` order.
 */
export function interestsShown(nodeIds: readonly string[] | null | undefined): readonly Interest[] {
    if (!Array.isArray(nodeIds)) return CATEGORY_INTERESTS_IN_PICKER_ORDER;
    const allowed = new Set(nodeIds);
    return INTERESTS.filter((i) => allowed.has(i.id));
}
