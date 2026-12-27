import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { billAnswerLost, pseudoLocalise, setLanguage, t } from '@beanpool/core';

// No identity: the answer is under test, not the signature request() adds.
vi.mock('./identity', () => ({ loadIdentity: vi.fn(async () => null) }));

import { getHome, redeemInvite, request, signedFetch, signedFetchWithKey, testNodeConnection } from './api';
import { PAY_WORDS, payFailureWords, unansweredPayment } from './debts';
import { NO_ANSWER_WORDS, READ_TIMEOUT_MS, isNoAnswer } from './no-answer';

/**
 * B5 of the 23 Dec sweep (S4, P11, T7's web half). THE INVARIANT: a READ from the member's community that gets no answer
 * (the fetch throws in any browser's words, it waits past READ_TIMEOUT_MS, a gateway's page stands in the node's place)
 * rejects with ONE line in the member's language, marked `offline`, with no status of its own; an answer the node gave
 * keeps its own words and status, and a caller's own abort stays an AbortError. A WRITE (POST, PUT, DELETE, PATCH) is never
 * said as no answer: its lost answer comes back as it came (the node may have done it, so never "try again"), and the
 * money paths read it as "may have gone through". One table walks every way, both kinds.
 */

const LINE = NO_ANSWER_WORDS.line;
const fetchMock = vi.fn();
const KEY = '11'.repeat(32);

type Reply = { ok: boolean; status: number; statusText: string; json: () => Promise<unknown> };
const answer = (status: number, body: unknown, statusText = ''): Reply => ({
    ok: status >= 200 && status < 300, status, statusText, json: async () => body,
});
/** A page with no JSON (a proxy's or a gateway's), as the browser hands it over. */
const page = (status: number, statusText: string): Reply => ({
    ok: false, status, statusText, json: async () => { throw new SyntaxError('Unexpected token < in JSON at position 0'); },
});
const never = () => new Promise<never>(() => {});

type Outcome =
    | { kind: 'no-answer'; status?: number }
    | { kind: 'refusal'; message: string; status: number }
    /** A write's lost answer as it came: the browser's own error, no status, not `offline`. */
    | { kind: 'as-it-came'; name: string; message: string }
    | { kind: 'abort' }
    | { kind: 'value'; value: unknown }
    | { kind: 'still-waiting' };

type Row = {
    name: string;
    method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
    fetch: (init: RequestInit) => Promise<unknown>;
    /** How long to let the clock run before reading the outcome. */
    after?: number;
    abort?: boolean;
    expected: Outcome;
};

/** A write's lost answer in the member's words: never the browser's own, never "try again" without checking first. */
const WRITE_LINE = 'Your community’s server didn’t answer, so this may or may not have gone through. Check before you try again.';

const ROWS: Row[] = [
    { name: 'Chrome offline: TypeError "Failed to fetch"', method: 'GET', fetch: async () => { throw new TypeError('Failed to fetch'); }, expected: { kind: 'no-answer' } },
    { name: 'Safari offline: TypeError "Load failed"', method: 'GET', fetch: async () => { throw new TypeError('Load failed'); }, expected: { kind: 'no-answer' } },
    { name: 'Firefox offline: TypeError "NetworkError…"', method: 'GET', fetch: async () => { throw new TypeError('NetworkError when attempting to fetch resource.'); }, expected: { kind: 'no-answer' } },
    // A write's fetch that throws may have left first (a connection cut after the ask went): it comes back as it came.
    { name: 'a write whose fetch throws comes back as the TypeError it came, never the line', method: 'POST', fetch: async () => { throw new TypeError('Failed to fetch'); }, expected: { kind: 'as-it-came', name: 'TypeError', message: WRITE_LINE } },
    { name: 'a DELETE whose fetch throws in Safari\'s words comes back as the TypeError it came', method: 'DELETE', fetch: async () => { throw new TypeError('Load failed'); }, expected: { kind: 'as-it-came', name: 'TypeError', message: WRITE_LINE } },
    { name: 'a write the node answered 200, cut off mid-body: as it came (it went through)', method: 'POST', fetch: async () => ({ ok: true, status: 200, statusText: '', json: async () => { throw new TypeError('network error'); } }), expected: { kind: 'as-it-came', name: 'TypeError', message: WRITE_LINE } },
    { name: 'a read that never answers: given up at the limit', method: 'GET', fetch: never, after: READ_TIMEOUT_MS, expected: { kind: 'no-answer' } },
    { name: 'a read that never answers: still waiting just before the limit', method: 'GET', fetch: never, after: READ_TIMEOUT_MS - 100, expected: { kind: 'still-waiting' } },
    { name: 'a read whose headers came and whose body never does', method: 'GET', fetch: async () => ({ ok: true, status: 200, statusText: '', json: never }), after: READ_TIMEOUT_MS, expected: { kind: 'no-answer' } },
    { name: 'a read cut off mid-body (TypeError from json())', method: 'GET', fetch: async () => ({ ok: true, status: 200, statusText: '', json: async () => { throw new TypeError('network error'); } }), expected: { kind: 'no-answer' } },
    { name: 'a write is never timed out (it may still land)', method: 'POST', fetch: never, after: READ_TIMEOUT_MS * 3, expected: { kind: 'still-waiting' } },
    { name: 'a PUT is never timed out either', method: 'PUT', fetch: never, after: READ_TIMEOUT_MS * 3, expected: { kind: 'still-waiting' } },
    { name: 'a write\'s own abort stays an AbortError', method: 'POST', fetch: (init) => new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')))), abort: true, expected: { kind: 'abort' } },
    { name: 'the caller\'s own abort stays an AbortError', method: 'GET', fetch: (init) => new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')))), abort: true, expected: { kind: 'abort' } },
    { name: 'GET: a proxy\'s 502 page in the node\'s place', method: 'GET', fetch: async () => page(502, 'Bad Gateway'), expected: { kind: 'no-answer', status: 502 } },
    { name: 'GET: a proxy\'s 503 page', method: 'GET', fetch: async () => page(503, 'Service Unavailable'), expected: { kind: 'no-answer', status: 503 } },
    { name: 'GET 504: a proxy\'s timeout page', method: 'GET', fetch: async () => page(504, 'Gateway Timeout'), expected: { kind: 'no-answer', status: 504 } },
    { name: 'GET: a tunnel\'s 522 page', method: 'GET', fetch: async () => page(522, ''), expected: { kind: 'no-answer', status: 522 } },
    { name: 'GET: a tunnel\'s 524 page', method: 'GET', fetch: async () => page(524, ''), expected: { kind: 'no-answer', status: 524 } },
    // A write's gateway page: the proxy may have passed it on and the node done it. The refusal it always was: its status,
    // its page's words (or "Request failed: <status>" when it has none), never the line, never `offline`.
    { name: 'POST 504: a proxy\'s timeout page is the refusal it was, never "try again"', method: 'POST', fetch: async () => page(504, 'Gateway Timeout'), expected: { kind: 'refusal', message: 'Gateway Timeout', status: 504 } },
    { name: 'POST 524: a tunnel\'s timeout page is the refusal it was', method: 'POST', fetch: async () => page(524, ''), expected: { kind: 'refusal', message: 'Request failed: 524', status: 524 } },
    { name: 'PUT 502: a proxy\'s bad-gateway page is the refusal it was', method: 'PUT', fetch: async () => page(502, 'Bad Gateway'), expected: { kind: 'refusal', message: 'Bad Gateway', status: 502 } },
    { name: 'DELETE 503: a proxy\'s unavailable page is the refusal it was', method: 'DELETE', fetch: async () => page(503, 'Service Unavailable'), expected: { kind: 'refusal', message: 'Service Unavailable', status: 503 } },
    { name: 'PATCH 520: a tunnel\'s empty answer is the refusal it was', method: 'PATCH', fetch: async () => page(520, ''), expected: { kind: 'refusal', message: 'Request failed: 520', status: 520 } },
    { name: 'the node\'s own 502 in JSON is its answer', method: 'GET', fetch: async () => answer(502, { error: 'The peer did not answer' }, 'Bad Gateway'), expected: { kind: 'refusal', message: 'The peer did not answer', status: 502 } },
    { name: 'the node\'s own 500 in JSON is its answer', method: 'POST', fetch: async () => answer(500, { error: 'That post is closed' }), expected: { kind: 'refusal', message: 'That post is closed', status: 500 } },
    { name: 'a proxy\'s 403 page is not "no answer" (something refused)', method: 'GET', fetch: async () => page(403, 'Forbidden'), expected: { kind: 'refusal', message: 'Forbidden', status: 403 } },
    { name: 'an answer is read as before', method: 'GET', fetch: async () => answer(200, { fine: true }), expected: { kind: 'value', value: { fine: true } } },
];

type Settled = { ok: true; value: unknown } | { ok: false; error: unknown };

/** The row's request through the real request(), and how it ended once the clock ran `after` (null: still waiting). */
async function settle(row: Row): Promise<Settled | null> {
    fetchMock.mockImplementation((_url: string, init: RequestInit) => row.fetch(init));
    const controller = new AbortController();
    const box: { settled: Settled | null } = { settled: null };
    request(row.method, '/api/anything', row.method === 'GET' ? undefined : { a: 1 }, controller.signal)
        .then((value) => { box.settled = { ok: true, value }; }, (error) => { box.settled = { ok: false, error }; });
    if (row.abort) {
        await vi.advanceTimersByTimeAsync(10);
        controller.abort();
    }
    await vi.advanceTimersByTimeAsync(row.after ?? 10);
    return box.settled;
}

async function outcomeOf(row: Row): Promise<Outcome> {
    const done = await settle(row);
    if (!done) return { kind: 'still-waiting' };
    if (done.ok) return { kind: 'value', value: done.value };
    const e = done.error as { name?: string; message?: string; status?: number; offline?: boolean };
    if (e.name === 'AbortError') return { kind: 'abort' };
    if (isNoAnswer(e)) {
        // The line, word for word, and nothing of the browser's own.
        expect(e.message).toBe(LINE);
        return e.status === undefined ? { kind: 'no-answer' } : { kind: 'no-answer', status: e.status };
    }
    // Never the line without the mark, either.
    expect(e.message).not.toBe(LINE);
    if (e.status === undefined) return { kind: 'as-it-came', name: e.name ?? '', message: e.message ?? '' };
    return { kind: 'refusal', message: e.message ?? '', status: e.status };
}

/** The write rows whose answer was lost: the node may have done them. */
const LOST_WRITES = ROWS.filter((r) => r.method !== 'GET'
    && (r.expected.kind === 'as-it-came' || (r.expected.kind === 'refusal' && r.expected.status >= 500)));

beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    setLanguage('en');
});

describe('request(): no answer is one translated line, marked offline (B5)', () => {
    it.each(ROWS.map((r) => [r.name, r] as const))('%s', async (_name, row) => {
        expect(await outcomeOf(row)).toEqual(row.expected);
    });

    it('the table has a lost write for every way one can be lost: thrown, cut off after a 200, and each gateway status', () => {
        expect(LOST_WRITES.map((r) => r.expected.kind === 'refusal' ? r.expected.status : r.expected.kind)).toEqual(
            ['as-it-came', 'as-it-came', 'as-it-came', 504, 524, 502, 503, 520, 500]);
    });

    it.each(LOST_WRITES.map((r) => [r.name, r] as const))('a lost write reads as "may have gone through" on the money paths: %s', async (_name, row) => {
        const done = await settle(row);
        expect(done?.ok).toBe(false);
        const e = (done as { ok: false; error: unknown }).error;
        expect(isNoAnswer(e)).toBe(false);
        // lib/debts.ts and core bills.ts: no status, or a status of 500 or more, may have paid.
        expect(unansweredPayment(e)).toBe(true);
        expect(billAnswerLost(e)).toBe(true);
        expect(payFailureWords(e)).toBe(t(PAY_WORDS.unanswered));
    });

    it('a fetch that rejects with a TypeError: the error text equals the translated line, in the member\'s language', async () => {
        setLanguage('xx');
        fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
        const error = await request('GET', '/api/anything').catch((e: unknown) => e) as Error & { offline?: boolean; status?: number };
        expect(error.message).toBe(pseudoLocalise(LINE));
        expect(error.message).not.toContain('Failed to fetch');
        expect(error.offline).toBe(true);
        expect(error.status).toBeUndefined();
    });

    it('a fetch that never resolves: the request rejects after the timeout, not before', async () => {
        fetchMock.mockImplementation(never);
        let error: unknown = null;
        request('GET', '/api/anything').catch((e: unknown) => { error = e; });
        await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS - 1);
        expect(error).toBeNull();
        await vi.advanceTimersByTimeAsync(1);
        expect((error as Error | null)?.message).toBe(LINE);
        expect(isNoAnswer(error)).toBe(true);
    });

    it('the limit also cuts the fetch itself: its signal is aborted at the limit', async () => {
        let seen: AbortSignal | undefined;
        fetchMock.mockImplementation((_url: string, init: RequestInit) => { seen = init.signal ?? undefined; return never(); });
        request('GET', '/api/anything').catch(() => {});
        await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS);
        expect(seen?.aborted).toBe(true);
    });

    it('a busy read asked again whose second ask gets no answer: the line, not the browser\'s words', async () => {
        fetchMock
            .mockResolvedValueOnce({ ok: false, status: 429, statusText: '', headers: { get: () => '1' }, json: async () => { throw new SyntaxError('x'); } })
            .mockRejectedValueOnce(new TypeError('Failed to fetch'));
        let error: unknown = null;
        request('GET', '/api/anything').catch((e: unknown) => { error = e; });
        await vi.advanceTimersByTimeAsync(5_000);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect((error as Error | null)?.message).toBe(LINE);
    });

    it('Settings\' Test connection: no answer, a gateway\'s page or a wait past the limit is the line; a status is in the member\'s words', async () => {
        const said = async (reply: () => Promise<unknown>, after = 10) => {
            // The version gate's health read answers new enough; the connection test's own read gets `reply`.
            fetchMock.mockImplementation((url: string) => (url.endsWith('/api/community/health') ? Promise.resolve(answer(200, { version: '9.9.9' })) : reply()));
            let result: { ok: boolean; error?: string } | null = null;
            testNodeConnection('https://riverside.example').then((r) => { result = r; });
            await vi.advanceTimersByTimeAsync(after);
            return result;
        };
        expect(await said(async () => { throw new TypeError('Failed to fetch'); })).toEqual({ ok: false, error: LINE });
        expect(await said(async () => page(502, 'Bad Gateway'))).toEqual({ ok: false, error: LINE });
        expect(await said(never, READ_TIMEOUT_MS)).toEqual({ ok: false, error: LINE });
        expect(await said(async () => page(404, 'Not Found'))).toEqual({ ok: false, error: 'Request failed: 404' });
    });

    it('signedFetch and signedFetchWithKey: a read\'s fetch that throws is the same line (the caller reads the Response otherwise)', async () => {
        vi.useRealTimers();
        fetchMock.mockRejectedValue(new TypeError('Load failed'));
        const a = await signedFetch('GET', '/api/anything').catch((e: unknown) => e) as Error;
        const b = await signedFetchWithKey('GET', '/api/anything', undefined, KEY, KEY).catch((e: unknown) => e) as Error;
        for (const e of [a, b]) {
            expect(e.message).toBe(LINE);
            expect(isNoAnswer(e)).toBe(true);
        }
    });

    it('signedFetch and signedFetchWithKey: a write\'s fetch that throws comes back as it came (it may have left)', async () => {
        vi.useRealTimers();
        fetchMock.mockRejectedValue(new TypeError('Load failed'));
        const thrown = [
            await signedFetch('POST', '/api/anything', { a: 1 }).catch((e: unknown) => e),
            await signedFetch('DELETE', '/api/anything').catch((e: unknown) => e),
            await signedFetchWithKey('POST', '/api/anything', { a: 1 }, KEY, KEY).catch((e: unknown) => e),
            await signedFetchWithKey('PUT', '/api/anything', { a: 1 }, KEY, KEY).catch((e: unknown) => e),
        ];
        for (const e of thrown) {
            expect(e).toBeInstanceOf(TypeError);
            expect((e as Error).message).toBe(WRITE_LINE);
            expect(isNoAnswer(e)).toBe(false);
        }
    });

    it('the other two that read a refusal: a redeem\'s (a write) gateway page is the refusal it was; Home\'s (a read) is the line', async () => {
        vi.useRealTimers();
        fetchMock.mockImplementation((url: string) => Promise.resolve(url.endsWith('/api/community/health') ? answer(200, { version: '9.9.9' }) : page(504, 'Gateway Timeout')));
        const redeem = await redeemInvite('code', KEY, 'Wren', { publicKey: KEY, privateKey: KEY }).catch((e: unknown) => e) as Error & { status?: number };
        expect(redeem.message).toBe('Gateway Timeout');
        expect(redeem.status).toBe(504);
        expect(isNoAnswer(redeem)).toBe(false);
        const home = await getHome().catch((e: unknown) => e) as Error & { status?: number };
        expect(home.message).toBe(LINE);
        expect(home.status).toBe(504);
        expect(isNoAnswer(home)).toBe(true);
    });
});
