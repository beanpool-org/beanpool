/**
 * One rule for who is a person (walk of 25 Dec 2026, row 8): the web's People list showed the node's "System" account with
 * Message and + Add, while the count and the phone's list left it out. Every kind of members row through the rule; its SQL
 * twin runs over the same kinds on a real SQLite table in @beanpool/engine (people-accounts.test.ts there).
 */
import { describe, it, expect } from 'vitest';
import { isPersonAccount, personAccountSql, SYSTEM_ACCOUNT_KEY } from './people-accounts.js';

// [what, public key, is_treasury, a person?]
const KINDS: Array<[string, string, number, boolean]> = [
    ['the system account', SYSTEM_ACCOUNT_KEY, 0, false],
    ['an escrow wallet (a deal)', 'escrow_0b6e2c1e-4d1f-4a51-9b9e-1c2d3e4f5a6b', 0, false],
    ['an escrow wallet (an older listing one)', 'escrow_listing-42', 0, false],
    ['a project wallet', 'project_7f3a-garden', 0, false],
    ['an enterprise treasury', 'c'.repeat(64), 1, false],
    ['the BeanPool treasury a node seeds', 'BEANPOOL_TREASURY', 1, false],
    ['a person', 'a'.repeat(64), 0, true],
    ['a person whose key holds an underscore later on', 'escrowX' + 'b'.repeat(57), 0, true],
];

describe('isPersonAccount: every kind of members row', () => {
    for (const [what, key, treasury, person] of KINDS) {
        it(`${what}: ${person ? 'a person' : 'no one'}`, () => expect(isPersonAccount(key, treasury)).toBe(person));
    }

    it('no key is no one', () => {
        expect(isPersonAccount('')).toBe(false);
        expect(isPersonAccount(undefined as unknown as string)).toBe(false);
    });
});

describe('personAccountSql: its words', () => {
    it('takes a table alias for the key and the treasury column, and leaves the treasury out where the copy has none', () => {
        expect(personAccountSql('m.public_key', 'm.is_treasury')).toBe(
            "(m.public_key != 'SYSTEM' AND substr(m.public_key, 1, 7) != 'escrow_' AND substr(m.public_key, 1, 8) != 'project_' AND NOT coalesce(m.is_treasury, 0))");
        expect(personAccountSql('public_key', null)).not.toContain('is_treasury');
    });
});
