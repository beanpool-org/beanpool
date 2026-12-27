/**
 * Deleting your account in one community: the one screen, its words, and what the community's answer means, for both apps
 * (scratch/fable-design/DESIGN-account-safety-words-2612-fable.md §2.5, slice AS3; Marty, 27 Dec 2026: all of Fable's picks).
 *
 * What is deleted, and the order, are each app's (apps/native/utils/delete-here.ts, apps/pwa/src/lib/delete-here.ts) and
 * the community's (server `purgeMemberSelf`): the community first, and this device's own copy only after its yes. This
 * file holds the three rules both apps must share:
 *
 * - {@link readDeleteAnswer}: what an answer means. Only `deleted` lets an app touch its own copy. A no with the
 *   community's own words is a refusal. Everything else (no answer, a gateway's page, a fault after the delete may
 *   have been written) is "can't tell": nothing here changes, and {@link notDoneWords} says so, never that it was
 *   deleted and never that it wasn't.
 * - {@link afterEarlierAsk}: once one ask had no clear answer, only a yes or the delete route's own no settles it.
 * - {@link typedToDelete}: the typed check, the member's name or DELETE.
 *
 * Pure: no I/O.
 */
import { busyWords, isBusyAnswer } from './busy-answer.js';
import { SIGN_OUT_WORDS } from './sign-out-sheet.js';
import type { WayBackOn } from './way-back-schedule.js';
import { t, tn, word, type WordKey } from './words.js';

/** What the member may type in place of their name. The code compares it, so it is never translated. */
export const DELETE_WORD = 'DELETE';

/** The same sentence for a phone and for a browser, side by side so the two never drift. */
interface Both { phone: WordKey; browser: WordKey }

export const DELETE_ACCOUNT_WORDS = {
    title: word('Delete your account in {community}?'),
    titleNoName: word('Delete your account in this community?'),
    whatGoes: word('Your name, photo, posts and messages there are deleted.'),
    beans: word("Your Beans there go to the community's Commons."),
    noUndo: word("It can't be undone. Your 12 words won't bring it back."),
    noReturn: word("You can't join {community} again with this account."),
    noReturnNoName: word("You can't join this community again with this account."),

    checking: {
        phone: word('Checking your other communities on this phone…'),
        browser: word('Checking your other communities in this browser…'),
    } satisfies Both,
    stays: {
        phone: word('You stay signed in on this phone for {communities}. The app will open {next}.'),
        browser: word('You stay signed in on this browser for {communities}. The app will open {next}.'),
    } satisfies Both,
    lastOne: {
        phone: word('This is your only community on this phone, so the app signs out too.'),
        browser: word('This is your only community in this browser, so the app signs out too.'),
    } satisfies Both,
    keepWords: word('If you use this account anywhere else, keep your 12 words first.'),
    listed: word('{items} and {last}'),

    onlyOff: { phone: word('Only want it off this phone?'), browser: word('Only want it off this browser?') } satisfies Both,
    signOutInstead: word('Sign out instead'),
    away: word('Going away for a while?'),
    holidayMode: word('Holiday Mode'),

    typeName: word('Type your name, {name}, to delete your account'),
    typeWord: word('Type {word} to delete your account'),
    orWord: word('Or type {word}.'),
    working: word('Deleting…'),

    doneTitle: word('Account deleted'),
    done: word('Your account in {community} is deleted.'),
    doneOthers: word('Your account in {community} is deleted. You are still signed in for {communities}.'),
    doneNotMoved: {
        phone: word("Your account in {community} is deleted, but this phone couldn't open your next community ({reason}). You are still signed in on this phone."),
        browser: word("Your account in {community} is deleted, but this browser couldn't open your next community ({reason}). You are still signed in on this browser."),
    } satisfies Both,
    doneNotCleared: {
        phone: word("Your account in {community} is deleted, but this phone couldn't be cleared ({reason}). Use {signOut} to finish."),
        browser: word("Your account in {community} is deleted, but this browser couldn't be cleared ({reason}). Use {signOut} to finish."),
    } satisfies Both,

    notDeletedTitle: word('Not deleted'),
    cantTellTitle: word('No clear answer'),
    noAnswer: word("{community} didn't answer, so we can't tell whether your account there was deleted."),
    unreadable: word("We couldn't read the answer from {community}, so we can't tell whether your account there was deleted."),
    nothingChanged: { phone: word('Nothing on this phone changed.'), browser: word('Nothing in this browser changed.') } satisfies Both,
    tryAgain: {
        phone: word('Try again. If it was deleted, that finishes it on this phone.'),
        browser: word('Try again. If it was deleted, that finishes it in this browser.'),
    } satisfies Both,
    moved: {
        phone: word('This phone is on a different community now. Open Delete my account again.'),
        browser: word('This web app is on a different community now. Open Delete my account again.'),
    } satisfies Both,
    otherAccount: word('Another account is signed in here now, so nothing was sent. To delete the one you asked about, sign in to it again.'),
    signedOut: word('This account is signed out here now, so nothing was sent. To delete it, sign in to it again.'),
    stillCantTell: word("An earlier try had no clear answer, so we still can't tell whether your account in {community} was deleted."),
    otherAccountKept: word('Another account is signed in here now. It was left as it is.'),
} as const;
const W = DELETE_ACCOUNT_WORDS;

// ── What the community answered ─────────────────────────────────────────────────────────────────────────────────

/** What the community's answer to a delete means. Only `deleted` lets an app touch the copy it holds. */
export type DeleteAnswer =
    /** It said yes (`{ ok: true }`), a retry of a delete already done included. */
    | { kind: 'deleted' }
    /** The delete route said no, in its own words: the account is still there. */
    | { kind: 'refused'; reason: string }
    /** Turned away before the delete route (a busy network, a limit, a signature): this ask deleted nothing. Of an earlier one it says nothing. */
    | { kind: 'turned-away'; reason: string }
    /** Nothing came back in time, or at all. The account may or may not be deleted. */
    | { kind: 'no-answer' }
    /** Something came back that is neither: a gateway's page, a fault on the server, a yes with no `ok`, a no to a second copy. The same. */
    | { kind: 'unreadable' };

/** Why one ask left this device's copy alone: the answer, or why nothing was sent (every kind from `moved` on). */
export type DeleteAskNotDone =
    | Exclude<DeleteAnswer, { kind: 'deleted' }>
    /** The app is on another community than the one the screen named, so nothing was sent. */
    | { kind: 'moved' }
    /** The app sent nothing, for its own reason (a server too old to talk to, an address it won't sign for). */
    | { kind: 'not-sent'; reason: string }
    /** Another account is signed in here than the one the screen is about, or none is, so nothing was sent. */
    | { kind: 'other-account' }
    | { kind: 'signed-out' };

/** Why this device's copy was left alone, with the asks before it counted ({@link afterEarlierAsk}). */
export type DeleteNotDone =
    | DeleteAskNotDone
    /** An earlier ask had no clear answer, and `now` doesn't settle it. */
    | { kind: 'still-unclear'; now: DeleteAskNotDone };

/**
 * What an answer to `POST /api/member/purge` means: its HTTP status (null: none came, or the wait ran out) and its JSON
 * body, if it had one.
 *
 * - A 2xx is a yes only with `ok: true`: a captive portal or a proxy answers 200 with a page of its own (#1303).
 * - A 4xx with a sentence of the community's is a no. One without is not the route's, so it is not taken for one. The delete
 *   route's own no is a 400 with an `error` and no `code` (routes/community.ts): `refused`. Any other was answered before the
 *   route: `turned-away`.
 * - But for one: "nonce already used" (server engine/member-signature.ts) says this very request got there before. A network
 *   layer sends a POST again by itself when the connection drops, and the first copy may have deleted the account: can't tell.
 * - A busy network's 429 never reached the community, so it is turned away too, in our own words (busy-answer.ts).
 * - A 5xx is never a no, whatever it says: the delete may have been written before the fault, or behind the gateway.
 */
export function readDeleteAnswer(status: number | null, body?: unknown): DeleteAnswer {
    if (status === null) return { kind: 'no-answer' };
    const json = (body && typeof body === 'object' ? body : {}) as { ok?: unknown; error?: unknown; message?: unknown; code?: unknown };
    if (status >= 200 && status < 300) return json.ok === true ? { kind: 'deleted' } : { kind: 'unreadable' };
    if (status < 400 || status >= 500) return { kind: 'unreadable' };
    const said = [json.error, json.message].find((v): v is string => typeof v === 'string' && v.trim() !== '');
    if (said && /nonce already used/i.test(said)) return { kind: 'unreadable' };
    if (said) return { kind: status === 400 && said === json.error && json.code === undefined ? 'refused' : 'turned-away', reason: said };
    return isBusyAnswer(status, body) ? { kind: 'turned-away', reason: busyWords() } : { kind: 'unreadable' };
}

/** We can't tell whether the account was deleted: asking again is what finds out. */
export function deleteUnclear(why: DeleteNotDone): boolean {
    return why.kind === 'no-answer' || why.kind === 'unreadable' || why.kind === 'still-unclear';
}

/**
 * What an ask that wasn't a yes comes to, given the asks before it for the same account in the same community. Once one of
 * them had no clear answer (`earlierUnclear`), the account may be gone, and only a yes or the delete route's own no settles
 * it. An ask that never reached the route says nothing of the one that may have: still no clear answer, with this one's
 * reason beside it. Each app remembers which asks are unclear until one settles them ({@link deleteUnclear}).
 */
export function afterEarlierAsk(now: DeleteAskNotDone, earlierUnclear: boolean): DeleteNotDone {
    return earlierUnclear && now.kind !== 'refused' && !deleteUnclear(now) ? { kind: 'still-unclear', now } : now;
}

/** A title and its lines, one under another. */
export interface DeleteSaid { title: string; lines: string[] }

/** What the member reads when this device's copy was left alone: what is known, that nothing here changed, what to do. */
export function notDoneWords(on: WayBackOn, community: string, why: DeleteNotDone): DeleteSaid {
    const nothing = t(W.nothingChanged[on]);
    switch (why.kind) {
        case 'refused':
        case 'turned-away':
        case 'not-sent':
            return { title: t(W.notDeletedTitle), lines: [why.reason, nothing] };
        case 'moved':
            return { title: t(W.notDeletedTitle), lines: [t(W.moved[on]), nothing] };
        case 'other-account':
            return { title: t(W.notDeletedTitle), lines: [t(W.otherAccount), nothing] };
        case 'signed-out':
            return { title: t(W.notDeletedTitle), lines: [t(W.signedOut), nothing] };
        case 'still-unclear': {
            const [reason] = notDoneWords(on, community, why.now).lines;
            // Moved, or another account here: its own line says what to do first, and trying again before that finds out nothing.
            const again = why.now.kind === 'turned-away' || why.now.kind === 'not-sent' ? [t(W.tryAgain[on])] : [];
            return { title: t(W.cantTellTitle), lines: [reason, t(W.stillCantTell, { community }), nothing, ...again] };
        }
        case 'no-answer':
        case 'unreadable':
            return {
                title: t(W.cantTellTitle),
                lines: [why.kind === 'no-answer' ? t(W.noAnswer, { community }) : t(W.unreadable, { community }), nothing, t(W.tryAgain[on])],
            };
    }
}

/**
 * What the member reads once the community deleted the account; `others`: the communities still signed in here.
 * `otherAccountHere`: another account is signed in here by now, and nothing of it was touched.
 */
export function deletedWords(community: string, others: readonly string[] = [], otherAccountHere = false): DeleteSaid {
    const line = others.length > 0 ? t(W.doneOthers, { community, communities: listed(others) }) : t(W.done, { community });
    return { title: t(W.doneTitle), lines: otherAccountHere ? [line, t(W.otherAccountKept)] : [line] };
}

/** The community deleted the account, but this device couldn't finish: `signedIn` says whether the account is still on it. */
export function deletedButWords(on: WayBackOn, community: string, reason: string, signedIn: boolean): DeleteSaid {
    return {
        title: t(W.doneTitle),
        lines: [signedIn
            ? t(W.doneNotMoved[on], { community, reason })
            : t(W.doneNotCleared[on], { community, reason, signOut: t(SIGN_OUT_WORDS.row[on]) })],
    };
}

// ── The screen ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Another community signed in here that stays. `reached`: it answered, rather than being counted because it couldn't be asked. */
export interface DeleteStays { name: string; reached: boolean }

export interface DeleteAccountFacts {
    on: WayBackOn;
    /** The community the account is deleted in, by the name the member knows it by. */
    community: string | null | undefined;
    /** The member's name there. */
    name: string | null | undefined;
    /** The community uses Beans. */
    beans: boolean;
    /** The 12 words are on this phone or in this browser. */
    wordsHere: boolean;
    /** The other communities that stay signed in here; none: this is the last one. null: still being asked. */
    others: readonly DeleteStays[] | null;
    /** The community the app opens afterwards, when others stay. */
    next?: string;
}

export interface DeleteAccountScreen {
    title: string;
    /** What is deleted, one bullet each. */
    points: string[];
    /** While the other communities are asked. The button waits for them. */
    checking: string | null;
    /** What stays signed in here, or that the app signs out too. */
    stays: string[];
    /** At the last community, with the 12 words here: the line above Show my 12 words. */
    keepWords: string | null;
    signOut: { line: string; link: string };
    holiday: { line: string; link: string };
    /** The label of the box. */
    typeLabel: string;
    /** Under the box; null when the label already asks for the word. */
    orWord: string | null;
    button: string;
    working: string;
}

/** "Riverside", "Riverside and Hillside", "Riverside, Hillside and Lakeside". */
function listed(names: readonly string[]): string {
    return names.length <= 1 ? names[0] ?? '' : t(W.listed, { items: names.slice(0, -1).join(', '), last: names[names.length - 1] });
}

function staysLines(f: DeleteAccountFacts): string[] {
    if (!f.others) return [];
    if (f.others.length === 0) return [t(W.lastOne[f.on])];
    const names = f.others.map((c) => c.name);
    const unreached = f.others.filter((c) => !c.reached).map((c) => c.name);
    return [
        t(W.stays[f.on], { communities: listed(names), next: f.next ?? names[0] }),
        ...(unreached.length > 0 ? [tn(unreached.length,
            "{names} couldn't be reached, so it counts as one you are still in.",
            "{names} couldn't be reached, so they count as ones you are still in.",
            { names: listed(unreached) })] : []),
    ];
}

/** The screen for what is known now. */
export function deleteAccountScreen(f: DeleteAccountFacts): DeleteAccountScreen {
    const community = f.community?.trim();
    const name = f.name?.trim();
    return {
        title: community ? t(W.title, { community }) : t(W.titleNoName),
        points: [
            t(W.whatGoes),
            ...(f.beans ? [t(W.beans)] : []),
            t(W.noUndo),
            community ? t(W.noReturn, { community }) : t(W.noReturnNoName),
        ],
        checking: f.others ? null : t(W.checking[f.on]),
        stays: staysLines(f),
        keepWords: f.others?.length === 0 && f.wordsHere ? t(W.keepWords) : null,
        signOut: { line: t(W.onlyOff[f.on]), link: t(W.signOutInstead) },
        holiday: { line: t(W.away), link: t(W.holidayMode) },
        typeLabel: name ? t(W.typeName, { name }) : t(W.typeWord, { word: DELETE_WORD }),
        orWord: name ? t(W.orWord, { word: DELETE_WORD }) : null,
        button: t(SIGN_OUT_WORDS.deleteRow),
        working: t(W.working),
    };
}

/**
 * The typed check: one of the member's `names`, or DELETE, whatever the capitals and the spaces around it. An empty box
 * never passes, and a missing name is never matched by one.
 */
export function typedToDelete(typed: string, names: ReadonlyArray<string | null | undefined>): boolean {
    const plain = (s: string) => s.trim().toLowerCase();
    const said = plain(typed);
    return said !== '' && [DELETE_WORD, ...names].some((name) => !!name && plain(name) === said);
}
