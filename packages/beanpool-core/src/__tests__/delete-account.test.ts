/**
 * Deleting your account (delete-account.ts; DESIGN-account-safety-words-2612-fable.md §2.5, slice AS3).
 *
 * The anchor: this device's copy goes only after the community's yes, and an answer that is lost or can't be read is said
 * as that: never "deleted", never "not deleted".
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
    afterEarlierAsk, DELETE_ACCOUNT_WORDS, deleteAccountScreen, deletedButWords, deletedWords, deleteUnclear, notDoneWords, readDeleteAnswer, typedToDelete,
    type DeleteAccountFacts, type DeleteAnswer, type DeleteAskNotDone, type DeleteNotDone,
} from '../delete-account.js';
import { PSEUDO_LANG, setLanguage } from '../words.js';

afterEach(() => setLanguage('en'));

const DEAL = 'You have a deal under way. Finish or cancel it first.';
const BUSY = 'Busy right now. Try again in a moment.';

/** Typed out by hand: every answer the purge route, the server around it, or something in between can give. */
const ANSWERS: Array<[what: string, status: number | null, body: unknown, means: DeleteAnswer]> = [
    ['deleted now', 200, { ok: true, message: 'Account successfully purged from node.' }, { kind: 'deleted' }],
    ['a retry: deleted already', 200, { ok: true, message: 'Account is already pruned' }, { kind: 'deleted' }],
    ['refused: a deal, a payment on its way, the only owner', 400, { error: DEAL }, { kind: 'refused', reason: DEAL }],
    ['refused: not signed', 401, { error: 'Sign in again.' }, { kind: 'turned-away', reason: 'Sign in again.' }],
    ['refused: no longer this key', 403, { message: 'This key was replaced.' }, { kind: 'turned-away', reason: 'This key was replaced.' }],
    ['the server\'s own limit', 429, { error: 'Try again in an hour.' }, { kind: 'turned-away', reason: 'Try again in an hour.' }],
    ['a busy network, before the community', 429, undefined, { kind: 'turned-away', reason: BUSY }],
    ['a 400 from before the route, which names its code', 400, { error: 'Bad key.', code: 'bad_key' }, { kind: 'turned-away', reason: 'Bad key.' }],
    ['a second copy of one request: the community had the first, whose answer was lost', 403, { error: 'Replay detected: nonce already used' }, { kind: 'unreadable' }],
    ['nothing came back, or not in time', null, undefined, { kind: 'no-answer' }],
    ['a 200 that is some other page', 200, undefined, { kind: 'unreadable' }],
    ['a 200 with JSON and no ok', 200, {}, { kind: 'unreadable' }],
    ['a 200 with ok that is not true', 200, { ok: 'true' }, { kind: 'unreadable' }],
    ['a 200 that says no', 200, { ok: false, error: DEAL }, { kind: 'unreadable' }],
    ['a 204', 204, undefined, { kind: 'unreadable' }],
    ['a redirect not followed', 302, undefined, { kind: 'unreadable' }],
    ['a 400 with no words', 400, {}, { kind: 'unreadable' }],
    ['a 404 page: not the route', 404, undefined, { kind: 'unreadable' }],
    ['a 400 with an empty sentence', 400, { error: ' ' }, { kind: 'unreadable' }],
    ['a fault on the server, in words', 500, { error: 'Something went wrong on the server. Please try again.' }, { kind: 'unreadable' }],
    ['a gateway: the community may have had it', 502, undefined, { kind: 'unreadable' }],
    ['a gateway that gave up waiting', 504, undefined, { kind: 'unreadable' }],
    ['a fault that claims ok', 500, { ok: true }, { kind: 'unreadable' }],
];

describe('what an answer means', () => {
    it.each(ANSWERS)('%s (%s)', (_what, status, body, means) => {
        expect(readDeleteAnswer(status, body)).toEqual(means);
    });

    it('over every status, only a 2xx with ok: true is a yes, and only a 4xx in words is a no', () => {
        const bodies = [undefined, null, 'page', [], {}, { ok: true }, { ok: false }, { error: DEAL }, { message: DEAL }, { ok: true, error: DEAL }];
        for (const status of [null, ...Array.from({ length: 500 }, (_, i) => i + 100)]) {
            for (const body of bodies) {
                const { kind } = readDeleteAnswer(status, body);
                const yes = status !== null && status >= 200 && status < 300 && (body as { ok?: unknown } | null | undefined)?.ok === true;
                expect(kind === 'deleted', `${status} ${JSON.stringify(body)}`).toBe(yes);
                if (kind === 'refused' || kind === 'turned-away') expect(status! >= 400 && status! < 500).toBe(true);
                // The delete route's own no, and nothing else, is a no that settles an ask before it.
                if (kind === 'refused') expect(status).toBe(400);
                if (status !== null && status >= 500) expect(kind).toBe('unreadable');
            }
        }
    });
});

const OTHER = 'Another account is signed in here now, so nothing was sent. To delete the one you asked about, sign in to it again.';
const OUT = 'This account is signed out here now, so nothing was sent. To delete it, sign in to it again.';
const NOT_DONE: Array<[DeleteNotDone, title: string, phone: string[], browser: string[]]> = [
    [{ kind: 'refused', reason: DEAL }, 'Not deleted', [DEAL, 'Nothing on this phone changed.'], [DEAL, 'Nothing in this browser changed.']],
    [{ kind: 'not-sent', reason: 'Too old.' }, 'Not deleted', ['Too old.', 'Nothing on this phone changed.'], ['Too old.', 'Nothing in this browser changed.']],
    [{ kind: 'turned-away', reason: BUSY }, 'Not deleted', [BUSY, 'Nothing on this phone changed.'], [BUSY, 'Nothing in this browser changed.']],
    [{ kind: 'other-account' }, 'Not deleted', [OTHER, 'Nothing on this phone changed.'], [OTHER, 'Nothing in this browser changed.']],
    [{ kind: 'signed-out' }, 'Not deleted', [OUT, 'Nothing on this phone changed.'], [OUT, 'Nothing in this browser changed.']],
    [{ kind: 'moved' }, 'Not deleted',
        ['This phone is on a different community now. Open Delete my account again.', 'Nothing on this phone changed.'],
        ['This web app is on a different community now. Open Delete my account again.', 'Nothing in this browser changed.']],
    [{ kind: 'no-answer' }, 'No clear answer',
        ["Riverside didn't answer, so we can't tell whether your account there was deleted.", 'Nothing on this phone changed.', 'Try again. If it was deleted, that finishes it on this phone.'],
        ["Riverside didn't answer, so we can't tell whether your account there was deleted.", 'Nothing in this browser changed.', 'Try again. If it was deleted, that finishes it in this browser.']],
    [{ kind: 'unreadable' }, 'No clear answer',
        ["We couldn't read the answer from Riverside, so we can't tell whether your account there was deleted.", 'Nothing on this phone changed.', 'Try again. If it was deleted, that finishes it on this phone.'],
        ["We couldn't read the answer from Riverside, so we can't tell whether your account there was deleted.", 'Nothing in this browser changed.', 'Try again. If it was deleted, that finishes it in this browser.']],
];

/**
 * THE RULE (review of #3520): once one ask had no clear answer, only a yes or the delete route's own no settles it. Every way
 * one ask can end but a yes, typed out by hand: settled by itself, and what is said when an earlier ask was unclear.
 */
const STILL = "An earlier try had no clear answer, so we still can't tell whether your account in Riverside was deleted.";
const PHONE = 'Nothing on this phone changed.';
const AGAIN = 'Try again. If it was deleted, that finishes it on this phone.';
const EVERY_END: Record<DeleteAskNotDone['kind'], { now: DeleteAskNotDone; first: 'Not deleted' | 'No clear answer'; after: 'Not deleted' | 'No clear answer'; reads: string[] }> = {
    refused: { now: { kind: 'refused', reason: DEAL }, first: 'Not deleted', after: 'Not deleted', reads: [DEAL, PHONE] },
    'turned-away': { now: { kind: 'turned-away', reason: BUSY }, first: 'Not deleted', after: 'No clear answer', reads: [BUSY, STILL, PHONE, AGAIN] },
    'not-sent': { now: { kind: 'not-sent', reason: 'Too old.' }, first: 'Not deleted', after: 'No clear answer', reads: ['Too old.', STILL, PHONE, AGAIN] },
    moved: { now: { kind: 'moved' }, first: 'Not deleted', after: 'No clear answer', reads: ['This phone is on a different community now. Open Delete my account again.', STILL, PHONE] },
    'other-account': { now: { kind: 'other-account' }, first: 'Not deleted', after: 'No clear answer', reads: [OTHER, STILL, PHONE] },
    'signed-out': { now: { kind: 'signed-out' }, first: 'Not deleted', after: 'No clear answer', reads: [OUT, STILL, PHONE] },
    'no-answer': { now: { kind: 'no-answer' }, first: 'No clear answer', after: 'No clear answer', reads: ["Riverside didn't answer, so we can't tell whether your account there was deleted.", PHONE, AGAIN] },
    unreadable: { now: { kind: 'unreadable' }, first: 'No clear answer', after: 'No clear answer', reads: ["We couldn't read the answer from Riverside, so we can't tell whether your account there was deleted.", PHONE, AGAIN] },
};

describe('an ask after one with no clear answer', () => {
    it.each(Object.entries(EVERY_END))('%s', (_kind, { now, first, after, reads }) => {
        const alone = afterEarlierAsk(now, false);
        expect(alone).toEqual(now);
        expect(notDoneWords('phone', 'Riverside', alone).title).toBe(first);
        expect(deleteUnclear(alone)).toBe(first === 'No clear answer');

        const then = afterEarlierAsk(now, true);
        expect(notDoneWords('phone', 'Riverside', then)).toEqual({ title: after, lines: reads });
        expect(deleteUnclear(then)).toBe(after === 'No clear answer');
    });

    it("over every answer: after an unclear ask, only a yes or the route's own 400 is ever said as settled", () => {
        for (const [what, status, body] of ANSWERS) {
            const answer = readDeleteAnswer(status, body);
            if (answer.kind === 'deleted') continue;
            const settled = notDoneWords('browser', 'Riverside', afterEarlierAsk(answer, true)).title === 'Not deleted';
            expect(settled, what).toBe(status === 400 && answer.kind === 'refused');
        }
    });
});

describe('what the member reads after', () => {
    it.each(NOT_DONE)('%j', (why, title, phone, browser) => {
        expect(notDoneWords('phone', 'Riverside', why)).toEqual({ title, lines: phone });
        expect(notDoneWords('browser', 'Riverside', why)).toEqual({ title, lines: browser });
    });

    it("a lost or unreadable answer never says deleted or not deleted, and every one says nothing here changed", () => {
        for (const [why, title] of NOT_DONE) {
            const said = notDoneWords('phone', 'Riverside', why);
            expect(said.lines).toContain('Nothing on this phone changed.');
            if (!deleteUnclear(why)) continue;
            expect(title).not.toMatch(/deleted/i);
            expect(said.lines[0]).toContain("we can't tell whether");
        }
    });

    it('deleted: what is kept, and what could not be finished', () => {
        expect(deletedWords('Riverside')).toEqual({ title: 'Account deleted', lines: ['Your account in Riverside is deleted.'] });
        expect(deletedWords('Riverside', [], true).lines).toEqual(['Your account in Riverside is deleted.', 'Another account is signed in here now. It was left as it is.']);
        expect(deletedWords('Riverside', ['Hillside', 'Lakeside']).lines).toEqual(['Your account in Riverside is deleted. You are still signed in for Hillside and Lakeside.']);
        expect(deletedButWords('phone', 'Riverside', 'disk full', true).lines)
            .toEqual(["Your account in Riverside is deleted, but this phone couldn't open your next community (disk full). You are still signed in on this phone."]);
        expect(deletedButWords('browser', 'Riverside', 'disk full', false).lines)
            .toEqual(["Your account in Riverside is deleted, but this browser couldn't be cleared (disk full). Use Sign out of this browser to finish."]);
    });
});

const FACTS: DeleteAccountFacts = { on: 'phone', community: 'Riverside', name: 'Wren', beans: true, wordsHere: true, others: [] };
const screen = (f: Partial<DeleteAccountFacts> = {}) => deleteAccountScreen({ ...FACTS, ...f });
const said = (f: Partial<DeleteAccountFacts> = {}) => {
    const { title, points, checking, stays, keepWords, signOut, holiday, typeLabel, orWord, button, working } = screen(f);
    return [title, ...points, checking, ...stays, keepWords, signOut.line, signOut.link, holiday.line, holiday.link, typeLabel, orWord, button, working].filter((s): s is string => !!s);
};

describe('the screen, section 2.5 word for word', () => {
    it('the last community on the phone, with the 12 words here', () => {
        expect(screen()).toEqual({
            title: 'Delete your account in Riverside?',
            points: [
                'Your name, photo, posts and messages there are deleted.',
                "Your Beans there go to the community's Commons.",
                "It can't be undone. Your 12 words won't bring it back.",
                "You can't join Riverside again with this account.",
            ],
            checking: null,
            stays: ['This is your only community on this phone, so the app signs out too.'],
            keepWords: 'If you use this account anywhere else, keep your 12 words first.',
            signOut: { line: 'Only want it off this phone?', link: 'Sign out instead' },
            holiday: { line: 'Going away for a while?', link: 'Holiday Mode' },
            typeLabel: 'Type your name, Wren, to delete your account',
            orWord: 'Or type DELETE.',
            button: 'Delete my account',
            working: 'Deleting…',
        });
        expect(screen({ wordsHere: false }).keepWords).toBeNull();
        expect(screen({ beans: false }).points).toHaveLength(3);
        expect(screen({ beans: false }).points.join(' ')).not.toMatch(/Beans|Commons/);
    });

    it('others stay: which, what opens next, and the ones that could not be reached', () => {
        const hill = { name: 'Hillside', reached: true };
        const lake = { name: 'Lakeside', reached: false };
        const reef = { name: 'Reefside', reached: false };
        expect(screen({ others: [hill], next: 'Hillside' }).stays).toEqual(['You stay signed in on this phone for Hillside. The app will open Hillside.']);
        expect(screen({ others: [lake, hill], next: 'Hillside' }).stays).toEqual([
            'You stay signed in on this phone for Lakeside and Hillside. The app will open Hillside.',
            "Lakeside couldn't be reached, so it counts as one you are still in.",
        ]);
        expect(screen({ others: [hill, lake, reef], next: 'Hillside' }).stays[1]).toBe("Lakeside and Reefside couldn't be reached, so they count as ones you are still in.");
        expect(screen({ others: [hill], next: 'Hillside' }).keepWords).toBeNull();
    });

    it('while they are asked, neither is said', () => {
        expect(screen({ others: null })).toMatchObject({ checking: 'Checking your other communities on this phone…', stays: [], keepWords: null });
    });

    it('with no name known for the community or the member', () => {
        for (const none of [null, undefined, '', '  ']) {
            expect(screen({ community: none })).toMatchObject({ title: 'Delete your account in this community?' });
            expect(screen({ community: none }).points[3]).toBe("You can't join this community again with this account.");
            expect(screen({ name: none })).toMatchObject({ typeLabel: 'Type DELETE to delete your account', orWord: null });
        }
    });

    const EVERY = (['phone', 'browser'] as const).flatMap((on) => [true, false].flatMap((yes) => [
        null, [], [{ name: 'Hillside', reached: yes }], [{ name: 'Hillside', reached: yes }, { name: 'Lakeside', reached: false }],
    ].flatMap((others) => ['Wren', null].map((name) => ({ on, beans: yes, wordsHere: yes, others, name })))));

    it('a browser is never told of a phone, nor a phone of a browser, and nobody of a node, a purge, a key or a token', () => {
        for (const f of EVERY) {
            const all = [...said(f), ...NOT_DONE.flatMap(([why]) => { const s = notDoneWords(f.on, 'Riverside', why); return [s.title, ...s.lines]; })].join(' ');
            expect(all).not.toMatch(f.on === 'phone' ? /browser/i : /phone/i);
            expect(all).not.toMatch(/\bnode\b|purge|\bkey\b|token|database|callsign|irreversib|\berror\b|failed/i);
        }
    });

    it('every sentence goes through the words layer', () => {
        const english = Object.values(DELETE_ACCOUNT_WORDS).flatMap((w) => (typeof w === 'string' ? [w] : Object.values(w)));
        expect(english.length).toBeGreaterThan(30);
        setLanguage(PSEUDO_LANG);
        for (const f of EVERY) for (const s of said(f)) expect(s).toMatch(/^\[[\s\S]*\]$/);
        for (const s of [deletedWords('A'), deletedWords('A', ['B']), deletedButWords('phone', 'A', 'x', true), deletedButWords('phone', 'A', 'x', false), notDoneWords('phone', 'A', { kind: 'no-answer' }),
            deletedWords('A', [], true), notDoneWords('phone', 'A', { kind: 'still-unclear', now: { kind: 'signed-out' } }), notDoneWords('browser', 'A', { kind: 'still-unclear', now: { kind: 'other-account' } })]) {
            for (const line of [s.title, ...s.lines]) expect(line).toMatch(/^\[[\s\S]*\]$/);
        }
    });
});

describe('the typed check', () => {
    it('the name or DELETE, whatever the capitals and the spaces around it', () => {
        for (const typed of ['Wren', ' wren ', 'WREN', 'DELETE', 'delete', ' Delete ']) expect(typedToDelete(typed, ['Wren', null]), typed).toBe(true);
        expect(typedToDelete('wren of riverside', ['Wren', 'Wren of Riverside'])).toBe(true);
    });

    it('nothing else, and an empty box never, even for a member with no name', () => {
        for (const typed of ['', '  ', 'Wre', 'Wrenn', 'DELET', 'DELETE it', 'yes']) expect(typedToDelete(typed, ['Wren']), typed).toBe(false);
        for (const names of [[], [''], ['  '], [null, undefined]]) {
            expect(typedToDelete('', names)).toBe(false);
            expect(typedToDelete('  ', names)).toBe(false);
            expect(typedToDelete('DELETE', names)).toBe(true);
        }
    });
});
