/**
 * Test Suite: every way a member's Beans or credit can leave has a row in the credit-unlock table (test-credit-unlock.ts;
 * DESIGN-credit-unlock-offer-fable.md §2.3 "The guard"). A new way of spending cannot ship without its row.
 *
 * Read from the source, never from a list kept by hand beside it:
 *   1. every `transfer(…, 'escrow')` call in apps/server/src whose sender can be a member (a sender that is a deal's own
 *      escrow account, `escrow_…`, is the deal paying out or refunding, never a member spending), by file and function;
 *   2. every route in the node's own money-door list (routes/money-limits-gate.ts MONEY_ROUTES).
 * Each must be named below with the table's door that covers it (a `name: '…'` of test-credit-unlock.ts DOORS), or with the
 * plain reason it never spends a member's credit. Anything unnamed fails, and so does a door named here that the table
 * does not have.
 *
 * Standing periods, bills and buying from another community are rows of their own (the review of #3424 asked for them in
 * place of "owed"). One part is still OWED, named, not hidden: a standing deal's FIRST period is paid by payStandingPeriod
 * from the take-up's own hold (escrow.ts startStanding, after offerHoldChecks or requestHoldChecks, which call the one
 * rule, assertCanSpend: the checks of the "take up an Offer" and "ask and the seller says yes" rows), under an authorisation
 * the payer signs. Its own row, with a signed authorisation, is FO1's.
 *
 * Run: SERVER_SUITES_ONLY=test-credit-unlock-guard TEST_ALL_JOBS=2 node scripts/run-server-suites.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else console.error(`✗ ${msg}`);
}

const SRC = path.dirname(fileURLToPath(import.meta.url));

/** file:function → the table's door, or `never: <why>`, or `owed: <door>` (see OWED above). */
const ESCROW_SPENDS: Record<string, string> = {
    'engine/escrow.ts:openHold': 'take up an Offer|ask and the seller says yes|answer a Need and the asker says yes',
    'engine/escrow.ts:completePostTransaction': 'the top-up at the end of an hourly deal',
    // Its first period (from the take-up, startStanding) is OWED: see the header.
    'engine/escrow.ts:payStandingPeriod': 'a later period of a standing deal',
    'engine/bills.ts:payBill': 'pay a first bill|pay a later bill',
    'federation-settlement-exchange.ts:beginOutboundSettlement': 'buy from another community',
    'state-engine.ts:processDeferredWageClaims': 'never: the sender is an enterprise paying a keeper\'s deferred wage, never a member',
};

/** METHOD and the route's own pattern (MONEY_ROUTES) → the table's door, or `never: <why>`, or `owed: <door>`. */
const ENT = String.raw`^\/api\/(?:treasury|enterprise)\/([^/]+)\/`;
const MONEY_ROUTE_DOORS: Record<string, string> = {
    [String.raw`POST ^\/api\/ledger\/transfer\/?$`]: 'Send Beans',
    [String.raw`POST ^\/api\/marketplace\/posts\/accept\/?$`]: 'take up an Offer',
    [String.raw`POST ^\/api\/marketplace\/posts\/pay-now\/?$`]: 'take up an Offer',
    [String.raw`POST ^\/api\/marketplace\/posts\/request\/?$`]: 'ask and the seller says yes|answer a Need and the asker says yes',
    [String.raw`POST ^\/api\/marketplace\/transactions\/approve\/?$`]: 'ask and the seller says yes|answer a Need and the asker says yes',
    [`POST ${ENT}approve\\/?$`]: 'ask and the seller says yes|answer a Need and the asker says yes',
    [`POST ${ENT}take-up\\/?$`]: 'buy for an enterprise',
    [`POST ${ENT}sweep\\/?$`]: 'never: an enterprise moves its own Beans to the Commons, no member credit',
    [`POST ${ENT}pledge\\/?$`]: 'never: a pledge is from Beans held (db.ts pledgeToProject), never credit',
    [`POST ${ENT}backing\\/?$`]: 'never: a keeper backs an enterprise with credit room, no Bean leaves them',
    [`POST ${ENT}keepers\\/request\\/?$`]: 'never: asking to keep moves no Bean',
    [`POST ${ENT}(?:release|pledge\\/release|backing\\/release)\\/?$`]: 'never: a release gives back, it never spends',
    [`DELETE ${ENT}(?:pledge|backing)\\/?$`]: 'never: a release gives back, it never spends',
    [String.raw`POST ^\/api\/crowdfund\/projects\/[^/]+\/pledge\/?$`]: 'never: a pledge is from Beans held, never credit',
    [String.raw`POST ^\/api\/bills\/([^/]+)\/pay\/?$`]: 'pay a first bill|pay a later bill',
};

/** The function a 0-based line sits in: the nearest `function name(` at or above it. */
function enclosingFunction(lines: string[], at: number): string {
    for (let i = at; i >= 0; i--) {
        const m = /^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*[(<]/.exec(lines[i]);
        if (m) return m[1];
    }
    return '(top level)';
}

/** Every transfer(…) call whose arguments name 'escrow', with its first argument, read across lines. */
function escrowTransfers(): Array<{ where: string; sender: string }> {
    const out: Array<{ where: string; sender: string }> = [];
    const walk = (dir: string) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) { if (!['node_modules', 'dist', 'db'].includes(e.name)) walk(p); continue; }
            if (!e.name.endsWith('.ts') || e.name.startsWith('test-') || e.name.includes('harness') || e.name.endsWith('.d.ts')) continue;
            const text = fs.readFileSync(p, 'utf8');
            const lines = text.split('\n');
            const re = /\btransfer\(/g;
            let m: RegExpExecArray | null;
            while ((m = re.exec(text))) {
                const lineNo = text.slice(0, m.index).split('\n').length - 1;
                const line = lines[lineNo];
                if (/^\s*(\*|\/\/)/.test(line)) continue; // a comment
                if (/function\s+transfer\(/.test(line)) continue; // the definition itself
                // The call's arguments, to its closing parenthesis.
                let depth = 0, i = m.index + m[0].length - 1, end = i;
                for (; i < text.length; i++) {
                    const c = text[i];
                    if (c === '(') depth++;
                    else if (c === ')') { depth--; if (depth === 0) { end = i; break; } }
                }
                const args = text.slice(m.index + m[0].length, end);
                if (!/'escrow'/.test(args)) continue;
                const sender = args.split(',')[0].trim();
                if (/^[`'"]?escrow_|\.escrow$|^escrowAccount$/.test(sender)) continue; // the deal's own account pays out
                out.push({ where: `${path.relative(SRC, p).split(path.sep).join('/')}:${enclosingFunction(lines, lineNo)}`, sender });
            }
        }
    };
    walk(SRC);
    return out;
}

async function main() {
    console.log('Every money door has a row in the credit-unlock table...\n');
    const table = fs.readFileSync(path.join(SRC, 'test-credit-unlock.ts'), 'utf8');
    const doors = new Set([...table.matchAll(/name: '([^']+)', spends:/g)].map(m => m[1]));
    assert(doors.size >= 6, `the table has its doors (${[...doors].join(' · ')})`);
    const covered = (label: string, door: string) => {
        if (door.startsWith('never: ')) { assert(true, `${label}: ${door}`); return; }
        if (door.startsWith('owed: ')) { assert(true, `${label}: OWED, ${door.slice(6)} (checked below to pass through the one rule)`); return; }
        for (const d of door.split('|')) assert(doors.has(d), `${label}: the table has the row "${d}"`);
    };

    // 1. transfer(…, 'escrow') with a sender that can be a member.
    const found = escrowTransfers();
    assert(found.length >= 6, `the source scan finds the escrow spends (${found.length})`);
    const seen = new Set<string>();
    for (const f of found) {
        seen.add(f.where);
        const door = ESCROW_SPENDS[f.where];
        assert(!!door, `${f.where} (sender ${f.sender}) is named in this guard with its table row`);
        if (door) covered(f.where, door);
    }
    for (const k of Object.keys(ESCROW_SPENDS)) assert(seen.has(k), `${k} is still an escrow spend in the source (else take it out of this guard)`);

    // 2. The node's money routes.
    const { MONEY_ROUTES } = await import('./routes/money-limits-gate.js');
    const keyOf = (r: { method: string; path: RegExp }) => `${r.method} ${r.path.source}`;
    for (const r of MONEY_ROUTES as ReadonlyArray<{ method: string; path: RegExp }>) {
        const k = keyOf(r);
        const door = MONEY_ROUTE_DOORS[k];
        assert(!!door, `money route ${k} (${r.path.source}) is named in this guard with its table row`);
        if (door) covered(`route ${k}`, door);
    }

    // OWED (the header): a standing deal's first period pays through payStandingPeriod from the take-up's own hold. Its hold
    // checks are the take-up's (one helper, offerHoldChecks / requestHoldChecks → assertCanSpend), read here so a change to
    // that path is seen until FO1 gives it a row of its own.
    const escrowSrc = fs.readFileSync(path.join(SRC, 'engine/escrow.ts'), 'utf8');
    const start = escrowSrc.slice(escrowSrc.indexOf('function startStanding('), escrowSrc.indexOf('function startStanding(') + 1200);
    assert(start.length > 0 && /payStandingPeriod\(cb, \{[^}]*parties: d\.parties/.test(start) && /cb\.assertCanSpend\(p\.payer, amount, opts\.reader/.test(escrowSrc),
        "OWED to FO1, a standing deal's first period: paid with the take-up's own hold parties, whose checks call the one rule (assertCanSpend)");

    console.log(`\n${passed}/${run} passed`);
    process.exit(passed === run ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
