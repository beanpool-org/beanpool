/**
 * The member's word on their 12 words, said on the phone: they are kept, or a tick is taken back. {@link sayWordsKept} is the
 * ONE place it is written, whichever screen it was said on (__tests__/words-said-one-door.test.ts holds that): the 12-words
 * card on Home and in Settings, the ticks on "Your way back in" and in Ways back, the sign-out sheet, a Yes to "Did you keep
 * it somewhere safe?" after the recovery kit (components/RecoveryKitButtons.tsx), and the ticks beside a new account's words
 * (app/welcome.tsx) and a re-key's (app/rekey-code.tsx).
 * The kit alone never counts, since the phone cannot see a print or a save (the director's rule, review of #3113; the kit was
 * the director's addition to D1, Marty's report of 13 Nov 2026).
 *
 * - **On the phone, at once, whatever the "one way back" record says** (none, a sign-in linked here or elsewhere, checked): the
 *   newest word stands, so nothing read later turns it round (review of #3537: a record `linked` at another community kept
 *   nothing here, and "Not kept safe yet" came back after every tap).
 * - **Kept, it is told** (DESIGN-home-default-fable.md §2.5, the node's D1 `words_kept`) to the community in use, and to the one
 *   the record is about when that is another: it ends the card and ticks First steps' "Keep your 12 words safe" on every
 *   device there, the web's too.
 * - **Taken back**, nobody can be told: the account's `words_kept` is one way (only a re-key, whose new key has new words,
 *   starts it again: apps/server engine/rekey-preferences.ts). So this phone goes by the member's newest word over the
 *   account's, everywhere it reads either (utils/one-way-back.ts `wordsTakenBack`), and what was still owed is dropped.
 *
 * One signed write each, `POST /api/members/preferences` `{ words_kept: true }`. One that doesn't land (offline, or the account
 * not yet on the node mid-sign-up) is owed: sent again at the next Home landing there ({@link resendWordsKept}).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { anchorUrl, signedPost } from './node-post';
import { finishOneWayBack, putAwayRecord, readOneWayBack, reopenOneWayBack } from './one-way-back';
import { oneWayBackStoreKey, wordsKeptOwedStoreKey, wordsWrittenDownStoreKey } from './storage-keys';
import { communityKeyOf } from './community-index';
import { communityRecordsReady } from './community-record';
import type { BeanPoolIdentity } from './identity';

/** Whether two addresses are one community: compared by the name each is kept under (community-index.ts). */
export const sameUrl = (a: string, b: string): boolean => {
    const one = (u: string) => communityKeyOf(u).trim().replace(/\/+$/, '').toLowerCase();
    return one(a) === one(b);
};

/** The one write. True when the node took it. */
async function send(url: string, identity: BeanPoolIdentity): Promise<boolean> {
    try {
        const res = await signedPost(url, '/api/members/preferences', { publicKey: identity.publicKey, preferences: { words_kept: true } }, identity);
        return res.ok;
    } catch {
        return false;
    }
}

const distinct = (urls: string[]): string[] => urls.filter((url, i) => urls.findIndex((other) => sameUrl(other, url)) === i);

/** The communities still owed the say-so, one to a line. */
async function readOwed(publicKey: string): Promise<string[]> {
    return ((await AsyncStorage.getItem(wordsKeptOwedStoreKey(publicKey))) ?? '').split('\n').filter(Boolean);
}

async function writeOwed(publicKey: string, owed: string[]): Promise<void> {
    const key = wordsKeptOwedStoreKey(publicKey);
    await (owed.length > 0 ? AsyncStorage.setItem(key, owed.join('\n')) : AsyncStorage.removeItem(key));
}

/** What this file writes on the phone, one after another in the order it was said: a tick on and off again ends off, from any screen. */
let writing: Promise<unknown> = Promise.resolve();
function inTurn<T>(write: () => Promise<T>): Promise<T> {
    const done = writing.then(write);
    writing = done.catch(() => undefined);
    return done;
}

/** The word on the phone. The communities to tell: none for a tick taken back. */
async function noteHere(publicKey: string, kept: boolean, inUse: string | null | undefined, now: number): Promise<string[]> {
    await AsyncStorage.setItem(wordsWrittenDownStoreKey(publicKey), kept ? '1' : '0').catch(() => undefined);
    const record = await readOneWayBack(publicKey);
    if (!kept) {
        if (record?.done === 'checked') await reopenOneWayBack(publicKey);
        await writeOwed(publicKey, []).catch(() => undefined);
        return [];
    }
    const here = inUse === undefined ? await anchorUrl().catch(() => null) : inUse;
    if (record) await finishOneWayBack(publicKey, 'checked');
    // Started done where there was none, so a later start keeps it.
    else if (here) await AsyncStorage.setItem(oneWayBackStoreKey(publicKey), JSON.stringify({ ...putAwayRecord(here, now), done: 'checked' })).catch(() => undefined);
    // Owed under the community's record (S4 may have followed it): the records load first.
    await communityRecordsReady();
    const tell = distinct([here, record?.url].filter((url): url is string => !!url));
    // Owed before it is sent, so an app closed while it waits still tells them.
    await readOwed(publicKey).catch(() => []).then((owed) => writeOwed(publicKey, distinct([...owed, ...tell.map(communityKeyOf)]))).catch(() => undefined);
    return tell;
}

/** `url` has heard it, so it is owed nothing more. */
const heard = (publicKey: string, url: string): Promise<void> => inTurn(async () => {
    await writeOwed(publicKey, (await readOwed(publicKey)).filter((owed) => !sameUrl(owed, url)));
}).catch(() => undefined);

/**
 * The member's own word that the 12 words of `identity` are kept safe (`kept`), or a tick taken back. On the phone at once;
 * the promise ends when every community told has answered or failed to. `inUse`: the community in use, where the caller knows
 * it better than the phone does (a re-key's); the phone's own otherwise. Never throws.
 */
export async function sayWordsKept(identity: BeanPoolIdentity, kept: boolean, inUse?: string | null, now: number = Date.now()): Promise<void> {
    const tell = await inTurn(() => noteHere(identity.publicKey, kept, inUse, now)).catch((): string[] => []);
    await Promise.all(tell.map(async (url) => { if (await send(url, identity)) await heard(identity.publicKey, url); }));
}

/** A say-so that didn't land, sent again for this community (Home's landing). True when it is owed nothing any more. */
export async function resendWordsKept(url: string, identity: BeanPoolIdentity): Promise<boolean> {
    // Kept under the community's record (S4 may have followed it): the records load first.
    await communityRecordsReady();
    try {
        if (!(await readOwed(identity.publicKey)).some((owed) => sameUrl(owed, url))) return true;
    } catch {
        return false;
    }
    if (!(await send(url, identity))) return false;
    await heard(identity.publicKey, url);
    return true;
}
