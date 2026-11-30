import { describe, it, expect } from 'vitest';
import {
    INTERESTS,
    INTEREST_IDS,
    interestsOf,
    isStarred,
    starredFirst,
    interestsShown,
    PRICING_CATEGORIES,
    LEGACY_CATEGORY_ALIASES,
    normalizeCategory,
    TAG_LIBRARY,
    isTagId,
    INTERESTS_WORDS,
    homeCardType,
} from '../index.js';

/** Pulse channel categories from apps/server/src/engine/creator-channels.ts (written out: core cannot import server). */
const PULSE_CHANNEL_WORDS = new Set(['community', 'food', 'craft', 'business', 'repair', 'art', 'learn', 'other']);

interface SampleRow {
    readonly name: string;
    readonly category: unknown;
    readonly tags?: unknown;
    /** Expected matching interest ids, written out by hand in INTERESTS order. */
    readonly expected: readonly string[];
}

const EXPECTED_PICKER_ORDER = [
    'food', 'garden', 'music', 'sport', 'arts', 'clothing', 'fun', 'culture',
    'animals', 'health', 'care', 'education', 'tools', 'labour', 'services',
    'goods', 'housing', 'transport', 'tech', 'energy', 'mindset', 'general',
] as const;

const SAMPLE_LISTINGS: readonly SampleRow[] = [
    // Each of the 17 Market categories with no tags -> itself only.
    { name: 'cat: food', category: 'food', expected: ['food'] },
    { name: 'cat: services', category: 'services', expected: ['services'] },
    { name: 'cat: labour', category: 'labour', expected: ['labour'] },
    { name: 'cat: tools', category: 'tools', expected: ['tools'] },
    { name: 'cat: goods', category: 'goods', expected: ['goods'] },
    { name: 'cat: garden', category: 'garden', expected: ['garden'] },
    { name: 'cat: housing', category: 'housing', expected: ['housing'] },
    { name: 'cat: transport', category: 'transport', expected: ['transport'] },
    { name: 'cat: education', category: 'education', expected: ['education'] },
    { name: 'cat: arts', category: 'arts', expected: ['arts'] },
    { name: 'cat: health', category: 'health', expected: ['health'] },
    { name: 'cat: care', category: 'care', expected: ['care'] },
    { name: 'cat: animals', category: 'animals', expected: ['animals'] },
    { name: 'cat: tech', category: 'tech', expected: ['tech'] },
    { name: 'cat: energy', category: 'energy', expected: ['energy'] },
    { name: 'cat: mindset', category: 'mindset', expected: ['mindset'] },
    { name: 'cat: general', category: 'general', expected: ['general'] },

    // Legacy aliases and case/whitespace normalisation.
    { name: 'legacy: food_produce', category: 'food_produce', expected: ['food'] },
    { name: 'legacy: skilled_trade', category: 'skilled_trade', expected: ['services'] },
    { name: 'trimmed uppercase category', category: '  Food  ', expected: ['food'] },

    // Unknown categories (including theme ids typed as a category) -> General, never the theme.
    { name: 'theme id as category: sport', category: 'sport', expected: ['general'] },
    { name: 'theme id as category: music', category: 'music', expected: ['general'] },
    { name: 'theme id as category: fun', category: 'fun', expected: ['general'] },
    { name: 'theme id as category: clothing', category: 'clothing', expected: ['general'] },
    { name: 'theme id as category: culture', category: 'culture', expected: ['general'] },
    { name: 'unknown category string', category: 'spaceships', expected: ['general'] },

    // Every theme root itself (17 roots across 5 themes).
    { name: 'root: health.fitness', category: 'general', tags: ['health.fitness'], expected: ['sport', 'general'] },
    { name: 'root: goods.outdoor', category: 'general', tags: ['goods.outdoor'], expected: ['sport', 'general'] },
    { name: 'root: transport.bikes', category: 'general', tags: ['transport.bikes'], expected: ['sport', 'general'] },
    { name: 'root: arts.music', category: 'general', tags: ['arts.music'], expected: ['music', 'general'] },
    { name: 'root: general.hire.sound-hire (overlap)', category: 'general', tags: ['general.hire.sound-hire'], expected: ['music', 'fun', 'general'] },
    { name: 'root: general.events.parties', category: 'general', tags: ['general.events.parties'], expected: ['fun', 'general'] },
    { name: 'root: general.hire', category: 'general', tags: ['general.hire'], expected: ['fun', 'general'] },
    { name: 'root: arts.music.dj (overlap)', category: 'general', tags: ['arts.music.dj'], expected: ['music', 'fun', 'general'] },
    { name: 'root: goods.clothing', category: 'general', tags: ['goods.clothing'], expected: ['clothing', 'general'] },
    { name: 'root: services.sewing', category: 'general', tags: ['services.sewing'], expected: ['clothing', 'general'] },
    { name: 'root: arts.crafts.weaving', category: 'general', tags: ['arts.crafts.weaving'], expected: ['clothing', 'general'] },
    { name: 'root: arts.crafts.knitting', category: 'general', tags: ['arts.crafts.knitting'], expected: ['clothing', 'general'] },
    { name: 'root: arts.crafts.crochet', category: 'general', tags: ['arts.crafts.crochet'], expected: ['clothing', 'general'] },
    { name: 'root: education.courses.sewing-classes', category: 'general', tags: ['education.courses.sewing-classes'], expected: ['clothing', 'general'] },
    { name: 'root: care.children.baby-clothes', category: 'general', tags: ['care.children.baby-clothes'], expected: ['clothing', 'general'] },
    { name: 'root: education.lessons.languages', category: 'general', tags: ['education.lessons.languages'], expected: ['culture', 'general'] },
    { name: 'root: services.business.translation', category: 'general', tags: ['services.business.translation'], expected: ['culture', 'general'] },

    // A tag under every root (real library children for group roots, plus descendant under every leaf root).
    { name: 'child: health.fitness.yoga', category: 'health', tags: ['health.fitness.yoga'], expected: ['sport', 'health'] },
    { name: 'child: goods.outdoor.surfboards', category: 'goods', tags: ['goods.outdoor.surfboards'], expected: ['sport', 'goods'] },
    { name: 'child: transport.bikes.cargo-bike', category: 'transport', tags: ['transport.bikes.cargo-bike'], expected: ['sport', 'transport'] },
    { name: 'child: arts.music.guitar in education', category: 'education', tags: ['arts.music.guitar'], expected: ['music', 'education'] },
    { name: 'child: general.hire.sound-hire.pa', category: 'tech', tags: ['general.hire.sound-hire.pa'], expected: ['music', 'fun', 'tech'] },
    { name: 'child: general.events.parties.street', category: 'general', tags: ['general.events.parties.street'], expected: ['fun', 'general'] },
    { name: 'child: general.hire.marquee', category: 'general', tags: ['general.hire.marquee'], expected: ['fun', 'general'] },
    { name: 'child: arts.music.dj.vinyl', category: 'arts', tags: ['arts.music.dj.vinyl'], expected: ['music', 'arts', 'fun'] },
    { name: 'child: goods.clothing.jackets', category: 'goods', tags: ['goods.clothing.jackets'], expected: ['clothing', 'goods'] },
    { name: 'child: services.sewing.clothes-mending', category: 'services', tags: ['services.sewing.clothes-mending'], expected: ['clothing', 'services'] },
    { name: 'child: arts.crafts.weaving.loom', category: 'arts', tags: ['arts.crafts.weaving.loom'], expected: ['arts', 'clothing'] },
    { name: 'child: arts.crafts.knitting.wool', category: 'arts', tags: ['arts.crafts.knitting.wool'], expected: ['arts', 'clothing'] },
    { name: 'child: arts.crafts.crochet.blanket', category: 'arts', tags: ['arts.crafts.crochet.blanket'], expected: ['arts', 'clothing'] },
    { name: 'child: education.courses.sewing-classes.beginners', category: 'education', tags: ['education.courses.sewing-classes.beginners'], expected: ['clothing', 'education'] },
    { name: 'child: care.children.baby-clothes.newborn', category: 'care', tags: ['care.children.baby-clothes.newborn'], expected: ['clothing', 'care'] },
    { name: 'child: education.lessons.languages.spanish', category: 'education', tags: ['education.lessons.languages.spanish'], expected: ['culture', 'education'] },
    { name: 'child: services.business.translation.legal', category: 'services', tags: ['services.business.translation.legal'], expected: ['culture', 'services'] },

    // Newer-library tag under a root: matches by tree position without library lookup.
    { name: 'newer library tag: arts.music.kazoo', category: 'arts', tags: ['arts.music.kazoo'], expected: ['music', 'arts'] },

    // Neighbour under no theme root: matches only its category.
    { name: 'neighbour outside roots: arts.crafts.pottery', category: 'arts', tags: ['arts.crafts.pottery'], expected: ['arts'] },
    { name: 'neighbour outside roots: food.fruit.lemon', category: 'food', tags: ['food.fruit.lemon'], expected: ['food'] },

    // The dot trap: shared prefix without '.' must never match.
    { name: 'dot trap: general.hire-x', category: 'general', tags: ['general.hire-x'], expected: ['general'] },
    { name: 'dot trap: arts.music-box', category: 'arts', tags: ['arts.music-box'], expected: ['arts'] },
    { name: 'dot trap: health.fitness-bar', category: 'health', tags: ['health.fitness-bar'], expected: ['health'] },
    { name: 'dot trap: goods.clothing-rack', category: 'goods', tags: ['goods.clothing-rack'], expected: ['goods'] },
    { name: 'dot trap: education.lessons.languages-club', category: 'education', tags: ['education.lessons.languages-club'], expected: ['education'] },

    // Multiple tags: deduplicated and returned in INTERESTS order.
    {
        name: 'multi-tag list with duplicates across themes',
        category: 'food',
        tags: ['goods.outdoor.kayaks', 'health.fitness.yoga', 'arts.music.guitar', 'services.business.translation'],
        expected: ['food', 'music', 'sport', 'culture'],
    },

    // Tags as stored space-separated text (matching posts.tags column).
    {
        name: 'stored text single tag',
        category: 'education',
        tags: 'arts.music.piano',
        expected: ['music', 'education'],
    },
    {
        name: 'stored text multiple tags with extra spaces',
        category: 'services',
        tags: '  general.hire.sound-hire   goods.clothing.shoes  ',
        expected: ['music', 'clothing', 'fun', 'services'],
    },
    { name: 'stored text empty/whitespace', category: 'garden', tags: '   ', expected: ['garden'] },

    // Null, undefined, and runtime junk for either input.
    { name: 'null category and null tags', category: null, tags: null, expected: ['general'] },
    { name: 'undefined category and undefined tags', category: undefined, tags: undefined, expected: ['general'] },
    { name: 'number junk category and number junk tags', category: 42, tags: 99, expected: ['general'] },
    { name: 'object junk category and object junk tags', category: { id: 'food' }, tags: { tag: 'arts.music' }, expected: ['general'] },
    { name: 'junk category with valid tag', category: null, tags: 'arts.music.drums', expected: ['music', 'general'] },
    { name: 'valid category with mixed junk array tags', category: 'tools', tags: ['', null, 123, 'transport.bikes.bike-servicing'], expected: ['sport', 'tools'] },
];

describe('interests: list invariants and exhaustive matching table', () => {
    it('defines 22 unique interests in picker order, with the 17 Market categories from PRICING_CATEGORIES and valid disjoint themes', () => {
        expect(INTERESTS).toHaveLength(22);
        expect(INTEREST_IDS).toEqual([...EXPECTED_PICKER_ORDER]);
        expect(new Set(INTEREST_IDS).size).toBe(22);

        const categoryInterests = INTERESTS.filter((i) => i.category !== undefined);
        const themeInterests = INTERESTS.filter((i) => i.category === undefined);

        expect(categoryInterests).toHaveLength(PRICING_CATEGORIES.length);
        expect(themeInterests).toHaveLength(5);

        // Category interests match PRICING_CATEGORIES exactly (id, emoji, label, category).
        const byCatId = new Map(categoryInterests.map((i) => [i.id, i]));
        for (const cat of PRICING_CATEGORIES) {
            const interest = byCatId.get(cat.id);
            expect(interest).toBeDefined();
            expect(interest!.emoji).toBe(cat.emoji);
            expect(interest!.label).toBe(cat.label);
            expect(interest!.category).toBe(cat.id);
            expect(interest!.tags).toBeUndefined();
            expect(interest!.short.length).toBeGreaterThan(0);
        }

        // Theme invariants: every root exists in TAG_LIBRARY; no theme id collides with category, legacy alias, tag id, or Pulse channel word.
        const categoryIdSet = new Set<string>(PRICING_CATEGORIES.map((c) => c.id));
        const legacyAliasSet = new Set<string>(Object.keys(LEGACY_CATEGORY_ALIASES));
        const tagIdSet = new Set<string>(TAG_LIBRARY.map((t) => t.id));

        for (const theme of themeInterests) {
            expect(theme.tags && theme.tags.length > 0).toBe(true);
            for (const root of theme.tags!) {
                expect(isTagId(root), `theme ${theme.id} root "${root}" must exist in TAG_LIBRARY`).toBe(true);
            }
            expect(categoryIdSet.has(theme.id), `theme ${theme.id} must not be a category id`).toBe(false);
            expect(legacyAliasSet.has(theme.id), `theme ${theme.id} must not be a legacy category alias`).toBe(false);
            expect(tagIdSet.has(theme.id), `theme ${theme.id} must not be a TAG_LIBRARY id`).toBe(false);
            expect(PULSE_CHANNEL_WORDS.has(theme.id), `theme ${theme.id} must not be a Pulse channel word`).toBe(false);
        }

        // Every theme root appears in SAMPLE_LISTINGS both as a root and as a child.
        const allRoots = themeInterests.flatMap((t) => t.tags ?? []);
        const sampleTags = SAMPLE_LISTINGS.flatMap((r) => (Array.isArray(r.tags) ? r.tags : []));
        for (const root of allRoots) {
            expect(sampleTags.includes(root), `table must test root ${root}`).toBe(true);
            expect(sampleTags.some((t) => typeof t === 'string' && t.startsWith(`${root}.`)), `table must test child under ${root}`).toBe(true);
        }
    });

    it('matches every sample listing against every one of the 22 interests (exhaustive table)', () => {
        for (const row of SAMPLE_LISTINGS) {
            const cat = row.category as string | null | undefined;
            const tags = row.tags as readonly string[] | string | null | undefined;
            const actual = interestsOf(cat, tags);
            expect(actual, `interestsOf for "${row.name}"`).toEqual([...row.expected]);

            const expectedSet = new Set(row.expected);
            for (const interestId of INTEREST_IDS) {
                expect(
                    isStarred(new Set([interestId]), cat, tags),
                    `cell (${row.name} × ${interestId})`,
                ).toBe(expectedSet.has(interestId));
            }
            expect(isStarred(new Set(), cat, tags), `empty stars for "${row.name}"`).toBe(false);
        }
    });

    it('matches the old category-only rule for every row when stars contain only category ids', () => {
        const oldRule = (cat: unknown, stars: ReadonlySet<string>) =>
            stars.has(normalizeCategory(typeof cat === 'string' ? cat : undefined));

        const categoryStarSets: ReadonlyArray<ReadonlySet<string>> = [
            new Set(),
            ...PRICING_CATEGORIES.map((c) => new Set([c.id])),
            new Set(['food', 'arts', 'general']),
            new Set(PRICING_CATEGORIES.map((c) => c.id)),
        ];

        for (const stars of categoryStarSets) {
            for (const row of SAMPLE_LISTINGS) {
                const cat = row.category as string | null | undefined;
                const tags = row.tags as readonly string[] | string | null | undefined;
                expect(isStarred(stars, cat, tags)).toBe(oldRule(row.category, stars));
            }

            const expectedOrder = stars.size === 0
                ? [...SAMPLE_LISTINGS]
                : [
                    ...SAMPLE_LISTINGS.filter((r) => oldRule(r.category, stars)),
                    ...SAMPLE_LISTINGS.filter((r) => !oldRule(r.category, stars)),
                ];

            const actualFromSet = starredFirst(
                SAMPLE_LISTINGS,
                (r) => ({ category: r.category as string | null | undefined, tags: r.tags as readonly string[] | string | null | undefined }),
                stars,
            );
            const actualFromArray = starredFirst(
                SAMPLE_LISTINGS,
                (r) => ({ category: r.category as string | null | undefined, tags: r.tags as readonly string[] | string | null | undefined }),
                [...stars],
            );

            expect(actualFromSet.map((r) => r.name)).toEqual(expectedOrder.map((r) => r.name));
            expect(actualFromArray.map((r) => r.name)).toEqual(expectedOrder.map((r) => r.name));
        }
    });

    it('starredFirst puts theme-matched items first while preserving relative order in both parts', () => {
        const items = [
            { id: 'a', category: 'food', tags: [] as string[] },
            { id: 'b', category: 'education', tags: ['arts.music.guitar'] },
            { id: 'c', category: 'tools', tags: [] as string[] },
            { id: 'd', category: 'general', tags: ['general.hire.sound-hire'] },
            { id: 'e', category: 'arts', tags: ['arts.crafts.pottery'] },
        ];
        const ordered = starredFirst(items, (i) => i, new Set(['music']));
        expect(ordered.map((i) => i.id)).toEqual(['b', 'd', 'a', 'c', 'e']);
        // Original array is untouched.
        expect(items.map((i) => i.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    });

    it('interestsShown returns the 17 categories for non-list input and filters INTERESTS in picker order for a list', () => {
        const catIdsInOrder = INTERESTS.filter((i) => i.category !== undefined).map((i) => i.id);
        expect(catIdsInOrder).toHaveLength(17);

        expect(interestsShown(undefined).map((i) => i.id)).toEqual(catIdsInOrder);
        expect(interestsShown(null).map((i) => i.id)).toEqual(catIdsInOrder);
        expect(interestsShown('music' as unknown as string[]).map((i) => i.id)).toEqual(catIdsInOrder);

        expect(interestsShown(INTEREST_IDS).map((i) => i.id)).toEqual([...EXPECTED_PICKER_ORDER]);
        expect(interestsShown(['unknown', 'general', 'music', 'food', 'music', 'future']).map((i) => i.id)).toEqual([
            'food',
            'music',
            'general',
        ]);
        expect(interestsShown([]).map((i) => i.id)).toEqual([]);
    });

    it('falls back to general for prototype-chain category strings', () => {
        const protoRows: readonly SampleRow[] = [
            { name: 'proto: constructor', category: 'constructor', expected: ['general'] },
            { name: 'proto: trimmed uppercase CONSTRUCTOR', category: '  CONSTRUCTOR  ', expected: ['general'] },
            { name: 'proto: __proto__', category: '__proto__', expected: ['general'] },
            { name: 'proto: toString', category: 'toString', expected: ['general'] },
            { name: 'proto: constructor with matching tag', category: 'constructor', tags: ['arts.music.guitar'], expected: ['music', 'general'] },
        ];

        for (const row of protoRows) {
            const cat = row.category as string;
            const tags = row.tags as readonly string[] | undefined;
            expect(interestsOf(cat, tags), `interestsOf for "${row.name}"`).toEqual([...row.expected]);

            const expectedSet = new Set(row.expected);
            for (const interestId of INTEREST_IDS) {
                expect(
                    isStarred(new Set([interestId]), cat, tags),
                    `cell (${row.name} × ${interestId})`,
                ).toBe(expectedSet.has(interestId));
            }
            expect(isStarred(new Set(), cat, tags), `empty stars for "${row.name}"`).toBe(false);
        }

        const items = [
            { id: 'food', category: 'food' },
            { id: 'ctor', category: 'constructor' },
            { id: 'proto', category: '__proto__' },
        ];
        expect(starredFirst(items, (i) => i, new Set(['general'])).map((i) => i.id)).toEqual([
            'ctor',
            'proto',
            'food',
        ]);
    });
});

describe('one line for starring (sweep-20)', () => {
    it("Home's What are you into? card says core's INTERESTS_WORDS.line (the For You panels' line on both apps), never \"categories\"", () => {
        expect(homeCardType('interests')?.line).toBe(INTERESTS_WORDS.line);
        // Five of the 22 are themes matched by tags, not Market categories.
        expect(INTERESTS.some((i) => i.category === undefined)).toBe(true);
        expect(INTERESTS_WORDS.line).not.toMatch(/categor/i);
    });
});
