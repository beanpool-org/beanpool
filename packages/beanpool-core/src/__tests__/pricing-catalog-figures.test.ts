/**
 * The Pricing Guide's figures, held while its screens are redrawn (design SM8: by category): every item with its category,
 * price, unit, picture and words, and the node's default config, as they stood before. A deliberate price change edits
 * fixtures/pricing-catalog-figures.json in the same commit.
 */
import { describe, it, expect } from 'vitest';
import { DEFAULT_PRICING_CATALOG, DEFAULT_PRICING_CONFIG } from '../pricing-catalog.js';
import before from './fixtures/pricing-catalog-figures.json';

describe('the Pricing Guide\'s items and figures', () => {
    it('are the ones recorded: no item added, dropped, moved or repriced', () => {
        expect(DEFAULT_PRICING_CATALOG.map((i) => [i.id, i.category, i.priceBeans, i.unit ?? null, i.emoji, i.name, i.description, i.seasonalityHint ?? null]))
            .toEqual(before.items);
        expect(DEFAULT_PRICING_CONFIG).toEqual(before.config);
    });
});
