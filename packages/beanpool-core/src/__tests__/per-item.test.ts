/**
 * Per-item prices, core (DESIGN-per-item-price-fable.md §9 "Core": amounts, lotOffered, the fee figures, every word in
 * en/ru/fr/pt/es with one and many). Rob's panels: 300 Beans each, 20 of them, or all 20 for 5,500. Each check names the change
 * that turns it red.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    EACH, ITEM_COUNT_MAX, ITEM_TAKE_UP_REFUSALS, NOT_PER_ITEM, isItemCount, isUnitsLeft, itemColumnsRefusal, itemStockRefusal, itemTakeUpOf,
    itemTakeUpRefusalText, itemTotal, itemsAmount, lotOffered, lotPriceIn, lotSaving, PER_ITEM_REFUSALS, perItemCard, perItemLine, perItemLines,
    perItemOf, perItemOffered, perItemRefusalText, sellerReceives, splitBeansSign, type PerItemListing,
} from '../per-item';
import { feeOf, formatHundredths } from '../hundredths';
import { beansPriceWords, copyPriceLine, copyPriceOf, copyPriceText } from '../event-copy';
import { decimalMarkOf } from '../amount-input';
import { LANGS, formatCount, setLanguage, wordsFor, type Catalog } from '../words';

const c = (beans: number) => Math.round(beans * 100);
const panels = (unitsLeft: number, lot: { units: number; beans: number } | null = { units: 20, beans: 5500 }): PerItemListing =>
    ({ priceType: EACH, price_c: c(300), unitsLeft, lot: lot ? { units: lot.units, price_c: c(lot.beans) } : null });

afterEach(() => setLanguage('en'));

const CATALOG_DIR = join(__dirname, '..', '..', 'words');
const catalogOf = (lang: string): Catalog[] => {
    try { return [JSON.parse(readFileSync(join(CATALOG_DIR, `${lang}.json`), 'utf8')) as Catalog]; } catch { return []; }
};

describe('a count is a whole number from 1 to 9,999, never rounded', () => {
    it('takes 1 and 9,999 and refuses everything else at the door (red if isItemCount rounds or reads a string)', () => {
        expect(isItemCount(1)).toBe(true);
        expect(isItemCount(ITEM_COUNT_MAX)).toBe(true);
        for (const bad of [0, -1, 2.5, '3', Infinity, NaN, 10_000, null, undefined, [3], { n: 3 }]) expect(isItemCount(bad)).toBe(false);
        // A stored count may be 0 (all taken for now); a seller's never is.
        expect(isUnitsLeft(0)).toBe(true);
        expect(isUnitsLeft(-1) || isUnitsLeft(10_000) || isUnitsLeft(1.5)).toBe(false);
    });
});

describe('lotOffered: the price for all is on offer exactly while that many are left', () => {
    it('20 left with a price for 20: on (red if the count compare is dropped)', () => {
        expect(lotOffered(panels(20))).toBe(true);
    });
    it('one taken singly: off; the deal cancelled: on again (red if the lot stays "for all that is left")', () => {
        expect(lotOffered(panels(19))).toBe(false);
        expect(lotOffered(panels(0))).toBe(false);
        expect(lotOffered(panels(20))).toBe(true);
    });
    it('no lot, another unit, or a lot for fewer than 2: off', () => {
        expect(lotOffered(panels(20, null))).toBe(false);
        expect(lotOffered({ ...panels(20), priceType: 'fixed' })).toBe(false);
        expect(lotOffered({ priceType: EACH, price_c: c(300), unitsLeft: 1, lot: { units: 1, price_c: c(200) } })).toBe(false);
        expect(lotOffered(null)).toBe(false);
    });
});

describe('amounts: exact integers, the price for all only while it is on offer', () => {
    it('3 of 20 at 300 is 900; all 20 is 5,500 (red if itemTotal pays the lot when it is off, or more than are left)', () => {
        expect(itemTotal(panels(20), { option: 'each', n: 3 })).toBe(c(900));
        expect(itemTotal(panels(20), { option: 'lot' })).toBe(c(5500));
        expect(itemTotal(panels(19), { option: 'lot' })).toBeNull();
        expect(itemTotal(panels(2), { option: 'each', n: 3 })).toBeNull();
        expect(itemTotal(panels(20), { option: 'each', n: 2.5 })).toBeNull();
        expect(itemTotal({ ...panels(20), priceType: 'hourly' }, { option: 'each', n: 3 })).toBeNull();
        // The largest: a million Beans each, 9,999 of them, exact.
        expect(itemsAmount(c(1_000_000), ITEM_COUNT_MAX)).toBe(c(1_000_000) * ITEM_COUNT_MAX);
    });
    it('the saving is one by one less the price for all: 6,000 − 5,500 = 500, and 0 when they are the same', () => {
        expect(lotSaving(panels(20))).toBe(c(500));
        expect(lotSaving(panels(17))).toBeNull();
        expect(lotSaving(panels(20, { units: 20, beans: 6000 }))).toBe(0);
    });
    it("the design's fee figures: 900 → 13.50 and 886.50; 5,500 → 82.50 and 5,417.50; 300 → 295.50 (red if the fee rounds twice)", () => {
        expect([feeOf(c(900)), sellerReceives(c(900))]).toEqual([c(13.5), c(886.5)]);
        expect([feeOf(c(5500)), sellerReceives(c(5500))]).toEqual([c(82.5), c(5417.5)]);
        expect(sellerReceives(c(300))).toBe(c(295.5));
    });
});

describe('the rules on the three columns, as they will be stored (create and edit alike)', () => {
    const cols = (units_left: number | null, lot_price_c: number | null, lot_units: number | null) => ({ units_left, lot_price_c, lot_units });
    it('a count alone, and a count with a price for all of them for exactly that many, hold', () => {
        expect(itemColumnsRefusal(c(300), cols(20, null, null))).toBeNull();
        expect(itemColumnsRefusal(c(300), cols(20, c(5500), 20))).toBeNull();
        // Bound to a number no longer left (17 now): kept, and it holds while it is less than 20 one by one.
        expect(itemColumnsRefusal(c(300), cols(17, c(5500), 20))).toBeNull();
    });
    it('the price for all must not be more than one by one; the same is allowed (Marty 16 Nov; red if <= becomes <)', () => {
        expect(itemColumnsRefusal(c(300), cols(20, c(6000), 20))).toBeNull();
        expect(itemColumnsRefusal(c(300), cols(20, c(6000.01), 20))).toEqual({ code: 'lot_not_less', count: 20, total_c: c(6000) });
        expect(itemColumnsRefusal(c(300), cols(20, c(5999.99), 20))).toBeNull();
        // The price for one lowered under a kept price for all: refused, never a lot that costs more than one by one.
        expect(itemColumnsRefusal(c(200), cols(20, c(5500), 20))?.code).toBe('lot_not_less');
        // A free listing has no price for all.
        expect(itemColumnsRefusal(0, cols(20, c(1), 20))?.code).toBe('lot_not_less');
    });
    it('a price for all needs 2 or more, set together with its number, and a count is 0 to 9,999', () => {
        expect(itemColumnsRefusal(c(300), cols(1, c(200), 1))?.code).toBe('lot_needs_two');
        expect(itemColumnsRefusal(c(300), cols(20, c(5500), null))?.code).toBe('lot_needs_two');
        expect(itemColumnsRefusal(c(300), cols(20, null, 20))?.code).toBe('lot_price_refused');
        expect(itemColumnsRefusal(c(300), cols(10_000, null, null))?.code).toBe('units_refused');
        expect(itemColumnsRefusal(c(300), { ...NOT_PER_ITEM })?.code).toBe('units_refused');
    });
    it('a price for all as sent: { price_c } in whole hundredths above 0, or none; anything else refused, never rounded', () => {
        expect(lotPriceIn({ price_c: c(5500) })).toEqual({ ok: true, price_c: c(5500) });
        expect(lotPriceIn(null)).toEqual({ ok: true, price_c: null });
        expect(lotPriceIn(undefined)).toEqual({ ok: true, price_c: null });
        for (const bad of [{ price_c: 0 }, { price_c: -100 }, { price_c: 5.5 }, { price_c: '5500' }, 5500, [5500], {}]) expect(lotPriceIn(bad).ok).toBe(false);
    });
    it("the features answer: offered only where it says perItem: true (red if absent reads as on)", () => {
        expect(perItemOffered({ perItem: true })).toBe(true);
        expect(perItemOffered({})).toBe(false);
        expect(perItemOffered({ perItem: 'true' })).toBe(false);
        expect(perItemOffered(null)).toBe(false);
    });
});

describe('the words, in English', () => {
    it('the card line: three whole phrases, the price for all only while it is on offer (§2.1)', () => {
        expect(perItemLine(panels(20))).toBe('300 Beans each · 20 left · or all for 5,500');
        expect(perItemLine(panels(19))).toBe('300 Beans each · 19 left');
        expect(perItemLine(panels(0))).toBe('300 Beans each · All taken for now');
        expect(perItemLine({ ...panels(0), status: 'completed' })).toBe('300 Beans each · Sold out');
        expect(perItemLine({ priceType: EACH, price_c: 0, unitsLeft: 20, lot: null })).toBe('Free · 20 left');
        expect(perItemLine({ priceType: 'fixed', price_c: c(300) })).toBeNull();
    });
    it("the buyer's box and the seller's lines say the design's figures (§2.2-§2.4)", () => {
        expect(perItemLines.timesEquals(3, c(300))).toBe('3 × 300 = 900 Beans');
        expect(perItemLines.intoTrust(c(900), 'Rob')).toBe('900 Beans are held in trust now. Rob gets 886.50 when you release them. The 1.5% market fee goes to the Commons.');
        expect(perItemLines.intoTrust(c(5500), 'Rob')).toBe('5,500 Beans are held in trust now. Rob gets 5,417.50 when you release them. The 1.5% market fee goes to the Commons.');
        expect(perItemLines.allCountFor(20, c(5500))).toBe('All 20 for 5,500 Beans');
        expect(perItemLines.lessOneByOne(c(500))).toBe('500 less than one by one');
        expect(perItemLines.feeLine(c(300), c(5500))).toBe('After the 1.5% market fee you get 295.50 Beans for each one, or 5,417.50 Beans for all of them.');
        expect(perItemLines.lotGood(20, c(5500), c(300))).toBe('All 20 for 5,500 Beans. One by one they come to 6,000.');
        expect(perItemLines.lotMore(20, c(300))).toBe("One by one, 20 come to 6,000 Beans. A price for all of them can't be more than that.");
        expect(perItemLines.dealTitle('each', 3, 'Solar Panels')).toBe('3 × Solar Panels');
        expect(perItemLines.dealTitle('lot', 20, 'Solar Panels')).toBe('All 20 × Solar Panels');
        expect(perItemLines.pushTook('each', 'Dana', 3, 'Solar Panels', c(900))).toBe('Dana took 3 of "Solar Panels". 900 Beans are held in trust.');
        // Each one free: nothing is held, so nothing is said to be.
        expect(perItemLines.pushTook('each', 'Dana', 3, 'Seed trays', c(0))).toBe('Dana took 3 of "Seed trays". It is free, so no Beans move.');
        expect(perItemLines.youTookUp('lot', 20, '11 Nov', c(5500))).toBe('✅ You took up all 20 on 11 Nov · 5,500 Beans held in trust');
    });
    it('one and many read differently where English does (red if tn is given the wrong count)', () => {
        expect(perItemLines.heldNotCounted(1)).toBe('1 is held for a buyer now. It is not counted here.');
        expect(perItemLines.heldNotCounted(3)).toBe('3 are held for buyers now. They are not counted here.');
        expect(perItemRefusalText({ code: 'units_changed', count: 1 })).toBe('Someone took some while you were editing. There is 1 left now. Check the number and save again.');
        expect(perItemRefusalText({ code: 'units_changed', count: 17 })).toBe('Someone took some while you were editing. There are 17 left now. Check the number and save again.');
    });
    it('every refusal has its sentence, and the node writes them in English whatever the active language', () => {
        const en = wordsFor('en');
        setLanguage('fr');
        expect(PER_ITEM_REFUSALS.length).toBe(7);
        for (const code of PER_ITEM_REFUSALS) {
            const text = perItemRefusalText({ code, count: 20, total_c: c(6000) }, en);
            expect(text.length).toBeGreaterThan(10);
            expect(text).not.toMatch(/[{}]/);
        }
        expect(perItemRefusalText({ code: 'lot_not_less', count: 20, total_c: c(6000) }, en)).toBe("One by one, 20 come to 6,000 Beans. A price for all of them can't be more than that.");
    });
});

describe('the price for all against one by one, over every case (Marty 16 Nov: "10 each or 10 for 100 should be okay, as long as it\'s not 10 for 120")', () => {
    // (price for one, count, price for all) -> the refusal code, or null when it is taken. Below and equal are taken; above is
    // refused with the count and the total one by one; a count of 1 has no price for all; a Free listing has none either.
    const ROWS: readonly { name: string; price: number; count: number; lot: number; refused: string | null }[] = [
        { name: '10 each, 10 for 90 (below)', price: 10, count: 10, lot: 90, refused: null },
        { name: '10 each, 10 for 100 (equal)', price: 10, count: 10, lot: 100, refused: null },
        { name: '10 each, 10 for 100.01 (a hundredth above)', price: 10, count: 10, lot: 100.01, refused: 'lot_not_less' },
        { name: '10 each, 10 for 120 (above)', price: 10, count: 10, lot: 120, refused: 'lot_not_less' },
        { name: '0.01 each, 2 for 0.02 (equal at the smallest)', price: 0.01, count: 2, lot: 0.02, refused: null },
        { name: '300 each, 20 for 6,000 (equal)', price: 300, count: 20, lot: 6000, refused: null },
        { name: 'count 1, a price for all below', price: 10, count: 1, lot: 5, refused: 'lot_needs_two' },
        { name: 'count 1, a price for all equal', price: 10, count: 1, lot: 10, refused: 'lot_needs_two' },
        { name: 'Free, any price for all', price: 0, count: 10, lot: 0.01, refused: 'lot_not_less' },
    ];
    for (const row of ROWS) {
        it(`${row.name}: ${row.refused ?? 'taken'}`, () => {
            const r = itemColumnsRefusal(c(row.price), { units_left: row.count, lot_price_c: c(row.lot), lot_units: row.count });
            expect(r?.code ?? null).toBe(row.refused);
            if (row.refused === 'lot_not_less') expect(r).toEqual({ code: 'lot_not_less', count: row.count, total_c: c(row.price * row.count) });
        });
    }
    it('at the same price, the price for all is on offer, its total is that figure, and its saving is 0 (never "0 less")', () => {
        const same: PerItemListing = { priceType: EACH, price_c: c(10), unitsLeft: 10, lot: { units: 10, price_c: c(100) } };
        expect(lotOffered(same)).toBe(true);
        expect(itemTotal(same, { option: 'lot' })).toBe(c(100));
        expect(itemTotal(same, { option: 'each', n: 10 })).toBe(c(100));
        expect(lotSaving(same)).toBe(0);
        expect(itemTakeUpOf(same, { n: 10, option: 'lot', expect_c: c(100) })).toEqual({ ok: true, take: { option: 'lot', n: 10, amount_c: c(100) } });
        expect(perItemCard(same)?.orAll).toBe('or all for 100 Beans');
    });
});

describe('the take-up (slice P1, design §4.1): a number of them or all of them, at the total the buyer saw', () => {
    const took = (p: PerItemListing, take: Parameters<typeof itemTakeUpOf>[1]) => itemTakeUpOf(p, take);
    it('3 of 20 at 300 is 900 Beans into trust; all 20 is the price for all, 5,500 (red if the amount reads anything but the listing)', () => {
        expect(took(panels(20), { option: 'each', n: 3, expect_c: c(900) })).toEqual({ ok: true, take: { option: 'each', n: 3, amount_c: c(900) } });
        expect(took(panels(20), { option: 'lot', n: 20, expect_c: c(5500) })).toEqual({ ok: true, take: { option: 'lot', n: 20, amount_c: c(5500) } });
        // A free one: 0 Beans, as any free deal.
        expect(took({ priceType: EACH, price_c: 0, unitsLeft: 12 }, { option: 'each', n: 4, expect_c: 0 })).toEqual({ ok: true, take: { option: 'each', n: 4, amount_c: 0 } });
    });
    it('an app from before sends no way and no total: refused price_changed, so it can never take one up by accident', () => {
        expect(took(panels(20), { n: 3 })).toEqual({ ok: false, refusal: { code: 'price_changed' } });
        expect(took(panels(20), { n: 3, option: 'each' })).toEqual({ ok: false, refusal: { code: 'price_changed' } });
        expect(took(panels(20), { n: 3, expect_c: c(900) })).toEqual({ ok: false, refusal: { code: 'price_changed' } });
        expect(took(panels(20), { n: 3, option: 'some', expect_c: c(900) })).toEqual({ ok: false, refusal: { code: 'price_changed' } });
    });
    it('a total other than what the listing comes to is refused (red if expect_c is not compared, or compared loosely)', () => {
        for (const expect_c of [c(899.99), c(901), '90000', c(300), c(6000)]) {
            expect(took(panels(20), { option: 'each', n: 3, expect_c })).toEqual({ ok: false, refusal: { code: 'price_changed' } });
        }
        expect(took(panels(20), { option: 'lot', n: 20, expect_c: c(6000) })).toEqual({ ok: false, refusal: { code: 'price_changed' } });
    });
    it('whole numbers only, 1 to 9,999: 2.5, 0, −1, "3", Infinity, 10,000 refused count_refused, never rounded', () => {
        for (const n of [2.5, 0, -1, '3', Infinity, NaN, 10_000, null, undefined, [3]]) {
            expect(took(panels(20), { option: 'each', n, expect_c: c(900) })).toEqual({ ok: false, refusal: { code: 'count_refused' } });
        }
    });
    it('all of them with no price for all set: lot_gone; a listing not priced for each one: price_changed', () => {
        expect(took(panels(20, null), { option: 'lot', n: 20, expect_c: c(5500) })).toEqual({ ok: false, refusal: { code: 'lot_gone' } });
        expect(took({ ...panels(20), priceType: 'fixed' }, { option: 'each', n: 3, expect_c: c(900) })).toEqual({ ok: false, refusal: { code: 'price_changed' } });
    });
    it('still there: none left, fewer than asked, the price for all off or for another number (red if a case passes)', () => {
        expect(itemStockRefusal(panels(20), { option: 'each', n: 20 })).toBeNull();
        expect(itemStockRefusal(panels(20), { option: 'lot', n: 20 })).toBeNull();
        expect(itemStockRefusal(panels(0), { option: 'each', n: 1 })).toEqual({ code: 'units_gone', count: 0 });
        expect(itemStockRefusal(panels(0), { option: 'lot', n: 20 })).toEqual({ code: 'units_gone', count: 0 });
        expect(itemStockRefusal(panels(2), { option: 'each', n: 3 })).toEqual({ code: 'units_gone', count: 2 });
        expect(itemStockRefusal(panels(19), { option: 'lot', n: 20 })).toEqual({ code: 'lot_gone' });
        expect(itemStockRefusal(panels(18, { units: 18, beans: 5000 }), { option: 'lot', n: 20 })).toEqual({ code: 'lot_gone' });
        expect(itemStockRefusal(panels(19), { option: 'each', n: 19 })).toBeNull();
    });
    it("every refusal has its sentence, the design's words, English on the node whatever the active language", () => {
        const en = wordsFor('en');
        setLanguage('fr');
        expect(ITEM_TAKE_UP_REFUSALS.length).toBe(6);
        for (const code of ITEM_TAKE_UP_REFUSALS) {
            const text = itemTakeUpRefusalText({ code, count: 3 }, en);
            expect(text.length).toBeGreaterThan(10);
            expect(text).not.toMatch(/[{}]/);
        }
        expect(itemTakeUpRefusalText({ code: 'units_gone', count: 2 }, en)).toBe('Only 2 left now. Choose 2 or fewer.');
        expect(itemTakeUpRefusalText({ code: 'units_gone', count: 0 }, en)).toBe('They have all been taken up.');
        expect(itemTakeUpRefusalText({ code: 'lot_gone' }, en)).toBe('One has just been taken, so the price for all of them is off. You can still take what is left one by one.');
        expect(itemTakeUpRefusalText({ code: 'price_changed' }, en)).toBe('The price changed while you were looking. Check it and try again.');
        expect(itemTakeUpRefusalText({ code: 'count_refused' }, en)).toBe('Choose a whole number, 1 or more.');
        expect(itemTakeUpRefusalText({ code: 'deal_count_fixed', count: 3 }, en)).toBe('This deal is for 3. To change the number, cancel it and take it up again.');
        expect(itemTakeUpRefusalText({ code: 'each_accept_only' }, en)).toBe('This is taken up in one step: tap Accept Offer and choose how many.');
    });
});

describe('a copy on global says the price for one only (§6, the copy per)', () => {
    it("'each' is read back and said as the card says it (red if copyPriceOf drops the unit)", () => {
        expect(copyPriceOf(copyPriceText({ price_c: c(300), per: 'each' }))).toEqual({ price_c: c(300), per: 'each' });
        expect(beansPriceWords({ price_c: c(300), per: 'each' })).toBe('300 Beans each');
        const from = { host: 'byron.example', postId: null, name: 'Byron', url: 'https://byron.example', door: 'ask' as const };
        expect(copyPriceLine({ from, price: { price_c: c(300), per: 'each' } })).toBe("300 Beans each in Byron · You can't buy or take this until Byron welcomes you.");
        expect(copyPriceOf('30000 dozen')).toBeNull();
    });
});

describe('every sentence, in en/ru/fr/pt/es, with one and with many (§9 Core)', () => {
    // Every line, with a count or a figure of one and of many. Red when a line is added without a case here.
    const say: Record<keyof typeof perItemLines, (n: number) => string> = {
        each: (n) => perItemLines.each(c(n)), left: (n) => perItemLines.left(n), orAllFor: (n) => perItemLines.orAllFor(c(n)),
        allTakenForNow: () => perItemLines.allTakenForNow(), soldOut: () => perItemLines.soldOut(),
        eachShort: (n) => perItemLines.eachShort(c(n)), orAllForShort: (n) => perItemLines.orAllForShort(c(n)),
        allShort: (n) => perItemLines.allShort(c(n)), leftChip: (n) => perItemLines.leftChip(n),
        orAllCountFor: (n) => perItemLines.orAllCountFor(n, c(n)), howMany: () => perItemLines.howMany(), chooseHowMany: () => perItemLines.chooseHowMany(),
        allCountFor: (n) => perItemLines.allCountFor(n, c(n)), lessOneByOne: (n) => perItemLines.lessOneByOne(c(n)),
        timesEquals: (n) => perItemLines.timesEquals(n, c(1)), intoTrust: (n) => perItemLines.intoTrust(c(n), 'Rob'),
        onlyLeft: (n) => perItemLines.onlyLeft(n), allTakenUp: () => perItemLines.allTakenUp(), lotGone: () => perItemLines.lotGone(),
        priceChanged: () => perItemLines.priceChanged(), wholeNumber: () => perItemLines.wholeNumber(), eachAcceptOnly: () => perItemLines.eachAcceptOnly(),
        youTookUp: (n) => `${perItemLines.youTookUp('each', n, '11 Nov', c(n))} ${perItemLines.youTookUp('lot', n, '11 Nov', c(n))}`,
        heldForBuyers: (n) => perItemLines.heldForBuyers(n),
        dealRow: (n) => `${perItemLines.dealRow('each', 'Dana', n, c(n), '11 Nov')} ${perItemLines.dealRow('lot', 'Dana', n, c(n), '11 Nov')}`,
        dealTitle: (n) => `${perItemLines.dealTitle('each', n, 'Panels')} ${perItemLines.dealTitle('lot', n, 'Panels')}`,
        pushTook: (n) => `${perItemLines.pushTook('each', 'Dana', n, 'Panels', c(n))} ${perItemLines.pushTook('lot', 'Dana', n, 'Panels', c(n))}`,
        releaseOtherCount: (n) => perItemLines.releaseOtherCount(n), unitEach: () => perItemLines.unitEach(),
        priceForOne: () => perItemLines.priceForOne(), howManyHave: () => perItemLines.howManyHave(), orAllOfThemFor: () => perItemLines.orAllOfThemFor(),
        lotEmpty: () => perItemLines.lotEmpty(), lotGood: (n) => perItemLines.lotGood(n, c(n), c(n)), lotMore: (n) => perItemLines.lotMore(n, c(1)),
        feeLine: (n) => `${perItemLines.feeLine(c(n), null)} ${perItemLines.feeLine(c(n), c(n))}`,
        howManyLeft: () => perItemLines.howManyLeft(), heldNotCounted: (n) => perItemLines.heldNotCounted(n),
        lotForOtherCount: (n) => perItemLines.lotForOtherCount(n + 3, n), unitsZero: () => perItemLines.unitsZero(),
    };
    // The seller's fee line says what they receive, not the price: that figure, in the language's own way of writing it.
    const figureOf: Partial<Record<keyof typeof perItemLines, (n: number) => string>> = { feeLine: (n) => formatHundredths(sellerReceives(c(n))) };
    it('names every line', () => {
        expect(Object.keys(say).sort()).toEqual(Object.keys(perItemLines).sort());
    });
    for (const lang of ['en', 'ru', 'fr', 'pt', 'es'] as const) {
        it(`${lang}: each is whole, every placeholder filled, the count or figure in it`, () => {
            setLanguage(lang, catalogOf(lang));
            for (const [name, line] of Object.entries(say) as [keyof typeof perItemLines, (n: number) => string][]) {
                for (const n of [1, 17]) {
                    const text = line(n);
                    expect(text.length, `${name}(${n})`).toBeGreaterThan(0);
                    expect(text, `${name}(${n})`).not.toMatch(/\{[A-Za-z0-9_]+\}/);
                    const figure = figureOf[name]?.(n);
                    if (figure) expect(text, `${name}(${n})`).toContain(figure);
                    else if (line.length > 0) expect(text, `${name}(${n})`).toMatch(new RegExp(`(^|\\D)${n}(\\D|$)`));
                }
            }
        });
    }
});

describe('the largest count is a figure written by code, in every language (review of #3097: "9,999" read as 9.999 in 11 languages)', () => {
    // The limit's sentence says "1 to {max}". The English groups thousands; every other language writes the digits alone
    // (formatCount), as amounts and counts are written everywhere else, so no comma or point can read as a decimal mark.
    const refusalIn = (lang: (typeof LANGS)[number]) => perItemRefusalText({ code: 'units_refused' }, wordsFor(lang, lang === 'en' ? [] : catalogOf(lang)));
    const english = refusalIn('en');
    it('the English still reads "from 1 to 9,999." (red if the figure is not grouped for English)', () => {
        expect(english).toBe('Say how many you have: a whole number from 1 to 9,999.');
        expect(ITEM_COUNT_MAX).toBe(9999);
    });
    it('the sentence has no placeholder left, in the node\'s English or in the active language', () => {
        expect(perItemRefusalText({ code: 'units_refused' }, wordsFor('en'))).toBe(english);
        for (const lang of ['en', 'de', 'fr', 'ru'] as const) {
            setLanguage(lang, lang === 'en' ? [] : catalogOf(lang));
            expect(perItemRefusalText({ code: 'units_refused' }), lang).not.toMatch(/[{}]/);
        }
    });
    it('every language\'s catalog translates it: none still holds the sentence with 9,999 written in (red if a key was missed)', () => {
        for (const lang of LANGS.filter((l) => l !== 'en')) {
            const catalog = catalogOf(lang)[0] as Record<string, unknown> | undefined;
            expect(catalog, lang).toBeDefined();
            expect(Object.keys(catalog!), lang).not.toContain('Say how many you have: a whole number from 1 to 9,999.');
            expect(refusalIn(lang), lang).not.toBe(english);
        }
    });
    for (const lang of LANGS) {
        it(`${lang}: the limit is written ${lang === 'en' ? '9,999' : '9999'}${lang !== 'en' && decimalMarkOf(lang) === ',' ? ' (a language with a decimal comma: nothing can read as 9.999)' : ''}`, () => {
            const text = refusalIn(lang);
            expect(text, lang).not.toMatch(/[{}]/);
            expect(formatCount(ITEM_COUNT_MAX, lang), lang).toBe(lang === 'en' ? '9,999' : '9999');
            expect(text, lang).toContain(formatCount(ITEM_COUNT_MAX, lang));
            // No thousands mark between the nines, whichever mark a language or the English uses (. , or Arabic's U+066B / U+066C).
            if (lang !== 'en') expect(text, lang).not.toMatch(/9[.,٫٬]999/);
        });
    }
});

// ── The cards (slice P2, design §2.1, §2.2) ──────────────────────────────────────────────────────────────────────────────
describe('perItemOf reads a listing priced for each one in every shape an app holds it', () => {
    const web = { priceType: 'each', price_c: c(300), unitsLeft: 20, lot: { units: 20, price_c: c(5500) }, status: 'active' };
    it('the web post, the phone row and the Home row read the same (red if one shape is dropped)', () => {
        const row = { price_type: 'each', price_c: c(300), units_left: 20, lot_units: 20, lot_price_c: c(5500), status: 'active' };
        const home = { priceType: 'each', price_c: c(300), unitsLeft: 20, lot: { units: 20, price_c: c(5500) } };
        expect(perItemOf(web)).toEqual({ priceType: 'each', price_c: c(300), unitsLeft: 20, lot: { units: 20, price_c: c(5500) }, status: 'active' });
        expect(perItemOf(row)).toEqual(perItemOf(web));
        expect(perItemOf(home)).toEqual({ ...perItemOf(web), status: null });
    });
    it('any other listing, and one with no count or no whole price, reads as it always did: null (red if it guesses a count)', () => {
        for (const other of [
            { priceType: 'fixed', price_c: c(300) }, { price_type: 'hourly', price_c: c(30), units_left: 5 }, null, undefined, 'each', 5,
            { priceType: 'each', price_c: c(300) }, { priceType: 'each', price_c: c(300), unitsLeft: null },
            { priceType: 'each', price_c: c(300), unitsLeft: 2.5 }, { priceType: 'each', price_c: null, unitsLeft: 3 },
            { priceType: 'each', price_c: 300.5, unitsLeft: 3 },
        ]) expect(perItemOf(other), JSON.stringify(other)).toBeNull();
    });
    it('a half-written lot (a number without its price) is no lot, never a price for all of nothing', () => {
        expect(perItemOf({ ...web, lot: { units: 20 } })?.lot).toBeNull();
        expect(perItemOf({ price_type: 'each', price_c: c(300), units_left: 20, lot_units: 20, lot_price_c: null })?.lot).toBeNull();
    });
});

describe('perItemCard: the phrases a card, a row and the price box are drawn from', () => {
    it("Rob's panels: 300 each, 20 left, or all for 5,500 (red if a phrase changes or is glued to another)", () => {
        const card = perItemCard({ ...panels(20), status: 'active' })!;
        expect(card.price).toBe('300 Beans each');
        expect(card.stock).toBe('20 left');
        expect(card.orAll).toBe('or all for 5,500 Beans');
        expect(card.allShort).toBe('all 5,500 Beans');
        expect(card.line).toBe('20 left · or all for 5,500 Beans');
        expect(card.chip).toBe('20 LEFT');
        expect(card.boxLot).toBe('or all 20 for 5,500 Beans');
        expect(card.stockOut).toBe(false);
        // The screen reader's line is the card's whole line in words, with no emoji in it.
        expect(card.label).toBe('300 Beans each · 20 left · or all for 5,500');
        expect(card.label).not.toContain('🫘');
    });
    it('one taken singly, the price for all is off; the deal cancelled, it is back (red if the lot is not tied to the count)', () => {
        const nineteen = perItemCard(panels(19))!;
        expect(nineteen.stock).toBe('19 left');
        expect(nineteen.orAll).toBeNull();
        expect(nineteen.allShort).toBeNull();
        expect(nineteen.boxLot).toBeNull();
        expect(nineteen.line).toBe('19 left');
        expect(perItemCard(panels(20))!.orAll).toBe('or all for 5,500 Beans');
    });
    it('no lot set: one by one only', () => {
        const solo = perItemCard(panels(20, null))!;
        expect(solo.line).toBe('20 left');
        expect(solo.orAll).toBeNull();
    });
    it('none left with deals open is "All taken for now", closed is "Sold out": words, never a count', () => {
        const taken = perItemCard({ ...panels(0), status: 'active' })!;
        expect(taken.stock).toBe('All taken for now');
        expect(taken.stockOut).toBe(true);
        expect(taken.chip).toBe('ALL TAKEN FOR NOW');
        expect(taken.line).toBe('All taken for now');
        const sold = perItemCard({ ...panels(0), status: 'completed' })!;
        expect(sold.stock).toBe('Sold out');
        expect(sold.chip).toBe('SOLD OUT');
        // A closed listing is sold out whatever count it still holds.
        expect(perItemCard({ ...panels(3), status: 'completed' })!.stock).toBe('Sold out');
    });
    it('a free one has no price phrase (the card says Free) and no price for all', () => {
        const free = perItemCard({ priceType: EACH, price_c: 0, unitsLeft: 20, lot: null })!;
        expect(free.price).toBeNull();
        expect(free.line).toBe('20 left');
        expect(free.label).toBe('Free · 20 left');
    });
    it('a listing not priced for each one has no card (red if a plain price gets a count)', () => {
        expect(perItemCard({ priceType: 'fixed', price_c: c(300), unitsLeft: 5 })).toBeNull();
        expect(perItemCard({ priceType: 'hourly', price_c: c(30) })).toBeNull();
    });
    it('every phrase is whole in another language, and the Beans are the word there, never the emoji (money words §2.2)', () => {
        setLanguage('fr', catalogOf('fr'));
        const card = perItemCard(panels(20))!;
        for (const phrase of [card.price!, card.stock, card.orAll!, card.allShort!, card.chip, card.boxLot!, card.line, card.label]) {
            expect(phrase.length).toBeGreaterThan(0);
            expect(phrase).not.toMatch(/\{[A-Za-z0-9_]+\}/);
        }
        expect(card.price).toBe('300 haricots l\'unité');
        for (const phrase of [card.price!, card.orAll!, card.allShort!, card.line]) expect(phrase).not.toContain('🫘');
    });
});

describe('splitBeansSign: the Beans sign is a place for the picture', () => {
    it('splits a line at the sign, and a line without one comes back whole (red if the sign is dropped)', () => {
        expect(splitBeansSign('300 🫘 each')).toEqual(['300 ', ' each']);
        expect(splitBeansSign('or all for 5,500 🫘')).toEqual(['or all for 5,500 ', '']);
        expect(splitBeansSign('20 left')).toEqual(['20 left']);
    });
});
