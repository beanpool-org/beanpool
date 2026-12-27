/**
 * What gets this account back, and where: the one answer every place on the phone reads (reviews of #3537). Settings' row, card
 * and screen, the sign-out sheet, the tick in Ways back, Home's card and First steps, and the bell's line each asked their own
 * part of it once, so one said "Not kept safe yet" while another had just said the account was safe. None asks by itself now
 * (__tests__/way-back-one-answer.test.ts holds that).
 *
 * - **said kept**: the member's own word on their 12 words. The newest said on this phone stands (utils/words-kept.ts), a tick
 *   taken back included; else the account's, as the community in use says it (Home's `me.wordsKept`).
 * - **sign-ins here**: the copies BeanPool's key vault and the community in use list for this key. Either brings the account
 *   back with a plain sign-in.
 * - **a sign-in elsewhere**: a copy at the community the "one way back" record is about, where that is another one ("Add a
 *   sign-in" adds it there). The account's key is one key, so it is a real way back, said with that community's name.
 *
 * Each keeper is asked. A record marked `linked` never counts by itself (it is written for a sign-in with no copy too), nor
 * does a copy waiting to be removed. A keeper that gives no answer in {@link WAY_BACK_CHECK_MS} is "not known": nothing found
 * is then `unknown`, never `nothing`, so nobody warns, and nobody says it is kept. A community that says the key has no account
 * there (deleted, say) has answered: nothing there brings it back.
 *
 * How much is asked:
 * - `sign-out`: everyone, now. A miss there costs an account.
 * - `settings`: the same, but the key vault, off the everyday path, is left alone while the phone knows it keeps no copy
 *   (utils/vault.ts `vaultCopyKnowledge`).
 * - `glance` (Home, the bell): only whether one is kept. It stops at the first yes, takes the phone's note of a sign-in's copy
 *   at the key vault, takes from Home's own answer what that says (`heard`), and asks a keeper at most once in 30 minutes,
 *   whatever it answered, as the card's other ask is bounded (one-way-back.ts `ONE_WAY_BACK_ASK_EVERY_MS`).
 */
import { wayBackKind, type SignOutFacts, type WayBackState } from '@beanpool/core';
import { communityName } from './community-name';
import { communityKeyOf } from './community-index';
import { GLOBAL_NODE_URL } from './global-node-url';
import type { BeanPoolIdentity } from './identity';
import { anchorUrl, signedGet } from './node-post';
import { getSavedNodes } from './nodes';
import { ONE_WAY_BACK_ASK_EVERY_MS, readOneWayBack } from './one-way-back';
import { offeredProviders, SSO_PROVIDER_NAMES, type SsoProvider } from './sso-providers';
import { hasVault, vaultCopyKnowledge, vaultSignInCopyKnown, vaultStatus } from './vault';
import { communityCopyStatus, pendingCommunityRemovals } from './vault-move';
import { wordsTakenBack, wordsWrittenDown } from './ways-back';
import { sameUrl } from './words-kept';

/** How long a keeper gets before it is "not known". */
export const WAY_BACK_CHECK_MS = 8_000;

export type WayBackFacts = Pick<SignOutFacts, 'saidKept' | 'signIns' | 'elsewhere'>;
/** The answer. At a glance the sign-ins may be left out: `kind` alone says whether one is kept. */
export type WayBackAnswer = WayBackFacts & { kind: WayBackState['kind'] };

/** What Home's answer already says of the community it is about: null where it doesn't say. */
export interface HeardAtHome { url: string; saidKept: boolean | null; signIn: boolean | null }

/** The answer, or null when it failed in any way or took too long: nothing waits on more than this. */
export function inTime<T>(ask: () => Promise<T>): Promise<T | null> {
    return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), WAY_BACK_CHECK_MS);
        Promise.resolve().then(ask).then(resolve, () => resolve(null)).finally(() => clearTimeout(timer));
    });
}

/** The account's own say-so at the community in use, from Home's answer: null when it gave none that can be read. */
export async function accountSaidKept(identity: BeanPoolIdentity): Promise<boolean | null> {
    const url = await inTime(anchorUrl);
    return url ? inTime(async () => {
        const { heardAtHome, readHomeAnswer } = await import('./home-cards');
        const res = await signedGet(url, '/api/home?cards=safety', identity);
        const answer = res.ok ? readHomeAnswer(await res.json()) : null;
        return answer && heardAtHome(url, answer).saidKept;
    }) : null;
}

/** The member's word, over `account`'s where this phone heard a newer one. Read after it, so a tick tapped meanwhile counts. */
export async function readSaidKept(identity: BeanPoolIdentity, account: boolean | null): Promise<boolean | null> {
    const [here, takenBack] = await Promise.all([inTime(() => wordsWrittenDown(identity.publicKey)), inTime(() => wordsTakenBack(identity.publicKey))]);
    return takenBack ? false : here || account;
}

/** The sign-ins whose copy one community keeps for this key, without any waiting to be removed there. */
async function copiesAt(url: string, identity: BeanPoolIdentity): Promise<SsoProvider[] | null> {
    const [status, pending] = await Promise.all([communityCopyStatus(identity, url, { noAccountIsNone: true }), pendingCommunityRemovals(identity)]);
    return status && status.providers.filter((p) => !pending.some((r) => r.provider === p && sameUrl(r.url, url)));
}

/** The sign-ins whose copy the key vault lists: none in a build without one, or (`everyday`) where the phone knows of none. */
async function copiesAtVault(identity: BeanPoolIdentity, everyday: boolean): Promise<SsoProvider[]> {
    if (!hasVault() || (everyday && (await vaultCopyKnowledge(identity.publicKey)) === 'none')) return [];
    return (await vaultStatus(identity, WAY_BACK_CHECK_MS)).providers;
}

/** The last answer of each keeper in this run of the app, for a glance; one still out is shared. */
const lastHeard = new Map<string, { at: number; copies: Promise<SsoProvider[] | null> }>();
function copiesHeard(id: string, glance: boolean, ask: () => Promise<SsoProvider[] | null>): Promise<SsoProvider[] | null> {
    const now = Date.now();
    const last = lastHeard.get(id);
    if (glance && last && now >= last.at && now - last.at < ONE_WAY_BACK_ASK_EVERY_MS) return last.copies;
    const copies = inTime(ask);
    lastHeard.set(id, { at: now, copies });
    return copies;
}
/** For the tests: forget what this run heard. */
export const resetWayBackAnswersForTests = (): void => lastHeard.clear();

const namesOf = (providers: readonly SsoProvider[]): string[] => [...new Set(offeredProviders([...providers]))].map((p) => SSO_PROVIDER_NAMES[p]);

/** The other community as its screens name it: its saved name, else its host. null: the global community, which core names. */
async function nameElsewhere(url: string): Promise<string | null> {
    if (sameUrl(url, GLOBAL_NODE_URL)) return null;
    const saved = (await inTime(getSavedNodes)) ?? [];
    return communityName({ url, alias: saved.find((n) => sameUrl(n.url, url))?.alias ?? null });
}

/**
 * The one answer. `heard`: Home's own (a glance's). `soFar`: called once with what is known before another keeper is asked, where
 * nothing is found yet, so a word taken back shows at once.
 */
export async function readWayBack(
    identity: BeanPoolIdentity, how: 'sign-out' | 'settings' | 'glance', heard?: HeardAtHome | null, soFar?: (answer: WayBackAnswer) => void,
): Promise<WayBackAnswer> {
    const key = identity.publicKey;
    const glance = how === 'glance';
    const [inUse, record] = await Promise.all([inTime(anchorUrl), inTime(() => readOneWayBack(key))]);
    const other = record && !(inUse && sameUrl(record.url, inUse)) ? record.url : null;
    const home = glance && heard && inUse && sameUrl(heard.url, inUse) ? heard : null;
    const account = home ? Promise.resolve(home.saidKept) : accountSaidKept(identity);
    const said = async () => readSaidKept(identity, await account);

    if (glance) {
        const saidKept = await said();
        const signIn = home?.signIn === true || await vaultSignInCopyKnown(key).catch(() => false);
        const known: WayBackAnswer = { saidKept, signIns: null, elsewhere: null, kind: saidKept || signIn ? 'kept' : 'unknown' };
        if (known.kind === 'kept') return known;
        soFar?.(known);
    }
    // A sign-in added since moves the record, so what was heard before it is not used again.
    const id = (place: string) => `${key.toLowerCase()}|${record?.done ?? ''}|${place}`;
    const atCommunity = (url: string) => copiesHeard(id(communityKeyOf(url)), glance, () => copiesAt(url, identity));
    const [saidKept, vault, here, there] = await Promise.all([
        said(),
        copiesHeard(id('vault'), glance, () => copiesAtVault(identity, how !== 'sign-out')),
        home?.signIn === false ? [] : inUse ? atCommunity(inUse) : null,
        other ? atCommunity(other) : [],
    ]);
    const found = namesOf([...(vault ?? []), ...(here ?? [])]);
    const away = namesOf(there ?? []);
    const facts: WayBackFacts = {
        saidKept,
        // None found is "none" only when every keeper answered.
        signIns: found.length > 0 || (vault && here && there) ? found : null,
        elsewhere: other && away.length > 0 ? { community: await nameElsewhere(other), signIns: away } : null,
    };
    return { ...facts, kind: wayBackKind(facts) };
}
