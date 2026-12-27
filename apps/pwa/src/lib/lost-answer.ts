/**
 * A web write whose answer was lost, said the same way on every screen, as the phone says it
 * (apps/native/components/signed-request-lines.ts paymentAnswerLost and paymentFailedWords).
 *
 * api.ts `request` hands a WRITE's lost answer to its caller as it came (lib/no-answer.ts): the browser's TypeError ("Failed
 * to fetch", "Load failed", "NetworkError when attempting to fetch resource.") with no status, a SyntaxError when a 2xx's
 * body was not the node's JSON, an abort, a gateway's page in the node's place (502, 503, 504, a tunnel's 52x: its status
 * text, `unsaid`), or the node failing part way (a 500, in its own words). The node may have done the write in each of
 * those. So a screen never shows those words, never says nothing happened, and for a write whose repeat would do it twice
 * (a payment with no id) never says "try again". lib/lost-answer.test.ts holds every web write that moves value or changes
 * who is in or connected to its words here.
 */
import { isBusyError, LOST_ANSWER_WORDS, repeatRefusalText, t, word } from '@beanpool/core';
import { PAY_WORDS } from './debts';

/** The error names a lost answer comes as: the fetch threw, a 2xx's body was not JSON, or the ask was stopped. */
const LOST_NAMES: ReadonlySet<string> = new Set(['TypeError', 'SyntaxError', 'AbortError', 'TimeoutError']);

/**
 * Whether a write's failure is a lost answer, so the node may have done it: no answer came (a lost-answer error name, or
 * lib/no-answer.ts's `offline`), a status of 0, or one of 500 or more (a gateway's page or the node failing part way). A
 * refusal below 500 (the node's words, a proxy's page, a busy network's 429) did nothing; so did an error raised before
 * anything was sent (the version gate's NodeTooOldError, a missing key).
 */
export function writeAnswerLost(e: unknown): boolean {
    const err = (e ?? {}) as { status?: unknown; name?: unknown; offline?: unknown };
    if (typeof err.status === 'number') return err.status === 0 || err.status >= 500;
    if (err.offline === true) return true;
    return typeof err.name === 'string' && LOST_NAMES.has(err.name);
}

/**
 * The words of a refusal the node made (an answer below 500 with its own JSON: already in the member's language), or of a
 * busy network (core's busy sentence); null for a proxy's page, whose only words are its status text, and for no words.
 */
function refusalWords(e: unknown): string | null {
    const err = (e ?? {}) as { message?: unknown; unsaid?: unknown };
    const said = typeof err.message === 'string' ? err.message.trim() : '';
    if (!said) return null;
    if (isBusyError(e)) return said;
    return err.unsaid === true ? null : said;
}

/**
 * What a write that moves Beans or credit line with no payment id says when it throws (the Wallet's Send and Credit line
 * gift, a pledge, a sweep to the Commons): sent twice, it pays twice. A lost answer: core's PAY_UNANSWERED ("…may have gone
 * through. Check your Ledger before you pay again."), never "try again". A proxy's page below 500: nothing was paid, in
 * plain words. Else the node's words, or `fallback`.
 */
export function paymentFailedWords(e: unknown, fallback: string): string {
    if (writeAnswerLost(e)) return t(PAY_WORDS.unanswered);
    if ((e as { unsaid?: unknown } | null)?.unsaid === true && !isBusyError(e)) return t(PAY_WORDS.refusedUnsaid);
    return refusalWords(e) ?? fallback;
}

export const FRIEND_REMOVAL_WORDS = {
    /** A friend's removal that didn't go through, nor may have: they stay listed (People's Friends, Settings → Blocked). */
    notRemoved: word('That did not go through, so they are still your friend. Please try again.'),
} as const;

/**
 * What a friend's removal that threw says. A lost answer: they may have been removed, and Remove again finds out (the node
 * answers a second removal "not found", read as done: core friendRemovalNoneThere). Else the node's words, or
 * FRIEND_REMOVAL_WORDS.notRemoved: never "still your friend" for a removal the node may have taken.
 */
export function friendNotRemovedWords(e: unknown): string {
    if (writeAnswerLost(e)) return t(LOST_ANSWER_WORDS.friendRemoval);
    return refusalWords(e) ?? t(FRIEND_REMOVAL_WORDS.notRemoved);
}

/** What an invite's redeem whose answer was lost says (WelcomePage): they may have joined, and Try again finds out. */
export function joinLostWords(): string {
    return t(LOST_ANSWER_WORDS.join);
}

/**
 * What a member who has left the form is told of a post or an event's edit that failed: `what` failed, in the sentence the
 * form has for it, and under it the node's reason where it gave one. Never the browser's words, nor a proxy's.
 */
export function failedAwayWords(e: unknown, what: string): string {
    const why = writeAnswerLost(e) ? null : refusalWords(e);
    return why ? `${what}\n\n${repeatRefusalText(why)}` : what;
}
