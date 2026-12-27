import { describe, it, expect } from 'vitest';
import { blockedByLine } from './blocked-by';

describe('blockedByLine', () => {
    it('says how many, one or more', () => {
        expect(blockedByLine(1)).toBe('Blocked by 1 member');
        expect(blockedByLine(2)).toBe('Blocked by 2 members');
        expect(blockedByLine(31)).toBe('Blocked by 31 members');
    });

    it('says nothing for none, and the same nothing where the server sent no number (the reader\'s own row)', () => {
        for (const v of [0, undefined, null, '3', 2.5, -1, NaN, {}]) expect(blockedByLine(v)).toBeNull();
    });
});
