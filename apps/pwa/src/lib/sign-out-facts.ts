/**
 * What signing out goes by in a browser (core sign-out-sheet.ts; DESIGN-account-safety-words-2612-fable.md §2.4, slice AS2),
 * read as the member opens the sheet, and again each time they come back to it. The phone's twin is
 * apps/native/utils/sign-out-facts.ts. Whether a way back is kept is the one answer every place on the web reads
 * (lib/way-back-answer.ts), asked now: a miss here costs an account.
 */
import type { SignOutFacts } from '@beanpool/core';
import { hasMnemonic, type BeanPoolIdentity } from './identity';
import { readWayBack, type WayBackAnswer } from './way-back-answer';

/** `keepsNoCopies`: the community keeps no copies of accounts, so adding a sign-in there would be no way back. */
export async function readSignOutFacts(
    identity: BeanPoolIdentity, keepsNoCopies = false, ask: () => Promise<WayBackAnswer> = () => readWayBack(identity),
): Promise<SignOutFacts> {
    const { saidKept, signIns, canAddSignIn } = await ask();
    return { on: 'browser', wordsHere: hasMnemonic(identity), saidKept, signIns, canAddSignIn: !keepsNoCopies && canAddSignIn };
}
