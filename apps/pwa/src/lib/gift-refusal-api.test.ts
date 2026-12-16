import { describe, it, expect, vi, beforeEach } from 'vitest';

// No identity: the refusal is checked for what it carries back, not for the signature `request` adds.
vi.mock('./identity', () => ({ loadIdentity: vi.fn(async () => null) }));

import { acceptMarketplacePost, createMarketplacePost, payBill } from './api';
import { giftSheetFor, offerThatOpened, showGiftMoment } from './gift-moment';

/**
 * Credit someone gave them waits for a first Offer (scratch/fable-design/DESIGN-credit-unlock-offer-fable.md §2.7, §2.11,
 * slice FO4). What is defended: a spending door's refusal reaches the screen with its `code` AND the member's own `gift`, so
 * the sheet is drawn from the node's answer (core giftSpendSheet), never guessed from the sentence; any other refusal is not
 * the gift's, and the screen says it as before.
 */

const fetchMock = vi.fn();
const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const GIFT = { held_c: 10000, open: false, from: [{ pubkey: 'pk-giver', name: 'Marty' }], people: 1, community: false };

beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    showGiftMoment(null);
});

describe('the gift rides on the refusal', () => {
    it('a take-up refused GIFT_WAITING: the code and the gift come back, and the sheet goes up', async () => {
        fetchMock.mockResolvedValueOnce(reply(400, { error: "GIFT_WAITING: Your 100 Beans from Marty are waiting. Share one thing you could offer, and they're yours to use.", code: 'GIFT_WAITING', gift: GIFT }));
        const err = await acceptMarketplacePost('post-1', 'pk-me').then(() => null, (e) => e);
        expect(err.code).toBe('GIFT_WAITING');
        expect(err.gift).toEqual(GIFT);
        expect(giftSheetFor(err)).toBe(true);
    });

    it('a bill refused bill_gift_waiting carries its gift the same way', async () => {
        fetchMock.mockResolvedValueOnce(reply(402, { error: 'x', code: 'bill_gift_waiting', gift: GIFT }));
        const err = await payBill('bill-1', 'req-1').then(() => null, (e) => e);
        expect(err.gift).toEqual(GIFT);
        expect(giftSheetFor(err)).toBe(true);
    });

    it('the Need door with no gift: OFFER_FIRST, no gift, still the sheet', async () => {
        fetchMock.mockResolvedValueOnce(reply(400, { error: 'Share one thing you could offer first. Then ask for anything.', code: 'OFFER_FIRST' }));
        const err = await createMarketplacePost({ type: 'need', category: 'general', title: 't', description: 'd', price_c: 500, authorPublicKey: 'pk-me' }).then(() => null, (e) => e);
        expect(err.code).toBe('OFFER_FIRST');
        expect(err.gift).toBeUndefined();
        expect(giftSheetFor(err)).toBe(true);
    });

    it('any other refusal is not the gift\'s: no sheet, the screen says it as before', async () => {
        fetchMock.mockResolvedValueOnce(reply(400, { error: 'FLOOR_LOCKED:1:2:200:2000: Post another Offer.', code: 'offers_needed' }));
        const err = await acceptMarketplacePost('post-1', 'pk-me').then(() => null, (e) => e);
        expect(giftSheetFor(err)).toBe(false);
        // A gift that is open, or none at all, beside GIFT_WAITING is not drawn either: the node's sentence says it.
        expect(giftSheetFor({ code: 'GIFT_WAITING', gift: { ...GIFT, open: true } })).toBe(false);
        expect(giftSheetFor({ code: 'GIFT_WAITING' })).toBe(false);
        expect(giftSheetFor(new Error('Network down'))).toBe(false);
        expect(giftSheetFor(null)).toBe(false);
    });
});

describe('See my Offer on Home\'s thank-you: the Offer that opened it', () => {
    const ME = 'pk-me';
    const post = (id: string, createdAt: string, more: Record<string, unknown> = {}) => ({ id, type: 'offer', authorPublicKey: ME, createdAt, ...more });

    it('reads their own Offers and opens the one posted when it opened (me.gift.openedAt), not the newest', async () => {
        fetchMock.mockResolvedValueOnce(reply(200, [
            post('later', '2026-12-04T09:00:00.000Z'),
            post('opened-it', '2026-12-02T10:00:00.000Z'),
            post('someone-else', '2026-12-02T10:00:00.000Z', { authorPublicKey: 'pk-other' }),
            post('a-need', '2026-12-02T10:00:00.000Z', { type: 'need' }),
        ]));
        expect(await offerThatOpened(ME, '2026-12-02T10:00:00.000Z')).toBe('opened-it');
        const url = String(fetchMock.mock.calls[0][0]);
        expect(url).toContain('author=pk-me');
        expect(url).toContain('type=offer');
    });

    it('no time known: the newest; nothing read, or no key: null, and the Market opens as it is', async () => {
        fetchMock.mockResolvedValueOnce(reply(200, [post('old', '2026-11-01T00:00:00.000Z'), post('new', '2026-12-01T00:00:00.000Z')]));
        expect(await offerThatOpened(ME, null)).toBe('new');
        fetchMock.mockResolvedValueOnce(reply(500, { error: 'down' }));
        expect(await offerThatOpened(ME, '2026-12-02T10:00:00.000Z')).toBeNull();
        fetchMock.mockResolvedValueOnce(reply(200, []));
        expect(await offerThatOpened(ME, '2026-12-02T10:00:00.000Z')).toBeNull();
        const calls = fetchMock.mock.calls.length;
        expect(await offerThatOpened('', '2026-12-02T10:00:00.000Z')).toBeNull();
        expect(fetchMock.mock.calls.length).toBe(calls);
    });
});
