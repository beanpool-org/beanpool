/**
 * Signing out of this phone or this browser: which sheet a member reads, and its words, for both apps
 * (scratch/fable-design/DESIGN-account-safety-words-2612-fable.md §2.4, slice AS2; Marty, 27 Dec 2026: all of Fable's picks).
 *
 * One question decides it, the one Home's "Your way back in" card runs on: is a way back kept? It is kept when the member
 * said they have their 12 words, or when a sign-in that brings the account back is connected ({@link wayBackKept}).
 *
 * - **ready**: a way back is kept. How to come back is said, and Sign out is the main button.
 * - **keep-words**: none is known, and the 12 words are here: Show my 12 words comes first.
 * - **keep-way**: none is known, and the 12 words are not here: a sign-in, or the words on paper.
 *
 * What an app could not find out is `null`, and null counts as not kept: a wrong warning costs a tap, a wrong all-clear
 * costs an account. The sheet then says it couldn't check, rather than that nothing is kept. Nothing ever blocks: both
 * careful sheets still let the member leave, after one question ({@link signOutQuestion}).
 *
 * "By yourself", never "for ever": a community's admins may be able to help (memory recovery-model, point 3).
 *
 * Pure: no I/O. Each app reads the facts its own way (apps/native/utils/sign-out-facts.ts, apps/pwa/src/lib/sign-out-facts.ts).
 */
import type { WayBackOn } from './way-back-schedule.js';
import { t, word, type WordKey } from './words.js';

/** Whether a way back is kept: only what is known to be there. `null` (couldn't find out) is not a yes. */
export function wayBackKept(facts: { saidKept: boolean | null; signIn: boolean | null }): boolean {
    return facts.saidKept === true || facts.signIn === true;
}

export interface SignOutFacts {
    on: WayBackOn;
    /** The 12 words are on this phone or in this browser. */
    wordsHere: boolean;
    /** The member said they have their 12 words, on any device. null: couldn't find out. */
    saidKept: boolean | null;
    /**
     * The sign-ins whose copy brings this account back, by name ("Google"), as their keepers listed them now: never one that
     * is only remembered. Empty: none is connected. null: none was found and a keeper couldn't be asked.
     */
    signIns: readonly string[] | null;
    /**
     * Sign-ins whose copy is kept at another community, which the account can be brought back into (the phone's: a browser only
     * asks its own). As real a way back, and always said with that community's name; `community` null is the global community.
     */
    elsewhere?: { community: string | null; signIns: readonly string[] } | null;
    /** The phone holds more than one community: signing out takes the account off it for all of them. */
    manyCommunities?: boolean;
    /** The community takes a sign-in from this member, and it would bring the account back. */
    canAddSignIn?: boolean;
}

export type SignOutSheetKind = 'ready' | 'keep-words' | 'keep-way';
export type SignOutAction = 'sign-out' | 'show-words' | 'still-have' | 'add-sign-in' | 'leave-anyway' | 'go-back' | 'cancel';

/** One button, in the order drawn, one under another. The first is the main one. */
export interface SignOutButton { action: SignOutAction; label: string; look: 'main' | 'plain' | 'quiet' | 'danger' }
export interface SignOutSheet { kind: SignOutSheetKind; title: string; lines: string[]; buttons: SignOutButton[] }

/** The same sentence for a phone and for a browser, side by side so the two never drift. */
interface Both { phone: WordKey; browser: WordKey }

export const SIGN_OUT_WORDS = {
    /** Settings: the heading and its two rows. */
    leaving: word('Leaving'),
    row: { phone: word('Sign out of this phone'), browser: word('Sign out of this browser') } satisfies Both,
    rowLine: word('Your account stays in your community'),
    deleteRow: word('Delete my account'),
    deleteRowLine: word('In {community}, for good'),
    deleteRowLineNoName: word('In this community, for good'),

    readyTitle: { phone: word('Sign out of this phone?'), browser: word('Sign out of this browser?') } satisfies Both,
    ready: {
        phone: word('Your account comes off this phone. It stays in your community, and nothing there changes.'),
        browser: word('Your account comes off this browser. It stays in your community, and nothing there changes.'),
    } satisfies Both,
    readyMany: word('Your account comes off this phone, for every community on it. Nothing in your communities changes.'),
    backWithWords: word('To come back, you will need your 12 words.'),
    backWithSignIn: word('To come back, sign in with {signIn}.'),
    backWithBoth: word('To come back, use your 12 words or sign in with {signIn}.'),
    either: word('{items} or {last}'),
    backElsewhere: word('To get back into {community}, sign in with {signIn}.'),
    globalCommunity: word('the global community'),

    keepWordsTitle: word('Keep your 12 words first'),
    keepWords: word("Your 12 words are the only way back into your account, and you haven't said you've kept them."),
    keepWordsUnchecked: word("Your 12 words may be the only way back into your account. We can't check right now."),
    keepWordsWhy: {
        phone: word("Signing out takes them off this phone. Without them you can't get back in by yourself."),
        browser: word("Signing out takes them out of this browser. Without them you can't get back in by yourself."),
    } satisfies Both,

    keepWayTitle: word('Keep a way back in first'),
    keepWay: {
        phone: word('This phone has no copy of your 12 words, and no sign-in is connected.'),
        browser: word('This browser has no copy of your 12 words, and no sign-in is connected.'),
    } satisfies Both,
    keepWayUnchecked: {
        phone: word("This phone has no copy of your 12 words. We can't check right now whether a sign-in is connected."),
        browser: word("This browser has no copy of your 12 words. We can't check right now whether a sign-in is connected."),
    } satisfies Both,
    keepWayWhy: word("If you sign out now, you can't get back in by yourself."),

    sureTitle: word('Sign out with no way back?'),
    sure: word("You won't be able to get back into this account by yourself. You would have to ask your community's admins, and they may not be able to help."),

    signOut: word('Sign out'),
    showWords: word('Show my 12 words'),
    stillHave: word('I still have my 12 words'),
    addSignIn: word('Add a sign-in'),
    connectSignIn: word('Connect a sign-in'),
    withoutThem: word('Sign out without them'),
    anyway: word('Sign out anyway'),
    goBack: word('Go back'),
    cancel: word('Cancel'),

    /** Said once it is done: a title and its line (an Android dialog cuts a long title). */
    doneTitle: word('Signed out'),
    done: word('Your account is still in your community.'),
} as const;
const W = SIGN_OUT_WORDS;

const button = (action: SignOutAction, label: string, look: SignOutButton['look']): SignOutButton => ({ action, label, look });

/** "Google", "Google or Apple", "Google, Apple or Facebook": any one of them brings the account back. */
function anyOf(names: readonly string[]): string {
    return names.length === 1 ? names[0] : t(W.either, { items: names.slice(0, -1).join(', '), last: names[names.length - 1] });
}

const named = (names: readonly string[] | null | undefined): string[] => (names ?? []).filter((name) => name.trim() !== '');

/** Where the only sign-in that brings the account back is another community's: the sentence that names it. Else null. */
export function signInElsewhereLine(f: Pick<SignOutFacts, 'signIns' | 'elsewhere'>): string | null {
    const away = named(f.elsewhere?.signIns);
    if (away.length === 0 || named(f.signIns).length > 0) return null;
    return t(W.backElsewhere, { community: f.elsewhere?.community?.trim() || t(W.globalCommunity), signIn: anyOf(away) });
}

/** The sheet for what is known now. */
export function signOutSheet(f: SignOutFacts): SignOutSheet {
    const signIns = named(f.signIns);
    const elsewhere = signInElsewhereLine(f);
    const wordsHere = f.wordsHere === true;

    if (wayBackKept({ saidKept: f.saidKept, signIn: signIns.length > 0 || elsewhere !== null })) {
        const back = signIns.length > 0
            ? [f.saidKept === true ? t(W.backWithBoth, { signIn: anyOf(signIns) }) : t(W.backWithSignIn, { signIn: anyOf(signIns) })]
            : [...(f.saidKept === true ? [t(W.backWithWords)] : []), ...(elsewhere ? [elsewhere] : [])];
        return {
            kind: 'ready',
            title: t(W.readyTitle[f.on]),
            lines: [f.manyCommunities && f.on === 'phone' ? t(W.readyMany) : t(W.ready[f.on]), ...back],
            buttons: [button('sign-out', t(W.signOut), 'main'), button('cancel', t(W.cancel), 'plain')],
        };
    }

    // A sign-in was looked for and none is connected; anything else about it is "couldn't check".
    const noSignIn = f.signIns !== null && f.signIns !== undefined;
    const add = f.canAddSignIn === true;
    if (wordsHere) {
        return {
            kind: 'keep-words',
            title: t(W.keepWordsTitle),
            lines: [noSignIn && f.saidKept === false ? t(W.keepWords) : t(W.keepWordsUnchecked), t(W.keepWordsWhy[f.on])],
            buttons: [
                button('show-words', t(W.showWords), 'main'),
                button('still-have', t(W.stillHave), 'plain'),
                ...(add ? [button('add-sign-in', t(W.addSignIn), 'plain')] : []),
                button('leave-anyway', t(W.withoutThem), 'quiet'),
                button('cancel', t(W.cancel), 'quiet'),
            ],
        };
    }
    return {
        kind: 'keep-way',
        title: t(W.keepWayTitle),
        lines: [noSignIn ? t(W.keepWay[f.on]) : t(W.keepWayUnchecked[f.on]), t(W.keepWayWhy)],
        buttons: [
            ...(add ? [button('add-sign-in', t(W.connectSignIn), 'main')] : []),
            button('still-have', t(W.stillHave), add ? 'plain' : 'main'),
            button('leave-anyway', t(W.anyway), 'quiet'),
            button('cancel', t(W.cancel), 'quiet'),
        ],
    };
}

/** The question behind the quiet link of either careful sheet. Go back returns to the sheet. */
export function signOutQuestion(): Omit<SignOutSheet, 'kind'> {
    return {
        title: t(W.sureTitle),
        lines: [t(W.sure)],
        buttons: [button('go-back', t(W.goBack), 'main'), button('sign-out', t(W.anyway), 'danger')],
    };
}

/** "In Riverside, for good": the line under Delete my account; with no name known, "In this community, for good". */
export function deleteRowLine(community: string | null | undefined): string {
    const name = community?.trim();
    return name ? t(W.deleteRowLine, { community: name }) : t(W.deleteRowLineNoName);
}
