import { describe, it, expect } from 'vitest';
import {
    filterPriceOutliers,
    aggregateObservedPrice,
    DEFAULT_PRICING_CATALOG,
    PRICING_CATEGORIES,
    normalizeCategory,
    pricingHintFor,
} from '../pricing-catalog.js';

describe('Pricing Catalog & Utilities (#206)', () => {
    it('contains all valid unified marketplace categories with meta definitions', () => {
        expect(PRICING_CATEGORIES).toHaveLength(17);
        const ids = PRICING_CATEGORIES.map(c => c.id);
        expect(ids).toContain('food');
        expect(ids).toContain('services');
        expect(ids).toContain('tools');
        expect(ids).toContain('labour');
        expect(ids).toContain('mindset');
        expect(ids).toContain('general');
    });

    it('normalizes legacy and compound category strings correctly', () => {
        expect(normalizeCategory('food_produce')).toBe('food');
        expect(normalizeCategory('prepared_meals')).toBe('food');
        expect(normalizeCategory('tools_hardware')).toBe('tools');
        expect(normalizeCategory('skilled_trade')).toBe('services');
        expect(normalizeCategory('tech_digital')).toBe('tech');
        expect(normalizeCategory('housing_space')).toBe('housing');
        expect(normalizeCategory('education_arts')).toBe('education');
        expect(normalizeCategory('kids_baby')).toBe('care');
        expect(normalizeCategory('animals_pet')).toBe('animals');
        expect(normalizeCategory('plants_garden')).toBe('garden');
        expect(normalizeCategory('raw_materials')).toBe('goods');
        expect(normalizeCategory('events_community')).toBe('general');
        expect(normalizeCategory('food')).toBe('food');
        expect(normalizeCategory('unknown_xyz')).toBe('general');
        expect(normalizeCategory(null)).toBe('general');
    });

    it('has well-formed seed items with unique IDs, valid categories, and reasonable prices', () => {
        expect(DEFAULT_PRICING_CATALOG.length).toBeGreaterThan(50);
        const idSet = new Set<string>();
        const categorySet = new Set(PRICING_CATEGORIES.map(c => c.id));

        for (const item of DEFAULT_PRICING_CATALOG) {
            expect(idSet.has(item.id)).toBe(false);
            idSet.add(item.id);

            expect(categorySet.has(item.category)).toBe(true);
            expect(item.name.length).toBeGreaterThan(2);
            expect(item.emoji.length).toBeGreaterThan(0);
            expect(item.priceBeans).toBeGreaterThan(0);
        }
    });

    // A running node keeps the picture it was seeded with, and pricingItemWords only knows one has been replaced if the
    // catalog says so. Changing a picture: add the old one to RETIRED_PRICING_PICTURES (pricing-catalog.ts), then here.
    it('keeps the picture each item shipped with, unless the old one is listed as retired', () => {
        const pinned = [
            'fp-001=🥚 fp-002=🍞 fp-003=🍯 fp-004=🥕 fp-005=🥑 fp-006=🍓 fp-007=🥗 fp-008=🌿 fp-009=🍄 fp-010=🍅',
            'fp-011=🌿 fp-012=🍊 fp-013=🍶 fp-014=🌶️ fp-015=🥔 fp-016=🌰 fp-017=🎃 fp-018=🍎 fp-019=🍇 fp-020=🥒',
            'pm-001=🍲 pm-002=🍕 pm-003=🥧 pm-004=🍰 pm-005=🎂 pm-006=🍱 pm-007=🥘 pm-008=🥟 pm-009=🍞 pm-010=🍪',
            'pm-011=🥘 pm-012=🍵 th-001=⚙️ th-002=🏠 th-003=🚜 th-004=🚿 th-005=🌲 th-006=🌾 th-007=🏗️ th-008=🛒',
            'th-009=🔧 th-010=💦 ls-001=👶 ls-002=🌿 ls-003=✨ ls-004=🔥 ls-005=🏡 ls-006=🌱 ls-007=💧 ls-008=📦',
            'ls-009=🍂 st-001=🚰 st-002=⚡ st-003=🔨 st-004=🚲 st-005=🔪 st-006=👨‍🏭 st-007=⛓️ st-008=🎨 td-001=📱',
            'td-002=💻 td-003=📡 td-004=🖨️ td-005=🌐 td-006=📻 tv-001=🚙 tv-002=🚚 tv-003=🚚 tv-004=🚲 tv-005=🐴',
            'hs-001=🛏️ hs-002=🏕️ hs-003=🏚️ hs-004=🔨 hs-005=🐎 ea-001=🎸 ea-002=🎹 ea-003=📐 ea-004=🌱 ea-005=✂️',
            'ea-006=🎨 hg-001=🍳 hg-002=☕ hg-003=🍯 hg-004=💺 hg-005=👕 rm-002=🌳 kb-001=🚼 kb-002=👕 kb-003=🚂',
            'kb-004=🚲 ap-001=🐔 ap-002=🌾 ap-003=🐕 ap-004=🐝 pg-001=🌱 pg-002=🌳 pg-003=🐛 pg-004=💧 rm-004=🍄',
            'rm-001=🔥 rm-003=🔥 ec-001=🎪 ec-002=🍽️ ec-003=📽️',
        ].join(' ');
        expect(DEFAULT_PRICING_CATALOG.map((i) => `${i.id}=${i.emoji}`).join(' ')).toBe(pinned);
    });

    it('filters out joke prices and unrealistic outliers (>5x baseline)', () => {
        const baseline = 10;
        const prices = [10, 12, 8, 999, -5, 0, 48, 55]; // 999 and 55 (>50) should be dropped
        const filtered = filterPriceOutliers(prices, baseline);
        expect(filtered).toEqual([10, 12, 8, 48]);
    });

    it('aggregates observed prices with confidence levels', () => {
        const baseline = 20;

        // No observations -> returns baseline and low confidence
        const empty = aggregateObservedPrice([], baseline);
        expect(empty.price).toBe(20);
        expect(empty.count).toBe(0);
        expect(empty.confidence).toBe('low');

        // 1 observation -> blended with baseline ((24 + 20) / 2 = 22) + medium confidence
        const single = aggregateObservedPrice([24], baseline);
        expect(single.price).toBe(22);
        expect(single.count).toBe(1);
        expect(single.confidence).toBe('medium');

        // 5 observations -> trimmed mean + high confidence
        const multiple = aggregateObservedPrice([18, 20, 22, 25, 100], baseline); // 100 is >5x (5*20=100) or at limit
        expect(multiple.count).toBe(5);
        expect(multiple.confidence).toBe('high');
        expect(multiple.price).toBeGreaterThan(15);
        expect(multiple.price).toBeLessThan(35);
    });
});

describe('pricingHintFor: the guide on one thing a member names (the Tool shed, T1.2)', () => {
    it('a telling word picks the item, priced by its unit: a ladder is 12 Beans a day', () => {
        expect(pricingHintFor(DEFAULT_PRICING_CATALOG, 'tools', 'Step ladder')).toEqual({ credits: 12, priceType: 'daily' });
        expect(pricingHintFor(DEFAULT_PRICING_CATALOG, 'tools', 'Chainsaw')).toEqual({ credits: 30, priceType: 'daily' });
        expect(pricingHintFor(DEFAULT_PRICING_CATALOG, null, 'pressure washers')).toEqual({ credits: 20, priceType: 'daily' });
    });

    it('a common word alone is no match: a cordless drill is not priced as a cordless saw', () => {
        expect(pricingHintFor(DEFAULT_PRICING_CATALOG, 'tools', 'Cordless drill')).toBeNull();
        expect(pricingHintFor(DEFAULT_PRICING_CATALOG, 'tools', 'hire')).toBeNull();
        expect(pricingHintFor(DEFAULT_PRICING_CATALOG, 'tools', '')).toBeNull();
    });

    it('a tie goes to the item in the same category, then to the first; a broken item is skipped', () => {
        const items = [
            { id: 'a', category: 'goods' as const, emoji: '📦', name: 'Trailer', description: '', priceBeans: 5, unit: 'each' },
            { id: 'b', category: 'transport' as const, emoji: '🚚', name: 'Trailer', description: '', priceBeans: 20, unit: 'day' },
            { id: 'c', category: 'transport' as const, emoji: '🚚', name: 'Trailer', description: '', priceBeans: Number.NaN, unit: 'day' },
        ];
        expect(pricingHintFor(items, 'transport', 'box trailer')).toEqual({ credits: 20, priceType: 'daily' });
        expect(pricingHintFor(items, null, 'box trailer')).toEqual({ credits: 5, priceType: 'fixed' });
        expect(pricingHintFor([items[2]], 'transport', 'trailer')).toBeNull();
    });
});
