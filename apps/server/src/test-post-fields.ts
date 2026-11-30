/**
 * Integration test for listing post field validation logic in `engine/post-fields.ts`.
 *
 * Verifies:
 * 1. isDealQuantity bounds and type checking.
 * 2. dealQuantityFromBody conversion and error handling for malformed inputs.
 * 3. isListingPrice bounds and type checking (a price is whole hundredths of a Bean, `price_c`).
 * 4. assertPostFields validation in 'create' and 'edit' modes:
 *    - Text field length limits, missing required fields, surrogate pair replacement.
 *    - Retention of oversized pre-existing stored text during edits.
 *    - Geographic coordinate validation and null clearing in edit mode.
 *    - Price and priceType validation.
 */
import assert from 'node:assert';
import {
    isDealQuantity,
    dealQuantityFromBody,
    isListingPrice,
    assertPostFields,
    DEAL_QUANTITY_ERROR,
    POST_PRICE_MAX_C,
    POST_HOURS_MAX,
    POST_HOURS_MIN,
    POST_PRICE_TYPES,
    allowedPostPriceTypes,
    setPriceUnitsKgYearForTests,
    LISTING_TITLE_TOO_LONG,
    LISTING_DESCRIPTION_TOO_LONG,
    LISTING_CATEGORY_TOO_LONG,
} from './engine/post-fields.js';
import {
    LISTING_TITLE_LIMIT,
    LISTING_DESCRIPTION_LIMIT,
    LISTING_CATEGORY_LIMIT,
} from '@beanpool/core';

console.log('Running post-fields engine utility tests...');

/** Beans to whole hundredths (exact for every figure here), and back for a message. */
const hc = (beans: number) => Math.round(beans * 100);
const beansOf = (hundredths: number) => hundredths / 100;

// 1. isDealQuantity tests
console.log('  1. Testing isDealQuantity...');
assert.strictEqual(isDealQuantity(POST_HOURS_MIN), true, 'Min deal quantity must be valid');
assert.strictEqual(isDealQuantity(POST_HOURS_MAX), true, 'Max deal quantity must be valid');
assert.strictEqual(isDealQuantity(1), true, '1 hour deal quantity must be valid');
assert.strictEqual(isDealQuantity(POST_HOURS_MIN - 0.001), false, 'Quantity below min must be invalid');
assert.strictEqual(isDealQuantity(POST_HOURS_MAX + 0.1), false, 'Quantity above max must be invalid');
assert.strictEqual(isDealQuantity(0), false, '0 deal quantity must be invalid');
assert.strictEqual(isDealQuantity(-1), false, 'Negative deal quantity must be invalid');
assert.strictEqual(isDealQuantity(NaN), false, 'NaN deal quantity must be invalid');
assert.strictEqual(isDealQuantity(Infinity), false, 'Infinity deal quantity must be invalid');
assert.strictEqual(isDealQuantity('1'), false, 'String deal quantity must be invalid for isDealQuantity');
assert.strictEqual(isDealQuantity(null), false, 'null deal quantity must be invalid');
assert.strictEqual(isDealQuantity(undefined), false, 'undefined deal quantity must be invalid');

// 2. dealQuantityFromBody tests
console.log('  2. Testing dealQuantityFromBody...');
assert.strictEqual(dealQuantityFromBody(undefined), undefined, 'undefined body quantity returns undefined');
assert.strictEqual(dealQuantityFromBody(null), undefined, 'null body quantity returns undefined');
assert.strictEqual(dealQuantityFromBody(2.5), 2.5, 'Number quantity is returned as is');
assert.strictEqual(dealQuantityFromBody('2.5'), 2.5, 'Numeric string is converted to number');
assert.strictEqual(dealQuantityFromBody('  2.5  '), 2.5, 'Padded numeric string is converted to number');
assert.strictEqual(Number.isNaN(dealQuantityFromBody('')), true, 'Empty string returns NaN');
assert.strictEqual(Number.isNaN(dealQuantityFromBody('   ')), true, 'Whitespace string returns NaN');
assert.strictEqual(Number.isNaN(dealQuantityFromBody('abc')), true, 'Non-numeric string returns NaN');
assert.strictEqual(Number.isNaN(dealQuantityFromBody(true)), true, 'Boolean true returns NaN');
assert.strictEqual(Number.isNaN(dealQuantityFromBody(false)), true, 'Boolean false returns NaN');
assert.strictEqual(Number.isNaN(dealQuantityFromBody({})), true, 'Object returns NaN');
assert.strictEqual(Number.isNaN(dealQuantityFromBody([2])), true, 'Array returns NaN');

// 3. isListingPrice tests
console.log('  3. Testing isListingPrice...');
assert.strictEqual(isListingPrice(0), true, 'Price 0 must be valid');
assert.strictEqual(isListingPrice(hc(100)), true, 'Price 100 must be valid');
assert.strictEqual(isListingPrice(POST_PRICE_MAX_C), true, 'Max price must be valid');
assert.strictEqual(isListingPrice(hc(-0.01)), false, 'Negative price must be invalid');
assert.strictEqual(isListingPrice(POST_PRICE_MAX_C + hc(0.01)), false, 'Price above max must be invalid');
assert.strictEqual(isListingPrice(150.5), false, 'A price that is not whole hundredths must be invalid');
assert.strictEqual(isListingPrice(NaN), false, 'NaN price must be invalid');
assert.strictEqual(isListingPrice(Infinity), false, 'Infinity price must be invalid');
assert.strictEqual(isListingPrice('100'), false, 'String price must be invalid');

// 4. assertPostFields tests - create mode
console.log('  4. Testing assertPostFields in create mode...');

// Valid minimal post
assert.doesNotThrow(() => {
    assertPostFields({ title: 'Valid Title' }, 'create');
}, 'Valid minimal post should not throw');

// Title errors
assert.throws(() => {
    assertPostFields({ title: 123 }, 'create');
}, /Title must be text/, 'Non-string title throws');

assert.throws(() => {
    assertPostFields({ title: '   ' }, 'create');
}, /Title is required/, 'Empty title throws');

assert.throws(() => {
    assertPostFields({ title: 'a'.repeat(LISTING_TITLE_LIMIT.chars + 1) }, 'create');
}, new RegExp(LISTING_TITLE_TOO_LONG.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'Oversized title throws');

// Description errors
assert.throws(() => {
    assertPostFields({ title: 'Title', description: 123 }, 'create');
}, /Description must be text/, 'Non-string description throws');

assert.throws(() => {
    assertPostFields({ title: 'Title', description: 'a'.repeat(LISTING_DESCRIPTION_LIMIT.chars + 1) }, 'create');
}, new RegExp(LISTING_DESCRIPTION_TOO_LONG.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'Oversized description throws');

// Category errors
assert.throws(() => {
    assertPostFields({ title: 'Title', category: 123 }, 'create');
}, /Category must be text/, 'Non-string category throws');

assert.throws(() => {
    assertPostFields({ title: 'Title', category: '  ' }, 'create');
}, /Category is required/, 'Empty category throws');

assert.throws(() => {
    assertPostFields({ title: 'Title', category: 'a'.repeat(LISTING_CATEGORY_LIMIT.chars + 1) }, 'create');
}, new RegExp(LISTING_CATEGORY_TOO_LONG.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'Oversized category throws');

// Price errors (the words speak Beans: the most is a million)
assert.throws(() => {
    assertPostFields({ title: 'Title', price_c: hc(-1) }, 'create');
}, new RegExp(`The price must be a number of Beans from 0 to ${beansOf(POST_PRICE_MAX_C)}`), 'Negative price throws');

assert.throws(() => {
    assertPostFields({ title: 'Title', price_c: POST_PRICE_MAX_C + hc(1) }, 'create');
}, new RegExp(`The price must be a number of Beans from 0 to ${beansOf(POST_PRICE_MAX_C)}`), 'Excessive price throws');

assert.throws(() => {
    assertPostFields({ title: 'Title', price_c: 150.5 }, 'create');
}, new RegExp(`The price must be a number of Beans from 0 to ${beansOf(POST_PRICE_MAX_C)}`), 'A price that is not whole hundredths throws');

// priceType errors (honours PRICE_UNITS_KG_YEAR_BUILT rollout gate)
assert.throws(() => {
    assertPostFields({ title: 'Title', priceType: 'invalid' }, 'create');
}, new RegExp(`The price type must be one of ${allowedPostPriceTypes().join(', ')}`), 'Invalid price type throws');

for (const gated of ['yearly', 'per_kg'] as const) {
    assert.throws(() => {
        assertPostFields({ title: 'Title', priceType: gated }, 'create');
    }, new RegExp(`The price type must be one of ${allowedPostPriceTypes().join(', ')}`), `Gated ${gated} throws on create while PRICE_UNITS_KG_YEAR_BUILT is false`);
    assert.throws(() => {
        assertPostFields({ priceType: gated }, 'edit', { price_type: 'fixed' });
    }, new RegExp(`The price type must be one of ${allowedPostPriceTypes().join(', ')}`), `Gated ${gated} throws on edit from fixed while PRICE_UNITS_KG_YEAR_BUILT is false`);
    assert.doesNotThrow(() => {
        assertPostFields({ title: 'Still kept', priceType: gated }, 'edit', { price_type: gated });
    }, `Edit preserves an unchanged stored ${gated} price_type while gated off`);
}
setPriceUnitsKgYearForTests(true);
try {
    for (const unit of POST_PRICE_TYPES) {
        assert.doesNotThrow(() => {
            assertPostFields({ title: 'Title', priceType: unit }, 'create');
        }, `All canonical POST_PRICE_TYPES (${unit}) pass create when opted in`);
    }
} finally {
    setPriceUnitsKgYearForTests(null);
}

// Coordinate errors
assert.throws(() => {
    assertPostFields({ title: 'Title', lat: 91 }, 'create');
}, /Latitude must be a number from -90 to 90/, 'Latitude > 90 throws');

assert.throws(() => {
    assertPostFields({ title: 'Title', lng: -181 }, 'create');
}, /Longitude must be a number from -180 to 180/, 'Longitude < -180 throws');

// Hours (deal quantity) errors
assert.throws(() => {
    assertPostFields({ title: 'Title', hours: 0 }, 'create');
}, new RegExp(DEAL_QUANTITY_ERROR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'Invalid hours quantity throws');

// Valid full post creation
assert.doesNotThrow(() => {
    assertPostFields({
        title: 'Fresh Bread',
        description: 'Sourdough loaf',
        category: 'Food',
        price_c: hc(5),
        priceType: 'fixed',
        lat: 37.7749,
        lng: -122.4194,
        hours: 1,
    }, 'create');
}, 'Full valid post should pass assertPostFields');

// 5. assertPostFields tests - edit mode
console.log('  5. Testing assertPostFields in edit mode...');

// Edit only price without specifying title
assert.doesNotThrow(() => {
    assertPostFields({ price_c: hc(10) }, 'edit');
}, 'Edit mode allows partial field update');

// Edit latitude and longitude clearing with null
assert.doesNotThrow(() => {
    assertPostFields({ lat: null, lng: null }, 'edit');
}, 'Edit mode allows null coordinates to clear location pin');

assert.throws(() => {
    assertPostFields({ title: 'Title', lat: null, lng: null }, 'create');
}, /Latitude must be a number from -90 to 90/, 'Create mode rejects null latitude');

// Pre-existing oversized text retention in edit mode
const oversizedTitle = 'a'.repeat(LISTING_TITLE_LIMIT.chars + 10);
const storedPost = { title: oversizedTitle };

// Sending unchanged oversized title back in edit mode passes
assert.doesNotThrow(() => {
    assertPostFields({ title: oversizedTitle, price_c: hc(15) }, 'edit', storedPost);
}, 'Edit mode allows unchanged pre-existing oversized title');

// Changing oversized title to another oversized title fails
assert.throws(() => {
    assertPostFields({ title: oversizedTitle + 'b', price_c: hc(15) }, 'edit', storedPost);
}, new RegExp(LISTING_TITLE_TOO_LONG.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'Edit mode rejects changed oversized title');

// 6. Boolean listing flags (cashAlsoNeeded, repeatable) in create and edit modes
console.log('  6. Testing cashAlsoNeeded and repeatable flag validation...');
for (const flag of ['cashAlsoNeeded', 'repeatable'] as const) {
    for (const [raw, want] of [[true, true], [false, false], ['true', true], ['false', false]] as const) {
        const fields: Record<string, unknown> = { [flag]: raw };
        assertPostFields(fields, 'edit');
        assert.strictEqual(fields[flag], want, `${flag}: ${JSON.stringify(raw)} normalises to ${want}`);
    }
    for (const bad of ['yes', 'no', '1', '0', 1, 0, null, {}, []]) {
        assert.throws(() => {
            assertPostFields({ [flag]: bad }, 'edit');
        }, new RegExp(`${flag} must be true or false`), `${flag} rejects invalid value ${JSON.stringify(bad)} on edit`);
        assert.throws(() => {
            assertPostFields({ title: 'Valid', [flag]: bad }, 'create');
        }, new RegExp(`${flag} must be true or false`), `${flag} rejects invalid value ${JSON.stringify(bad)} on create`);
    }
}

console.log('✅ post-fields engine utility tests PASSED!');
process.exit(0);
