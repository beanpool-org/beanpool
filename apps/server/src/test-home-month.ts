/**
 * Home's "This month" on Your Beans and on Your enterprise (W6 of the 23 Dec 2026 bug + UX sweep): a trade is a deal finished
 * this month, never a line of the ledger, and Beans held in trust that came back this month are neither in nor out.
 *
 * On the walk's community a member's Home said "This month: 2 trades · +2 in · −2 out" for one hold and its refund, while their
 * profile said 0 trades and Commons asked them to complete a trade first. One table walks every shape a month's lines take,
 * on both cards, over REAL HTTPS through the real signature middleware: each row its own members, so no row moves another's
 * figures.
 *
 * Run: BEANPOOL_DATA_DIR=$(mktemp -d) pnpm exec tsx src/test-home-month.ts
 */
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
delete process.env.CF_RECORD_NAME;

import crypto from 'node:crypto';
import { initTls } from './services/tls.js';
import * as se from './state-engine.js';
import { startHttpsServer } from './https-server.js';
import { db } from './db/db.js';
import { signRequest, SIGNED_FOR_HEADER, signedForHost } from './signed-request-test-helper.js';

let BASE = '';
let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else { console.error(`✗ ${msg}`); process.exitCode = 1; }
}

const hc = (beans: number) => Math.round(beans * 100);
const DAY = 86_400_000;
const monthStart = (() => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); })();
/** A moment in last month (the day before this month began, UTC). */
const lastMonth = new Date(monthStart - DAY).toISOString();

type Who = { pk: string; key: crypto.KeyObject };
let made = 0;
function member(callsign: string, beans = 100): Who {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const pk = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
    db.prepare(`INSERT INTO members (public_key, callsign, joined_at, status) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'active')`)
        .run(pk, `${callsign}${++made}`);
    db.prepare('INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, ?, 0)').run(pk, hc(beans));
    const total = (db.prepare('SELECT COALESCE(SUM(balance_c), 0) AS s FROM accounts').get() as { s: number }).s;
    db.prepare(`UPDATE node_config SET value = ? WHERE key = 'ledger_audit_baseline'`).run(String(total));
    se.reconcileLedgerFromDb();
    return { pk, key: privateKey };
}

async function home(cards: string, who: Who): Promise<any> {
    const path = `/api/home?cards=${cards}`;
    const ts = Date.now();
    const nonce = crypto.randomBytes(16).toString('hex');
    const headers: Record<string, string> = {
        'X-Public-Key': who.pk,
        'X-Signature': signRequest(who.key, { method: 'GET', path: '/api/home', timestamp: ts, nonce, body: '' }),
        [SIGNED_FOR_HEADER]: signedForHost(),
        'X-Timestamp': String(ts),
        'X-Nonce': nonce,
    };
    const res = await fetch(`${BASE}${path}`, { headers });
    const body = await res.json().catch(() => null) as any;
    return { status: res.status, cards: body?.cards ?? {} };
}

/** A line as escrow.ts writes them: through transfer(), 'escrow', fee-exempt unless a payout. Returns whether it moved. */
const move = (from: string, to: string, beans: number, memo: string, fee = false) => !!se.transfer(from, to, hc(beans), memo, 'escrow', !fee);
/** Puts the newest line on `account` into last month. */
const backdateLast = (account: string) => db.prepare(`UPDATE transactions SET timestamp = ? WHERE id = (SELECT id FROM transactions WHERE from_pubkey = ? OR to_pubkey = ? ORDER BY timestamp DESC, rowid DESC LIMIT 1)`)
    .run(lastMonth, account, account);
let deals = 0;
/** A deal row as the Market keeps it. `done`: when it finished (completed and cancelled rows carry one). */
function deal(buyer: string, seller: string, beans: number, status: 'pending' | 'completed' | 'cancelled', done: string | null = null): string {
    const id = `tx-month-${++deals}`;
    const post = `post-month-${deals}`;
    db.prepare(`INSERT INTO posts (id, type, category, title, description, price_c, author_pubkey, active, status) VALUES (?, 'offer', 'general', 'Month row', 'x', ?, ?, 1, 'active')`)
        .run(post, hc(beans), seller);
    db.prepare('INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, amount_c, status, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, post, buyer, seller, hc(beans), status, done);
    return id;
}
const now = () => new Date().toISOString();
/** The fee a payout of `beans` carries (1.5%, whole hundredths), read from the line itself. */
const feeOfLast = (to: string) => (db.prepare('SELECT fee_c FROM transactions WHERE to_pubkey = ? ORDER BY timestamp DESC, rowid DESC LIMIT 1').get(to) as { fee_c: number }).fee_c;

interface Month { trades: number; in_c: number; out_c: number }
interface Row {
    name: string;
    /** Writes the row's lines and deals; returns what the buyer's (or payer's) and the seller's (or payee's) months must say. */
    make: (buyer: Who, seller: Who) => { ok: boolean; buyer: Month; seller: Month };
}

const ROWS: Row[] = [
    {
        name: 'a hold and its refund (the deal cancelled): no trade, nothing in or out, on either side',
        make: (b, s) => {
            const tx = deal(b.pk, s.pk, 2, 'cancelled', now());
            const ok = move(b.pk, `escrow_${tx}`, 2, 'Held in trust') && move(`escrow_${tx}`, b.pk, 2, `Escrow refund for cancelled post`);
            return { ok, buyer: { trades: 0, in_c: 0, out_c: 0 }, seller: { trades: 0, in_c: 0, out_c: 0 } };
        },
    },
    {
        name: 'a hold paid out (the deal finished): one trade each side, the price out, the payout less its fee in',
        make: (b, s) => {
            const tx = deal(b.pk, s.pk, 10, 'pending');
            const ok = move(b.pk, `escrow_${tx}`, 10, 'Held in trust') && move(`escrow_${tx}`, s.pk, 10, 'Escrow payout for completed post', true);
            db.prepare(`UPDATE marketplace_transactions SET status = 'completed', completed_at = ? WHERE id = ?`).run(now(), tx);
            const fee = feeOfLast(s.pk);
            return { ok: ok && fee > 0, buyer: { trades: 1, in_c: 0, out_c: hc(10) }, seller: { trades: 1, in_c: hc(10) - fee, out_c: 0 } };
        },
    },
    {
        name: 'a hold, part refunded, the rest paid out: one trade, only what stayed out is out',
        make: (b, s) => {
            const tx = deal(b.pk, s.pk, 10, 'pending');
            const ok = move(b.pk, `escrow_${tx}`, 10, 'Held in trust') && move(`escrow_${tx}`, b.pk, 3, 'Refund unearned escrow')
                && move(`escrow_${tx}`, s.pk, 7, 'Escrow payout for completed post', true);
            db.prepare(`UPDATE marketplace_transactions SET status = 'completed', completed_at = ? WHERE id = ?`).run(now(), tx);
            const fee = feeOfLast(s.pk);
            return { ok, buyer: { trades: 1, in_c: 0, out_c: hc(7) }, seller: { trades: 1, in_c: hc(7) - fee, out_c: 0 } };
        },
    },
    {
        name: 'a hold still held (the deal under way): no trade yet, the held Beans out',
        make: (b, s) => {
            const tx = deal(b.pk, s.pk, 4, 'pending');
            const ok = move(b.pk, `escrow_${tx}`, 4, 'Held in trust');
            return { ok, buyer: { trades: 0, in_c: 0, out_c: hc(4) }, seller: { trades: 0, in_c: 0, out_c: 0 } };
        },
    },
    {
        name: 'a hold last month refunded this month: no trade, the refund in (the Beans came back this month)',
        make: (b, s) => {
            const tx = deal(b.pk, s.pk, 5, 'cancelled', now());
            let ok = move(b.pk, `escrow_${tx}`, 5, 'Held in trust');
            backdateLast(b.pk);
            ok = ok && move(`escrow_${tx}`, b.pk, 5, 'Escrow refund for cancelled post');
            return { ok, buyer: { trades: 0, in_c: hc(5), out_c: 0 }, seller: { trades: 0, in_c: 0, out_c: 0 } };
        },
    },
    {
        name: 'a deal finished last month: not this month\'s trade, nor its Beans',
        make: (b, s) => {
            const tx = deal(b.pk, s.pk, 6, 'completed', lastMonth);
            let ok = move(b.pk, `escrow_${tx}`, 6, 'Held in trust');
            backdateLast(b.pk);
            ok = ok && move(`escrow_${tx}`, s.pk, 6, 'Escrow payout for completed post', true);
            backdateLast(s.pk);
            return { ok, buyer: { trades: 0, in_c: 0, out_c: 0 }, seller: { trades: 0, in_c: 0, out_c: 0 } };
        },
    },
    {
        name: 'a free deal finished (no Beans, no lines): one trade each side',
        make: (b, s) => {
            deal(b.pk, s.pk, 0, 'completed', now());
            return { ok: true, buyer: { trades: 1, in_c: 0, out_c: 0 }, seller: { trades: 1, in_c: 0, out_c: 0 } };
        },
    },
    {
        name: 'a payment with no deal: no trade, the Beans out and in',
        make: (b, s) => {
            const ok = move(b.pk, s.pk, 3, 'Thanks for the lift');
            return { ok, buyer: { trades: 0, in_c: 0, out_c: hc(3) }, seller: { trades: 0, in_c: hc(3), out_c: 0 } };
        },
    },
];

async function main(): Promise<void> {
    console.log('=== Home: This month counts finished deals, and a hold that came back is neither in nor out (W6) ===');
    await initTls();
    se.initStateEngine();
    BASE = `https://localhost:${await startHttpsServer(0)}`;

    // ── The member's own month: Your Beans ──
    console.log('\n── Your Beans: one row a pair of members ──');
    for (const row of ROWS) {
        const [b, s] = [member('MonthBuyer'), member('MonthSeller')];
        const want = row.make(b, s);
        assert(want.ok, `setup: ${row.name}: the lines were written`);
        for (const [side, who, w] of [['buyer', b, want.buyer], ['seller', s, want.seller]] as const) {
            const got = (await home('beans', who)).cards.beans?.month;
            const same = !!got && got.trades === w.trades && got.in_c === w.in_c && got.out_c === w.out_c;
            assert(same, `${row.name}: the ${side}'s month is ${JSON.stringify(w)} (${JSON.stringify(got)})`);
        }
    }

    // ── The enterprise's month: Your enterprise, for its keeper ──
    console.log('\n── Your enterprise: the same rule on its book ──');
    {
        const keeper = member('MonthKeeper');
        const ent = se.createTreasury('Month Bakery', 'bundled://sprout', 0, { leadKeeperPubkey: keeper.pk });
        const buyer = member('MonthCustomer');
        const supplier = member('MonthSupplier');
        // Paid 20 (a payment, no trade); it buys flour on a deal that is cancelled (held 8, refunded 8: neither in nor out);
        // it sells a loaf on a finished deal (paid out 6 less its fee: one trade, in).
        const flour = deal(ent.publicKey, supplier.pk, 8, 'cancelled', now());
        const loaf = deal(buyer.pk, ent.publicKey, 6, 'pending');
        const ok = move(buyer.pk, ent.publicKey, 20, 'For the oven')
            && move(ent.publicKey, `escrow_${flour}`, 8, 'Held in trust') && move(`escrow_${flour}`, ent.publicKey, 8, 'Escrow refund for cancelled post')
            && move(buyer.pk, `escrow_${loaf}`, 6, 'Held in trust') && move(`escrow_${loaf}`, ent.publicKey, 6, 'Escrow payout for completed post', true);
        db.prepare(`UPDATE marketplace_transactions SET status = 'completed', completed_at = ? WHERE id = ?`).run(now(), loaf);
        const fee = feeOfLast(ent.publicKey);
        assert(ok, 'setup: the bakery is paid, holds and gets back its flour money, and is paid out for a loaf');
        const e = (await home('enterprise', keeper)).cards.enterprise;
        const want = { trades: 1, in_c: hc(20) + hc(6) - fee, out_c: 0 };
        assert(JSON.stringify(e?.month) === JSON.stringify(want), `the bakery's month is ${JSON.stringify(want)}: one finished deal, the flour's hold and refund in neither (${JSON.stringify(e?.month)})`);
        const supplierMonth = (await home('beans', supplier)).cards.beans?.month;
        assert(supplierMonth?.trades === 0 && supplierMonth.in_c === 0 && supplierMonth.out_c === 0, `the supplier's month: a cancelled deal is no trade (${JSON.stringify(supplierMonth)})`);
    }

    console.log(`\n${passed}/${run} passed`);
    if (passed !== run) process.exitCode = 1;
    process.exit();
}

main().catch(err => { console.error(err); process.exit(1); });
