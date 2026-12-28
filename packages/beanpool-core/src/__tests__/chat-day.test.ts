import { afterEach, describe, expect, it } from 'vitest';
import { chatDayLabel } from '../chat-day.js';
import { formatDate, LANGS, setLanguage } from '../words.js';

const now = new Date(2026, 11, 29, 10, 0);

describe('chatDayLabel', () => {
    afterEach(() => setLanguage('en'));

    it('says the year of a line from an earlier year, and not of one from this year', () => {
        expect(chatDayLabel(new Date(2026, 10, 27, 12), now)).toBe('Fri 27 Nov');
        expect(chatDayLabel(new Date(2025, 10, 27, 12), now)).toBe('Thu 27 Nov 2025');
        expect(chatDayLabel(new Date(2025, 11, 31, 12), now)).toBe('Wed 31 Dec 2025');
    });

    it('keeps Today and Yesterday across the turn of the year', () => {
        const newYear = new Date(2027, 0, 1, 9, 0);
        expect(chatDayLabel(new Date(2027, 0, 1, 1), newYear)).toBe('Today');
        expect(chatDayLabel(new Date(2026, 11, 31, 23), newYear)).toBe('Yesterday');
        expect(chatDayLabel(new Date(2026, 11, 30, 12), newYear)).toBe('Wed 30 Dec 2026');
    });

    it('writes the year in every language, through core\'s date words', () => {
        const old = new Date(2025, 10, 27, 12);
        for (const lang of LANGS) {
            setLanguage(lang);
            expect([lang, chatDayLabel(old, now)]).toEqual([lang, formatDate(old, 'weekday-day-month-year')]);
            expect([lang, chatDayLabel(old, now).includes('2025')]).toEqual([lang, true]);
        }
    });
});
