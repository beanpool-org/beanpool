/** "Your way back in" in Settings: the row's state over every pair of answers, and that it never disagrees with the sign-out sheet. */
import { describe, expect, it } from 'vitest';
import { signInElsewhereLine, signOutSheet } from '../sign-out-sheet.js';
import { MY_KEY_CODE_ROW_WORDS, WAY_BACK_SCREEN_WORDS, wayBackKind, wayBackSignedIn, wayBackState, type WayBackState } from '../way-back-screen.js';

const KEPT = [true, false, null] as const;
const SIGN_INS = [[], ['Google'], ['Google', 'Apple'], null] as const;

/** Every row of §2.2's table, unknowns included: said kept, sign-ins, what the row says. */
const TABLE: Array<[boolean | null, readonly string[] | null, WayBackState]> = [
    [true, [], { kind: 'kept', line: '12 words kept safe' }],
    [true, ['Google'], { kind: 'kept', line: '12 words kept safe · Google sign-in' }],
    [true, ['Google', 'Apple'], { kind: 'kept', line: '12 words kept safe · Google sign-in · Apple sign-in' }],
    [true, null, { kind: 'kept', line: '12 words kept safe' }],
    [false, [], { kind: 'nothing', line: 'Not kept safe yet' }],
    [false, ['Google'], { kind: 'kept', line: 'Google sign-in' }],
    [false, ['Google', 'Apple'], { kind: 'kept', line: 'Google sign-in · Apple sign-in' }],
    [false, null, { kind: 'unknown', line: null }],
    [null, [], { kind: 'unknown', line: null }],
    [null, ['Google'], { kind: 'kept', line: 'Google sign-in' }],
    [null, ['Google', 'Apple'], { kind: 'kept', line: 'Google sign-in · Apple sign-in' }],
    [null, null, { kind: 'unknown', line: null }],
];

describe('the state line under Your way back in', () => {
    it('the table is every pair of answers', () => {
        expect(TABLE.map(([k, s]) => JSON.stringify([k, s])).sort()).toEqual(KEPT.flatMap((k) => SIGN_INS.map((s) => JSON.stringify([k, s]))).sort());
    });
    it.each(TABLE)('said kept %s, sign-ins %j', (saidKept, signIns, state) => {
        expect(wayBackState({ saidKept, signIns })).toEqual(state);
    });
    it('a sign-in with no name counts for nothing', () => {
        expect(wayBackState({ saidKept: false, signIns: [' '] })).toEqual({ kind: 'nothing', line: 'Not kept safe yet' });
    });
    it.each(TABLE)('agrees with the sign-out sheet: said kept %s, sign-ins %j', (saidKept, signIns, state) => {
        for (const wordsHere of [true, false]) {
            const ready = signOutSheet({ on: 'phone', wordsHere, saidKept, signIns }).kind === 'ready';
            expect(ready).toBe(state.kind === 'kept');
        }
    });
});

// A copy at another community is as real a way back (the account's key is one key): the row counts it, the heading says
// Connected, and the sentence with that community's name is there only where no plain "sign in with" would be true.
describe('a sign-in whose copy is at another community', () => {
    const AT = { community: 'castle.example', signIns: ['Google'] };
    it.each(TABLE)('said kept %s, sign-ins %j: kept, whatever else is known, on the row and on the sheet', (saidKept, signIns) => {
        const facts = { saidKept, signIns, elsewhere: AT };
        expect(wayBackKind(facts)).toBe('kept');
        expect(wayBackSignedIn(facts)).toBe(true);
        const { kind, line } = wayBackState(facts);
        expect(kind).toBe('kept');
        // Said once, however many places keep it.
        expect(line!.split(' · ').filter((part) => part === 'Google sign-in')).toHaveLength(1);
        expect(line!.includes('12 words kept safe')).toBe(saidKept === true);
        for (const wordsHere of [true, false]) expect(signOutSheet({ on: 'phone', wordsHere, ...facts }).kind).toBe('ready');
        expect(signInElsewhereLine(facts)).toBe(signIns?.length ? null : 'To get back into castle.example, sign in with Google.');
    });
    it.each([[null], [{ community: 'castle.example', signIns: [] }], [{ community: null, signIns: [' '] }]])('%j there is nothing there', (elsewhere) => {
        for (const [saidKept, signIns, state] of TABLE) {
            const facts = { saidKept, signIns, elsewhere };
            expect(wayBackState(facts)).toEqual(state);
            expect(wayBackKind(facts)).toBe(state.kind);
            expect(signInElsewhereLine(facts)).toBeNull();
        }
    });
    it('the heading: connected, not connected, or nothing said where it is not known', () => {
        expect([['Google'], [], null].map((signIns) => wayBackSignedIn({ signIns }))).toEqual([true, false, null]);
    });
});

describe('the words', () => {
    it('are the design\'s, and call the 12 words by one name', () => {
        expect(WAY_BACK_SCREEN_WORDS.title).toBe('Your way back in');
        expect(WAY_BACK_SCREEN_WORDS.writtenDown).toBe("I've written them down");
        expect(WAY_BACK_SCREEN_WORDS.noCopy.phone).toBe('This phone has no copy of your 12 words.');
        expect(JSON.stringify([WAY_BACK_SCREEN_WORDS, MY_KEY_CODE_ROW_WORDS])).not.toMatch(/recovery|seed|phrase|Account Protection|backed up/i);
    });
    it('both key-code asks name the one path: Settings, My key code', () => {
        for (const ask of [MY_KEY_CODE_ROW_WORDS.ask, MY_KEY_CODE_ROW_WORDS.askNoName]) expect(ask).toContain(`open Settings, tap ${MY_KEY_CODE_ROW_WORDS.title} and read it out`);
    });
});
