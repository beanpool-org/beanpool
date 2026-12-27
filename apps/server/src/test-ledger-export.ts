/**
 * Test suite for the exportLedgerAudit utility.
 * Verifies that CSV generation for balances and transactions captures members, the commons pool, funded projects, pending escrows, and transaction history.
 * And for a member's own export (exportLedgerFor): no words a person wrote, a note or an enterprise's name, make a cell a
 * spreadsheet would run as a formula, whichever of `,`, `;` and a tab it splits a line on.
 *
 * Run: BEANPOOL_DATA_DIR=$(mktemp -d) pnpm exec tsx src/test-ledger-export.ts
 */

import { db, initSchema } from './db/db.js';
import { csvText, exportLedgerAudit, exportLedgerFor } from './engine/audit.js';

let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else console.error(`✗ ${msg}`);
}

/** A line's cells as a spreadsheet splitting on `sep` reads them: a double quote opens a cell only at its start (RFC 4180). */
function cells(line: string, sep: string): string[] {
    const out: string[] = [];
    let cell = '', quoted = false, start = true;
    for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (quoted) {
            if (c !== '"') cell += c;
            else if (line[i + 1] === '"') { cell += '"'; i++; }
            else quoted = false;
        } else if (c === '"' && start) { quoted = true; start = false; }
        else if (c === sep) { out.push(cell); cell = ''; start = true; }
        else { cell += c; start = false; }
    }
    return [...out, cell];
}
/** Whether a spreadsheet would run the cell: its first character, past any space it may trim, plain or full-width. */
const runs = (cell: string) => /^\s*[=+\-@＝＋－＠]/.test(cell);

/** [what was written, how the export says it]. Each is both a note and an enterprise's name. */
const WRITTEN: ReadonlyArray<readonly [words: string, cell: string]> = [
    ['Six eggs', 'Six eggs'],
    ['Eggs, milk and bread', 'Eggs; milk and bread'],
    ['=SUM(A1)', "'=SUM(A1)"], ['+61 400', "'+61 400"], ['-2 eggs', "'-2 eggs"], ['@home', "'@home"],
    ['Eggs,=1+1', "Eggs;'=1+1"],            // the review's: a comma becomes `;`, which some spreadsheets split on
    ['Eggs;=1+1', "Eggs;'=1+1"], ['Eggs; =1+1', "Eggs; '=1+1"], ['Eggs,;,@x', "Eggs;;;'@x"], [';=1+1', ";'=1+1"],
    ['Eggs\t=1+1', 'Eggs =1+1'], ['\t=1+1', " '=1+1"], ['\r\n=1+1', " '=1+1"], ['Eggs\n=1+1', 'Eggs =1+1'],
    ['Eggs\u2028=1+1', 'Eggs =1+1'], ['   =1+1', "   '=1+1"], ['\u00a0=1+1', "\u00a0'=1+1"],
    ['"=1+1"', "'=1+1'"], ['Eggs,"=1+1"', "Eggs;'=1+1'"], ['the "big" pot', "the 'big' pot"],
    ['＝1+1', "'＝1+1"], ['Eggs,＠x', "Eggs;'＠x"],
    ['2 + 2 = 4, really', '2 + 2 = 4; really'], ["Ana's", "Ana's"], ['', ''],
];

async function main() {
    console.log('🧪 Starting ledger export audit test...\n');

    initSchema();

    // 1. Setup mock members & accounts
    db.prepare(`
        INSERT OR IGNORE INTO members (public_key, callsign)
        VALUES ('pubkey-alice', 'Alice'), ('pubkey-bob', 'Bob')
    `).run();
    db.prepare(`
        INSERT OR IGNORE INTO accounts (public_key, balance_c)
        VALUES ('pubkey-alice', 1550), ('pubkey-bob', 2000)
    `).run();

    // 2. Set up commons pool config/balance mock via global/state
    // Commons balance isn't explicitly mocked in accounts table for the export, it's pulled from COMMONS_BALANCE global in @beanpool/core.
    // However, the test will at least assert the row exists in CSV.

    // 3. Set up mock node_config for funded projects
    const projects = [
        { id: 'proj-1', title: 'Community Garden', status: 'funded', requestedAmount_c: 5000 },
        { id: 'proj-2', title: 'Rejected Project', status: 'rejected', requestedAmount_c: 10000 }
    ];
    db.prepare(`
        INSERT INTO node_config (key, value) VALUES ('commons_projects', ?)
    `).run(JSON.stringify(projects));

    // 4. Set up mock pending marketplace transaction for escrow
    db.prepare(`
        INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, status, amount_c)
        VALUES ('tx-escrow-1', 'post-1', 'pubkey-bob', 'pubkey-alice', 'pending', 1250)
    `).run();

    // 5. Set up mock transactions for history
    db.prepare(`
        INSERT INTO transactions (id, timestamp, from_pubkey, to_pubkey, amount_c, memo)
        VALUES
        ('tx-1', '2024-01-01T12:00:00Z', 'pubkey-alice', 'pubkey-bob', 550, 'Test, memo\nwith newline'),
        ('tx-2', '2024-01-02T12:00:00Z', 'pubkey-bob', 'pubkey-alice', 200, 'Second memo')
    `).run();

    const { balancesCsv, transactionsCsv } = exportLedgerAudit();

    // Verify Balances CSV
    assert(balancesCsv.includes('Account,Callsign,Balance_Type,Balance'), 'balancesCsv contains correct header');
    assert(balancesCsv.includes('commons,Community Pool,System,'), 'balancesCsv contains commons pool row');
    // Whole hundredths written as plain decimal text (hundredthsAsDecimalText): two decimals when not whole.
    assert(balancesCsv.includes('pubkey-alice,Alice,Member,15.50\n'), 'balancesCsv contains Alice member balance');
    assert(balancesCsv.includes('pubkey-bob,Bob,Member,20\n'), 'balancesCsv contains Bob member balance');
    assert(balancesCsv.includes('project_proj-1,Project: Community Garden,Project_Funded,50\n'), 'balancesCsv contains funded project');
    assert(!balancesCsv.includes('proj-2'), 'balancesCsv excludes rejected projects');
    assert(balancesCsv.includes('escrow_tx-escrow-1,Escrow (Payer: Bob),Pending_Trade,12.50\n'), 'balancesCsv contains escrow for pending trade');

    // Verify Transactions CSV
    assert(transactionsCsv.includes('Timestamp,Transaction_ID,From_Account,To_Account,Amount,Memo'), 'transactionsCsv contains correct header');
    assert(transactionsCsv.includes('2024-01-01T12:00:00Z,tx-1,pubkey-alice,pubkey-bob,5.50,Test; memo with newline'), 'transactionsCsv contains tx-1 with sanitized memo (newlines to spaces, commas to semicolons)');
    assert(transactionsCsv.includes('2024-01-02T12:00:00Z,tx-2,pubkey-bob,pubkey-alice,2,Second memo'), 'transactionsCsv contains tx-2');

    // Words a person wrote, in a member's own export and the node's audit
    console.log('\nWords a person wrote are never a formula');
    for (const [words, want] of WRITTEN) assert(csvText(words) === want, `${JSON.stringify(words)} is written ${JSON.stringify(want)} (got ${JSON.stringify(csvText(words))})`);
    const nameless = 'An enterprise';
    WRITTEN.forEach(([words], i) => {
        db.prepare("INSERT INTO members (public_key, callsign, is_treasury, status) VALUES (?, ?, 1, 'active')").run(`ent-${i}`, words);
        db.prepare("INSERT INTO transactions (id, timestamp, from_pubkey, to_pubkey, amount_c, memo) VALUES (?, '2024-02-01T12:00:00Z', 'pubkey-alice', ?, 100, ?)").run(`tx-w${i}`, `ent-${i}`, words);
    });
    const own = exportLedgerFor('pubkey-alice');
    const audit = exportLedgerAudit();
    const lines = own.transactionsCsv.trimEnd().split('\n');
    assert(lines.length === 3 + WRITTEN.length, `one line a transaction, whatever is written in it (got ${lines.length})`);
    WRITTEN.forEach(([words, want], i) => {
        const row = cells(lines.find((l) => l.includes(`tx-w${i},`)) ?? '', ',');
        assert(row.length === 7 && row[5] === want && row[6] === (words.trim() ? want : nameless), `${JSON.stringify(words)}: the note and the enterprise each keep their own column (got ${JSON.stringify(row.slice(5))})`);
    });
    for (const [what, csv] of Object.entries({ 'own transactions': own.transactionsCsv, 'own balances': own.balancesCsv, 'audit transactions': audit.transactionsCsv, 'audit balances': audit.balancesCsv })) {
        for (const sep of [',', ';', '\t']) {
            const found = csv.split('\n').flatMap((l) => cells(l, sep)).filter(runs);
            assert(found.length === 0, `${what}, split on ${JSON.stringify(sep)}: no cell runs (got ${JSON.stringify(found.slice(0, 3))})`);
        }
    }

    console.log(`\n🎉 Ledger Export Audit Test Summary: ${passed}/${run} assertions passed.\n`);
    if (passed !== run) {
        process.exit(1);
    }
    process.exit(0);
}

main().catch(err => {
    console.error('Test failed with uncaught exception:', err);
    process.exit(1);
});
