/** "Your way back in" in Settings: the row's state over every pair of answers, and that it never disagrees with the sign-out sheet. */
import { describe, expect, it } from 'vitest';
import { signOutSheet } from '../sign-out-sheet.js';
import { MY_KEY_CODE_ROW_WORDS, WAY_BACK_SCREEN_WORDS, wayBackState, type WayBackState } from '../way-back-screen.js';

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
