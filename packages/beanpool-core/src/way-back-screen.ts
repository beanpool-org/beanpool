/**
 * "Your way back in" in Settings: the one row with its state line, the one screen it opens, and the My key code row, for
 * both apps (scratch/fable-design/DESIGN-account-safety-words-2612-fable.md §2.2 and §2.3; Marty, 27 Dec 2026: all of
 * Fable's picks). The phone's is slice AS4, the web's AS5.
 *
 * {@link wayBackState} reads the same two answers the sign-out sheet does (sign-out-sheet.ts `SignOutFacts`), so the row
 * and the sheet can't disagree: a member told "12 words kept safe" is never then warned that nothing is kept.
 *
 * Sentences these screens share with Home's card and the sign-out sheet are read from there, never written again:
 * `wayBackLine(null, null, on)` is the screen's first line, `SIGN_OUT_WORDS.showWords` its button.
 *
 * Pure: no I/O.
 */
import { wayBackKept, type SignOutFacts } from './sign-out-sheet.js';
import type { WayBackOn } from './way-back-schedule.js';
import { t, word, type WordKey } from './words.js';

export const WAY_BACK_SCREEN_WORDS = {
    /** The row's name in Settings, and the screen's title. */
    title: word('Your way back in'),

    rowWords: word('12 words kept safe'),
    rowSignIn: word('{signIn} sign-in'),
    rowNothing: word('Not kept safe yet'),

    wordsTitle: word('Your 12 words'),
    wordsKept: word('Kept safe'),
    wordsOpen: word('They open your account on any phone or computer.'),
    wordsPrivate: word('Keep them private. Nobody from BeanPool or your community will ever ask for them.'),
    /** The tick wherever the 12 words are on the screen. It sets the same note as "I still have my 12 words". */
    writtenDown: word("I've written them down"),
    copy: word('Copy'),
    copied: word('Copied'),
    hide: word('Hide'),
    noCopy: {
        phone: word('This phone has no copy of your 12 words.'),
        browser: word('This browser has no copy of your 12 words.'),
    } satisfies Record<WayBackOn, WordKey>,
    addWords: word('Add my 12 words'),

    signInTitle: word('A sign-in'),
    signInOn: word('Connected'),
    signInNone: word('Not connected'),
} as const;
const W = WAY_BACK_SCREEN_WORDS;

/** What Settings says of the member's way back: something is kept, nothing is, or it couldn't be checked. */
export interface WayBackState {
    kind: 'kept' | 'nothing' | 'unknown';
    /** The line under the row's name; null when it couldn't be checked: nothing is said, never a guess. */
    line: string | null;
}

type Facts = Pick<SignOutFacts, 'saidKept' | 'signIns' | 'elsewhere'>;

/** Every sign-in that brings the account back, by name, wherever its copy is. */
const signInsOf = (f: Pick<Facts, 'signIns' | 'elsewhere'>): string[] => [...new Set([...(f.signIns ?? []), ...(f.elsewhere?.signIns ?? [])].filter((name) => name.trim() !== ''))];

/**
 * Whether a way back is kept, for every place that warns or doesn't. "Nothing" only when both answers came back and both are
 * no: a warning made of a failed read would be false on every bad connection. (The sign-out sheet, where a miss costs an
 * account, warns then too.)
 */
export function wayBackKind(facts: Facts): WayBackState['kind'] {
    if (wayBackKept({ saidKept: facts.saidKept, signIn: signInsOf(facts).length > 0 })) return 'kept';
    return facts.saidKept === false && Array.isArray(facts.signIns) ? 'nothing' : 'unknown';
}

/** The screen's "A sign-in" heading: whether one brings the account back, wherever its copy is; null: not known, nothing said. */
export function wayBackSignedIn(facts: Pick<Facts, 'signIns' | 'elsewhere'>): boolean | null {
    return signInsOf(facts).length > 0 ? true : facts.signIns ? false : null;
}

/** The row's state. */
export function wayBackState(facts: Facts): WayBackState {
    const kind = wayBackKind(facts);
    if (kind === 'kept') {
        const signIns = signInsOf(facts);
        const parts = [...(facts.saidKept === true ? [t(W.rowWords)] : []), ...signIns.map((signIn) => t(W.rowSignIn, { signIn }))];
        return { kind, line: parts.join(' · ') };
    }
    return { kind, line: kind === 'nothing' ? t(W.rowNothing) : null };
}

/** The My key code row, and what a member is told to ask a friend for. One path, true on both apps. */
export const MY_KEY_CODE_ROW_WORDS = {
    title: word('My key code'),
    line: word("Read it out if a friend's chat says your key changed"),
    ask: word('Ask {name} to open Settings, tap My key code and read it out to you. Do it in person or on a call. If every digit matches, this chat is really with {name}.'),
    askNoName: word('Ask the other person to open Settings, tap My key code and read it out to you. Do it in person or on a call. If every digit matches, this chat is really with them.'),
} as const;
