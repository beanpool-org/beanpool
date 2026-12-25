/**
 * Who is a person, in SQL (walk of 25 Dec 2026, row 8): core's personAccountSql, the condition the node's count, its name
 * search and the phone's copy read, over every kind of members row on a real SQLite table. It says what core's
 * isPersonAccount says for each, and only a person passes: never the system account, an escrow, a project or a treasury.
 */
import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { isPersonAccount, personAccountSql, SYSTEM_ACCOUNT_KEY } from '@beanpool/core';

// [what, public key, is_treasury]
const KINDS: Array<[string, string, number]> = [
    ['the system account', SYSTEM_ACCOUNT_KEY, 0],
    ['an escrow wallet (a deal)', 'escrow_0b6e2c1e-4d1f-4a51-9b9e-1c2d3e4f5a6b', 0],
    ['an escrow wallet (an older listing one)', 'escrow_listing-42', 0],
    ['a project wallet', 'project_7f3a-garden', 0],
    ['an enterprise treasury', 'c'.repeat(64), 1],
    ['the BeanPool treasury a node seeds', 'BEANPOOL_TREASURY', 1],
    ['a person', 'a'.repeat(64), 0],
    ['a person whose key holds an underscore later on', 'escrowX' + 'b'.repeat(57), 0],
];

describe('personAccountSql on a real members table: every kind of row', () => {
    for (const treasuryColumn of [true, false]) {
        it(treasuryColumn ? "the node's table (with is_treasury)" : "the phone's copy (no treasury column)", () => {
            const db = new Database(':memory:');
            db.exec(`CREATE TABLE members (public_key TEXT PRIMARY KEY, callsign TEXT${treasuryColumn ? ', is_treasury INTEGER DEFAULT 0' : ''})`);
            for (const [, key, treasury] of KINDS) {
                if (treasuryColumn) db.prepare('INSERT INTO members (public_key, callsign, is_treasury) VALUES (?, ?, ?)').run(key, 'n', treasury);
                else db.prepare('INSERT INTO members (public_key, callsign) VALUES (?, ?)').run(key, 'n');
            }
            const sql = treasuryColumn ? personAccountSql() : personAccountSql('public_key', null);
            const got = (db.prepare(`SELECT public_key FROM members WHERE ${sql} ORDER BY public_key`).all() as Array<{ public_key: string }>)
                .map(r => r.public_key);
            // What the rule says for each row as that table holds it (the phone's copy has no treasury flag to read).
            const want = KINDS.filter(([, key, treasury]) => isPersonAccount(key, treasuryColumn ? treasury : 0)).map(([, key]) => key).sort();
            expect(got).toEqual(want);
            expect(got).not.toContain(SYSTEM_ACCOUNT_KEY);
            expect(got.some(k => k.startsWith('escrow_') || k.startsWith('project_'))).toBe(false);
            db.close();
        });
    }
});
