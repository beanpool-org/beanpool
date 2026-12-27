/**
 * What signing out goes by on the phone (core sign-out-sheet.ts; DESIGN-account-safety-words-2612-fable.md §2.4, slice AS2),
 * read as the member opens the sheet, and again each time they come back to it.
 *
 * The same two answers Home's "Your way back in" card runs on, from the same places, asked now:
 * - **said kept**: said on this phone (utils/ways-back.ts `wordsWrittenDown`: Ways back's tick, the card, the recovery kit),
 *   or on any device (Home's answer, `me.wordsKept`, read by the card's own utils/home-cards.ts `safetyWord`). Taken back in
 *   Ways back on this phone, it is not kept, whatever was said before.
 * - **sign-ins**: the copies BeanPool's key vault and the community in use list for this key. Never what the phone only
 *   remembers: a record marked `linked` is written for a sign-in with no copy too (utils/way-back-kept.ts), and a copy
 *   remembered at the vault may have been removed on another device. A copy waiting to be removed is not counted.
 *
 * What isn't answered in {@link SIGN_OUT_CHECK_MS} is null, never "none". Nothing here is a gate: the sheet always lets go.
 *
 * Settings' "Your way back in" row goes by the same two answers (`readWayBackFacts`, slice AS4), so the two can't disagree. It
 * is read whenever Settings is opened, and the key vault is off the everyday path (utils/vault.ts `vaultCopyKnowledge`): there
 * the vault is left alone while the phone knows it keeps no copy, as Settings' recovery banner leaves it.
 */
import type { SignOutFacts } from '@beanpool/core';
import { copiesAtFor } from './copies-rule';
import { hasMnemonic, type BeanPoolIdentity } from './identity';
import { anchorUrl, signedGet } from './node-post';
import { getSavedNodes } from './nodes';
import { offeredProviders, SSO_PROVIDER_NAMES, type SsoProvider } from './sso-providers';
import { hasVault, vaultCopyKnowledge, vaultStatus } from './vault';
import { communityCopyStatus, pendingCommunityRemovals } from './vault-move';
import { wordsWrittenDown, wordsTakenBack } from './ways-back';
import { sameCommunity } from './ways-back-state';

/** How long the sheet waits for the community and the key vault before it says it can't check. */
export const SIGN_OUT_CHECK_MS = 8_000;

/** The answer, or null when it failed in any way or took too long: the sheet never waits on more than this. */
function inTime<T>(ask: () => Promise<T>): Promise<T | null> {
    return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), SIGN_OUT_CHECK_MS);
        Promise.resolve().then(ask).then(resolve, () => resolve(null)).finally(() => clearTimeout(timer));
    });
}

/** The account's own say-so at the community, from Home's answer: null when it gave none that can be read. */
async function saidAt(url: string, identity: BeanPoolIdentity): Promise<boolean | null> {
    const { readHomeAnswer, wordsKeptOn } = await import('./home-cards');
    const res = await signedGet(url, '/api/home?cards=safety', identity);
    const answer = res.ok ? readHomeAnswer(await res.json()) : null;
    if (!answer?.me) return null;
    if (wordsKeptOn(answer)) return true;
    return answer.me.wordsKept === false ? false : null;
}

/** The sign-ins whose copy one community keeps for this key, without any waiting to be removed there. */
async function copiesAt(url: string, identity: BeanPoolIdentity): Promise<SsoProvider[] | null> {
    const [status, pending] = await Promise.all([communityCopyStatus(identity, url), pendingCommunityRemovals(identity)]);
    return status && status.providers.filter((p) => !pending.some((r) => r.provider === p && sameCommunity(r.url, url)));
}

/** The sign-ins whose copy the key vault lists: none in a build without one, or (`everyday`) where the phone knows of none. */
async function copiesAtVault(identity: BeanPoolIdentity, everyday: boolean): Promise<SsoProvider[]> {
    if (!hasVault() || (everyday && (await vaultCopyKnowledge(identity.publicKey)) === 'none')) return [];
    return (await vaultStatus(identity, SIGN_OUT_CHECK_MS)).providers;
}

/** What is kept, from everyone who can say: the two answers the sheet and Settings' row both go by. */
async function readKept(identity: BeanPoolIdentity, url: string | null, everyday: boolean): Promise<Pick<SignOutFacts, 'saidKept' | 'signIns'>> {
    const key = identity.publicKey;
    const [here, takenBack, there, vault, community] = await Promise.all([
        inTime(() => wordsWrittenDown(key)),
        inTime(() => wordsTakenBack(key)),
        url ? inTime(() => saidAt(url, identity)) : null,
        inTime(() => copiesAtVault(identity, everyday)),
        url ? inTime(() => copiesAt(url, identity)) : null,
    ]);
    const found = [...new Set(offeredProviders([...(vault ?? []), ...(community ?? [])]))].map((p) => SSO_PROVIDER_NAMES[p]);
    return {
        saidKept: takenBack ? false : here || there,
        // None found is "none" only when every keeper answered.
        signIns: found.length > 0 || (vault && community) ? found : null,
    };
}

/** Settings' "Your way back in": what is kept, and nothing else asked. */
export async function readWayBackFacts(identity: BeanPoolIdentity): Promise<Pick<SignOutFacts, 'saidKept' | 'signIns'>> {
    return readKept(identity, await inTime(anchorUrl), true);
}

export async function readSignOutFacts(identity: BeanPoolIdentity): Promise<SignOutFacts> {
    const url = await inTime(anchorUrl);
    const [kept, at, saved] = await Promise.all([
        readKept(identity, url, false),
        url ? inTime(() => copiesAtFor(url)) : null,
        inTime(getSavedNodes),
    ]);
    return {
        on: 'phone',
        wordsHere: hasMnemonic(identity),
        ...kept,
        manyCommunities: (saved?.length ?? 0) > 1,
        canAddSignIn: at === 'vault' || at === 'community',
    };
}
