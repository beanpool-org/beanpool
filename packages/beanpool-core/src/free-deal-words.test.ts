/**
 * A free deal holds no Beans, so no line of it says "release" (walk of 27 Dec, also seen 4): it is marked done. The words
 * of the step under way are core's, for both apps.
 */
import { describe, expect, it } from 'vitest';
import { dealStateWords, dealStep, type DealRow } from './deal-step.js';
import { DEAL_WORDS } from './money-words.js';
import { t } from './words.js';

const PAYER = 'payer-key';
const PAYEE = 'payee-key';
const row = (amount_c: number): DealRow => ({
    status: 'pending', amount_c, buyerPublicKey: PAYER, buyerCallsign: 'Mia', sellerPublicKey: PAYEE, sellerCallsign: 'Damo',
});

describe('a free deal under way', () => {
    it.each([PAYER, PAYEE])('says mark it done, never release, for %s', (me) => {
        const line = dealStateWords(dealStep(row(0), me), me === PAYER ? 'Damo' : 'Mia');
        expect(line).toMatch(/mark it done/i);
        expect(line).not.toMatch(/release/i);
    });

    it('a priced deal still says release', () => {
        expect(dealStateWords(dealStep(row(500), PAYER), 'Damo')).toMatch(/release/i);
    });

    it('its button and question say done, and that no Beans move', () => {
        expect(t(DEAL_WORDS.markDone)).toBe('Mark as done');
        expect(t(DEAL_WORDS.markDoneAsk)).toBe('Mark this deal as done? It is free, so no Beans move.');
    });
});
