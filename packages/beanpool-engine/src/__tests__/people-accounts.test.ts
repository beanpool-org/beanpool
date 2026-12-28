/**
 * Who is a person, in SQL (walk of 25 Dec 2026, row 8): core's personAccountSql, the condition the node's count, its name
 * search and the phone's copy read, over every kind of members row on a real SQLite table. It says what core's
 * isPersonAccount says for each, and only a person passes: never the system account, an escrow, a project or a treasury.
 */
import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { isPersonAccount, personAccountSql, SYSTEM_ACCOUNT_KEY } from '@beanpool/core';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

/**
 * Every reader of who is a person reads core's rule (review of #3467: the nearest-first `limit=` kept its own copy without the
 * system account, so it handed back n − 1 people, and two server suites' oracles kept the old rule). One row per reader, on
 * the node, the phone and the web, and per test oracle: the file takes the name from @beanpool/core and makes the call written
 * here. Then no source file holds a copy of the old rule's words, but the few named below, which ask another question.
 *
 * PEOPLE_RULE_ROOT points it at another tree (an archive of an older head, for the fail-first run).
 */
const ROOT = path.resolve(process.env.PEOPLE_RULE_ROOT ?? fileURLToPath(new URL('../../../../', import.meta.url)));

// [file, the reader, the core name, the call it makes, word for word]
const READERS: Array<[string, string, 'isPersonAccount' | 'personAccountSql', string]> = [
    // The node.
    ['apps/server/src/routes/community.ts', 'directoryPeople: the directory, whole, by cursor and nearest-first', 'isPersonAccount',
        'rows.filter(r => isPersonAccount(r.public_key, r.is_treasury))'],
    ['apps/server/src/routes/community.ts', 'an invite on a restored database: the first person to hang it off', 'isPersonAccount',
        'members.find(m => isPersonAccount(m.publicKey, m.isTreasury))'],
    // Re-walk of 26 Dec 2026, row 8: the web's People list reads this route, not /api/members, and kept "System".
    ['apps/server/src/routes/community.ts', "GET /api/community/members: the web's People list, whole and nearest-first", 'isPersonAccount',
        '.filter(m => isPersonAccount(m.publicKey, m.isTreasury))'],
    ['apps/server/src/engine/member-wizards.ts', "the removal wizard's gift picker: whom a member's Beans can go to", 'personAccountSql',
        "AND public_key != ? AND ${personAccountSql()} ORDER BY callsign"],
    ['apps/server/src/agent/tools.ts', "the assistant's new members this week and this month", 'personAccountSql',
        "AND ${personAccountSql('m.public_key', 'm.is_treasury')}"],
    ['apps/server/src/engine/member-area.ts', 'nearestPeople: the nearest n people for limit=', 'personAccountSql',
        "const people = `status != 'pruned' AND ${personAccountSql()}`;"],
    ['apps/server/src/state-engine.ts', 'PEOPLE_COUNT_SQL: the member count', 'personAccountSql',
        "FROM members WHERE status != 'pruned' AND ${personAccountSql()}"],
    ['apps/server/src/state-engine.ts', 'noticeToEveryMember: a notice to everyone', 'personAccountSql',
        "WHERE status != 'disabled' AND status != 'pruned' AND ${personAccountSql()}"],
    ['packages/beanpool-engine/src/members.ts', 'searchMemberDirectoryRows: a search by name', 'personAccountSql',
        "AND status NOT IN ('migrated', 'pruned')\n          AND ${personAccountSql()}"],
    ['apps/server/src/decisions-engine.ts', 'a removal vote: its voters, its jury pool and the active count', 'personAccountSql',
        "const PEOPLE_M = personAccountSql('m.public_key', 'm.is_treasury');"],
    ['apps/server/src/restore-command.ts', "a restore: the restored database's people", 'personAccountSql',
        "AND ${personAccountSql()} AND public_key NOT IN ('genesis', 'COMMONS_POOL')"],
    // The phone.
    ['apps/native/app/(tabs)/people.tsx', 'People → Community: the list', 'personAccountSql',
        "SELECT * FROM members WHERE ${personAccountSql('public_key', null)}"],
    ['apps/native/app/new-message.tsx', 'New message: the people to pick', 'personAccountSql',
        "AND ${personAccountSql('public_key', null)}\n                     ORDER BY callsign"],
    ['apps/native/utils/db.ts', 'the held members a search finds', 'personAccountSql',
        "AND ${personAccountSql('public_key', null)}\n      AND instr(lower(IFNULL(callsign, '')), lower(?)) > 0"],
    ['apps/native/utils/db.ts', "the count on the phone's Diagnostics", 'personAccountSql',
        "SELECT COUNT(*) as count FROM members WHERE ${personAccountSql('public_key', null)}"],
    ['apps/native/utils/db.ts', 'the people a group invite lists', 'isPersonAccount', 'const notPeople = (pk: string) => !isPersonAccount(pk);'],
    // The web.
    ['apps/pwa/src/lib/group-invite.ts', 'the people a group invite lists', 'isPersonAccount', 'const notPeople = (pk: string) => !isPersonAccount(pk);'],
    ['apps/pwa/src/lib/api.ts', 'getMembers: the whole list People, Message and Send read', 'isPersonAccount',
        'rows.filter(m => isPersonAccount(m?.publicKey))'],
    // The owner's console.
    ['apps/manager/src/components/modules/HomeScreen.tsx', "Home's member count, from the pages read where the node sent none", 'isPersonAccount',
        "isPersonAccount(m.publicKey ?? m.pubkey ?? '', m.isTreasury)"],
    // The test oracles: each reads the rule, never a copy of it.
    ['apps/server/src/test-members-directory-cost.ts', "the directory's oracle", 'isPersonAccount', '.filter(m => isPersonAccount(m.publicKey, m.isTreasury))'],
    ['apps/server/src/test-members-snapshot.ts', "the snapshot's unshared build", 'isPersonAccount', '.filter(r => isPersonAccount(r.public_key, r.is_treasury))'],
    ['apps/server/src/test-community-card.ts', "the card's member count", 'personAccountSql', "WHERE status != 'pruned' AND ${personAccountSql()}"],
    ['apps/server/src/test-beanpool-restore.ts', "the restore prompt's people", 'personAccountSql', "AND ${personAccountSql()}\n            AND public_key NOT IN ('genesis', 'COMMONS_POOL')"],
    ['apps/server/src/test-community-shape-write.ts', 'who keeps a notice to everyone', 'personAccountSql', "AND status != 'pruned' AND ${personAccountSql()}"],
    ['apps/native/utils/__tests__/members-on-demand-screens-render.test.ts', "the hold on People's whole-members read", 'personAccountSql',
        "SELECT \\\\* FROM members WHERE ${personAccountSql('public_key', null)"],
];

describe("every reader of who is a person reads core's rule", () => {
    for (const [file, reader, name, call] of READERS) {
        it(`${file}: ${reader}`, () => {
            const text = readFileSync(path.join(ROOT, file), 'utf8');
            expect(text, `${file} takes ${name} from @beanpool/core`).toMatch(new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*'@beanpool/core'`));
            expect(text.includes(call), `${file} makes the call: ${call}`).toBe(true);
        });
    }
});

/** The old rule's words: a key compared with SYSTEM or a wallet prefix in a members read, or in JavaScript. */
const OLD_RULE: RegExp[] = [
    /public_key\s+NOT\s+LIKE\s+'(escrow|project)_%'/i,
    /substr\(\s*[\w.]*public_key\s*,\s*1\s*,\s*[78]\s*\)\s*!=\s*'(escrow|project)_'/i,
    /public_key\s+NOT\s+IN\s+\(\s*'SYSTEM'/i,
    /public_key\s*!==?\s*'SYSTEM'/,
    /startsWith\(\s*['"]escrow_['"]\s*\).*(startsWith\(\s*['"]project_['"]|'SYSTEM'|is_?[Tt]reasury)/,
    /'SYSTEM'.*startsWith\(\s*['"]escrow_['"]\s*\)/,
    // A list of people kept by its treasury flag alone (re-walk of 26 Dec 2026, row 8: GET /api/community/members kept "System").
    /\.filter\(\s*\w+\s*=>\s*!\s*\w+\.isTreasury\s*\)/,
];

// [file, words on the line, why it is not a list or count of people]
const NOT_PEOPLE_READS: Array<[string, string, string]> = [
    ['apps/server/src/engine/sync.ts', "!pk.startsWith('escrow_') && !pk.startsWith('project_')",
        'isRegularMemberAccount: the ledger accounts a standby re-checks a signed send for (COMMONS_POOL and genesis too)'],
    ['apps/server/src/federation-link.ts', "invited_by = 'genesis' AND public_key != 'SYSTEM'",
        "the genesis owner's key: no wallet or treasury is invited by genesis"],
    ['apps/server/src/genesis.ts', "public_key NOT IN ('SYSTEM', 'genesis')", 'whether a data dir was ever started: any row at all, not a count of people'],
    ['apps/server/src/services/sealed-backup.ts', "m.public_key NOT IN ('SYSTEM', 'genesis')",
        'livedInCommunity: a backup safety check, where counting a row too many is the safe side'],
    ['apps/server/src/db/db.ts', "m.public_key NOT IN ('SYSTEM', 'genesis')", "NO_RECORD_OF_JOINING: which rows are a visitor's, a different question"],
    ['apps/native/utils/db.ts', "if (pk.startsWith('escrow_') || pk.startsWith('project_')) continue;", 'applyDelta: which rows of the directory the phone stores'],
    ['apps/native/utils/db.ts', "if (lm.public_key.startsWith('escrow_') || lm.public_key.startsWith('project_')) continue;",
        'applyDelta: which stored rows a complete directory may clear'],
];

const SOURCE_DIRS = ['apps/server/src', 'apps/native/app', 'apps/native/utils', 'apps/native/components', 'apps/pwa/src', 'apps/manager/src', 'packages'];
const isTestFile = (rel: string) => /(^|\/)(test-[^/]*|[^/]*\.test\.[^/]*)$/.test(rel) || rel.includes('/__tests__/') || rel.includes('/e2e/');

const skipped = (name: string) => name === 'node_modules' || name === 'dist' || name === 'generated' || name.startsWith('.');

function sourceFilesOnDisk(dir: string, out: string[] = []): string[] {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (skipped(e.name)) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) sourceFilesOnDisk(p, out);
        else if (/\.(ts|tsx|mjs|js)$/.test(e.name)) out.push(p);
    }
    return out;
}

/**
 * The source files git tracks under `dir` (a folder of ROOT): never one another test is writing there while this runs. A
 * tree PEOPLE_RULE_ROOT names is an archive, not a checkout, and is read off the disk.
 */
function sourceFiles(dir: string): string[] {
    if (process.env.PEOPLE_RULE_ROOT) return sourceFilesOnDisk(path.join(ROOT, dir));
    return execFileSync('git', ['ls-files', '-z', '--', dir], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
        .split('\0')
        .filter((f) => /\.(ts|tsx|mjs|js)$/.test(f) && !f.slice(dir.length + 1).split('/').some(skipped))
        .map((f) => path.join(ROOT, f))
        .filter((f) => existsSync(f));
}

describe('no source file holds a copy of the old rule', () => {
    it("every list and count of people reads core's rule: the words are left only where another question is asked", () => {
        const found: string[] = [];
        for (const dir of SOURCE_DIRS) {
            if (!existsSync(path.join(ROOT, dir))) continue;
            for (const file of sourceFiles(dir)) {
                const rel = path.relative(ROOT, file).split(path.sep).join('/');
                if (isTestFile(rel) || rel === 'packages/beanpool-core/src/people-accounts.ts') continue;
                readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
                    if (!OLD_RULE.some(r => r.test(line))) return;
                    if (NOT_PEOPLE_READS.some(([f, words]) => f === rel && line.includes(words))) return;
                    found.push(`${rel}:${i + 1}: ${line.trim()}`);
                });
            }
        }
        expect(found, 'a copy of the old rule: read core isPersonAccount or personAccountSql instead').toEqual([]);
    });

    it('each line the scan leaves is still there (a stale entry would hide nothing and say nothing)', () => {
        for (const [file, words] of NOT_PEOPLE_READS) {
            expect(readFileSync(path.join(ROOT, file), 'utf8').includes(words), `${file}: ${words}`).toBe(true);
        }
    });
});
