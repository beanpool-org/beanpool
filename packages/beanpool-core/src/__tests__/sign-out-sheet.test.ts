/**
 * The sign-out sheets (sign-out-sheet.ts; DESIGN-account-safety-words-2612-fable.md §2.4, slice AS2), over every input.
 *
 * The anchor: no member with no way back ever reads "ready", the sheet that says how to come back. `null` is "couldn't
 * find out" and counts as not kept.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
    deleteRowLine, SIGN_OUT_WORDS, signOutQuestion, signOutSheet, wayBackKept, type SignOutFacts, type SignOutSheetKind,
} from '../sign-out-sheet.js';
import { PSEUDO_LANG, setLanguage } from '../words.js';

afterEach(() => setLanguage('en'));

type SignIns = 'one' | 'none' | 'unknown';
const LIST: Record<SignIns, readonly string[] | null> = { one: ['Google'], none: [], unknown: null };

/** Typed out by hand, all 18: the words here, said kept, the sign-ins → the sheet, and whether its first line says it couldn't check. */
const TABLE: Array<[wordsHere: boolean, saidKept: boolean | null, signIns: SignIns, sheet: SignOutSheetKind, unchecked: boolean]> = [
    [true, true, 'one', 'ready', false],
    [true, true, 'none', 'ready', false],
    [true, true, 'unknown', 'ready', false],
    [true, false, 'one', 'ready', false],
    [true, false, 'none', 'keep-words', false],
    [true, false, 'unknown', 'keep-words', true],
    [true, null, 'one', 'ready', false],
    [true, null, 'none', 'keep-words', true],
    [true, null, 'unknown', 'keep-words', true],
    [false, true, 'one', 'ready', false],
    [false, true, 'none', 'ready', false],
    [false, true, 'unknown', 'ready', false],
    [false, false, 'one', 'ready', false],
    [false, false, 'none', 'keep-way', false],
    [false, false, 'unknown', 'keep-way', true],
    [false, null, 'one', 'ready', false],
    // The sign-ins were asked and there are none: the line says so, whatever isn't known of the words.
    [false, null, 'none', 'keep-way', false],
    [false, null, 'unknown', 'keep-way', true],
];
const ONS = ['phone', 'browser'] as const;
const BOOLS = [false, true];

/** Every row of the table, on both apps, with one community or many, and with a sign-in to add or not: 144. */
const EVERY = TABLE.flatMap(([wordsHere, saidKept, signIns, sheet, unchecked]) => ONS.flatMap((on) => BOOLS.flatMap((manyCommunities) => BOOLS.map((canAddSignIn) => ({
    facts: { on, wordsHere, saidKept, signIns: LIST[signIns], manyCommunities, canAddSignIn } satisfies SignOutFacts, signIns, sheet, unchecked,
})))));

describe('which sheet', () => {
    it('the table is every input, once', () => {
        expect(TABLE).toHaveLength(2 * 3 * 3);
        expect(new Set(TABLE.map(([a, b, c]) => `${a}|${b}|${c}`)).size).toBe(18);
        expect(EVERY).toHaveLength(144);
    });

    it.each(TABLE)('words here %s, said kept %s, sign-ins %s → %s (says it could not check: %s)', (wordsHere, saidKept, signIns, sheet, unchecked) => {
        for (const row of EVERY.filter(({ facts: f, signIns: s }) => f.wordsHere === wordsHere && f.saidKept === saidKept && s === signIns)) {
            const drawn = signOutSheet(row.facts);
            expect(drawn.kind).toBe(sheet);
            expect(drawn.lines).toHaveLength(2);
            expect(/We can't check right now/.test(drawn.lines[0])).toBe(unchecked);
        }
    });

    it('no member without a known way back reads the sheet that says they can come back', () => {
        for (const { facts } of EVERY) {
            const kept = facts.saidKept === true || (facts.signIns?.length ?? 0) > 0;
            const drawn = signOutSheet(facts);
            expect(drawn.kind === 'ready').toBe(kept);
            expect(wayBackKept({ saidKept: facts.saidKept, signIn: facts.signIns && facts.signIns.length > 0 })).toBe(kept);
            if (kept) continue;
            // Not that sheet's words either, and never a Sign out in one tap: the question comes first.
            expect(drawn.lines.join(' ')).not.toMatch(/To come back/);
            expect(drawn.buttons.map((b) => b.action)).not.toContain('sign-out');
        }
    });

    it('anything that is not a plain yes counts as not kept: a value missing, or a sign-in with no name', () => {
        for (const odd of [undefined, null, 0, '', 'false'] as never[]) {
            expect(signOutSheet({ on: 'phone', wordsHere: true, saidKept: odd, signIns: [] }).kind).toBe('keep-words');
            expect(signOutSheet({ on: 'phone', wordsHere: odd, saidKept: false, signIns: [] }).kind).toBe('keep-way');
        }
        expect(signOutSheet({ on: 'phone', wordsHere: true, saidKept: false, signIns: undefined as never }).lines[0]).toMatch(/We can't check/);
        expect(signOutSheet({ on: 'phone', wordsHere: true, saidKept: false, signIns: ['', ' '] }).kind).toBe('keep-words');
    });

    it('it never blocks: every sheet has a way out and a way to stay, and the careful ones lead with keeping a way back', () => {
        for (const { facts } of EVERY) {
            const { kind, buttons } = signOutSheet(facts);
            const actions = buttons.map((b) => b.action);
            expect(actions).toContain('cancel');
            expect(actions).toContain(kind === 'ready' ? 'sign-out' : 'leave-anyway');
            expect(buttons.filter((b) => b.look === 'main')).toHaveLength(1);
            expect(buttons[0].look).toBe('main');
            expect(actions.includes('add-sign-in')).toBe(kind !== 'ready' && facts.canAddSignIn);
            expect(actions.includes('show-words')).toBe(kind === 'keep-words');
            if (kind !== 'ready') {
                expect(actions).toContain('still-have');
                expect(buttons.find((b) => b.action === 'leave-anyway')!.look).toBe('quiet');
            }
        }
    });
});

describe('the words', () => {
    const facts = (f: Partial<SignOutFacts>): SignOutFacts => ({ on: 'phone', wordsHere: true, saidKept: false, signIns: [], ...f });
    const labels = (f: Partial<SignOutFacts>) => signOutSheet(facts(f)).buttons.map((b) => b.label);

    it('ready: how to come back, by what is kept', () => {
        expect(signOutSheet(facts({ saidKept: true }))).toMatchObject({
            title: 'Sign out of this phone?',
            lines: ['Your account comes off this phone. It stays in your community, and nothing there changes.', 'To come back, you will need your 12 words.'],
        });
        expect(labels({ saidKept: true })).toEqual(['Sign out', 'Cancel']);
        const second = (f: Partial<SignOutFacts>) => signOutSheet(facts(f)).lines[1];
        expect(second({ signIns: ['Google'] })).toBe('To come back, sign in with Google.');
        expect(second({ saidKept: null, signIns: ['Google', 'Apple', 'Facebook'] })).toBe('To come back, sign in with Google, Apple or Facebook.');
        expect(second({ saidKept: true, signIns: ['Google', 'Apple'] })).toBe('To come back, use your 12 words or sign in with Google or Apple.');
        expect(signOutSheet(facts({ saidKept: true, manyCommunities: true })).lines[0])
            .toBe('Your account comes off this phone, for every community on it. Nothing in your communities changes.');
        // A browser keeps one community's account: never "every community on it".
        expect(signOutSheet(facts({ on: 'browser', saidKept: true, manyCommunities: true })))
            .toMatchObject({ title: 'Sign out of this browser?', lines: ['Your account comes off this browser. It stays in your community, and nothing there changes.', 'To come back, you will need your 12 words.'] });
    });

    it('ready, with a copy at another community: that community by name, never a plain "sign in with"', () => {
        const back = (f: Partial<SignOutFacts>) => signOutSheet(facts(f)).lines.slice(1);
        const elsewhere = { community: 'castle.example', signIns: ['Google'] };
        for (const signIns of [[], null]) {
            expect(signOutSheet(facts({ signIns, elsewhere })).kind).toBe('ready');
            expect(back({ signIns, elsewhere })).toEqual(['To get back into castle.example, sign in with Google.']);
            expect(back({ signIns, elsewhere, saidKept: true })).toEqual(['To come back, you will need your 12 words.', 'To get back into castle.example, sign in with Google.']);
        }
        expect(back({ elsewhere: { community: 'Castle Hill', signIns: ['Google', 'Apple'] } })).toEqual(['To get back into Castle Hill, sign in with Google or Apple.']);
        for (const community of [null, ' ']) expect(back({ elsewhere: { community, signIns: ['Google'] } })).toEqual(['To get back into the global community, sign in with Google.']);
        // One at the community in use, or at the key vault, opens the account wherever the member comes back: the plain line is true.
        expect(back({ signIns: ['Apple'], elsewhere })).toEqual(['To come back, sign in with Apple.']);
        // None kept there is not a way back: the careful sheet stands.
        expect(signOutSheet(facts({ elsewhere: { community: 'castle.example', signIns: [] } })).kind).toBe('keep-words');
    });

    it('keep your 12 words first', () => {
        expect(signOutSheet(facts({}))).toMatchObject({
            title: 'Keep your 12 words first',
            lines: ["Your 12 words are the only way back into your account, and you haven't said you've kept them.", "Signing out takes them off this phone. Without them you can't get back in by yourself."],
        });
        expect(labels({})).toEqual(['Show my 12 words', 'I still have my 12 words', 'Sign out without them', 'Cancel']);
        expect(labels({ canAddSignIn: true })).toEqual(['Show my 12 words', 'I still have my 12 words', 'Add a sign-in', 'Sign out without them', 'Cancel']);
        expect(signOutSheet(facts({ signIns: null })).lines[0]).toBe("Your 12 words may be the only way back into your account. We can't check right now.");
        expect(signOutSheet(facts({ on: 'browser' })).lines[1]).toBe("Signing out takes them out of this browser. Without them you can't get back in by yourself.");
    });

    it('keep a way back in first', () => {
        expect(signOutSheet(facts({ wordsHere: false }))).toMatchObject({
            title: 'Keep a way back in first',
            lines: ['This phone has no copy of your 12 words, and no sign-in is connected.', "If you sign out now, you can't get back in by yourself."],
        });
        expect(labels({ wordsHere: false, canAddSignIn: true })).toEqual(['Connect a sign-in', 'I still have my 12 words', 'Sign out anyway', 'Cancel']);
        expect(labels({ wordsHere: false })).toEqual(['I still have my 12 words', 'Sign out anyway', 'Cancel']);
        expect(signOutSheet(facts({ on: 'browser', wordsHere: false, signIns: null })).lines[0])
            .toBe("This browser has no copy of your 12 words. We can't check right now whether a sign-in is connected.");
    });

    it('the question before leaving with none, and the rows in Settings', () => {
        expect(signOutQuestion()).toEqual({
            title: 'Sign out with no way back?',
            lines: ["You won't be able to get back into this account by yourself. You would have to ask your community's admins, and they may not be able to help."],
            buttons: [{ action: 'go-back', label: 'Go back', look: 'main' }, { action: 'sign-out', label: 'Sign out anyway', look: 'danger' }],
        });
        expect(deleteRowLine('Riverside')).toBe('In Riverside, for good');
        for (const none of [null, undefined, '', '  ']) expect(deleteRowLine(none)).toBe('In this community, for good');
    });

    it('a browser is never told of a phone, a phone never of a browser, and nobody of a node, a device or a typed word', () => {
        for (const { facts: f } of EVERY) {
            const s = signOutSheet(f);
            const said = [s.title, ...s.lines, ...s.buttons.map((b) => b.label)].join(' ');
            expect(said).not.toMatch(f.on === 'phone' ? /browser/i : /phone/i);
            expect(said).not.toMatch(/\bnode\b|\bdevice\b|WIPE|recovery phrase|private key|\bfor ever\b|\bforever\b/i);
        }
    });

    it('every sentence goes through the words layer', () => {
        setLanguage(PSEUDO_LANG);
        const all = [...EVERY.map(({ facts: f }) => signOutSheet(f)), signOutQuestion()];
        for (const s of all) for (const said of [s.title, ...s.lines, ...s.buttons.map((b) => b.label)]) expect(said).toMatch(/^\[[\s\S]*\]$/);
        expect(deleteRowLine('Riverside')).toMatch(/^\[/);
        expect([SIGN_OUT_WORDS.doneTitle, SIGN_OUT_WORDS.done]).toEqual(['Signed out', 'Your account is still in your community.']);
    });
});
