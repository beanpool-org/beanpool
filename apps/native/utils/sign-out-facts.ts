/**
 * What signing out goes by on the phone (core sign-out-sheet.ts; DESIGN-account-safety-words-2612-fable.md §2.4, slice AS2),
 * read as the member opens the sheet, and again each time they come back to it: the one answer about what gets the account
 * back (utils/way-back-answer.ts), everyone asked now, and what only the sheet needs beside it.
 *
 * What isn't answered in {@link SIGN_OUT_CHECK_MS} is null, never "none". Nothing here is a gate: the sheet always lets go.
 */
import type { SignOutFacts } from '@beanpool/core';
import { copiesAtFor } from './copies-rule';
import { hasMnemonic, type BeanPoolIdentity } from './identity';
import { anchorUrl } from './node-post';
import { getSavedNodes } from './nodes';
import { inTime, readWayBack, WAY_BACK_CHECK_MS } from './way-back-answer';

/** How long the sheet waits for the community and the key vault before it says it can't check. */
export const SIGN_OUT_CHECK_MS = WAY_BACK_CHECK_MS;

export async function readSignOutFacts(identity: BeanPoolIdentity): Promise<SignOutFacts> {
    const [{ saidKept, signIns, elsewhere }, at, saved] = await Promise.all([
        readWayBack(identity, 'sign-out'),
        inTime(anchorUrl).then((url) => (url ? inTime(() => copiesAtFor(url)) : null)),
        inTime(getSavedNodes),
    ]);
    return {
        on: 'phone',
        wordsHere: hasMnemonic(identity),
        saidKept, signIns, elsewhere,
        manyCommunities: (saved?.length ?? 0) > 1,
        canAddSignIn: at === 'vault' || at === 'community',
    };
}
