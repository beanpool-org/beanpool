/**
 * A deal's row on the web chat list says what the chat says (the open note on #3508): a free deal (amount_c 0) holds no
 * Beans and returns none. The list's answer carries the line's data (lastSysData), and core's dealChatLine draws it.
 */
import { describe, expect, it } from 'vitest';
import { lastLineKindWords } from './chat-list-row';

const ME = 'a'.repeat(64);
const THEM = 'b'.repeat(64);
const row = (lastSysType: string, lastSysData?: Record<string, unknown>) =>
    lastLineKindWords({ lastMsgType: 'system', lastSysType, lastSysData }, ME);

describe("a deal's row", () => {
    it.each([
        ['funded, free', 'ESCROW_FUNDED', { amount_c: 0 }, 'This one is free. No Beans move.'],
        ['funded, paid', 'ESCROW_FUNDED', { amount_c: 250 }, '2.50 Beans held in trust.'],
        ['cancelled, free', 'ESCROW_CANCELLED', { amount_c: 0, buyerPubkey: THEM }, 'Deal cancelled. It was free, so no Beans moved.'],
        ['cancelled, paid, to me', 'ESCROW_CANCELLED', { amount_c: 250, buyerPubkey: ME }, 'Deal cancelled. The Beans went back to you.'],
        ['cancelled, paid, to them', 'ESCROW_CANCELLED', { amount_c: 250, buyerPubkey: THEM }, 'Deal cancelled. The Beans went back to the buyer.'],
        ['released to me', 'ESCROW_RELEASED', { amount_c: 250, sellerPubkey: ME }, 'Payment of 2.50 Beans released to you.'],
    ])('%s', (_what, type, data, words) => {
        expect(row(type, data)).toBe(words);
    });
});
