/**
 * What the app says when this phone holds no 12 words.
 *
 * A phone restored with a sign-in whose copy was made before copies carried the words has none:
 * sso-recovery.ts can only save what the copy holds, and the words can't be rebuilt from the seed. Every
 * screen that talks about the words asks `hasMnemonic` first and says one of these instead. Such a member
 * is never offered words that don't exist, never told they can come back with them, and never left at a
 * dead end: components/NoWordsNotice.tsx carries a way on to Settings' "Your way back in" wherever the screen
 * has one, and Add my 12 words there opens the add form for a member with the words on paper
 * (utils/add-words.ts), under {@link NO_WORDS_VIEW_LINE}.
 */

/** Where a member with words is told "your 12 words are your way back in". */
export const NO_WORDS_WAY_BACK =
    'This phone was restored with a sign-in, so it has no 12 words. A connected sign-in is how you get back in.';

/**
 * Before anything that takes the account off this phone: deleting, replacing it with another (signing out has its own sheet).
 * `name` is for a screen that names the account it is about to remove.
 */
export function noWordsBeforeWipe(name?: string): string {
    return name
        ? `This phone was restored with a sign-in, so it has no 12 words for ${name}. Without a connected sign-in, you cannot get ${name} back.`
        : 'This phone was restored with a sign-in, so it has no 12 words. Without a connected sign-in, you cannot get this account back.';
}

/** The one plain line above the add form (Settings → Your way back in → Add my 12 words, on a phone with no copy). */
export const NO_WORDS_VIEW_LINE =
    'This phone has no copy of your 12 words. Typing them in checks them against this account and saves them on this phone. They are not sent anywhere.';

/** The buttons that take a words-less member to "Your way back in" (NoWordsNotice adds the shield). */
export const NO_WORDS_CONNECT = 'Connect a sign-in';
export const NO_WORDS_CHECK_FIRST = 'Check your way back in first';

/**
 * "Your way back in", on a phone WITH words: what a connected sign-in gives back. A sign-in connected from a
 * phone with the words seals them with the key (keeper-crypto.ts sealSeedToSso); one connected on an earlier
 * version sealed the key alone, and connecting it again replaces that copy (KeeperProtectionPanel).
 */
export const SSO_WORDS_NOTE =
    'A sign-in connected on this version of the app brings your 12 words back too. One connected on an earlier version brings back your account without them: tap Connect again to include them.';

/**
 * A sign-in that protected a different BeanPool account until this deposit (the key vault answers `replaced`, and told
 * that account's devices): said wherever a sign-in is linked, the protection sheet and the global door's Safety Backup
 * alike (PR #1336 review finding 9).
 */
export function signInReplacedNote(providerName: string): string {
    return `This ${providerName} account used to protect a different BeanPool account. It protects this one now, and that one has only its 12 words.`;
}
