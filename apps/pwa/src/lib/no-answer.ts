/**
 * A request to the member's community that got no answer (B5 of the 23 Dec sweep: S4, T7's web half).
 *
 * The invariant: every way a web request can end without the community's own answer reaches the screen as ONE line in the
 * member's language, on an error marked `offline: true`, never the browser's own English ("Failed to fetch" in Chrome,
 * "Load failed" in Safari, "NetworkError when attempting to fetch resource." in Firefox) and never a spinner that waits for
 * minutes. The ways:
 *  - the fetch throws (offline, the address unknown, the connection cut, a page that may not ask that address);
 *  - a read waits longer than READ_TIMEOUT_MS for its answer, or for the rest of it;
 *  - a gateway answers in the community's place (a proxy's 502, 503 or 504 page, a tunnel's 52x, with no JSON of the node's).
 *
 * What stays as it was: an answer the community gave (any status, its own words, its `status`, `code` and the rest); a
 * caller's own abort (its AbortError, which the screens that cancel read as "nothing to say"); a busy network's 429 (core
 * busy-answer.ts, its own line). The error has no `status` when nothing answered, so every screen that already reads "no
 * status" as "no answer" (lib/credit-sight.ts refusalText and its kin) reads it as before.
 *
 * Writes get no time limit here: a write that ran out of time may still have landed, and "Couldn't reach your community"
 * would then be untrue and invite a second post or payment. Their thrown fetch is said as the same line, as a read's is.
 */
import { t, word } from '@beanpool/core';

export const NO_ANSWER_WORDS = {
    /** The one line, B4's (#3452) and core's own (names-list-flows.ts UNREACHABLE, invite-ask.ts): one key, one translation. */
    line: word("Couldn't reach your community. Check your connection and try again."),
} as const;

/** How long a read waits for the community's whole answer before it is said as no answer. */
export const READ_TIMEOUT_MS = 20_000;

export type NoAnswerError = Error & { offline: true };

/** The error a request without the community's answer throws: the one line, `offline`, no `status`. */
export function noAnswerError(): NoAnswerError {
    const e = new Error(t(NO_ANSWER_WORDS.line)) as NoAnswerError;
    e.name = 'NoAnswerError';
    e.offline = true;
    return e;
}

/** True for an error that says the community gave no answer (noAnswerError, or a gateway's page in its place). */
export function isNoAnswer(e: unknown): boolean {
    return !!e && typeof e === 'object' && (e as { offline?: unknown }).offline === true;
}

/**
 * A status a gateway in front of the community answers with when the community itself didn't (502, 503, 504, and the
 * 520-530 a tunnel uses): read as no answer only when the body carried no JSON of the node's (api.ts refusalError `unsaid`).
 */
export function isGatewayStatus(status: number): boolean {
    return status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 530);
}

/**
 * One ask's wait for its answer: `signal` for the fetch (the caller's own signal and the time limit, as one), and `reach(p)`
 * for each step that waits on the community (the fetch, then reading its body). A step that throws a network error, or is
 * still waiting at the limit, rejects with noAnswerError; the caller's own abort rejects as it came; any other error (the
 * version gate's line, a body that isn't JSON) passes as it is. The limit holds even for a fetch that ignores its signal.
 * Call `end()` once the answer is read.
 */
export function answerWait(callerSignal: AbortSignal | undefined, timeoutMs: number | null): {
    signal: AbortSignal | undefined;
    reach<T>(step: Promise<T>): Promise<T>;
    end(): void;
} {
    if (timeoutMs === null) {
        return {
            signal: callerSignal,
            reach: <T,>(step: Promise<T>) => step.catch((e: unknown) => { throw saidAs(e, callerSignal, false); }),
            end: () => {},
        };
    }
    const controller = new AbortController();
    let timedOut = false;
    let giveUp: (e: unknown) => void = () => {};
    const limit = new Promise<never>((_, reject) => { giveUp = reject; });
    limit.catch(() => {});
    const timer = setTimeout(() => { timedOut = true; giveUp(noAnswerError()); controller.abort(); }, timeoutMs);
    const onAbort = () => controller.abort(callerSignal?.reason);
    if (callerSignal?.aborted) onAbort();
    else callerSignal?.addEventListener('abort', onAbort, { once: true });
    return {
        signal: controller.signal,
        reach: <T,>(step: Promise<T>) => Promise.race([step, limit]).catch((e: unknown) => { throw saidAs(e, callerSignal, timedOut); }),
        end: () => {
            clearTimeout(timer);
            callerSignal?.removeEventListener('abort', onAbort);
        },
    };
}

/** What a failed step throws: the caller's abort as it came, no answer as noAnswerError, anything else as it is. */
function saidAs(e: unknown, callerSignal: AbortSignal | undefined, timedOut: boolean): unknown {
    if (callerSignal?.aborted) return e;
    if (isNoAnswer(e)) return e;
    if (timedOut || e instanceof TypeError) {
        // The browser's own words, for whoever reads the console; the member reads the line.
        console.warn('[API] No answer from the community:', e);
        return noAnswerError();
    }
    return e;
}
