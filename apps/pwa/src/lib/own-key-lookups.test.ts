/**
 * The web's tables read with a word from outside the code (a stored avatar, a message's system type) answer their own keys
 * only: a plain object answers "constructor", "__proto__" and the like from Object.prototype (#3478). Each name goes through
 * each function and reads as not found, as the phone's (apps/native/utils/__tests__/own-key-lookups.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { resolveAvatarUrl } from './avatar';
import { systemLineColours } from './systemLineColours';

const PROTOTYPE_NAMES = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf'] as const;

describe.each(PROTOTYPE_NAMES)('"%s" reads as not found', (name) => {
    it('resolveAvatarUrl: a bundled:// picture of that name is none', () => {
        expect(resolveAvatarUrl(`bundled://${name}`)).toBeNull();
        expect(resolveAvatarUrl(`bundled://${name}?v=2`)).toBeNull();
    });

    it('systemLineColours: the plain grey of any line that is not a trade\'s', () => {
        expect(systemLineColours(name)).toEqual(systemLineColours('SOMETHING_ELSE'));
        expect(systemLineColours(name).background).toBe('var(--bg-hover)');
    });
});

describe('the readers still read what they know', () => {
    it('own keys answer as before', () => {
        expect(systemLineColours('ESCROW_FUNDED').background).toContain('held');
        expect(resolveAvatarUrl('bundled://bean-green')).toBeTruthy();
    });
});
