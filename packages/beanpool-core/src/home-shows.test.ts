import { describe, expect, it } from 'vitest';
import { ASKED_SHOWN_DAYS, INTEREST_CHIPS_FIRST, askedStillShown, foldInterestChips } from './home-shows.js';

const NOW = Date.parse('2026-12-28T12:00:00.000Z');
const DAY = 86_400_000;

describe('Asked near you: the 30-day cut', () => {
    it.each([
        ['just now', 0, true],
        ['29 days ago', 29 * DAY, true],
        ['30 days ago, to the millisecond', 30 * DAY, true],
        ['a millisecond past 30 days', 30 * DAY + 1, false],
        ['31 days ago', 31 * DAY, false],
        ['five months ago', 150 * DAY, false],
    ])('%s', (_name, ago, shown) => {
        expect(askedStillShown(new Date(NOW - ago).toISOString(), NOW)).toBe(shown);
    });

    it('keeps a row whose time does not read', () => {
        expect(askedStillShown('', NOW)).toBe(true);
    });

    it('is thirty days', () => expect(ASKED_SHOWN_DAYS).toBe(30));
});

describe('What are you into?: eight chips and More', () => {
    const chips = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `c${i + 1}` }));
    const ids = (list: { id: string }[]) => list.map(c => c.id);
    const eight = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'];

    it('draws eight', () => expect(INTEREST_CHIPS_FIRST).toBe(8));

    it.each([
        [7, 7, 0],
        [8, 8, 0],
        [9, 8, 1],
        [22, 8, 14],
    ])('of %i chips with none picked: %i shown, %i behind More', (all, shown, rest) => {
        const folded = foldInterestChips(chips(all), []);
        expect(ids(folded.shown)).toEqual(ids(chips(all)).slice(0, shown));
        expect(folded.rest).toHaveLength(rest);
    });

    it('a chip picked past the eighth leads, and the eighth unpicked one goes behind More', () => {
        const folded = foldInterestChips(chips(9), ['c9']);
        expect(ids(folded.shown)).toEqual(['c9', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']);
        expect(ids(folded.rest)).toEqual(['c8']);
    });

    it('a chip starred after the card opened stays shown wherever it stands, and nothing else moves', () => {
        const folded = foldInterestChips(chips(12), [], ['c11']);
        expect(ids(folded.shown)).toEqual([...eight, 'c11']);
        expect(ids(folded.rest)).toEqual(['c9', 'c10', 'c12']);
    });

    it.each([7, 8, 9, 10, 22])('never hides one of %i picked chips', (n) => {
        const all = ids(chips(22)).slice(-n);
        const folded = foldInterestChips(chips(22), all);
        expect(ids(folded.shown)).toEqual(expect.arrayContaining(all));
        expect(folded.shown).toHaveLength(Math.max(n, 8));
        expect(folded.shown.length + folded.rest.length).toBe(22);
    });

    it('taking a star off a chip that led leaves it where it was', () => {
        expect(ids(foldInterestChips(chips(9), ['c9'], []).shown)[0]).toBe('c9');
    });

    it('a picked id the community does not draw takes no place', () => {
        expect(ids(foldInterestChips(chips(9), ['gone']).shown)).toEqual(eight);
    });
});
