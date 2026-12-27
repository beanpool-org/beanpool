/**
 * A read from the member's community that got no answer (B5 of the 23 Dec sweep: S4, T7's web half).
 *
 * The invariant: every way a web READ can end without the community's own answer reaches the screen as ONE line in the
 * member's language, on an error marked `offline: true`, never the browser's own English ("Failed to fetch" in Chrome,
 * "Load failed" in Safari, "NetworkError when attempting to fetch resource." in Firefox) and never a spinner that waits for
 * minutes. The ways:
 *  - the fetch throws (offline, the address unknown, the connection cut, a page that may not ask that address);
 *  - it waits longer than READ_TIMEOUT_MS for its answer, or for the rest of it;
 *  - a gateway answers in the community's place (a proxy's 502, 503 or 504 page, a tunnel's 52x, with no JSON of the node's).
 *
 * What stays as it was: an answer the community gave (any status, its own words, its `status`, `code` and the rest); a
 * caller's own abort (its AbortError, which the screens that cancel read as "nothing to say"); a busy network's 429 (core
 * busy-answer.ts, its own line). The error has no `status` when nothing answered, so every screen that already reads "no
 * status" as "no answer" (lib/credit-sight.ts refusalText and its kin) reads it as before.
 *
 * All of that is for READS (GET) only. A WRITE (any other method) is left as it was in everything a screen decides on: no
 * time limit, and a fetch that throws or a body cut off reaches its caller as the browser's TypeError, with no status and not
 * `offline`; a gateway's page keeps its status, its page's words and `unsaid`. Only the TypeError's words change, to
 * `writeLine`: a screen that prints a message never prints "Failed to fetch". The node may have done a write before its answer was lost: a proxy's
 * 502, 503, 504 or 524 and a tunnel's 520 can each come after the ask was passed on (the page doesn't say which), and a
 * connection cut after the ask left throws the same TypeError as one that never left. "Couldn't reach your community. ... try again" would then be untrue and invite a
 * second post or payment (the Wallet's Send has no retry id). The money paths already read those as "may have gone
 * through": no status, or a status of 500 or more (lib/debts.ts unansweredPayment, core bills.ts billAnswerLost).
 */
import { t, word } from '@beanpool/core';

export const NO_ANSWER_WORDS = {
    /** The one line, B4's (#3452) and core's own (names-list-flows.ts UNREACHABLE, invite-ask.ts): one key, one translation. */
    line: word("Couldn't reach your community. Check your connection and try again."),
    /** A write's lost answer: it may have been done, so it never says "try again" without "check first". */
    writeLine: word('Your community’s server didn’t answer, so this may or may not have gone through. Check before you try again.'),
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

/** A read: the only method that is timed out, asked again when busy, and said as no answer (a write never is). */
export function isReadMethod(method: string): boolean {
    return method.toUpperCase() === 'GET';
}

/**
 * A status a gateway in front of the community answers with when the community itself didn't (502, 503, 504, and the
 * 520-530 a tunnel uses): read as no answer only on a READ, and only when the body carried no JSON of the node's (api.ts
 * refusalError `unsaid`). A write's stays the refusal it was: the node may have done it.
 */
export function isGatewayStatus(status: number): boolean {
    return status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 530);
}

/**
 * One ask's wait for its answer: `signal` for the fetch (the caller's own signal and the time limit, as one), and `reach(p)`
 * for each step that waits on the community (the fetch, then reading its body). On a READ, a step that throws a network
 * error, or is still waiting at `timeoutMs` (null: no limit), rejects with noAnswerError; the caller's own abort rejects as
 * it came; any other error (the version gate's line, a body that isn't JSON) passes as it is. The limit holds even for a
 * fetch that ignores its signal. On a WRITE, `signal` is the caller's own and no step is timed out or said as no answer: a
 * network error is the same TypeError, its words in the member's language (see the top of this file). Call `end()` once the answer is read.
 */
export function answerWait(method: string, callerSignal: AbortSignal | undefined, timeoutMs: number | null): {
    signal: AbortSignal | undefined;
    reach<T>(step: Promise<T>): Promise<T>;
    end(): void;
} {
    if (!isReadMethod(method)) {
        return {
            signal: callerSignal,
            reach: <T,>(step: Promise<T>) => writeSaid(step, callerSignal),
            end: () => {},
        };
    }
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

/**
 * A write's step: a network error is the same TypeError, its words in the member's language; anything else as it is. For
 * answerWait above, and for the writes that fetch for themselves (another community, the pairing relay).
 */
export function writeSaid<T>(step: Promise<T>, callerSignal?: AbortSignal): Promise<T> {
    return step.catch((e: unknown) => {
        if (!callerSignal?.aborted && e instanceof TypeError) e.message = t(NO_ANSWER_WORDS.writeLine);
        throw e;
    });
}

/** What a failed step throws: the caller's abort as it came, no answer as noAnswerError, anything else as it is. */
function saidAs(e: unknown, callerSignal: AbortSignal | undefined, timedOut: boolean): unknown {
    if (callerSignal?.aborted) return e;
    if (isNoAnswer(e)) return e;
    // The browser's own words stay in its console and network panel; the member reads the line.
    if (timedOut || e instanceof TypeError) return noAnswerError();
    return e;
}
