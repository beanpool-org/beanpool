/**
 * A member's profile name: one length rule, read from core by the node and both apps, and one line under the name box as
 * the member types (sweep B20, P28: the web took 20 characters, the phone 32, and only the phone's wizard said whether a
 * name was free). The table walks every case the line can meet.
 */
import { describe, expect, it } from 'vitest';
import { JOIN_NAME_MAX, MEMBER_NAME_MAX, MEMBER_NAME_MIN, memberNameLine, memberNameProblem, memberNameToCheck, type NameAvailability } from '../name-box';

const n25 = 'Alexandra Riverbank Smith'; // 25 characters: more than the web's old 20, within the node's limit
const n32 = 'Alexandra Riverbank-Smithson Lee'; // exactly the limit
const n33 = `${n32}e`;

describe('the name limits', () => {
    it('are the node\'s: a profile name up to 32 characters, a join door\'s up to 20, at least 2', () => {
        expect(MEMBER_NAME_MAX).toBe(32);
        expect(JOIN_NAME_MAX).toBe(20);
        expect(MEMBER_NAME_MIN).toBe(2);
        expect(n25).toHaveLength(25);
        expect(n32).toHaveLength(MEMBER_NAME_MAX);
        expect(n33).toHaveLength(MEMBER_NAME_MAX + 1);
    });
});

type Row = {
    case: string;
    typed: string;
    held: string;
    check: NameAvailability | null;
    /** The line's text, or null for none. */
    line: string | null;
    tone?: 'ok' | 'quiet' | 'refused';
    blocks: boolean;
    /** What the box asks the community about: the name, or null for no check. */
    asks: string | null;
};

const TABLE: Row[] = [
    { case: 'the name held, untouched', typed: 'Rowan', held: 'Rowan', check: null, line: null, blocks: false, asks: null },
    { case: 'the name held, with spaces round it', typed: '  Rowan ', held: 'Rowan', check: 'taken', line: null, blocks: false, asks: null },
    { case: 'a held name longer than the limit is left as it is', typed: `${n33}x`, held: `${n33}x`, check: null, line: null, blocks: false, asks: null },
    { case: 'emptied', typed: '', held: 'Rowan', check: null, line: 'Your name needs at least 2 characters.', tone: 'refused', blocks: true, asks: null },
    { case: 'one character', typed: 'R', held: 'Rowan', check: null, line: 'Your name needs at least 2 characters.', tone: 'refused', blocks: true, asks: null },
    { case: 'two characters, being checked', typed: 'Ro', held: 'Rowan', check: 'checking', line: 'Checking availability…', tone: 'quiet', blocks: false, asks: 'Ro' },
    { case: '25 characters, free', typed: n25, held: 'Rowan', check: 'available', line: '✓ Available on this community', tone: 'ok', blocks: false, asks: n25 },
    { case: '32 characters, free', typed: n32, held: 'Rowan', check: 'available', line: '✓ Available on this community', tone: 'ok', blocks: false, asks: n32 },
    { case: '33 characters', typed: n33, held: 'Rowan', check: null, line: 'Please keep your name to 32 characters.', tone: 'refused', blocks: true, asks: null },
    { case: '33 characters, whatever a stale check said', typed: n33, held: 'Rowan', check: 'available', line: 'Please keep your name to 32 characters.', tone: 'refused', blocks: true, asks: null },
    { case: 'taken by someone else', typed: 'Sam', held: 'Rowan', check: 'taken', line: 'That name is already taken on this community. Try another.', tone: 'refused', blocks: true, asks: 'Sam' },
    { case: 'the community could not answer', typed: 'Sam', held: 'Rowan', check: 'unknown', line: null, blocks: false, asks: 'Sam' },
    { case: 'not asked yet', typed: 'Sam', held: 'Rowan', check: null, line: null, blocks: false, asks: 'Sam' },
    { case: 'a change of case is a change', typed: 'rowan', held: 'Rowan', check: 'available', line: '✓ Available on this community', tone: 'ok', blocks: false, asks: 'rowan' },
    { case: 'an invite link', typed: 'https://riverside.example.org/?invite=INV-K7Q2-BSXA', held: 'Rowan', check: null, line: 'That looks like an invite link: it goes in the invite box, not your name.', tone: 'refused', blocks: true, asks: null },
    { case: 'a web address', typed: 'example.com', held: 'Rowan', check: 'available', line: 'That looks like a web address: your name can’t be a link.', tone: 'refused', blocks: true, asks: null },
    { case: 'no name held yet: any name is a change', typed: 'Sam', held: '', check: 'available', line: '✓ Available on this community', tone: 'ok', blocks: false, asks: 'Sam' },
    { case: 'no name held yet and none typed', typed: '', held: '', check: null, line: null, blocks: false, asks: null },
];

describe('the line under a profile name box (memberNameLine, memberNameToCheck)', () => {
    for (const row of TABLE) {
        it(row.case, () => {
            const line = memberNameLine(row.typed, row.held, row.check);
            expect(line?.text ?? null).toBe(row.line);
            if (row.tone) expect(line?.tone).toBe(row.tone);
            expect(line?.blocksSave ?? false).toBe(row.blocks);
            expect(memberNameToCheck(row.typed, row.held)).toBe(row.asks);
        });
    }

    it('a check that is out or could not answer never holds back a save', () => {
        for (const check of ['checking', 'unknown', null] as const) {
            expect(memberNameLine(n25, 'Rowan', check)?.blocksSave ?? false).toBe(false);
        }
    });
});

describe('memberNameProblem: what the node refuses, in its order', () => {
    it.each([
        ['', 'tooShort'],
        [' a ', 'tooShort'],
        ['ab', null],
        [n25, null],
        [n32, null],
        [`  ${n32}  `, null],
        [n33, 'tooLong'],
        ['INV-K7Q2-BSXA', 'inviteCode'],
        ['www.example.net', 'webLink'],
    ] as const)('%j → %s', (typed, problem) => {
        expect(memberNameProblem(typed)).toBe(problem);
    });
});
