/**
 * What signing out goes by in a browser (core sign-out-sheet.ts; DESIGN-account-safety-words-2612-fable.md §2.4, slice AS2),
 * read as the member opens the sheet, and again each time they come back to it. The phone's twin is
 * apps/native/utils/sign-out-facts.ts.
 *
 * The same two answers the "Your way back in" card runs on: the account's say-so in Home's answer (lib/home-cards.ts
 * `wordsSaidKept`), or one said here and still owed to the community; and the sign-ins whose copy this community keeps, from
 * its own list. A copy BeanPool's key vault keeps isn't counted: a browser can't bring the account back from there. What
 * isn't answered in {@link SIGN_OUT_CHECK_MS} is null, never "none".
 */
import type { SignOutFacts } from '@beanpool/core';
import { getHome, getSignInRecovery } from './api';
import { wordsSaidKept } from './home-cards';
import { hasMnemonic, isJoinProvider, type BeanPoolIdentity } from './identity';
import { providerLabel } from './web-join';
import { wordsKeptOwed } from './words-kept';

/** How long the sheet waits for the community before it says it can't check. */
export const SIGN_OUT_CHECK_MS = 8_000;

/** The answer, or null when it failed in any way or took too long: the sheet never waits on more than this. */
function inTime<T>(ask: () => Promise<T>): Promise<T | null> {
    return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), SIGN_OUT_CHECK_MS);
        Promise.resolve().then(ask).then(resolve, () => resolve(null)).finally(() => clearTimeout(timer));
    });
}

/** `keepsNoCopies`: the community keeps no copies of accounts, so adding a sign-in there would be no way back. */
export async function readSignOutFacts(identity: BeanPoolIdentity, keepsNoCopies = false): Promise<SignOutFacts> {
    const [answer, listed] = await Promise.all([
        inTime(() => getHome({ cards: ['safety'] }).then((read) => (read.notModified ? null : read.answer))),
        inTime(getSignInRecovery),
    ]);
    return {
        on: 'browser',
        wordsHere: hasMnemonic(identity),
        saidKept: wordsKeptOwed(identity.publicKey) || (answer && wordsSaidKept(answer)),
        // Only a sign-in this app offers can bring the account back here.
        signIns: listed && [...new Set(listed)].filter(isJoinProvider).map(providerLabel),
        // The one member the community's link route takes a sign-in from (lib/home-cards.ts canAddSignIn).
        canAddSignIn: !keepsNoCopies && !!answer?.cards.safety,
    };
}
