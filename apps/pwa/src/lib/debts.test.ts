import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { signedRequestBytes, signedRequestText, toEd25519Pkcs8 } from '@beanpool/core';

/**
 * A member's side of Debts and a second chance on the web (#1597 item 4; lib/debts.ts): each route it calls, through
 * the app's real `request` with fetch stubbed, each request's signature checked as the node's middleware checks it
 * (format 2, bound to the page's host, over the exact body sent). Nothing contacts a node.
 */
const SEED = Uint8Array.from({ length: 32 }, (_, i) => i + 7);
const PUB = bytesToHex(ed25519.getPublicKey(SEED));
const IDENTITY = { publicKey: PUB, privateKey: bytesToHex(toEd25519Pkcs8(SEED)), callsign: 'Ana', createdAt: '2026-10-05T00:00:00.000Z' };

const identityMock = vi.hoisted(() => ({ loadIdentity: vi.fn() }));
vi.mock('./identity', () => identityMock);

import { getMyRepayment, payTheCommons, confirmCommonsPayment, unansweredPayment, beans, parseBeans, debtCodeOk, payFailureWords, coversLeft, PAY_UNANSWERED, PAY_UNANSWERED_RETRY, PAY_REFUSED_UNSAID, REPAYMENT_WORDS } from './debts';

const noWait = { wait: async () => {} };

const fetchMock = vi.fn();
const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, statusText: '', json: async () => body, text: async () => JSON.stringify(body), headers: new Headers() });
const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const HERE = window.location.hostname.toLowerCase();

function sent() {
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    return { url: url as string, method: init.method as string, headers: init.headers as Record<string, string>, body: (init.body as string | undefined) ?? '' };
}
function signedByMember(s: ReturnType<typeof sent>, path: string): boolean {
    const text = signedRequestText({ host: HERE, method: s.method, path, timestamp: s.headers['X-Timestamp'], nonce: s.headers['X-Nonce'], body: s.body });
    return s.headers['X-Public-Key'] === PUB && s.headers['X-Signed-For'] === HERE && ed25519.verify(b64(s.headers['X-Signature']), signedRequestBytes(text), hexToBytes(PUB));
}

beforeEach(() => {
    localStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    identityMock.loadIdentity.mockReset();
    identityMock.loadIdentity.mockResolvedValue(IDENTITY);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('GET /api/commons/repayment', () => {
    it('signed by the member; their own repayment back, or null', async () => {
        fetchMock.mockResolvedValue(reply(200, { repayment: { amount_c: 30000, repaid_c: 12000, left_c: 18000 } }));
        expect(await getMyRepayment()).toEqual({ amount_c: 30000, repaid_c: 12000, left_c: 18000 });
        const s = sent();
        expect(s.url).toMatch(/\/api\/commons\/repayment$/);
        expect(s.method).toBe('GET');
        expect(signedByMember(s, '/api/commons/repayment')).toBe(true);
        fetchMock.mockReset();
        fetchMock.mockResolvedValue(reply(200, { repayment: null }));
        expect(await getMyRepayment()).toBeNull();
    });
});

describe('POST /api/commons/pay', () => {
    it('the amount and the pay-back code as debtId (lower case, trimmed), signed over that body; the reference back', async () => {
        fetchMock.mockResolvedValue(reply(200, { transactionId: 'tx-9', amount_c: 8000, left_c: 8000 }));
        const p = confirmCommonsPayment(8000, ` ${'AB'.repeat(16)} `);
        expect(await payTheCommons(p, noWait)).toEqual({ transactionId: 'tx-9', amount_c: 8000, left_c: 8000 });
        const s = sent();
        expect(s.url).toMatch(/\/api\/commons\/pay$/);
        // amount_c, whole hundredths: the node refuses the old amount (400 amount_c_required).
        expect(JSON.parse(s.body)).toEqual({ amount_c: 8000, debtId: 'ab'.repeat(16), requestId: p.requestId });
        expect(signedByMember(s, '/api/commons/pay')).toBe(true);
        // The check is real: another body fails it.
        expect(signedByMember({ ...s, body: JSON.stringify({ amount_c: 800000 }) }, '/api/commons/pay')).toBe(false);
    });

    it('no code: no debtId; more than they hold: the node’s 409 in its own words', async () => {
        fetchMock.mockResolvedValue(reply(409, { error: 'You hold 5 Beans: you can pay the Commons only what you hold.' }));
        const p = confirmCommonsPayment(600);
        await expect(payTheCommons(p, noWait)).rejects.toThrow('You hold 5 Beans: you can pay the Commons only what you hold.');
        expect(JSON.parse(sent().body)).toEqual({ amount_c: 600, requestId: p.requestId });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('a lost answer never says nothing was paid: no answer, a 2xx without JSON, a server error may have paid; a refusal did not', async () => {
        expect(PAY_UNANSWERED).toBe('Your community’s server didn’t answer, so this payment may have gone through. Check your Ledger before you pay again.');
        const failure = async () => { try { await payTheCommons(confirmCommonsPayment(300), noWait); } catch (e) { return payFailureWords(e); } return 'paid'; };
        fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
        expect(await failure()).toBe(PAY_UNANSWERED);
        fetchMock.mockResolvedValue({ ...reply(200, null), json: async () => { throw new SyntaxError('Unexpected end of JSON input'); } });
        expect(await failure()).toBe(PAY_UNANSWERED);
        fetchMock.mockResolvedValue({ ...reply(502, null), statusText: 'Bad Gateway', json: async () => { throw new SyntaxError('<html>'); } });
        expect(await failure()).toBe(PAY_UNANSWERED);
        fetchMock.mockResolvedValue(reply(404, { error: 'There is no such debt record.' }));
        expect(await failure()).toBe('There is no such debt record.');
        fetchMock.mockResolvedValue(reply(500, { error: 'Something went wrong on the server. Please try again.' }));
        expect(await failure()).toBe(PAY_UNANSWERED);
        expect(payFailureWords(null)).toBe(PAY_UNANSWERED);
    });

    it('a proxy’s 4xx page (no JSON) is said in plain words, never its status text; nothing was paid, nothing held', async () => {
        fetchMock.mockResolvedValue({ ...reply(429, null), statusText: 'Too Many Requests', json: async () => { throw new SyntaxError('<html>'); } });
        let caught: unknown;
        await payTheCommons(confirmCommonsPayment(300), noWait).catch((e) => { caught = e; });
        expect(payFailureWords(caught)).toBe(PAY_REFUSED_UNSAID);
        expect(payFailureWords(caught)).not.toContain('Too Many Requests');
        expect(unansweredPayment(caught)).toBe(false);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('one id per confirmed payment: a proxy’s 502/503/504/524 or no answer is sent again with the same id; the last lost answer is kept for Try again', async () => {
        for (const status of [502, 503, 504, 524]) {
            fetchMock.mockReset();
            fetchMock.mockResolvedValueOnce({ ...reply(status, null), statusText: 'Gateway', json: async () => { throw new SyntaxError('<html>'); } });
            fetchMock.mockResolvedValueOnce(reply(200, { transactionId: 'tx-4', amount_c: 4000, left_c: 4000 }));
            const p = confirmCommonsPayment(4000, 'ab'.repeat(16));
            expect(await payTheCommons(p, noWait)).toEqual({ transactionId: 'tx-4', amount_c: 4000, left_c: 4000 });
            const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));
            expect(bodies).toEqual([p.body, p.body]);
            expect(bodies[0].requestId).toBe(p.requestId);
        }
        fetchMock.mockReset();
        fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
        const p = confirmCommonsPayment(500);
        let caught: unknown;
        await payTheCommons(p, noWait).catch((e) => { caught = e; });
        expect(fetchMock).toHaveBeenCalledTimes(3);
        expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body).requestId)).toEqual(Array(3).fill(p.requestId));
        expect(unansweredPayment(caught)).toBe(true);
        expect(PAY_UNANSWERED_RETRY).toContain('Press Try again: the same payment is never paid twice.');
        expect(confirmCommonsPayment(500).requestId).not.toBe(p.requestId);
    });
});

describe('words', () => {
    it('Beans to the cent, never Ʀ; typed amounts and codes', () => {
        // Whole hundredths in, Beans to the cent out.
        expect(beans(17950)).toBe('179.50 Beans');
        expect(beans(30000)).toBe('300 Beans');
        expect(REPAYMENT_WORDS.banner({ amount_c: 30000, repaid_c: 12050, left_c: 17950 })).toMatch(/^You’re working off a debt to the Commons: 179\.50 Beans left of 300 Beans\./);
        expect(REPAYMENT_WORDS.paid(8000, 'tx-7', true)).not.toContain('Ʀ');
        expect(REPAYMENT_WORDS.paid(15000, 'tx-7', true, { leftAfter_c: 15000 })).not.toContain('Ʀ');
        // Typed Beans read as whole hundredths; a third decimal is refused, never rounded.
        expect(parseBeans('12,5')).toBe(1250);
        expect(parseBeans('12.345')).toBeNull();
        expect(parseBeans('1.001')).toBeNull();
        expect(parseBeans('0')).toBeNull();
        // Could be a thousand or one (#2202): refused, never read as either.
        expect(parseBeans('1,000')).toBeNull();
        expect(debtCodeOk('f'.repeat(32))).toBe(true);
        expect(debtCodeOk('g'.repeat(32))).toBe(false);
    });
});

describe('a payment for a debt comes off it at once (the node’s countDebtPayment): the words say what is left, or that it is settled', () => {
    it('150 of 300 says 150 left; the payment that leaves nothing says settled; a node that doesn’t say promises nothing', () => {
        expect(coversLeft(15000, 30000)).toBe(false);
        expect(coversLeft(30000, 30000)).toBe(true);
        expect(coversLeft(29999, 30000)).toBe(false);
        expect(coversLeft(30000, null)).toBe(false);
        expect(REPAYMENT_WORDS.paid(15000, 'tx-1', true, { left_c: 30000, leftAfter_c: 15000, settled: false })).toBe('Paid 150 Beans to the Commons. That came off your debt: 150 Beans left.');
        expect(REPAYMENT_WORDS.paid(30000, 'tx-1', true, { left_c: 30000, leftAfter_c: 0, settled: true })).toBe('Paid 300 Beans to the Commons. Your debt is paid off and settled.');
        expect(REPAYMENT_WORDS.paid(15000, 'tx-1', true)).toBe('Paid 150 Beans to the Commons. Reference: tx-1');
        expect(REPAYMENT_WORDS.paid(4925, 'tx-1', true, { leftAfter_c: 1 })).toBe('Paid 49.25 Beans to the Commons. That came off your debt: 0.01 Beans left.');
        // Exactly one Bean is "1 Bean", as the phone's repayment words and core debtBeans write it (sweep A9): never "1 Beans".
        expect(REPAYMENT_WORDS.paid(100, 'tx-1', true, { leftAfter_c: 100 })).toBe('Paid 1 Bean to the Commons. That came off your debt: 1 Bean left.');
        expect(REPAYMENT_WORDS.linkLeft(100)).toBe('What was left when the admin shared this: 1 Bean.');
        expect(REPAYMENT_WORDS.payConfirm(15000, true, 30000)).toBe('Pay 150 Beans to the Commons for your debt? 300 Beans was what was left when the admin shared this. '
            + 'It comes off your debt at once. If less is left now, your server refuses it and says how much, and nothing is paid. This can’t be undone.');
        expect(REPAYMENT_WORDS.linkLeft(30000)).toBe('What was left when the admin shared this: 300 Beans.');
        for (const words of [REPAYMENT_WORDS.payIntro, REPAYMENT_WORDS.payConfirm(15000, true), REPAYMENT_WORDS.paid(15000, 'tx-1', true, { leftAfter_c: 15000 })]) {
            expect(words).not.toMatch(/to an admin|one payment|doesn’t count/);
        }
        expect(REPAYMENT_WORDS.payIntro).toContain('what you pay comes off the debt at once, and when nothing is left it is settled.');
    });
});
