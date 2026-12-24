/**
 * New in the Market on a quiet community (W1 of the 23 Dec 2026 bug + UX sweep): on the walk's community a newcomer's Home had no
 * Market card though the Market held 35 listings, because none was listed in the last fortnight. The card is drawn while a
 * listing exists (DESIGN-home-default-fable.md §2.2, core's HOME_DEFAULT_LIST: "photos of real offers: the reason they came").
 * One table: nothing listed (no card), a quiet fortnight (the newest there are), one new listing (the new one alone, as before).
 * Over REAL HTTPS through the real signature middleware.
 *
 * Run: BEANPOOL_DATA_DIR=$(mktemp -d) pnpm exec tsx src/test-home-market-quiet.ts
 */
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
delete process.env.CF_RECORD_NAME;

import crypto from 'node:crypto';
import { initTls } from './services/tls.js';
import * as se from './state-engine.js';
import { startHttpsServer } from './https-server.js';
import { db } from './db/db.js';
import { bumpPostsVersion } from './engine/versions.js';
import { signRequest, SIGNED_FOR_HEADER, signedForHost } from './signed-request-test-helper.js';

let BASE = '';
let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else { console.error(`✗ ${msg}`); process.exitCode = 1; }
}

const hc = (beans: number) => Math.round(beans * 100);
const DAY = 86_400_000;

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

let listed = 0;
/** An Offer listed `daysAgo` days ago by `author`. */
function listing(author: string, daysAgo: number): string {
    const id = `post-quiet-${++listed}`;
    db.prepare(`INSERT INTO posts (id, type, category, title, description, price_c, author_pubkey, active, status, created_at)
                VALUES (?, 'offer', 'general', ?, 'x', 100, ?, 1, 'active', ?)`)
        .run(id, `Quiet listing ${listed}`, author, new Date(Date.now() - daysAgo * DAY).toISOString());
    bumpPostsVersion();
    return id;
}

async function main(): Promise<void> {
    console.log('=== Home: New in the Market is drawn while a listing exists (W1) ===');
    await initTls();
    se.initStateEngine();
    BASE = `https://localhost:${await startHttpsServer(0)}`;
    const reader = member('QuietReader');
    const author = member('QuietAuthor');

    // Examples off, so the empty state never stands in for the rows under test.
    const ask = async () => (await home('market', reader)).cards.market as { items: { id: string }[]; total14d: number; examples?: true } | undefined;

    const none = await ask();
    assert(none === undefined || none.examples === true, `nothing listed: no rows (${JSON.stringify(none)})`);

    // A quiet fortnight: eight listings, the newest 20 days old.
    const old = [20, 25, 30, 40, 50, 60, 70, 80].map(d => listing(author.pk, d));
    const quiet = await ask();
    // In the Market's own order (the read the busy card takes its rows from): drawn, full, each a real listing.
    assert(!!quiet && quiet.examples === undefined && quiet.items.length === 4 && quiet.items.every(i => old.includes(i.id)) && quiet.total14d === 0,
        `a quiet fortnight: the card is drawn with four of the listings there are, none counted as the fortnight's (${JSON.stringify(quiet?.items.map(i => i.id))}, total14d ${quiet?.total14d})`);

    // One new listing: the fortnight's alone, as before.
    const fresh = listing(author.pk, 1);
    const busy = await ask();
    assert(!!busy && JSON.stringify(busy.items.map(i => i.id)) === JSON.stringify([fresh]) && busy.total14d === 1,
        `one listed this fortnight: that one alone, counted (${JSON.stringify(busy)})`);

    console.log(`\n${passed}/${run} passed`);
    if (passed !== run) process.exitCode = 1;
    process.exit();
}

main().catch(err => { console.error(err); process.exit(1); });
