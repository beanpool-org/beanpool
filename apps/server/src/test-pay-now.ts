/**
 * Pay now at the table: a member takes up an Offer priced for each one and releases it in one tap,
 * POST /api/marketplace/posts/pay-now (scratch/fable-design/DESIGN-stall-consignment-fable.md §5.2 row a, §6 slice 6, §7;
 * Marty, 26 Nov 2026, question 7). A buyer standing at a stall with the goods in hand pays the seller straight away: buyer
 * the member, seller the Offer's author, one fee. Every request is signed and goes through the real HTTPS server and its
 * signature middleware; after every money step the ledger audit is clean and every account plus the Commons sums to 0,
 * with ===. Each check names the change that turns it red.
 *
 *   0. The switches: deals held in trust off, and Beans off, refuse the route before its handler (404 feature_off), and
 *      the features answer says payNow only where deals held in trust and Beans are on.
 *   1. A member buys 3 of 5 at 20 Beans: the buyer −60.00, the seller +59.10, the Commons +0.90, the count 2, the deal
 *      completed, released: true.
 *   2. Odd prices 0.01, 0.66, 0.67, 12.35, 19.99, counts 1 and 3, and the price for all: exactly one fee each time.
 *   3. Each-priced Offers only: a one-off Offer, a Need, an event, a lendable Offer, a copy, a group's and a direct post
 *      (post_gone), the buyer's own Offer: refused, nothing moved, no deferred wage claim.
 *   4. As accept refuses: the buyer's room passed, a paused buyer, a buyer or seller on holiday, an enterprise seller
 *      winding up or wound up; and an enterprise's own Offer priced for each one, paid and released to the enterprise.
 *   5. The count: more than are left, a wrong total, a price changed under the buyer, two buyers on the last one.
 *   6. Retry, by the state each window leaves: the same request twice (and on the last one), the same id for another
 *      count, a hold with no id written, a hold with its id written, a deal its seller cancelled.
 *   7. Held, not released: a real state where the release is refused after the hold stands, and what follows.
 *   8. A body naming a key that is not the signer's: refused by the signature middleware.
 *   9. The gates: a standby, and the money limits.
 *  10. No member's balance, floor, credit or allowance in any answer, push or kept notice.
 *  11. Trust: a finished deal by Pay now counts in the seller's trust as any finished deal of that amount.
 *
 * Run: via scripts/run-server-suites.mjs (SERVER_SUITES_ONLY=test-pay-now)
 */
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
delete process.env.CF_RECORD_NAME;
delete process.env.NODE_PROFILE;

import crypto from 'node:crypto';
import { initTls } from './services/tls.js';
import { db } from './db/db.js';
import { wrapCreatePost } from './post-test-helper.js';
import {
    initStateEngine, transfer, createPost as rawCreatePost, runLedgerAudit, getCommonsBalanceExact, registerPushToken,
    createTreasury, adminAssignTreasuryOperator, acceptPost, getMemberTrustProfile, initiateWindUp, finaliseWindUp,
    clearWashTradingCache, createGroup,
} from './state-engine.js';
import { startHttpsServer } from './https-server.js';
import { resetGatewayRateLimit } from './gateway-rate-limit.js';
import { setNodeRole } from './config/node-role.js';
import { getNodeFeatures, setSwitchOverride } from './config/node-profile.js';
import { moneyRequestOf, recordAnswer } from './engine/money-requests.js';
import { PAY_NOW_ROUTE } from './routes/marketplace.js';
import { setMemberPhoto } from '@beanpool/engine';
import { feeOf, itemTakeUpRefusalText, wordsFor, type ItemTakeUpRefusal } from '@beanpool/core';
import { signRequest, SIGNED_FOR_HEADER, signedForHost } from './signed-request-test-helper.js';

const createPost = wrapCreatePost(rawCreatePost);
// Expo is answered here, so who is told what is read from the notices this server keeps; nothing else off it is reached.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    if (url.startsWith('https://exp.host')) {
        const msgs = JSON.parse(String(init?.body ?? '[]'));
        return new Response(JSON.stringify({ data: (Array.isArray(msgs) ? msgs : [msgs]).map(() => ({ status: 'ok', id: crypto.randomUUID() })) }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (!url.startsWith('https://localhost')) throw new Error(`test-pay-now: refused a request off this machine: ${url}`);
    return realFetch(input, init);
}) as typeof fetch;

let run = 0, passed = 0;
function assert(cond: unknown, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else { console.error(`✗ ${msg}`); process.exitCode = 1; }
}

const EN = wordsFor('en');
const says = (code: ItemTakeUpRefusal, count?: number) => itemTakeUpRefusalText({ code, count }, EN);
/** The story's figures are Beans; the node's are whole hundredths. */
const hc = (beans: number) => Math.round(beans * 100);
const DAY = 86_400_000;
const EPOCH_NOW = Math.floor(Date.now() / DAY);
const AVATAR = 'data:image/png;base64,iVBORw0KGgo=';
let BASE = '';
type Id = { pk: string; privateKey: crypto.KeyObject; callsign: string };

function keypair(callsign: string): Id {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return { pk: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex'), privateKey, callsign };
}

/** A member a month in, with a photo, an Offer of their own (they may take one up) and a phone; `beans` from genesis. */
function makeMember(callsign: string, beans = 0): Id {
    const id = keypair(callsign);
    db.prepare(`INSERT INTO members (public_key, callsign, joined_at, invited_by, status, updated_at)
                VALUES (?, ?, ?, 'genesis', 'active', strftime('%Y-%m-%dT%H:%M:%fZ','now'))`).run(id.pk, callsign, new Date(Date.now() - 30 * DAY).toISOString());
    setMemberPhoto(db, id.pk, AVATAR);
    db.prepare('INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, ?)').run(id.pk, EPOCH_NOW);
    if (beans > 0) transfer('genesis', id.pk, hc(beans), `seed ${callsign}`, 'direct', true);
    createPost('offer', 'general', `${callsign}'s odd jobs`, 'Help around the place', hc(5), 'fixed', id.pk, undefined, undefined, undefined, true);
    registerPushToken(id.pk, `ExponentPushToken[paynow-${id.pk.slice(0, 10)}]`, 'android');
    return id;
}

async function call(method: 'GET' | 'POST', urlPath: string, id: Id, body?: unknown) {
    resetGatewayRateLimit();
    const raw = body === undefined ? '' : JSON.stringify(body);
    const ts = Date.now();
    const nonce = crypto.randomBytes(16).toString('hex');
    const res = await fetch(`${BASE}${urlPath}`, {
        method,
        headers: {
            ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
            'X-Public-Key': id.pk,
            'X-Signature': signRequest(id.privateKey, { method, path: urlPath.split('?')[0], timestamp: ts, nonce, ...(method === 'POST' ? { body: raw } : {}) }),
            [SIGNED_FOR_HEADER]: signedForHost(),
            'X-Timestamp': String(ts),
            'X-Nonce': nonce,
        },
        ...(method === 'POST' ? { body: raw } : {}),
    });
    const text = await res.text();
    let json: any; try { json = JSON.parse(text); } catch { /* empty */ }
    return { status: res.status, body: json, text };
}
const post = (id: Id, urlPath: string, body: unknown) => call('POST', urlPath, id, body);
const brief = (r: { status: number; body: any }) => `${r.status} ${JSON.stringify(r.body)?.slice(0, 240)}`;

const bal = (pk: string) => (db.prepare('SELECT balance_c FROM accounts WHERE public_key = ?').get(pk) as { balance_c: number } | undefined)?.balance_c ?? 0;
const commons = () => getCommonsBalanceExact();
type ListingRow = { status: string; units_left: number | null };
const listing = (id: string) => db.prepare('SELECT status, units_left FROM posts WHERE id = ?').get(id) as ListingRow;
type DealRow = { status: string; amount_c: number; hours: number | null; item_option: string | null; buyer_pubkey: string; seller_pubkey: string };
const deal = (id: string) => db.prepare('SELECT status, amount_c, hours, item_option, buyer_pubkey, seller_pubkey FROM marketplace_transactions WHERE id = ?').get(id) as DealRow;
const dealsOn = (postId: string) => (db.prepare('SELECT COUNT(*) AS n FROM marketplace_transactions WHERE post_id = ?').get(postId) as { n: number }).n;
const surplus = (ent: string) => Number((db.prepare('SELECT earned_surplus_c FROM members WHERE public_key = ?').get(ent) as { earned_surplus_c: number | null }).earned_surplus_c ?? 0);
function nodeTotal(): number {
    const accounts = (db.prepare(`SELECT COALESCE(SUM(balance_c), 0) t FROM accounts WHERE public_key != 'COMMONS_POOL'`).get() as { t: number }).t;
    return accounts + getCommonsBalanceExact();
}
/** The conservation check after a money step: the audit clean, and every account plus the Commons summing to 0, exactly. */
function conserved(step: string): void {
    const a = runLedgerAudit();
    assert(a.ok && a.drift === 0 && a.strandedEscrows === 0 && a.badBalances === 0 && nodeTotal() === 0,
        `the Beans add up after ${step} (drift ${a.drift}, stranded ${a.strandedEscrows}, not a number ${a.badBalances}, total ${nodeTotal()})`);
}
/** All a refused Pay now could change: every balance, every deal and its state, every count, every wage claim and request id. */
function moneyPrint(): string {
    return JSON.stringify([
        db.prepare('SELECT public_key, balance_c FROM accounts ORDER BY public_key').all(),
        db.prepare('SELECT id, status FROM marketplace_transactions ORDER BY id').all(),
        db.prepare('SELECT id, status, units_left FROM posts WHERE units_left IS NOT NULL ORDER BY id').all(),
        db.prepare('SELECT COUNT(*) AS n FROM deferred_wage_claims').get(),
        db.prepare('SELECT COUNT(*) AS n FROM money_requests').get(),
        db.prepare('SELECT public_key, earned_surplus_c FROM members WHERE is_treasury = 1 ORDER BY public_key').all(),
    ]);
}
const actsCount = (account: string, kind: string) => (db.prepare('SELECT COUNT(*) AS n FROM money_acts WHERE account = ? AND kind = ?').get(account, kind) as { n: number }).n;
const pushMark = (): number => (db.prepare('SELECT COALESCE(MAX(rowid), 0) AS m FROM push_notices').get() as { m: number }).m;
const pushesSince = (mark: number) => db.prepare('SELECT recipient, title, body, data FROM push_notices WHERE rowid > ? ORDER BY rowid').all(mark) as Array<Record<string, string>>;
const keptMark = (): number => (db.prepare('SELECT COALESCE(MAX(rowid), 0) AS m FROM moderation_notices').get() as { m: number }).m;
const keptSince = (mark: number) => db.prepare('SELECT * FROM moderation_notices WHERE rowid > ? ORDER BY rowid').all(mark) as Array<Record<string, unknown>>;
const onHoliday = (pk: string, on: boolean) => {
    if (on) db.prepare("INSERT OR REPLACE INTO member_preferences (public_key, pref_key, pref_value) VALUES (?, 'holiday_mode', 'true')").run(pk);
    else db.prepare("DELETE FROM member_preferences WHERE public_key = ? AND pref_key = 'holiday_mode'").run(pk);
};

/** An Offer priced for each one, made by its author as the engine's create does (the listing is not what is tested here). */
function eachOffer(who: string, title: string, price: number, units: number, lot?: number): string {
    const p = createPost('offer', 'produce', title, `${title}, priced for each one`, hc(price), 'each', who, undefined, undefined, undefined, undefined, undefined, undefined,
        { unitsLeft: units, ...(lot !== undefined ? { lot: { price_c: hc(lot) } } : {}) });
    if (!p) throw new Error(`could not make ${title}`);
    return p.id;
}

async function main(): Promise<void> {
    console.log('Pay now: a member takes up an Offer priced for each one and releases it in one tap\n');
    await initTls();
    initStateEngine();
    BASE = `https://localhost:${await startHttpsServer(0)}`;

    /** Pay now as the apps will send it: the accept route's own body, no key in it. */
    const payNow = (buyer: Id, body: Record<string, unknown>) => post(buyer, '/api/marketplace/posts/pay-now', body);
    const each = (postId: string, n: unknown, expect: number, extra: Record<string, unknown> = {}) => ({ postId, hours: n, itemOption: 'each', expect_c: hc(expect), ...extra });
    /** A Pay now that must be refused: this status (and code), nothing held, no deal, the count as it was, no wage claim. */
    const refused = async (label: string, buyer: Id, body: Record<string, unknown>, want: { status: number; code?: string; error?: string | RegExp; unitsLeft?: number }) => {
        const before = moneyPrint();
        const r = await payNow(buyer, body);
        const wordsOk = want.error === undefined ? true : typeof want.error === 'string' ? r.body?.error === want.error : want.error.test(String(r.body?.error ?? ''));
        assert(r.status === want.status && (want.code === undefined || r.body?.code === want.code) && wordsOk
            && (want.unitsLeft === undefined || r.body?.unitsLeft === want.unitsLeft) && moneyPrint() === before,
            `${label}: refused ${want.status}${want.code ? ` ${want.code}` : ''}, nothing held, the count as it was (${brief(r)})`);
        return r;
    };
    /** Refused as the accept route refuses the same take-up: the same status, code and words, and nothing moved by either. */
    const refusedAsAccept = async (label: string, buyer: Id, body: Record<string, unknown>) => {
        const before = moneyPrint();
        const r = await payNow(buyer, body);
        const afterPayNow = moneyPrint();
        const a = await post(buyer, '/api/marketplace/posts/accept', { ...body, buyerPublicKey: buyer.pk });
        // Red if Pay now answers a refusal the accept route gives otherwise, or moves anything on it.
        assert(r.status >= 400 && r.status < 500 && r.status === a.status && r.body?.code === a.body?.code && r.body?.error === a.body?.error
            && afterPayNow === before && moneyPrint() === before,
            `${label}: refused as accept refuses it, nothing moved (${brief(r)} | accept ${brief(a)})`);
        return r;
    };

    // ── 0. The switches, before any Bean moves (a money switch can be off only on a node whose ledger never moved) ─────
    console.log('— 0. The switches');
    const alice = makeMember('Alice');        // sells her produce at the stall
    const bob = makeMember('Bob');           // buys at the table; his Beans come once the switches are checked
    const early = eachOffer(alice.pk, 'Quinces', 4, 5);
    assert(getNodeFeatures().payNow === true, 'a local community with every switch on says payNow');
    for (const off of ['escrow', 'beans'] as const) {
        setSwitchOverride(off, false);
        const before = moneyPrint();
        const actsBefore = (db.prepare('SELECT COUNT(*) AS n FROM money_acts').get() as { n: number }).n;
        const r = await payNow(bob, each(early, 1, 4));
        // Red if the Pay now path leaves the escrow group of routes/profile-feature-gate.ts (with Beans off, escrow is off too).
        assert(r.status === 404 && r.body?.code === 'feature_off' && r.body?.feature === 'escrow' && moneyPrint() === before
            && (db.prepare('SELECT COUNT(*) AS n FROM money_acts').get() as { n: number }).n === actsBefore,
            `with ${off === 'escrow' ? 'deals held in trust' : 'Beans'} off: refused before the handler, 404 feature_off, nothing written or counted (${brief(r)})`);
        assert(getNodeFeatures().payNow === undefined, `and the features answer leaves payNow out with ${off} off`);
        setSwitchOverride(off, true);
    }
    for (const off of ['enterprises', 'treasuries'] as const) {
        setSwitchOverride(off, false);
        assert(getNodeFeatures().payNow === true, `Pay now stands on no enterprise: still said with ${off} off`);
        setSwitchOverride(off, true);
    }
    assert(getNodeFeatures().payNow === true, 'every switch back on: payNow is said');
    transfer('genesis', bob.pk, hc(2000), 'seed Bob', 'direct', true);

    // ── 1. A member buys at the table ──────────────────────────────────────────────────────────────────────────────
    console.log('\n— 1. A member buys 3 of 5 at 20 Beans and releases at once');
    const apples = eachOffer(alice.pk, 'Apples, crate', 20, 5);
    const c0 = commons(), a0 = bal(alice.pk), b0 = bal(bob.pk);
    const first = await payNow(bob, each(apples, 3, 60));
    const firstTx = first.body?.transaction?.id as string;
    const row = firstTx ? deal(firstTx) : null;
    // Red if the route is missing, or does not release what it held.
    assert(first.status === 200 && first.body?.success === true && first.body?.released === true && first.body?.replay === undefined && first.body?.error === undefined
        && first.body?.transaction?.status === 'completed',
        `Bob pays now for 3 crates: 200, released: true, the deal as it now stands (${brief(first)})`);
    assert(bal(bob.pk) - b0 === -hc(60) && bal(alice.pk) - a0 === hc(59.10) && commons() - c0 === hc(0.90) && feeOf(hc(60)) === hc(0.90),
        `Bob −60.00, Alice +59.10, the Commons +0.90 (one fee on the whole) (${bal(bob.pk) - b0}, ${bal(alice.pk) - a0}, ${commons() - c0})`);
    assert(!!row && row.status === 'completed' && row.buyer_pubkey === bob.pk && row.seller_pubkey === alice.pk && row.item_option === 'each'
        && Number(row.hours) === 3 && row.amount_c === hc(60) && listing(apples).units_left === 2 && listing(apples).status === 'active',
        `the deal is completed, buyer Bob, seller Alice, 3 each for 60; 2 left on the listing (${JSON.stringify(row)} ${JSON.stringify(listing(apples))})`);
    const rows = db.prepare(`SELECT from_pubkey, to_pubkey FROM transactions WHERE from_pubkey = ? OR to_pubkey = ?`).all(`escrow_${firstTx}`, `escrow_${firstTx}`) as Array<{ from_pubkey: string; to_pubkey: string }>;
    assert(rows.some(r => r.to_pubkey === `escrow_${firstTx}`) && rows.some(r => r.from_pubkey === `escrow_${firstTx}` && r.to_pubkey === alice.pk),
        `the ledger holds the hold and its release, through the deal's escrow (${rows.length} rows)`);
    conserved('the first Pay now');

    // ── 2. No double fee, conserved ────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 2. Odd prices and counts: one fee each time');
    const cara = makeMember('Cara', 600);
    for (const price of [0.01, 0.66, 0.67, 12.35, 19.99]) {
        for (const n of [1, 3]) {
            const id = eachOffer(alice.pk, `Odd ${price} × ${n}`, price, 4);
            const total = hc(price) * n;
            const cb = bal(cara.pk), ab = bal(alice.pk), mb = commons();
            const r = await payNow(cara, each(id, n, price * n));
            // Red if the fee is taken twice, or per piece instead of once on the total.
            assert(r.status === 200 && r.body?.released === true && bal(cara.pk) - cb === -total && bal(alice.pk) - ab === total - feeOf(total)
                && commons() - mb === feeOf(total) && listing(id).units_left === 4 - n,
                `${n} at ${price.toFixed(2)}: Cara −${total}, Alice +${total - feeOf(total)}, the Commons +${feeOf(total)} (${brief(r)})`);
            conserved(`${n} at ${price.toFixed(2)}`);
        }
    }
    const lotOffer = eachOffer(alice.pk, 'Lemons, the whole box', 2, 6, 10);
    const lb = bal(cara.pk), la = bal(alice.pk), lm = commons();
    const lot = await payNow(cara, { postId: lotOffer, hours: 6, itemOption: 'lot', expect_c: hc(10) });
    assert(lot.status === 200 && lot.body?.released === true && bal(cara.pk) - lb === -hc(10) && bal(alice.pk) - la === hc(10) - feeOf(hc(10))
        && commons() - lm === feeOf(hc(10)) && listing(lotOffer).units_left === 0 && listing(lotOffer).status === 'completed',
        `the price for all, 10 for the box: one fee, sold out (${brief(lot)} ${JSON.stringify(listing(lotOffer))})`);
    conserved('the price for all');

    // ── 3. Each-priced Offers only ─────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 3. Each-priced Offers only');
    const nell = makeMember('Nell', 50);
    const EACH_ONLY = { status: 400, code: 'pay_now_each_only', error: 'Pay now is only for an Offer priced for each one. Take this one up and release it once you have what you paid for.' };
    const ladder = createPost('offer', 'tools', 'Alice\'s ladder', 'A good ladder', hc(8), 'fixed', alice.pk)!.id;
    const hourly = createPost('offer', 'garden', 'Alice\'s weeding', 'By the hour', hc(15), 'hourly', alice.pk)!.id;
    const need = createPost('need', 'garden', 'Alice needs mulch', 'Mulch wanted', hc(5), 'fixed', alice.pk)!.id;
    const eventAt = new Date(Date.now() + 3 * DAY);
    const event = createPost('event', 'community', 'Market morning', 'Come along', 0, 'fixed', alice.pk, -28.6, 153.6, undefined, false, undefined, false,
        { eventStartAt: eventAt.toISOString(), eventEndAt: new Date(eventAt.getTime() + 2 * 3600_000).toISOString(), eventPlaceName: 'Riverside hall' })!.id;
    const lendable = createPost('offer', 'tools', 'Alice\'s wheelbarrow', 'To borrow', hc(3), 'daily', alice.pk, undefined, undefined, undefined, false, undefined, false,
        { lendable: true, lendMaxDays: 3 })!.id;
    const copy = eachOffer(alice.pk, 'Pears, a copy', 2, 5);
    db.prepare("UPDATE posts SET shown_from_host = 'home.example' WHERE id = ?").run(copy);
    const group = createGroup({ name: 'Riverside growers', createdBy: alice.pk, category: 'social' });
    const groupPost = createPost('offer', 'produce', 'Figs for the group', 'Group only', hc(2), 'each', alice.pk, undefined, undefined, undefined, false, undefined, false,
        { unitsLeft: 5, audienceScope: 'group', targetGroupId: group.id })!.id;
    const directPost = createPost('offer', 'produce', 'Figs for Cara', 'For one person', hc(2), 'each', alice.pk, undefined, undefined, undefined, false, undefined, false,
        { unitsLeft: 5, audienceScope: 'direct', targetPubkey: cara.pk })!.id;
    const nellsOwn = eachOffer(nell.pk, 'Nell\'s eggs, half a dozen', 6, 5);
    const claimsBefore = (db.prepare('SELECT COUNT(*) AS n FROM deferred_wage_claims').get() as { n: number }).n;
    // Red if the route reaches the engine first, or lets a one-off deal be released before the buyer has checked it.
    await refused('a one-off Offer', nell, each(ladder, 1, 8), EACH_ONLY);
    await refused('an hourly Offer', nell, each(hourly, 1, 15), EACH_ONLY);
    await refused('a Need', nell, each(need, 1, 5), EACH_ONLY);
    await refused('an event', nell, each(event, 1, 0), EACH_ONLY);
    await refused('a lendable Offer', nell, each(lendable, 1, 3), EACH_ONLY);
    // A copy of another community's listing priced for each one reaches the engine, and meets the copy's own refusal.
    await refused('a member\'s copy', nell, each(copy, 1, 2), { status: 409, code: 'listing_copy' });
    // Red if each-only is asked before the sight rule: a group's or a direct post's id would be told it exists.
    await refused('a group\'s post Nell can\'t see', nell, each(groupPost, 1, 2), { status: 400, code: 'post_gone', error: 'Post not found or not active' });
    await refused('a direct post to someone else', nell, each(directPost, 1, 2), { status: 400, code: 'post_gone', error: 'Post not found or not active' });
    await refused('an id nobody has', nell, each('no-such-post', 1, 2), { status: 400, code: 'post_gone', error: 'Post not found or not active' });
    await refused('Nell\'s own Offer', nell, each(nellsOwn, 1, 6), { status: 400, error: 'Cannot accept your own post' });
    await refused('a body with standing', nell, each(apples, 1, 20, { standing: { periods: 4 } }), { status: 400, error: 'Pay now pays for one sale; it can’t start a standing deal.' });
    await refused('a postId that is not text', nell, { postId: [apples], hours: 1, itemOption: 'each', expect_c: hc(20) }, { status: 400 });
    assert((db.prepare('SELECT COUNT(*) AS n FROM deferred_wage_claims').get() as { n: number }).n === claimsBefore, 'and no deferred wage claim is written by any of them');
    conserved('the refused listings');

    // ── 4. As accept refuses; an enterprise seller ─────────────────────────────────────────────────────────────────
    console.log('\n— 4. Refused as accept refuses them; an enterprise\'s own Offer');
    const penny = makeMember('Penny', 5);    // 5 Beans and no credit line yet
    const pears = eachOffer(alice.pk, 'Pears, bag', 20, 10);
    await refusedAsAccept('Penny\'s room passed (20 with 5 Beans)', penny, each(pears, 1, 20));
    db.prepare("UPDATE members SET status = 'disabled' WHERE public_key = ?").run(nell.pk);
    await refusedAsAccept('a paused buyer', nell, each(pears, 1, 20));
    db.prepare("UPDATE members SET status = 'active' WHERE public_key = ?").run(nell.pk);
    onHoliday(nell.pk, true);
    await refusedAsAccept('a buyer on holiday', nell, each(pears, 1, 20));
    onHoliday(nell.pk, false);
    onHoliday(alice.pk, true);
    await refusedAsAccept('a seller on holiday', nell, each(pears, 1, 20));
    onHoliday(alice.pk, false);
    const kim = makeMember('Kim');
    const { publicKey: riverside } = createTreasury('Riverside stall', AVATAR);
    adminAssignTreasuryOperator(riverside, kim.pk);
    for (let i = 0; i < 2; i++) createPost('offer', 'produce', `Riverside stall preserves ${i + 1}`, 'From the stall itself', hc(10), 'fixed', riverside);
    const chutney = eachOffer(riverside, 'Riverside stall chutney', 6, 5);
    const rb = bal(riverside), nb = bal(nell.pk), mb4 = commons(), sb = surplus(riverside);
    const toStall = await payNow(nell, each(chutney, 2, 12));
    // Red if Pay now refuses an enterprise's own Offer priced for each one, or pays it anywhere but the enterprise.
    assert(toStall.status === 200 && toStall.body?.released === true && bal(nell.pk) - nb === -hc(12) && bal(riverside) - rb === hc(12) - feeOf(hc(12))
        && commons() - mb4 === feeOf(hc(12)) && surplus(riverside) - sb === hc(12) && listing(chutney).units_left === 3,
        `Nell pays now for 2 jars of the stall's own chutney: paid and released to the stall, its earned surplus up as any board sale's (${brief(toStall)}, surplus ${surplus(riverside) - sb})`);
    conserved('a sale by an enterprise');
    const { publicKey: bridge } = createTreasury('Bridge stall', AVATAR);
    adminAssignTreasuryOperator(bridge, kim.pk);
    createPost('offer', 'produce', 'Bridge stall preserves', 'From the stall itself', hc(10), 'fixed', bridge);
    const plums = eachOffer(bridge, 'Bridge stall plums', 3, 5);
    initiateWindUp(bridge, kim.pk);
    await refusedAsAccept('an enterprise seller winding up', nell, each(plums, 1, 3));
    db.prepare('UPDATE members SET wind_up_initiated_at = ? WHERE public_key = ?').run(new Date(Date.now() - 8 * DAY).toISOString(), bridge);
    let finalised = '';
    try { finaliseWindUp(bridge, kim.pk); finalised = (db.prepare('SELECT status FROM members WHERE public_key = ?').get(bridge) as { status: string }).status; } catch (e: any) { finalised = `refused: ${e?.message}`; }
    assert(finalised === 'completed', `Bridge stall's wind-up is finalised after its grace (${finalised})`);
    await refusedAsAccept('an enterprise seller wound up', nell, each(plums, 1, 3));
    conserved('the refusals as accept');

    // ── 5. The count ───────────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 5. The count');
    const beansOffer = eachOffer(alice.pk, 'Broad beans, bunch', 5, 4);
    await refused('5 of 4', bob, each(beansOffer, 5, 25), { status: 409, code: 'units_gone', unitsLeft: 4, error: says('units_gone', 4) });
    await refused('a total other than 2 × 5', bob, each(beansOffer, 2, 9), { status: 409, code: 'price_changed', error: says('price_changed') });
    const repriced = await post(alice, '/api/marketplace/posts/update', { id: beansOffer, authorPublicKey: alice.pk, price_c: hc(6) });
    assert(repriced.status === 200, `Alice changes the price to 6 while Bob's screen shows 5 (${brief(repriced)})`);
    await refused('the price changed under the buyer', bob, each(beansOffer, 2, 10), { status: 409, code: 'price_changed', error: says('price_changed') });
    for (const bad of [2.5, 0, '3', 'abc']) {
        await refused(`a count of ${JSON.stringify(bad)}`, bob, { postId: beansOffer, hours: bad, itemOption: 'each', expect_c: hc(6) }, { status: 400, code: 'count_refused', error: says('count_refused') });
    }
    const last = eachOffer(alice.pk, 'The last pumpkin', 9, 1);
    const [r1, r2] = await Promise.all([payNow(bob, each(last, 1, 9)), payNow(cara, each(last, 1, 9))]);
    const won = [r1, r2].filter(r => r.status === 200);
    const lost = [r1, r2].filter(r => r.status !== 200);
    // Red if the count and the hold are not one transaction (two deals for the last one).
    assert(won.length === 1 && won[0].body?.released === true && lost.length === 1 && lost[0].status >= 400 && lost[0].status < 500
        && dealsOn(last) === 1 && listing(last).units_left === 0,
        `two buyers pay now for the last pumpkin at once: one deal, the other refused, the count 0, never below (${brief(r1)} | ${brief(r2)})`);
    conserved('the count');

    // ── 6. Retry ───────────────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 6. Retry');
    const dana = makeMember('Dana', 300);
    const herbs = eachOffer(alice.pk, 'Herbs, bunch', 2, 10);
    const once = each(herbs, 3, 6, { requestId: 'pay-now-retry-a-0001' });
    const ra1 = await payNow(dana, once);
    const afterOne = moneyPrint();
    const ra2 = await payNow(dana, once);
    // Red if a retry with the same request id buys again.
    assert(ra1.status === 200 && ra1.body?.released === true && ra2.status === 200 && ra2.body?.replay === true && ra2.body?.released === true
        && ra2.body?.transaction?.id === ra1.body?.transaction?.id && moneyPrint() === afterOne && dealsOn(herbs) === 1 && listing(herbs).units_left === 7,
        `(a) the same request twice: one sale, the second answers the first with replay: true, nothing more moved (${brief(ra2)})`);
    const lastBunch = eachOffer(alice.pk, 'The last bunch of mint', 3, 1);
    const lastOnce = each(lastBunch, 1, 3, { requestId: 'pay-now-retry-a-0002' });
    const rl1 = await payNow(dana, lastOnce);
    const afterLast = moneyPrint();
    const rl2 = await payNow(dana, lastOnce);
    // Red if the retry is answered after the listing is read: the last one sold leaves it sold out, and the retry would be
    // told "not found" for a sale that happened.
    assert(rl1.status === 200 && listing(lastBunch).status === 'completed' && rl2.status === 200 && rl2.body?.replay === true
        && rl2.body?.transaction?.id === rl1.body?.transaction?.id && moneyPrint() === afterLast,
        `(a) and on the last one, sold out: the retry gets the sale back, not "not found" (${brief(rl2)})`);
    await refused('(b) the same id with another count', dana, each(herbs, 2, 4, { requestId: 'pay-now-retry-a-0001' }), { status: 409, code: 'request_id_reused' });
    // (c) The node died between the hold and the id's write: a hold with no id, made by calling the engine as the route does.
    const heldC = acceptPost(herbs, dana.pk, undefined, { authSigner: dana.pk, item: { n: 1, option: 'each', expect_c: hc(2) } });
    assert(deal(heldC.id).status === 'pending' && listing(herbs).units_left === 6, '(c) a hold with no request id written: pending, the count moved once');
    const rc = await refused('(c) the retry meets the open deal', dana, each(herbs, 1, 2, { requestId: 'pay-now-retry-c-0001' }), { status: 409, code: 'deal_open' });
    assert(rc.body?.transactionId === heldC.id, `(c) and is told which deal is held (${rc.body?.transactionId})`);
    const releasedC = await post(dana, '/api/marketplace/transactions/complete', { transactionId: heldC.id, confirmerPublicKey: dana.pk });
    assert(releasedC.status === 200 && deal(heldC.id).status === 'completed' && listing(herbs).units_left === 6 && dealsOn(herbs) === 2,
        `(c) Dana releases it from Your deals: one sale (${brief(releasedC)})`);
    conserved('(c)');
    // (d) The node died between the id's write and the release: a hold with its id recorded.
    const fieldsD = each(herbs, 1, 2);
    const heldD = acceptPost(herbs, dana.pk, undefined, { authSigner: dana.pk, item: { n: 1, option: 'each', expect_c: hc(2) } });
    recordAnswer(moneyRequestOf(dana.pk, PAY_NOW_ROUTE, 'pay-now-retry-d-0001', fieldsD)!, { transactionId: heldD.id });
    const alicePre = bal(alice.pk);
    const rd = await payNow(dana, { ...fieldsD, requestId: 'pay-now-retry-d-0001' });
    assert(rd.status === 200 && rd.body?.released === true && rd.body?.replay === true && rd.body?.transaction?.id === heldD.id
        && deal(heldD.id).status === 'completed' && bal(alice.pk) - alicePre === hc(2) - feeOf(hc(2)) && dealsOn(herbs) === 3 && listing(herbs).units_left === 5,
        `(d) the retry releases the held deal: one sale, paid once (${brief(rd)})`);
    conserved('(d)');
    // (e) The seller cancelled the deal the id names.
    const fieldsE = each(herbs, 1, 2);
    const heldE = acceptPost(herbs, dana.pk, undefined, { authSigner: dana.pk, item: { n: 1, option: 'each', expect_c: hc(2) } });
    recordAnswer(moneyRequestOf(dana.pk, PAY_NOW_ROUTE, 'pay-now-retry-e-0001', fieldsE)!, { transactionId: heldE.id });
    const cancelledE = await post(alice, '/api/marketplace/transactions/cancel', { transactionId: heldE.id, cancellerPublicKey: alice.pk });
    assert(cancelledE.status === 200 && deal(heldE.id).status === 'cancelled', `(e) Alice cancels that deal (${brief(cancelledE)})`);
    await refused('(e) the retry of a cancelled sale', dana, { ...fieldsE, requestId: 'pay-now-retry-e-0001' },
        { status: 409, code: 'pay_now_cancelled', error: 'That sale was cancelled, so nothing more was paid.' });
    // A request id is the payer's own: the same id from another member is another payment, never this one's answer.
    const other = await payNow(cara, each(herbs, 1, 2, { requestId: 'pay-now-retry-a-0001' }));
    assert(other.status === 200 && other.body?.released === true && other.body?.replay === undefined && other.body?.transaction?.id !== ra1.body?.transaction?.id,
        `the same id from Cara is her own sale, never Dana's answer (${brief(other)})`);
    conserved('the retries');

    // ── 7. Held, not released ──────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 7. Held, not released');
    // No state a member can reach refuses the release of a member's own deal once its hold stands: the release asks again
    // only what the hold asked (a member here; a per-item deal released for its own count), and every flush that could
    // fail (the Commons pot, a standby) fails the hold first. So the release is made to fail here, in this suite alone,
    // by the smallest seam that touches no shipped code: a TEMP trigger on this connection that aborts the release's own
    // status write for this one listing. The release throws inside its ledger transaction, which rolls it back whole.
    const HELD_TEXT = 'Your Beans are held for this, but they aren’t released yet. Release them from Your deals.';
    const quinces = eachOffer(alice.pk, 'Quinces, bag', 10, 5);
    const failRelease = (on: boolean) => db.exec(on
        ? `CREATE TEMP TRIGGER pay_now_release_fails BEFORE UPDATE OF status ON marketplace_transactions
             WHEN NEW.status = 'completed' AND NEW.post_id = '${quinces}' BEGIN SELECT RAISE(ABORT, 'the release fails in this suite'); END`
        : 'DROP TRIGGER IF EXISTS pay_now_release_fails');
    failRelease(true);
    const r7 = await payNow(dana, each(quinces, 1, 10, { requestId: 'pay-now-held-0001' }));
    failRelease(false);
    const held7 = r7.body?.transaction?.id as string;
    // Red if the route answers a failed release as a success, or as a 4xx/5xx with Beans held.
    assert(r7.status === 200 && r7.body?.success === true && r7.body?.released === false && r7.body?.transaction?.status === 'pending'
        && r7.body?.error === HELD_TEXT && !!held7 && deal(held7).status === 'pending' && listing(quinces).units_left === 4,
        `the release refused after the hold: 200, released: false, in the member's words, the deal still held (${brief(r7)})`);
    conserved('a Pay now held, not released');
    const mine = await call('GET', `/api/marketplace/transactions?publicKey=${dana.pk}`, dana);
    assert(mine.status === 200 && JSON.stringify(mine.body).includes(held7), `the held deal is in Dana's own deals (${mine.status})`);
    const retry7 = await payNow(dana, each(quinces, 1, 10, { requestId: 'pay-now-held-0001' }));
    assert(retry7.status === 200 && retry7.body?.released === true && retry7.body?.replay === true && deal(held7).status === 'completed' && dealsOn(quinces) === 1,
        `the same tap again releases it: one sale (${brief(retry7)})`);
    conserved('the held Pay now released by its retry');
    failRelease(true);
    const r8 = await payNow(dana, each(quinces, 1, 10));
    failRelease(false);
    const held8 = r8.body?.transaction?.id as string;
    const releases8 = await post(dana, '/api/marketplace/transactions/complete', { transactionId: held8, confirmerPublicKey: dana.pk });
    assert(r8.status === 200 && r8.body?.released === false && releases8.status === 200 && deal(held8).status === 'completed',
        `a second one held with no request id: Dana releases it from Your deals (${brief(releases8)})`);
    conserved('a held Pay now released from Your deals');
    failRelease(true);
    const r9 = await payNow(dana, each(quinces, 1, 10));
    failRelease(false);
    const held9 = r9.body?.transaction?.id as string;
    const danaHeld = bal(dana.pk);
    const aliceCancels = await post(alice, '/api/marketplace/transactions/cancel', { transactionId: held9, cancellerPublicKey: alice.pk });
    assert(r9.status === 200 && r9.body?.released === false && aliceCancels.status === 200 && deal(held9).status === 'cancelled' && bal(dana.pk) - danaHeld === hc(10),
        `a third one held, and the seller cancels it: Dana's Beans come back (${brief(aliceCancels)})`);
    conserved('a held Pay now cancelled by its seller');

    // ── 8. A key in the body that is not the signer's ──────────────────────────────────────────────────────────────
    console.log('\n— 8. Spoof');
    const figs = eachOffer(alice.pk, 'Figs, punnet', 7, 20);
    await refused('a body naming another member as buyerPublicKey', bob, each(figs, 1, 7, { buyerPublicKey: cara.pk }), { status: 403, error: 'Signature validation failed' });
    await refused('a body naming another member as authorPublicKey', bob, each(figs, 1, 7, { authorPublicKey: alice.pk }), { status: 403, error: 'Signature validation failed' });

    // ── 9. The gates ───────────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 9. The gates');
    const erin = makeMember('Erin', 100);
    const leeks = eachOffer(alice.pk, 'Leeks, bunch', 1, 20);
    setNodeRole('backup');
    const standbyBefore = moneyPrint();
    const onStandby = await payNow(erin, each(leeks, 1, 1));
    setNodeRole('primary');
    // Red if pay-now leaves routes/standby-ledger-gate.ts.
    assert(onStandby.status === 409 && onStandby.body?.code === 'standby' && moneyPrint() === standbyBefore,
        `a standby answers 409 standby and writes nothing (${brief(onStandby)})`);
    const p0 = actsCount(erin.pk, 'payment'), q0 = actsCount(erin.pk, 'request');
    const counted = await payNow(erin, each(leeks, 1, 1, { requestId: 'pay-now-limits-0001' }));
    // Red if the Pay now row leaves MONEY_ROUTES (nothing counted).
    assert(counted.status === 200 && actsCount(erin.pk, 'payment') === p0 + 1 && actsCount(erin.pk, 'request') === q0 + 1
        && (db.prepare('SELECT recipient FROM money_acts WHERE account = ? AND kind = ? ORDER BY rowid DESC LIMIT 1').get(erin.pk, 'payment') as { recipient: string }).recipient === alice.pk,
        'Pay now counts one payment to the seller and one request against the buyer');
    await payNow(erin, each(leeks, 99, 99));
    assert(actsCount(erin.pk, 'payment') === p0 + 1 && actsCount(erin.pk, 'request') === q0 + 1, 'a refused Pay now counts nothing: both are taken back');
    const replayed = await payNow(erin, each(leeks, 1, 1, { requestId: 'pay-now-limits-0001' }));
    assert(replayed.status === 200 && replayed.body?.replay === true && actsCount(erin.pk, 'payment') === p0 + 1 && actsCount(erin.pk, 'request') === q0 + 1,
        'a replay counts nothing');
    conserved('the gates');

    // ── 10. No balance exposure ────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 10. No balance exposure');
    const quillon = makeMember('Quillon', 123.45);
    const plumsQ = eachOffer(quillon.pk, 'Plums, punnet', 7, 5);
    const plumPicking = createPost('offer', 'garden', 'Plum picking', 'By the hour', hc(9), 'hourly', quillon.pk)!.id;
    const pushAt = pushMark();
    const keptAt = keptMark();
    const answers = [
        await payNow(bob, each(plumsQ, 1, 7)),
        await payNow(bob, each(plumsQ, 9, 63)),
        await payNow(bob, each(plumsQ, 1, 8)),
        await payNow(bob, each(plumsQ, 1.5, 7)),
        await payNow(bob, each(plumPicking, 1, 9)),
        await payNow(penny, each(plumsQ, 1, 7)),
        await payNow(quillon, each(plumsQ, 1, 7)),
    ];
    const figures = [hc(123.45), hc(123.45) + hc(7) - feeOf(hc(7))].flatMap(c => [String(c), (c / 100).toFixed(2)]);
    assert(bal(quillon.pk) === hc(123.45) + hc(7) - feeOf(hc(7)), `Quillon holds a figure found nowhere else (${bal(quillon.pk)})`);
    const keysIn = (v: unknown): string[] => v && typeof v === 'object' ? Object.entries(v as object).flatMap(([k, x]) => [k, ...keysIn(x)]) : [];
    const MEMBER_MONEY_KEY = /balance|floor|credit|allowance/i;
    for (const [i, a] of answers.entries()) {
        const found = figures.filter(f => a.text.includes(f));
        const keys = keysIn(a.body).filter(k => MEMBER_MONEY_KEY.test(k));
        // Red if an answer of this route carries a member's balance, floor, credit line or allowance.
        assert(found.length === 0 && keys.length === 0, `answer ${i + 1} (${a.status} ${a.body?.code ?? (a.body?.released ? 'released' : '')}) carries no member's balance and no such key (${found.join(',')} ${keys.join(',')})`);
    }
    const told = JSON.stringify([pushesSince(pushAt), keptSince(keptAt)]);
    assert(pushesSince(pushAt).length > 0 && !figures.some(f => told.includes(f)),
        `no push and no kept notice these caused carries Quillon's balance (${pushesSince(pushAt).length} pushes, ${keptSince(keptAt).length} kept)`);
    conserved('the answers');

    // ── 11. Trust ──────────────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 11. Trust');
    const tess = makeMember('Tess');
    const uma = makeMember('Uma');
    const boxes = eachOffer(tess.pk, 'Seedling boxes', 100, 3);
    const umaBoxes = eachOffer(uma.pk, 'Uma\'s seedling boxes', 100, 3);
    const valueOf = (pk: string) => { clearWashTradingCache(); return getMemberTrustProfile(pk).qualifiedValue; };
    const umaSale = await post(bob, '/api/marketplace/posts/accept', { postId: umaBoxes, buyerPublicKey: bob.pk, hours: 3, itemOption: 'each', expect_c: hc(300) });
    const umaDone = await post(bob, '/api/marketplace/transactions/complete', { transactionId: umaSale.body?.transaction?.id, confirmerPublicKey: bob.pk });
    const tessSale = await payNow(cara, each(boxes, 3, 300));
    // Red if a Pay now counts differently in the seller's trust from any finished deal of that amount.
    assert(umaDone.status === 200 && tessSale.status === 200 && tessSale.body?.released === true && valueOf(tess.pk) === valueOf(uma.pk) && valueOf(tess.pk) > 0,
        `Tess sells 3 boxes to Cara by Pay now: her qualified trade value is what Uma's sale of 300 to Bob by take-up and release gives (${valueOf(tess.pk)}, ${valueOf(uma.pk)})`);
    conserved('trust');

    console.log(`\n${passed}/${run} passed`);
    process.exit(passed === run && process.exitCode !== 1 ? 0 : 1);
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
