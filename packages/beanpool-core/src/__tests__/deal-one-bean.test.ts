/**
 * Exactly one Bean reads "1 Bean" in every sentence of a deal's life (the walk of 28 Dec saw "1 Beans" three times). One table:
 * each sentence core writes for a deal that puts an amount before the word, at a figure of exactly 1.00.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { dealChatLine } from '../deal-chat-lines.js';
import { listingDealLines } from '../deal-step.js';
import { takeUpSheet } from '../enterprise-take-up.js';
import { feeOf } from '../hundredths.js';
import { heldChipLine, heldForLine, loanAskLine, payNowLine, payOnYesLine } from '../money-words.js';
import { payNowSentence } from '../pay-now.js';
import { sellerReceives } from '../per-item.js';
import { setLanguage, type Catalog } from '../words.js';

/** A "1 Beans" that is one Bean, not the end of 11, 0.01 or 1,001. */
const ONE_BEANS = /(?<![\d.,])1(\.00)? Beans/;

/** The first total whose fee (or seller's share) is exactly one Bean. */
const totalWhere = (of: (total: number) => number): number => {
    for (let total = 1; total < 20_000; total++) if (of(total) === 100) return total;
    throw new Error('no total');
};
const FEE_ONE = totalWhere(feeOf);
const NET_ONE = totalWhere(sellerReceives);
const send = (expect_c: number) => ({ hours: 1, expect_c }) as Parameters<typeof payNowSentence>[0];
const sheet = (total: number) => takeUpSheet(send(total), { stall: 'Stall', seller: 'Alice', title: 'Apples' })!.sentence;

const meta = { amount_c: 100, sellerPubkey: 'me' };
const TABLE: Array<[string, () => string, string]> = [
    ['the chat line, held', () => dealChatLine('ESCROW_FUNDED', meta)!, '1 Bean held in trust.'],
    ['the chat line, released to you', () => dealChatLine('ESCROW_RELEASED', meta, 'me')!, 'Payment of 1 Bean released to you.'],
    ['the chat line, released to the provider', () => dealChatLine('ESCROW_RELEASED', meta, 'them')!, 'Payment of 1 Bean released to the provider.'],
    ['the chat chip', () => heldChipLine(100), '🤝 1 Bean held in trust'],
    ['the hold, once taken', () => heldForLine(100), '1 Bean is held in trust.'],
    ['the deal row', () => listingDealLines.heldRow('Mo', 100, '24 Oct'), 'Mo · 1 Bean held · since 24 Oct'],
    ['the helper', () => listingDealLines.helping(100), "You're helping with this · 1 Bean held for you"],
    ['pay now, at the step', () => payNowLine(100, 'Alice'), 'You pay 1 Bean.'],
    ['pay on yes', () => payOnYesLine(100, 'Alice'), '1 Bean of yours is held'],
    ['asking to borrow', () => loanAskLine(100, 'Alice'), '1 Bean is held in trust'],
    ['the enterprise sheet, a total of one', () => sheet(100), 'Stall pays Alice 1 Bean for 1'],
    ['the enterprise sheet, a share of one', () => sheet(NET_ONE), 'Alice gets 1 Bean;'],
    ['the enterprise sheet, a fee of one', () => sheet(FEE_ONE), '; 1 Bean goes to the Commons.'],
    ['Pay now, a share of one', () => payNowSentence(send(NET_ONE), 'Alice')!, 'they get 1 Bean and'],
    ['Pay now, a fee of one', () => payNowSentence(send(FEE_ONE), 'Alice')!, 'and 1 Bean goes to the Commons'],
];

describe('a deal of exactly 1.00', () => {
    afterEach(() => setLanguage('en'));

    it.each(TABLE)('%s says "1 Bean"', (_, say, words) => {
        const said = say();
        expect(said).toContain(words);
        expect(said).not.toMatch(ONE_BEANS);
    });

    // The new pairs keep each language's own words: nothing drops to English.
    const LANGS = 'ar bn de el es fa fil fr hi id it ja ko ml pt ru sw ta tr uk ur vi zh-Hans zh-Hant'.split(' ');
    it.each(LANGS)('%s: the rows and sheets are in the language, with every figure filled', (lang) => {
        const catalog = JSON.parse(readFileSync(new URL(`../../words/${lang}.json`, import.meta.url), 'utf8')) as Catalog;
        const at = (total: number) => [
            listingDealLines.heldRow('Mo', total, '24'), listingDealLines.helping(total), sheet(total), payNowSentence(send(total), 'Alice')!,
        ];
        for (const total of [100, 200, 500, 2100, 150, NET_ONE, FEE_ONE]) {
            const english = at(total);
            setLanguage(lang as Parameters<typeof setLanguage>[0], [catalog]);
            at(total).forEach((said, i) => {
                expect(said, `${lang} ${total} #${i}`).not.toBe(english[i]);
                expect(said, `${lang} ${total} #${i}`).not.toMatch(/\{[a-z]+\}|Beans? (held|goes|go )/i);
            });
            setLanguage('en');
        }
    });
});
