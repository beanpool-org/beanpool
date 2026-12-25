/**
 * What utils/db.ts throws on its own when a signed send or read fails, in the member's language (words S3l).
 *
 * Every signed send and read goes through db.ts (_signedRequest, signedRequestWithMethod, signedGet, and the sends that
 * sign for themselves: a post, a poll vote, a new chat, an initiative's cancel, …), signed with the member's key, so it
 * never reaches the words layer. With no community set, no key, a send that failed without a reason, or a refusal with
 * no body, it throws its own English sentence; the screens that show it word it here by the exact sentence
 * (components/event-lines.ts hands on what it doesn't know; the Treasury, groups, Decisions, polls, friends, a DM's
 * start). The chat's own sentences are utils/chat-line-words.ts's, which this hands on to. db.ts is not touched. A
 * node's own words (a refusal's reason) are shown exactly as given (slice S4): the node writes them in the language the
 * phone sends. utils/__tests__/events-words-render.test.ts and shared-sentences-words.test.ts hold each to the throw in
 * db.ts it stands for.
 */
import { LOST_ANSWER_TITLE_WORDS, LOST_ANSWER_WORDS, t, word, type WordKey } from '@beanpool/core';
import { chatLineWords } from '../utils/chat-line-words';

const FIXED: Readonly<Record<string, WordKey>> = {
    // _signedRequest: no community set, no key, and a send that failed without a reason.
    'You are off-grid. Please connect to a BeanPool Node to perform this action.': word('You are off-grid. Please connect to a BeanPool Node to perform this action.'),
    'No identity found. You must be logged in.': word('No identity found. You must be logged in.'),
    'Network request failed. You must be connected to a node.': word('Network request failed. You must be connected to a node.'),
    // The sends that sign for themselves (createPost, votePoll, closePoll, rsvpEvent, updatePost, …): no community set, no key.
    'You are currently offline.': word('You are currently offline.'),
    'No identity found.': word('No identity found.'),
    'Not logged in. Identity required.': word('Not logged in. Identity required.'),
    // createPost: no community set, a refusal without the node's words, and a send that failed without a reason.
    'You are currently offline. Please connect to a BeanPool Node to broadcast your post.': word('You are currently offline. Please connect to a BeanPool Node to broadcast your post.'),
    'Network request failed or server rejected the post.': word('Network request failed or server rejected the post.'),
    'Network request failed. You must be connected to a node to post.': word('Network request failed. You must be connected to a node to post.'),
    // votePoll and closePoll: a refusal without the node's words.
    'Failed to record vote': word('Failed to record vote'),
    'Failed to close poll': word('Failed to close poll'),
    // createConversationApi (a DM's start): no community set, a refusal without the node's words, a send that failed.
    'You are off-grid. Please connect to a node first.': word('You are off-grid. Please connect to a node first.'),
    'Failed to create conversation thread.': word('Failed to create conversation thread.'),
    'Network request failed when creating thread.': word('Network request failed when creating thread.'),
    // deleteCrowdfundProjectApi (an initiative's cancel): no community set, and a send that failed without a reason.
    'You are currently offline. Please connect to a BeanPool Node to cancel your initiative.': word('You are currently offline. Please connect to a BeanPool Node to cancel your initiative.'),
    'Network request failed. You must be connected to a node to cancel initiatives.': word('Network request failed. You must be connected to a node to cancel initiatives.'),
    // addFriendLocal and removeFriendOnNode: a refusal without the node's words, and a removal the node never heard.
    'Your community did not add them.': word('Your community did not add them.'),
    'Couldn’t reach your community, so they are still your friend. Check your connection and try again.': word('Couldn’t reach your community, so they are still your friend. Check your connection and try again.'),
    // removeFriendOnNode: a removal whose answer was lost, which the node may have taken (core's words, both apps').
    [LOST_ANSWER_WORDS.friendRemoval]: LOST_ANSWER_WORDS.friendRemoval,
    // getGroupForLanding: no answer the phone can read.
    'Could not reach the node.': word('Could not reach the node.'),
    // Pledges: refusal when a project deadline has passed.
    "This project's deadline has passed: it takes no more pledges.": word("This project's deadline has passed: it takes no more pledges."),
};

/** db.ts's sentences with a status or the node's answer in them. */
const FILLED: ReadonlyArray<[RegExp, (m: RegExpExecArray) => string]> = [
    // _signedRequest: a refusal with no body at all.
    [/^Server returned (\d+)$/, (m) => t('Server returned {status}', { status: m[1] })],
    // getEnterpriseLedger: a refusal without the node's words.
    [/^Could not load enterprise ledger \((\d+)\)$/, (m) => t('Could not load enterprise ledger ({status})', { status: m[1] })],
    // deleteCrowdfundProjectApi: the node's answer as it came, after db.ts's sentence.
    [/^Failed to cancel initiative: ([\s\S]*)$/, (m) => t('Failed to cancel initiative: {reason}', { reason: m[1] })],
];

/**
 * The phone's (or a browser's) own words for a request that got no answer, which db.ts hands on as they came (`e.message ||
 * …` in _signedRequest, createPost, a DM's start, an initiative's cancel): React Native's "Network request failed" and
 * "Network request timed out", an abort's "Aborted", and the browsers' "Failed to fetch", "Load failed" and "NetworkError
 * when attempting to fetch resource.". A member never reads them (walk of 25 Dec: "Not saved" said "Network request
 * failed"): they read the one plain line B4 (#3452) and core use for no answer.
 */
const PLATFORM_NO_ANSWER: readonly RegExp[] = [
    /^network request (failed|timed out)\.?$/i,
    /^(the operation was |this operation was )?abort(ed)?\.?$/i,
    /^signal is aborted without reason\.?$/i,
    /^failed to fetch\.?$/i,
    /^load failed\.?$/i,
    /^networkerror when attempting to fetch resource\.?$/i,
    /^the (internet|network) connection (appears to be offline|was lost)\.?$/i,
    /^the request timed out\.?$/i,
];

/** The one line for no answer: B4's (#3452), core's UNREACHABLE (names-list-flows.ts), components/ReadFailed.tsx's. */
export const NO_ANSWER_WORDS = {
    line: word("Couldn't reach your community. Check your connection and try again."),
} as const;

/** Whether `english` is the platform's own words for a request that got no answer (PLATFORM_NO_ANSWER). */
export function isPlatformNoAnswer(english: string): boolean {
    const said = english.trim();
    return PLATFORM_NO_ANSWER.some((p) => p.test(said));
}

/**
 * A write that moves Beans or credit line and carries no payment id (the Wallet's Send and Credit line gift, a pledge, a
 * sweep to the Commons): sent twice, it pays twice. Its lost answer is never the plain line's "try again": the node may
 * have taken it before the answer was lost (core PAY_UNANSWERED, names-list-debts.ts; the web's lib/debts.ts). Core's
 * sentence word for word (utils/__tests__/payment-lost-answer.test.ts holds them together).
 */
export const PAY_UNANSWERED_WORDS = {
    line: word('Your community’s server didn’t answer, so this payment may have gone through. Check your Ledger before you pay again.'),
} as const;

/** db.ts's own sentences for no answer: a request's deadline (READ_GAVE_UP_TEXT), and _signedRequest's for a send that failed without a reason. */
const NO_ANSWER_THROWN: ReadonlySet<string> = new Set([
    'Could not reach the node.',
    'Network request failed. You must be connected to a node.',
]);

/**
 * Whether such a write's failure is a lost answer, so it may have paid: no answer came (the platform's own words, or
 * db.ts's for no answer), a 5xx (a gateway's page, or the node failing part way: names-debts.ts counts any 5xx so), or a
 * 2xx whose body was not the node's JSON (its parse threw). A refusal below 500 (the node's words, a busy network's 429)
 * paid nothing.
 */
export function paymentAnswerLost(e: unknown): boolean {
    return writeAnswerLost(e);
}

/**
 * The same rule for any write whose answer was lost, payment or not: the node may have done it (a friend's removal,
 * utils/db.ts removeFriendOnNode, says so in core's LOST_ANSWER_WORDS.friendRemoval).
 */
export function writeAnswerLost(e: unknown): boolean {
    const err = (e ?? {}) as { message?: unknown; status?: unknown; name?: unknown };
    if (typeof err.status === 'number') return err.status === 0 || err.status >= 500;
    if (err.name === 'SyntaxError') return true;
    const said = typeof err.message === 'string' ? err.message.trim() : '';
    return isPlatformNoAnswer(said) || NO_ANSWER_THROWN.has(said);
}

/**
 * What a write that moves Beans or credit line with no payment id says when it throws: PAY_UNANSWERED_WORDS for a lost
 * answer (paymentAnswerLost), else db.ts's sentence or the node's words (signedRequestWords), else `fallback`.
 */
export function paymentFailedWords(e: unknown, fallback: string): string {
    if (paymentAnswerLost(e)) return t(PAY_UNANSWERED_WORDS.line);
    const message = (e as { message?: unknown } | null)?.message;
    return typeof message === 'string' && message ? signedRequestWords(message) : fallback;
}

/**
 * The title over a failed write's line in an alert: `failed` ("Not removed", "Redemption Failed", "Couldn't join", "Pledge
 * Failed", "Sweep failed") over a line that says it didn't happen or why, and core's LOST_ANSWER_TITLE_WORDS ("No answer")
 * over a lost answer's line, which says the community may have done it (a friend's removal, an invite's redeem, a payment
 * with no id): a title never says nothing happened above a line that says it may have. Read from the line as shown (each a
 * t()'d sentence of core's or this file's), so every alert that shows one of them gets it, whichever error brought it.
 */
export function failedTitle(line: string, failed: string): string {
    const lost = [t(LOST_ANSWER_WORDS.friendRemoval), t(LOST_ANSWER_WORDS.join), t(PAY_UNANSWERED_WORDS.line)];
    return lost.includes(line) ? t(LOST_ANSWER_TITLE_WORDS.title) : failed;
}

/** One of db.ts's sentences in the member's language; a node's own words, or anything else, exactly as given. */
export function signedRequestWords(english: string): string {
    if (Object.prototype.hasOwnProperty.call(FIXED, english)) return t(FIXED[english]);
    if (isPlatformNoAnswer(english)) return t(NO_ANSWER_WORDS.line);
    for (const [pattern, say] of FILLED) {
        const m = pattern.exec(english);
        if (m) return say(m);
    }
    // signedGet's and signedRequestWithMethod's, and a chat's (a line not sent, a chat not opened): the chat's table.
    return chatLineWords(english);
}
