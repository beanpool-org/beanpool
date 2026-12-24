import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pseudoLocalise, setLanguage } from '@beanpool/core';

// No identity: the answer is under test, not the signature request() adds.
vi.mock('./identity', () => ({ loadIdentity: vi.fn(async () => null) }));

import { request, signedFetch, signedFetchWithKey, testNodeConnection } from './api';
import { NO_ANSWER_WORDS, READ_TIMEOUT_MS, isNoAnswer } from './no-answer';

/**
 * B5 of the 23 Dec sweep (S4, P11, T7's web half). THE INVARIANT: a request to the member's community that gets no answer
 * (the fetch throws in any browser's words, a read waits past READ_TIMEOUT_MS, a gateway's page stands in the node's place)
 * rejects with ONE line in the member's language, marked `offline`, with no status of its own; an answer the node gave
 * keeps its own words and status, and a caller's own abort stays an AbortError. One table walks every way.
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
    | { kind: 'abort' }
    | { kind: 'value'; value: unknown }
    | { kind: 'still-waiting' };

type Row = {
    name: string;
    method: 'GET' | 'POST';
    fetch: (init: RequestInit) => Promise<unknown>;
    /** How long to let the clock run before reading the outcome. */
    after?: number;
    abort?: boolean;
    expected: Outcome;
};

const ROWS: Row[] = [
    { name: 'Chrome offline: TypeError "Failed to fetch"', method: 'GET', fetch: async () => { throw new TypeError('Failed to fetch'); }, expected: { kind: 'no-answer' } },
    { name: 'Safari offline: TypeError "Load failed"', method: 'GET', fetch: async () => { throw new TypeError('Load failed'); }, expected: { kind: 'no-answer' } },
    { name: 'Firefox offline: TypeError "NetworkError…"', method: 'GET', fetch: async () => { throw new TypeError('NetworkError when attempting to fetch resource.'); }, expected: { kind: 'no-answer' } },
    { name: 'a write whose fetch throws', method: 'POST', fetch: async () => { throw new TypeError('Failed to fetch'); }, expected: { kind: 'no-answer' } },
    { name: 'a read that never answers: given up at the limit', method: 'GET', fetch: never, after: READ_TIMEOUT_MS, expected: { kind: 'no-answer' } },
    { name: 'a read that never answers: still waiting just before the limit', method: 'GET', fetch: never, after: READ_TIMEOUT_MS - 100, expected: { kind: 'still-waiting' } },
    { name: 'a read whose headers came and whose body never does', method: 'GET', fetch: async () => ({ ok: true, status: 200, statusText: '', json: never }), after: READ_TIMEOUT_MS, expected: { kind: 'no-answer' } },
    { name: 'a read cut off mid-body (TypeError from json())', method: 'GET', fetch: async () => ({ ok: true, status: 200, statusText: '', json: async () => { throw new TypeError('network error'); } }), expected: { kind: 'no-answer' } },
    { name: 'a write is never timed out (it may still land)', method: 'POST', fetch: never, after: READ_TIMEOUT_MS * 3, expected: { kind: 'still-waiting' } },
    { name: 'the caller\'s own abort stays an AbortError', method: 'GET', fetch: (init) => new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')))), abort: true, expected: { kind: 'abort' } },
    { name: 'a proxy\'s 502 page in the node\'s place', method: 'GET', fetch: async () => page(502, 'Bad Gateway'), expected: { kind: 'no-answer', status: 502 } },
    { name: 'a proxy\'s 503 page', method: 'POST', fetch: async () => page(503, 'Service Unavailable'), expected: { kind: 'no-answer', status: 503 } },
    { name: 'a proxy\'s 504 page', method: 'GET', fetch: async () => page(504, 'Gateway Timeout'), expected: { kind: 'no-answer', status: 504 } },
    { name: 'a tunnel\'s 522 page', method: 'GET', fetch: async () => page(522, ''), expected: { kind: 'no-answer', status: 522 } },
    { name: 'the node\'s own 502 in JSON is its answer', method: 'GET', fetch: async () => answer(502, { error: 'The peer did not answer' }, 'Bad Gateway'), expected: { kind: 'refusal', message: 'The peer did not answer', status: 502 } },
    { name: 'the node\'s own 500 in JSON is its answer', method: 'POST', fetch: async () => answer(500, { error: 'That post is closed' }), expected: { kind: 'refusal', message: 'That post is closed', status: 500 } },
    { name: 'a proxy\'s 403 page is not "no answer" (something refused)', method: 'GET', fetch: async () => page(403, 'Forbidden'), expected: { kind: 'refusal', message: 'Forbidden', status: 403 } },
    { name: 'an answer is read as before', method: 'GET', fetch: async () => answer(200, { fine: true }), expected: { kind: 'value', value: { fine: true } } },
];

async function outcomeOf(row: Row): Promise<Outcome> {
    fetchMock.mockImplementation((_url: string, init: RequestInit) => row.fetch(init));
    const controller = new AbortController();
    type Settled = { ok: true; value: unknown } | { ok: false; error: unknown };
    const box: { settled: Settled | null } = { settled: null };
    request(row.method, '/api/anything', row.method === 'POST' ? { a: 1 } : undefined, controller.signal)
        .then((value) => { box.settled = { ok: true, value }; }, (error) => { box.settled = { ok: false, error }; });
    if (row.abort) {
        await vi.advanceTimersByTimeAsync(10);
        controller.abort();
    }
    await vi.advanceTimersByTimeAsync(row.after ?? 10);
    const done = box.settled;
    if (!done) return { kind: 'still-waiting' };
    if (done.ok) return { kind: 'value', value: done.value };
    const e = done.error as { name?: string; message?: string; status?: number; offline?: boolean };
    if (e.name === 'AbortError') return { kind: 'abort' };
    if (isNoAnswer(e)) {
        // The line, word for word, and nothing of the browser's own.
        expect(e.message).toBe(LINE);
        return e.status === undefined ? { kind: 'no-answer' } : { kind: 'no-answer', status: e.status };
    }
    return { kind: 'refusal', message: e.message ?? '', status: e.status ?? -1 };
}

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

    it('signedFetch and signedFetchWithKey: a fetch that throws is the same line (the caller reads the Response otherwise)', async () => {
        vi.useRealTimers();
        fetchMock.mockRejectedValue(new TypeError('Load failed'));
        const a = await signedFetch('GET', '/api/anything').catch((e: unknown) => e) as Error;
        const b = await signedFetchWithKey('GET', '/api/anything', undefined, KEY, KEY).catch((e: unknown) => e) as Error;
        for (const e of [a, b]) {
            expect(e.message).toBe(LINE);
            expect(isNoAnswer(e)).toBe(true);
        }
    });
});
