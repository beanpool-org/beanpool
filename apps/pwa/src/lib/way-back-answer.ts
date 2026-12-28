/**
 * What gets this account back: the one answer every place on the web reads (DESIGN-account-safety-words-2612-fable.md §2.2 and
 * §2.3, slice AS5; the reviews of #3537, whose twin is apps/native/utils/way-back-answer.ts). Settings' row, card and screen,
 * "Where your account can be brought back from" and the sign-out sheet read {@link readWayBack}; Home's card and First steps
 * read lib/home-cards.ts `wayBackAtHome`, the same answer made of what Home's own answer already says, so Home asks nothing
 * more. None asks by itself (way-back-one-answer.test.tsx holds that).
 *
 * - **said kept**: the member's own word on their 12 words: said in this browser (lib/words-kept.ts), else the account's, as
 *   the community says it (Home's `me.wordsKept`).
 * - **sign-ins**: the copies this community lists for this key; where the list doesn't come but Home says there is none, none.
 *   A copy BeanPool's key vault keeps isn't counted: a browser can't bring the account back from there. Another community is
 *   never asked: the web app talks to its own.
 *
 * What gets no answer in {@link WAY_BACK_CHECK_MS} is null, "not known": nothing found is then `unknown`, never `nothing`, so
 * nobody warns and nobody says it is kept. A community that says the key has no account there (closed, moved to a new key, only a
 * visitor) has answered: nothing there brings it back.
 */
import { wayBackKind, type SignOutFacts, type WayBackState } from '@beanpool/core';
import { getHome, getSignInRecovery, noAccountThere } from './api';
import { wayBackAtHome } from './home-cards';
import { isJoinProvider, type BeanPoolIdentity } from './identity';
import { providerLabel } from './web-join';
import { wordsSaidHere } from './words-kept';

/** How long the community gets before it is "not known". */
export const WAY_BACK_CHECK_MS = 8_000;

export interface WayBackAnswer extends Pick<SignOutFacts, 'saidKept' | 'signIns'> {
    kind: WayBackState['kind'];
    /** The community's own list, as it came (a sign-in this app doesn't offer included). undefined: still asking; null: no answer. */
    listed: string[] | null | undefined;
    /** The community's link route takes a sign-in from this member (`wayBackAtHome`). */
    canAddSignIn: boolean;
}

/** The answer, or null when it failed in any way or took too long: nothing waits on more than this. */
function inTime<T>(ask: () => Promise<T>): Promise<T | null> {
    return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), WAY_BACK_CHECK_MS);
        Promise.resolve().then(ask).then(resolve, () => resolve(null)).finally(() => clearTimeout(timer));
    });
}

/** The one answer, asked now. Said in this browser is read last, so a word said meanwhile counts. */
export async function readWayBack(identity: Pick<BeanPoolIdentity, 'publicKey'>): Promise<WayBackAnswer> {
    const [home, listed] = await Promise.all([
        inTime(async () => {
            try {
                const read = await getHome({ cards: ['safety'] });
                return read.notModified ? null : wayBackAtHome(read.answer);
            } catch (e) {
                return noAccountThere(e) ? { saidKept: false, signIn: false, canAddSignIn: false } : null;
            }
        }),
        inTime(getSignInRecovery),
    ]);
    const facts = {
        saidKept: wordsSaidHere(identity.publicKey) || (home?.saidKept ?? null),
        // Only a sign-in this app offers can bring the account back here.
        signIns: listed ? [...new Set(listed)].filter(isJoinProvider).map(providerLabel) : home?.signIn === false ? [] : null,
    };
    return { ...facts, kind: wayBackKind(facts), listed, canAddSignIn: !!home?.canAddSignIn };
}

/** The answer once the member said the words are kept (it can only be told yes), before any community has heard it. */
export const withWordsKept = (known: WayBackAnswer | undefined): WayBackAnswer =>
    ({ signIns: null, listed: undefined, canAddSignIn: false, ...known, saidKept: true, kind: 'kept' });
