/**
 * Debts and a second chance (community modes slice 5; engine/names-debts.ts, design §4.2 and §4.5) over HTTPS, through
 * the real middleware, on a local community with the known floor's dial on:
 *
 *   1. a removal Decision carried out for a confirmed member in debt: the Commons takes the debt (as always) and an open
 *      record is written on their entry, by entry id only; every admin reads it; a member doesn't
 *   2. a confirmed member deleting their own account in debt: a record too; an unconfirmed member leaving in debt, or a
 *      confirmed one leaving with nothing owed, writes none
 *   3. confirming any key against an entry with an open debt is refused (409 `open_debt`), and nothing is written; a
 *      clean entry still confirms
 *   4. pay back: a member pays the Commons only what they hold, for the debt; an admin confirms the payment and the record is
 *      settled; a payment too small, or one used already, is refused; the entry confirms again
 *   5. work off: an admin confirms a member with a known floor of 0 and the repayment flag; Beans they receive above 0
 *      go to the Commons, exactly the surplus, and stop when the debt is cleared; the record is settled, the flag clears
 *      and the member reads why
 *   6. forgiven by a community Decision: the record stays, marked forgiven; nothing moves
 *   7. the 3-year sweep, with a moved clock: a day short keeps every record; past 3 years every one goes, with a tombstone
 *   8. a repayment's event reaches the repaying member's own sockets alone, never another member's or an unsigned one
 *   9. the sweep runs only for a live confirmation against the debt's entry: a revoked work-off ends the flag and the 0
 *      floor (the member keeps what comes in); with two admins, nothing is swept until the second agrees
 *  10. a payment settles only the debt it was made for (linked when it was paid), once: never a sweep's row, never one
 *      made for another debt or for none
 *  11. a member pays any whole number of hundredths (0.29, 1.13, 0.57 Beans), never a part of one (0.291 Beans); a
 *      figure within float noise of a whole hundredth (100.00000001, (0.1 + 0.2) × 100) is refused, never rounded at the
 *      door, and so is the old `amount` key; a payment for a debt is linked as the same whole hundredths
 *  12. a sale an admin's dispute ruling releases to a repaying seller is swept (transfer's after-commit hook), as a sale
 *      completed by the buyer is; the smallest balance above 0 (0.01) is swept whole, never past 0
 *  13. a revoked work-off puts back only the known floor it lowered: nothing for one revoked before a second admin
 *      agreed (the owner's 0, or a 0 kept after an earlier settled work-off, stands); exactly the floor the member had
 *      for a live one; an admin's floor set during the work-off (even 0) stands, logged as kept
 *  14. an invite bound to an entry (#1589) obeys the rule: one for an entry with an open debt is refused (409
 *      `open_debt`), and none is written; one made (or an offline ticket signed) while the entry was clean and redeemed
 *      after a debt opened makes its joiner a member, unconfirmed (outcome `open_debt`); once the debt is settled, a
 *      new one confirms its joiner
 *  16. a debt is paid once: a new payment for it is refused (409, naming the earlier payment's reference to its own
 *      payer only) while a payment linked to it covers what is left, one after the other or sent at once (2, 5); a replay
 *      of the first id gets its first answer; payments that don't cover what is left are taken, as before
 *   Every step: conservation, the whole node sums to exactly what it summed to before (whole hundredths)
 *
 *   BEANPOOL_DATA_DIR=$(mktemp -d) node --import tsx src/test-names-debts-http.ts
 */
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
delete process.env.CF_RECORD_NAME;
delete process.env.ENFORCE_READ_AUTH;
delete process.env.ENFORCE_WS_AUTH;
delete process.env.NODE_PROFILE;

import crypto from 'node:crypto';
import { initTls } from './services/tls.js';
import { wrapCreatePost } from './post-test-helper.js';
import { initStateEngine, transfer, seedGenesisMember, createPost as rawCreatePost, completePostTransaction, getCommonsBalanceExact, acceptPost, resolveEscrowDispute, sweepRepayment } from './state-engine.js';
const createPost = wrapCreatePost(rawCreatePost);
import { startHttpsServer, resetAdminRateLimit } from './https-server.js';
import { ownerSessionHeaders } from './admin-auth-test-harness.js';
import { createDecision, executeDecision, tickDecisions } from './decisions-engine.js';
import { removalProposedFromBefore } from './decisions-from-before-test-fixture.js';
import { grantNodeRole } from './engine/node-roles.js';
import { sweepExpiredDebts, DEBT_RECORD_KEPT_MS, debtRecord as debtRecordOf } from './engine/names-debts.js';
import { resetGatewayRateLimit } from './gateway-rate-limit.js';
import { resetAdminAuthTarpit } from './admin-auth.js';
import { pruneAuthAttempts } from './auth-rate-limit.js';
import { db } from './db/db.js';
import { setMemberPhoto } from '@beanpool/engine';
import { buildInviteTicket } from '@beanpool/core';
import WebSocket from 'ws';
import { signRequest, signSocket, socketBinding, SIGNED_FOR_HEADER, signedForHost } from './signed-request-test-helper.js';

let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else { console.error(`✗ ${msg}`); process.exitCode = 1; }
}

let BASE = '';
const DAY = 86_400_000;
const AVATAR = 'data:image/png;base64,iVBORw0KGgo=';
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const hex = (n: number) => crypto.randomBytes(n).toString('hex');
type Id = { pk: string; priv: crypto.KeyObject; name: string };
type Res = { status: number; body: any };
const show = (r: Res) => `${r.status} ${JSON.stringify(r.body)?.slice(0, 200)}`;
/**
 * The story's figures are Beans; the node's are whole hundredths. `hc` turns a Beans figure into hundredths at the door and
 * `beansOf` turns one back for a check: exact for every figure here, each being whole hundredths.
 */
const hc = (beans: number) => Math.round(beans * 100);
const beansOf = (hundredths: number) => hundredths / 100;

function keypair(name: string): Id {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return { pk: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex'), priv: privateKey, name };
}

function makeMember(name: string, beans = 0): Id {
    const id = keypair(name);
    db.prepare(`INSERT INTO members (public_key, callsign, joined_at, invited_by, invite_code, status)
                VALUES (?, ?, ?, 'genesis', 'TEST', 'active')`).run(id.pk, name, ago(30 * DAY));
    setMemberPhoto(db, id.pk, AVATAR);
    db.prepare(`INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, 0)`).run(id.pk);
    if (beans > 0) transfer('genesis', id.pk, hc(beans), `seed ${name}`, 'direct', true);
    return id;
}

/** The names list as the admins' phones left it: one key, made by Ada, and sealed entries under it (fixture rows). */
const KEY_ID = hex(32);
function makeEntry(): string {
    const id = hex(16);
    db.prepare('INSERT INTO names_entries (id, ciphertext, key_id, created_by) VALUES (?, ?, ?, ?)').run(id, 'sealed:' + hex(24), KEY_ID, 'fixture');
    return id;
}

function confirmFixture(member: Id, entryId: string, by: Id): void {
    db.prepare(`INSERT INTO confirmations (id, member_pubkey, entry_id, confirmed_by, needs_second) VALUES (?, ?, ?, ?, 0)`)
        .run(hex(16), member.pk, entryId, by.pk);
}

function resetLimits(): void {
    resetGatewayRateLimit();
    resetAdminRateLimit();
    resetAdminAuthTarpit();
    pruneAuthAttempts(Date.now() + 120_000);
}

async function call(method: string, id: Id | null, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<Res> {
    resetLimits();
    const bodyString = body === undefined ? '' : JSON.stringify(body);
    const headers: Record<string, string> = { ...extra };
    if (id) {
        const ts = Date.now();
        const nonce = hex(16);
        headers['X-Public-Key'] = id.pk;
        headers['X-Signature'] = signRequest(id.priv, { method, path: path.split('?')[0], timestamp: ts, nonce, body: bodyString });
        headers[SIGNED_FOR_HEADER] = signedForHost();
        headers['X-Timestamp'] = String(ts);
        headers['X-Nonce'] = nonce;
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${BASE}${path}`, { method, headers, body: body !== undefined ? bodyString : undefined });
    let json: any; try { json = await res.json(); } catch { /* empty */ }
    return { status: res.status, body: json };
}

type Sock = { ws: WebSocket; events: any[] };
/** A member's signed /ws socket (test-blocks-on-beans.ts socket), or an unsigned one for `null`. */
function socket(id: Id | null): Promise<Sock> {
    let url = `${BASE.replace('https', 'wss')}/ws`;
    if (id) {
        const ts = Date.now();
        const nonce = hex(16);
        const sig = signSocket(id.priv, ts, nonce);
        url += `?pubkey=${id.pk}&ts=${ts}&nonce=${nonce}&sig=${encodeURIComponent(sig)}&${socketBinding()}`;
    }
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(url, { rejectUnauthorized: false });
        const s: Sock = { ws, events: [] };
        ws.on('message', (d) => { try { s.events.push(JSON.parse(d.toString())); } catch { /* */ } });
        ws.on('open', () => resolve(s));
        ws.on('error', reject);
    });
}
const settle = () => new Promise((r) => setTimeout(r, 400));

/** The whole node in hundredths, exact (test-commons-conservation.ts nodeTotal): every account but the pot's shadow, plus the pot. */
const nodeTotal = () => (db.prepare(`SELECT COALESCE(SUM(balance_c), 0) t FROM accounts WHERE public_key != 'COMMONS_POOL'`).get() as any).t + getCommonsBalanceExact();
/** A member's balance row, in Beans for the checks (the row holds whole hundredths). */
const balanceRow = (who: Id) => beansOf((db.prepare('SELECT balance_c FROM accounts WHERE public_key = ?').get(who.pk) as { balance_c: number } | undefined)?.balance_c ?? 0);
/** A debt row with its figures in Beans for the checks too (`amount`, `repaid`; the row holds whole hundredths). */
const debtView = (row: any) => row && { ...row, amount: beansOf(row.amount_c), repaid: beansOf(row.repaid_c), hardship_held: beansOf(row.hardship_held_c) };
const debtsOf = (entryId: string) => (db.prepare('SELECT * FROM names_debts WHERE entry_id = ? ORDER BY removed_at').all(entryId) as any[]).map(debtView);

async function main(): Promise<void> {
    console.log('Debts and a second chance over HTTPS\n');
    await initTls();
    initStateEngine();
    BASE = `https://localhost:${await startHttpsServer(0)}`;

    const founder = keypair('Founder');
    seedGenesisMember(founder.pk, founder.name);
    const owner = ownerSessionHeaders();
    const ada = makeMember('Ada');
    grantNodeRole(ada.pk, 'admin', 'SYSTEM');
    db.prepare(`INSERT INTO names_generations (id, n, parent_id, maker, drops, statement, signature) VALUES (?, 1, NULL, ?, '', 'fixture', 'fixture')`).run(KEY_ID, ada.pk);
    const on = await call('POST', null, '/api/local/admin/community-shape', { changes: { knownFloor: { on: true } } }, owner);
    assert(on.status === 200 && on.body?.shape?.settings?.knownFloor?.value?.on === true, `setup: the owner turns the known floor's dial on (${show(on)})`);

    const sam = makeMember('Sam', 50);
    /** A member who has traded (with a partner of their own), so they may propose a Decision (one open at a time each). */
    let proposers = 0;
    const proposer = (): Id => {
        const m = makeMember(`Proposer${++proposers}`, 0);
        const partner = makeMember(`Partner${proposers}`, 0);
        const at = new Date().toISOString();
        db.prepare(`INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, amount_c, status, created_at, completed_at)
                    VALUES (?, ?, ?, ?, ?, 'completed', ?, ?)`).run(crypto.randomUUID(), crypto.randomUUID(), m.pk, partner.pk, hc(5), at, at);
        return m;
    };
    const shop = (who: Id, beans: number) => createPost('offer', 'produce', `Sam's ${beans}-Bean basket for ${who.name}`, 'Veg', hc(beans), 'fixed', sam.pk)!.id;
    const buy = async (who: Id, beans: number) => call('POST', who, '/api/marketplace/posts/accept', { postId: shop(who, beans), buyerPublicKey: who.pk });
    const debtor = async (name: string, beans: number, entry: string | null): Promise<Id> => {
        const m = makeMember(name);
        createPost('offer', 'produce', `${name} mends things`, 'Repairs', hc(20), 'fixed', m.pk);
        if (entry) confirmFixture(m, entry, ada);
        const bought = await buy(m, beans);
        if (bought.body?.transaction?.id) completePostTransaction(bought.body.transaction.id, m.pk);
        assert(bought.status === 200 && balanceRow(m) === -beans, `setup: ${name} spends to -${beans} on the known floor (${show(bought)}, ${balanceRow(m)})`);
        return m;
    };

    // ── 1. a removal Decision ──────────────────────────────────────────────────────────────────
    console.log('── 1. a removal Decision ──');
    const robEntry = makeEntry();
    const rob = await debtor('Rob', 300, robEntry);
    const total = nodeTotal();
    const commonsBefore = getCommonsBalanceExact();
    // A removal proposed before removal by vote S3 (since then only an admin's pause opens one), still open.
    const removal = removalProposedFromBefore({ authorPubkey: proposer().pk, title: 'Remove Rob', description: 'Rob left owing and went quiet', subject: rob.pk });
    executeDecision(removal.id);
    tickDecisions(Date.now() + 8 * DAY);
    const robStatus = (db.prepare('SELECT status FROM members WHERE public_key = ?').get(rob.pk) as any)?.status;
    const robDebt = debtsOf(robEntry);
    assert(robStatus === 'pruned', `setup: the removal is carried out after its grace (${robStatus})`);
    assert(robDebt.length === 1 && robDebt[0].amount === 300 && robDebt[0].status === 'open' && robDebt[0].reason === 'removed',
        `an open record of 300 Beans is written on Rob's entry (${JSON.stringify(robDebt)})`);
    assert(!JSON.stringify(robDebt).includes(rob.pk) && !JSON.stringify(robDebt).includes('Rob'), 'and it names the entry only: no key, no name');
    assert(getCommonsBalanceExact() === commonsBefore - hc(300), `the Commons took the 300 Beans, as always (${commonsBefore} → ${getCommonsBalanceExact()} hundredths)`);
    assert(nodeTotal() === total, `every Bean is still counted (${total} → ${nodeTotal()})`);
    const adaReads = await call('GET', ada, '/api/names/debts');
    assert(adaReads.status === 200 && adaReads.body?.debts?.some((d: any) => d.entry_id === robEntry && d.amount_c === hc(300)), `an admin reads the record (${show(adaReads)})`);
    const samReads = await call('GET', sam, '/api/names/debts');
    assert(samReads.status === 403, `a member doesn't (${show(samReads)})`);

    // ── 2. deleting an account in debt ─────────────────────────────────────────────────────────
    console.log('── 2. deleting an account in debt ──');
    const deeEntry = makeEntry();
    const dee = await debtor('Dee', 200, deeEntry);
    const del = await call('POST', dee, '/api/member/purge', { action: 'purge_account' });
    const deeDebt = debtsOf(deeEntry);
    assert(del.status === 200 && deeDebt.length === 1 && deeDebt[0].amount === 200 && deeDebt[0].reason === 'account_deleted' && deeDebt[0].status === 'open',
        `Dee deletes her account at -200: an open record of 200 Beans (${show(del)}; ${JSON.stringify(deeDebt)})`);
    const una = makeMember('Una');
    createPost('offer', 'produce', 'Una bakes', 'Bread', hc(10), 'fixed', una.pk);
    const before = (db.prepare('SELECT COUNT(*) n FROM names_debts').get() as any).n;
    const unaDel = await call('POST', una, '/api/member/purge', { action: 'purge_account' });
    const zoeEntry = makeEntry();
    const zoe = makeMember('Zoe', 5);
    confirmFixture(zoe, zoeEntry, ada);
    const zoeDel = await call('POST', zoe, '/api/member/purge', { action: 'purge_account' });
    const after = (db.prepare('SELECT COUNT(*) n FROM names_debts').get() as any).n;
    assert(unaDel.status === 200 && zoeDel.status === 200 && after === before, `an unconfirmed member leaving, or a confirmed one owing nothing, writes no record (${before} → ${after})`);
    assert(nodeTotal() === total, `every Bean is still counted (${nodeTotal()})`);

    // ── 3. confirming against an entry with an open debt ───────────────────────────────────────
    console.log('── 3. the rule ──');
    const rob2 = makeMember('Rob again');
    const refused = await call('POST', ada, '/api/names/confirmations', { memberPubkey: rob2.pk, entryId: robEntry });
    assert(refused.status === 409 && refused.body?.code === 'open_debt' && refused.body?.debtId === robDebt[0].id && /300 Beans/.test(refused.body?.error ?? ''),
        `confirming a new key against Rob's entry is refused, saying why (${show(refused)})`);
    assert(!db.prepare('SELECT 1 FROM confirmations WHERE member_pubkey = ?').get(rob2.pk), 'and no confirmation is written');
    const clean = makeEntry();
    const fine = await call('POST', ada, '/api/names/confirmations', { memberPubkey: makeMember('Newcomer').pk, entryId: clean });
    assert(fine.status === 201, `a clean entry still confirms (${show(fine)})`);

    // ── 4. pay back ────────────────────────────────────────────────────────────────────────────
    console.log('── 4. pay back ──');
    transfer('genesis', rob2.pk, hc(250), 'Rob again earns', 'direct', true);
    const tooMuch = await call('POST', rob2, '/api/commons/pay', { amount_c: hc(251) });
    assert(tooMuch.status === 409 && balanceRow(rob2) === 250, `a member pays the Commons only what they hold (${show(tooMuch)})`);
    const part = await call('POST', rob2, '/api/commons/pay', { amount_c: hc(250), debtId: robDebt[0].id });
    assert(part.status === 200 && balanceRow(rob2) === 0 && typeof part.body?.transactionId === 'string' && part.body?.left_c === hc(300) && part.body?.leftAfter_c === hc(50) && part.body?.settled === false
        && debtsOf(robEntry)[0].repaid === 250 && debtsOf(robEntry)[0].status === 'open',
        `Rob pays 250 Beans for the 300-Bean debt: it counts at once, and 50 are left (${show(part)}; ${JSON.stringify(debtsOf(robEntry)[0])})`);
    const short = await call('POST', ada, `/api/names/debts/${robDebt[0].id}/settle`, { transactionId: part.body?.transactionId });
    assert(short.status === 409 && short.body?.code === 'payment_counted' && debtsOf(robEntry)[0].repaid === 250 && debtsOf(robEntry)[0].status === 'open',
        `an admin can't count a payment made for the debt a second time (${show(short)})`);
    transfer('genesis', rob2.pk, hc(50), 'Rob again earns more', 'direct', true);
    const over = await call('POST', rob2, '/api/commons/pay', { amount_c: hc(50.01), debtId: robDebt[0].id });
    assert(over.status === 409 && over.body?.error === 'That debt has only 50 Beans left on it. Pay 50 Beans to settle it.' && balanceRow(rob2) === 50,
        `more than the 50 left is refused, and nothing moves (${show(over)})`);
    const whole = await call('POST', rob2, '/api/commons/pay', { amount_c: hc(50), debtId: robDebt[0].id });
    const memberSettles = await call('POST', rob2, `/api/names/debts/${robDebt[0].id}/settle`, { transactionId: whole.body?.transactionId });
    assert(memberSettles.status === 403, `a member can't mark it settled (${show(memberSettles)})`);
    const settled = debtsOf(robEntry)[0];
    assert(whole.status === 200 && whole.body?.leftAfter_c === 0 && whole.body?.settled === true && settled.status === 'settled' && settled.settled_how === 'pay_back'
        && settled.settle_ref === whole.body?.transactionId && settled.settled_by === 'node' && settled.repaid === 300 && balanceRow(rob2) === 0,
        `the 50 left is paid, and that payment settles the debt itself, named on it (${show(whole)}; ${JSON.stringify(settled)})`);
    const again = await call('POST', ada, `/api/names/debts/${deeDebt[0].id}/settle`, { transactionId: whole.body?.transactionId });
    assert(again.status === 409 && again.body?.code === 'payment_counted' && debtsOf(deeEntry)[0].status === 'open', `the same payment counts toward nothing else (${show(again)})`);
    const nowConfirms = await call('POST', ada, '/api/names/confirmations', { memberPubkey: rob2.pk, entryId: robEntry });
    assert(nowConfirms.status === 201, `and Rob's entry confirms his new key now (${show(nowConfirms)})`);
    assert(nodeTotal() === total, `every Bean is still counted (${nodeTotal()})`);

    // ── 5. work off ────────────────────────────────────────────────────────────────────────────
    console.log('── 5. work off ──');
    const dee2 = makeMember('Dee again');
    const notAdmin = await call('POST', sam, `/api/names/debts/${deeDebt[0].id}/work-off`, { memberPubkey: dee2.pk });
    assert(notAdmin.status === 403, `a member can't start a work-off (${show(notAdmin)})`);
    const workOff = await call('POST', ada, `/api/names/debts/${deeDebt[0].id}/work-off`, { memberPubkey: dee2.pk });
    const flag = debtsOf(deeEntry)[0];
    const exc = db.prepare('SELECT amount_c, frozen FROM known_floor_exceptions WHERE member_pubkey = ?').get(dee2.pk) as any;
    assert(workOff.status === 201 && flag.repaying_pubkey === dee2.pk && exc?.amount_c === 0 && exc?.frozen === 0,
        `Ada confirms Dee's new key to work it off: the repayment flag, and a known floor of 0 (${show(workOff)}; ${JSON.stringify(exc)})`);
    const why = await call('GET', dee2, '/api/commons/repayment');
    assert(why.status === 200 && why.body?.repayment?.amount_c === hc(200) && why.body?.repayment?.left_c === hc(200), `Dee reads why her Beans go to the Commons (${show(why)})`);
    const commonsAtStart = getCommonsBalanceExact();
    transfer('genesis', dee2.pk, hc(120), 'Dee mends a fence', 'direct', true);
    assert(balanceRow(dee2) === 0 && debtsOf(deeEntry)[0].repaid === 120 && debtsOf(deeEntry)[0].status === 'open',
        `120 Beans in: all 120 go to the Commons, 80 left (${balanceRow(dee2)}, ${JSON.stringify(debtsOf(deeEntry)[0])})`);
    const gate = createPost('offer', 'produce', 'Dee mends a gate', 'Repairs', hc(100), 'fixed', dee2.pk)!;
    const gateSale = await call('POST', sam, '/api/marketplace/posts/accept', { postId: gate.id, buyerPublicKey: sam.pk });
    completePostTransaction(gateSale.body?.transaction?.id, sam.pk);
    const done = debtsOf(deeEntry)[0];
    assert(balanceRow(dee2) === 18.5 && done.repaid === 200 && done.status === 'settled' && done.settled_how === 'work_off',
        `a 100-Bean sale through escrow: exactly the 80 left goes, Dee keeps the other 18.5 (after the 1.5 fee), and the record is settled (${balanceRow(dee2)}, ${JSON.stringify(done)})`);
    const repaidRows = (db.prepare(`SELECT COALESCE(SUM(amount_c), 0) t FROM transactions WHERE from_pubkey = ? AND to_pubkey = 'COMMONS_POOL' AND memo = 'Working off a debt to the Commons'`).get(dee2.pk) as any).t;
    assert(repaidRows === hc(200) && getCommonsBalanceExact() - commonsAtStart === hc(201.5), `the Commons got exactly 200 of repayment, plus the sale's 1.5 fee (${repaidRows}, ${getCommonsBalanceExact() - commonsAtStart} hundredths)`);
    transfer('genesis', dee2.pk, hc(30), 'Dee mends a shed', 'direct', true);
    assert(balanceRow(dee2) === 48.5, `and it stops there: the next 30 stay hers (${balanceRow(dee2)})`);
    const cleared = await call('GET', dee2, '/api/commons/repayment');
    assert(cleared.status === 200 && cleared.body?.repayment === null, `the flag cleared (${show(cleared)})`);
    assert(nodeTotal() === total, `every Bean is still counted, the seeding from genesis too (${total} → ${nodeTotal()})`);

    // ── 6. forgiven by a community Decision ────────────────────────────────────────────────────
    console.log('── 6. forgiven ──');
    const kyEntry = makeEntry();
    const ky = await debtor('Ky', 150, kyEntry);
    const kyRemoval = removalProposedFromBefore({ authorPubkey: proposer().pk, title: 'Remove Ky', description: 'Ky left the community owing', subject: ky.pk });
    executeDecision(kyRemoval.id);
    tickDecisions(Date.now() + 8 * DAY);
    const kyDebt = debtsOf(kyEntry)[0];
    assert(kyDebt?.status === 'open' && kyDebt.amount === 150, `setup: Ky's record is open (${JSON.stringify(kyDebt)})`);
    let badSubject = '';
    try { createDecision({ authorPubkey: proposer().pk, title: 'Forgive', description: 'Forgive a settled one', touches: 'pool', effect: 'forgive_debt', subject: robDebt[0].id }); } catch (e: any) { badSubject = e.message; }
    assert(/open debt/.test(badSubject), `a Decision can't forgive a settled debt (${badSubject})`);
    const totalBefore = nodeTotal();
    // Figures the proposer sends are not the record's: the node writes the record's own (sweep B18 T6), which every voter's
    // app words the Decision from.
    const forgive = createDecision({ authorPubkey: proposer().pk, title: 'Forgive Ky', description: 'Ky had a hard year', touches: 'pool', effect: 'forgive_debt', subject: kyDebt.id,
        params: { owed_c: 1, repaid_c: 0, note: 'stray' } });
    assert(JSON.stringify(forgive.params) === JSON.stringify({ owed_c: 15000, repaid_c: 0 }),
        `the Decision carries the record's figures, whatever the proposer sent (${JSON.stringify(forgive.params)})`);
    // Home's Decide card: its row carries the effect and the record's figures, so each voter's app words the title in their
    // own language as Commons → Decide does (core decisionShownTitle; sweep B18 r2); a member's own Decision carries neither.
    const other = createDecision({ authorPubkey: proposer().pk, title: 'Pause Lee\'s credit', description: 'Lee asked for a pause', touches: 'member', effect: 'freeze_credit',
        subject: makeMember('Lee').pk });
    const homeRows = (await call('GET', sam, '/api/home?cards=decide')).body?.cards?.decide?.items as any[] | undefined;
    const forgiveRow = homeRows?.find(r => r.id === forgive.id);
    const otherRow = homeRows?.find(r => r.id === other.id);
    assert(forgiveRow?.effect === 'forgive_debt' && JSON.stringify(forgiveRow.params) === JSON.stringify({ owed_c: 15000, repaid_c: 0 }) && forgiveRow.title === 'Forgive Ky',
        `Home's Decide row for it carries forgive_debt and the record's figures beside the stored title (${JSON.stringify(forgiveRow)})`);
    assert(!!otherRow && otherRow.title === 'Pause Lee\'s credit' && !('effect' in otherRow) && !('params' in otherRow),
        `a Decision in a member's own words carries no effect or params on Home (${JSON.stringify(otherRow)})`);
    db.prepare('DELETE FROM decisions WHERE id = ?').run(other.id); // only for this read: the later steps' Decisions stay as they were
    const ran = executeDecision(forgive.id);
    const kyAfter = debtsOf(kyEntry)[0];
    assert(ran.success && kyAfter.status === 'forgiven' && kyAfter.settled_how === 'forgiven' && kyAfter.settle_ref === forgive.id && kyAfter.amount === 150,
        `the Decision forgives it: the record stays, marked forgiven, naming the Decision (${JSON.stringify(ran)}; ${JSON.stringify(kyAfter)})`);
    assert(nodeTotal() === totalBefore, `nothing moved (${totalBefore} → ${nodeTotal()})`);
    const kyConfirms = await call('POST', ada, '/api/names/confirmations', { memberPubkey: makeMember('Ky again').pk, entryId: kyEntry });
    assert(kyConfirms.status === 201, `and Ky's entry confirms a new key (${show(kyConfirms)})`);

    // ── 8. a repayment is the member's own business ────────────────────────────────────────────
    console.log('── 8. a repayment reaches the member alone ──');
    const vicEntry = makeEntry();
    const vicOld = await debtor('Vic', 300, vicEntry);
    await call('POST', vicOld, '/api/member/purge', { action: 'purge_account' });
    const vicDebt = debtsOf(vicEntry)[0];
    const vic = makeMember('Vic again');
    const vicWork = await call('POST', ada, `/api/names/debts/${vicDebt?.id}/work-off`, { memberPubkey: vic.pk });
    assert(vicDebt?.status === 'open' && vicWork.status === 201, `setup: Vic's new key works off a 300-Bean debt (${show(vicWork)})`);
    const samSock = await socket(sam);
    const vicSock = await socket(vic);
    const anonSock = await socket(null);
    await settle();
    transfer('genesis', vic.pk, hc(120), 'Vic digs a bed', 'direct', true);
    await settle();
    const heard = (s: Sock) => s.events.filter((e) => e?.type === 'debt_repaid' || JSON.stringify(e).includes('Working off a debt'));
    assert(debtsOf(vicEntry)[0].repaid === 120, `setup: 120 Beans in are swept (${JSON.stringify(debtsOf(vicEntry)[0])})`);
    assert(heard(samSock).length === 0, `another member's socket hears nothing of it (${JSON.stringify(heard(samSock))})`);
    assert(heard(anonSock).length === 0, `an unsigned socket hears nothing of it (${JSON.stringify(heard(anonSock))})`);
    assert(vicSock.events.some((e) => e?.type === 'debt_repaid' && e.amount_c === hc(120)), `Vic's own socket hears it (${JSON.stringify(vicSock.events.map((e) => e?.type))})`);
    for (const s of [samSock, vicSock, anonSock]) s.ws.close();

    // ── 9. the sweep runs only for a live confirmation bound to the debt's entry ───────────────
    console.log('── 9. a revoked or unseconded work-off sweeps nothing ──');
    const wrenEntry = makeEntry();
    const wrenOld = await debtor('Wren', 160, wrenEntry);
    await call('POST', wrenOld, '/api/member/purge', { action: 'purge_account' });
    const wrenDebt = debtsOf(wrenEntry)[0];
    const wil = makeMember('Wil');
    const wrong = await call('POST', ada, `/api/names/debts/${wrenDebt?.id}/work-off`, { memberPubkey: wil.pk });
    const revoked = await call('POST', ada, `/api/names/confirmations/${wrong.body?.id}/revoke`);
    assert(wrong.status === 201 && revoked.status === 200, `setup: Ada confirms Wil against Wren's entry to work it off, then revokes it (${show(wrong)}; ${show(revoked)})`);
    transfer('genesis', wil.pk, hc(40), 'Wil weeds a bed', 'direct', true);
    const wilFloor = db.prepare('SELECT amount_c, frozen FROM known_floor_exceptions WHERE member_pubkey = ?').get(wil.pk) as any;
    const wilWhy = await call('GET', wil, '/api/commons/repayment');
    assert(balanceRow(wil) === 40 && debtsOf(wrenEntry)[0].repaid === 0, `40 Beans in after the revoke: Wil keeps all 40, nothing repaid (${balanceRow(wil)}, ${JSON.stringify(debtsOf(wrenEntry)[0])})`);
    assert(debtsOf(wrenEntry)[0].repaying_pubkey === null && !wilFloor && wilWhy.body?.repayment === null,
        `the flag and the 0 floor ended with the confirmation (${JSON.stringify(wilFloor)}; ${show(wilWhy)})`);
    db.prepare(`INSERT INTO node_config (key, value) VALUES ('names_two_admins', 'true') ON CONFLICT(key) DO UPDATE SET value = 'true'`).run();
    const bea = makeMember('Bea');
    grantNodeRole(bea.pk, 'admin', 'SYSTEM');
    db.prepare(`INSERT INTO names_shares (from_pubkey, to_pubkey, head_id, key_ids, trusts, sealed_ring, ring_iv, ring_tag, ephemeral_pubkey, kdf_params, box_digest, header, signature)
                VALUES (?, ?, ?, ?, '', '', '', '', '', '', '', '', '')`).run(ada.pk, bea.pk, KEY_ID, KEY_ID);
    const wren = makeMember('Wren again');
    const right = await call('POST', ada, `/api/names/debts/${wrenDebt?.id}/work-off`, { memberPubkey: wren.pk });
    assert(right.status === 201 && right.body?.status === 'awaiting_second', `the right person can be confirmed to work it off now, awaiting a second admin (${show(right)})`);
    transfer('genesis', wren.pk, hc(40), 'Wren sweeps a path', 'direct', true);
    const early = db.prepare('SELECT amount_c FROM known_floor_exceptions WHERE member_pubkey = ?').get(wren.pk) as any;
    assert(balanceRow(wren) === 40 && debtsOf(wrenEntry)[0].repaid === 0 && !early, `before the second admin agrees, nothing is swept and no 0 floor is set (${balanceRow(wren)}, ${JSON.stringify(early)})`);
    const second = await call('POST', bea, `/api/names/confirmations/${right.body?.id}/second`);
    const live = db.prepare('SELECT amount_c FROM known_floor_exceptions WHERE member_pubkey = ?').get(wren.pk) as any;
    assert(second.status === 200 && live?.amount_c === 0, `Bea seconds it: now the 0 floor (${show(second)}; ${JSON.stringify(live)})`);
    transfer('genesis', wren.pk, hc(10), 'Wren sweeps another path', 'direct', true);
    assert(balanceRow(wren) === 0 && debtsOf(wrenEntry)[0].repaid === 50, `and the sweep: what she holds above 0 goes (${balanceRow(wren)}, ${JSON.stringify(debtsOf(wrenEntry)[0])})`);
    db.prepare(`UPDATE node_config SET value = 'false' WHERE key = 'names_two_admins'`).run();
    assert(nodeTotal() === total, `every Bean is still counted (${nodeTotal()})`);

    // ── 10. a payment settles only the debt it was made for, once ──────────────────────────────
    console.log('── 10. a payment settles the one debt it was made for ──');
    const sweepTx = db.prepare(`SELECT id, amount_c FROM transactions WHERE from_pubkey = ? AND to_pubkey = 'COMMONS_POOL' AND memo = 'Working off a debt to the Commons'`).get(vic.pk) as { id: string; amount_c: number };
    /** What is left on an entry's debt, in Beans (worked out in whole hundredths). */
    const left = (e: string) => beansOf(debtsOf(e)[0].amount_c - debtsOf(e)[0].repaid_c);
    assert(sweepTx?.amount_c === hc(120) && beansOf(sweepTx.amount_c) >= left(wrenEntry), `setup: Vic's debt X swept 120 Beans (${JSON.stringify(sweepTx)}); Wren's debt Y has ${left(wrenEntry)} left`);
    const ySweep = await call('POST', ada, `/api/names/debts/${wrenDebt?.id}/settle`, { transactionId: sweepTx?.id });
    assert(ySweep.status === 400 && ySweep.body?.code === 'not_a_payment' && debtsOf(wrenEntry)[0].status === 'open',
        `X's sweep, already counted as repaid toward X, counts toward nothing of Y (${show(ySweep)})`);
    transfer('genesis', wil.pk, hc(300), 'Wil is paid for a season', 'direct', true);
    const vicLeft = left(vicEntry);
    const forX = await call('POST', wil, '/api/commons/pay', { amount_c: hc(vicLeft), debtId: vicDebt.id });
    assert(forX.status === 200 && forX.body?.settled === true && debtsOf(vicEntry)[0].status === 'settled' && debtsOf(vicEntry)[0].settled_how === 'pay_back'
        && debtsOf(vicEntry)[0].settle_ref === forX.body?.transactionId, `a payment made for X settles X as it is paid (${show(forX)})`);
    const xOnY = await call('POST', ada, `/api/names/debts/${wrenDebt?.id}/settle`, { transactionId: forX.body?.transactionId });
    assert(xOnY.status === 409 && xOnY.body?.code === 'payment_counted' && debtsOf(wrenEntry)[0].status === 'open',
        `and doesn't count toward Y (${show(xOnY)})`);
    const xSettles = await call('POST', ada, `/api/names/debts/${vicDebt.id}/settle`, { transactionId: forX.body?.transactionId });
    assert(xSettles.status === 409 && xSettles.body?.code === 'not_open', `nor toward X again (${show(xSettles)})`);
    const wrenLeft = left(wrenEntry);
    const plain = await call('POST', wil, '/api/commons/pay', { amount_c: hc(150) });
    const plainSettle = await call('POST', ada, `/api/names/debts/${wrenDebt?.id}/settle`, { transactionId: plain.body?.transactionId });
    const wrenAfter = debtsOf(wrenEntry)[0];
    const plainLink = db.prepare('SELECT debt_id, amount_c FROM names_debt_payments WHERE transaction_id = ?').get(plain.body?.transactionId) as { debt_id: string; amount_c: number } | undefined;
    assert(plain.status === 200 && wrenLeft < 150 && plainSettle.status === 200 && wrenAfter.status === 'settled' && wrenAfter.settled_how === 'pay_back' && wrenAfter.settle_ref === plain.body?.transactionId
        && wrenAfter.settled_by === ada.pk && wrenAfter.repaid_c === wrenAfter.amount_c && plainLink?.debt_id === wrenDebt?.id && plainLink?.amount_c === hc(wrenLeft),
        `an admin counts a payment made for no debt toward Y: only the ${wrenLeft} left counts, and it settles Y (${show(plain)}; ${show(plainSettle)}; ${JSON.stringify(plainLink)})`);
    const plainEntry = makeEntry();
    await call('POST', await debtor('Zed', 40, plainEntry), '/api/member/purge', { action: 'purge_account' });
    const plainTwice = await call('POST', ada, `/api/names/debts/${debtsOf(plainEntry)[0]?.id}/settle`, { transactionId: plain.body?.transactionId });
    assert(plainTwice.status === 409 && plainTwice.body?.code === 'payment_counted' && debtsOf(plainEntry)[0].repaid === 0,
        `and that payment counts toward no other debt (${show(plainTwice)})`);
    const settledDebt = await call('POST', wil, '/api/commons/pay', { amount_c: hc(1), debtId: vicDebt.id });
    const noDebt = await call('POST', wil, '/api/commons/pay', { amount_c: hc(1), debtId: 'zz' });
    assert(settledDebt.status === 409 && noDebt.status === 400, `a payment names an open debt or none (${show(settledDebt)}; ${show(noDebt)})`);
    assert(nodeTotal() === total, `every Bean is still counted (${nodeTotal()})`);

    // ── 11. paying back to the cent: whole hundredths ──────────────────────────────────────────
    console.log('── 11. any amount to the cent, in whole hundredths ──');
    const cy = makeMember('Cy', 50);
    for (const beans of [0.29, 1.13, 0.57]) {
        const paid = await call('POST', cy, '/api/commons/pay', { amount_c: hc(beans) });
        assert(paid.status === 200 && paid.body?.amount_c === hc(beans), `Cy pays exactly ${beans} Beans (${show(paid)})`);
    }
    const tooFine = await call('POST', cy, '/api/commons/pay', { amount_c: 29.1 });
    assert(tooFine.status === 400 && tooFine.body?.code === 'amount_c_required' && balanceRow(cy) === 48.01, `a part of a cent (29.1 hundredths, 0.291 Beans) is refused, amount_c_required (${show(tooFine)}, ${balanceRow(cy)})`);
    // Under float Beans a figure within float noise of a cent was paid as that cent. Whole hundredths are integers on the
    // wire: a figure within float noise of one is no whole hundredth, and is refused, never rounded at the door.
    const exactBalance = (who: Id) => (db.prepare('SELECT balance_c FROM accounts WHERE public_key = ?').get(who.pk) as { balance_c: number }).balance_c;
    for (const [amount_c, near] of [[100.00000001, '1 Bean'], [(0.1 + 0.2) * 100, '0.30 Beans']] as [number, string][]) {
        const before = exactBalance(cy);
        const paid = await call('POST', cy, '/api/commons/pay', { amount_c });
        assert(paid.status === 400 && paid.body?.code === 'amount_c_required' && paid.body?.transactionId === undefined && exactBalance(cy) === before,
            `${amount_c} hundredths, within float noise of ${near}, is not whole hundredths: refused, and nothing moves (${show(paid)}; balance ${before} → ${exactBalance(cy)})`);
    }
    const oldKey = await call('POST', cy, '/api/commons/pay', { amount: 1 });
    assert(oldKey.status === 400 && oldKey.body?.code === 'amount_c_required' && oldKey.body?.transactionId === undefined && balanceRow(cy) === 48.01,
        `the old \`amount\` key (an app from before whole hundredths) is refused, amount_c_required, and nothing moves (${show(oldKey)})`);
    const cyEntry = makeEntry();
    await call('POST', await debtor('Cy old', 5, cyEntry), '/api/member/purge', { action: 'purge_account' });
    const cyDebt = debtsOf(cyEntry)[0];
    const forDebt = await call('POST', cy, '/api/commons/pay', { amount_c: hc(2), debtId: cyDebt.id });
    const link = db.prepare('SELECT amount_c FROM names_debt_payments WHERE transaction_id = ?').get(forDebt.body?.transactionId) as { amount_c: number } | undefined;
    assert(forDebt.status === 200 && link?.amount_c === hc(2), `a payment made for a debt is linked as the same whole hundredths (${show(forDebt)}; ${JSON.stringify(link)})`);
    const tooFineStill = await call('POST', cy, '/api/commons/pay', { amount_c: 29.1 });
    assert(tooFineStill.status === 400 && tooFineStill.body?.code === 'amount_c_required', `0.291 Beans is still refused (${show(tooFineStill)})`);

    // ── 12. a sale released by an admin's dispute ruling is swept too; never half a cent ─────────
    console.log('── 12. an escrow dispute released to a repaying seller; the smallest balance ──');
    const zedEntry = makeEntry();
    const zedOld = await debtor('Zed', 50, zedEntry);
    await call('POST', zedOld, '/api/member/purge', { action: 'purge_account' });
    const zedDebt = debtsOf(zedEntry)[0];
    const zed = makeMember('Zed again');
    const zedWork = await call('POST', ada, `/api/names/debts/${zedDebt?.id}/work-off`, { memberPubkey: zed.pk });
    assert(zedWork.status === 201 && zedWork.body?.status === 'confirmed', `setup: Zed's new key works off 50 Beans (${show(zedWork)})`);
    transfer('genesis', sam.pk, hc(100), 'Sam is paid', 'direct', true);
    const table = createPost('offer', 'produce', 'Zed builds a table', 'Furniture', hc(100), 'fixed', zed.pk)!;
    const held = acceptPost(table.id, sam.pk);
    const ruled = resolveEscrowDispute(held!.id, 'release_to_seller', ada.pk, { reason: 'the table came' });
    const zedAfter = debtsOf(zedEntry)[0];
    assert(ruled?.status === 'completed' && zedAfter.repaid === 50 && zedAfter.status === 'settled' && balanceRow(zed) === 48.5,
        `released to Zed by a ruling: the 50 left go to the Commons, Zed keeps 48.5 after the fee (${ruled?.status}, ${balanceRow(zed)}, ${JSON.stringify(zedAfter)})`);
    assert(nodeTotal() === total, `every Bean is still counted (${nodeTotal()})`);
    const qiEntry = makeEntry();
    const qiOld = await debtor('Qi', 40, qiEntry);
    await call('POST', qiOld, '/api/member/purge', { action: 'purge_account' });
    const qi = makeMember('Qi again');
    await call('POST', ada, `/api/names/debts/${debtsOf(qiEntry)[0]?.id}/work-off`, { memberPubkey: qi.pk });
    // Under float Beans a balance of half a cent above 0 could round a sweep past 0. Balances are whole hundredths: the
    // smallest above 0 is 0.01 (planted from genesis, outside transfer's own sweep, so the node still sums the same), and
    // the sweep takes exactly that, leaving exactly 0.
    db.prepare('UPDATE accounts SET balance_c = 1 WHERE public_key = ?').run(qi.pk);
    db.prepare("UPDATE accounts SET balance_c = balance_c - 1 WHERE public_key = 'genesis'").run();
    initStateEngine();
    const swept = sweepRepayment(qi.pk);
    const qiBal = (db.prepare('SELECT balance_c FROM accounts WHERE public_key = ?').get(qi.pk) as any).balance_c;
    assert(swept === 1 && qiBal === 0 && debtsOf(qiEntry)[0].repaid_c === 1, `the smallest balance above 0, 0.01, is swept whole, and never past 0 (${swept}, ${qiBal})`);

    // ── 13. a revoked work-off puts back only the floor it lowered ─────────────────────────────
    console.log('── 13. a revoked work-off puts back only what it lowered ──');
    /** A member's known-floor exception, its amount in Beans for the checks (the row holds whole hundredths, or NULL). */
    const floorOf = (who: Id) => {
        const r = db.prepare('SELECT amount_c, frozen FROM known_floor_exceptions WHERE member_pubkey = ?').get(who.pk) as { amount_c: number | null; frozen: number } | undefined;
        return r && { amount: r.amount_c === null ? null : beansOf(r.amount_c), frozen: r.frozen };
    };
    const floorLog = (who: Id) => db.prepare('SELECT action, old_value, new_value FROM known_floor_log WHERE member_pubkey = ? ORDER BY at, rowid').all(who.pk) as { action: string; old_value: string; new_value: string }[];
    const setFloor = (who: Id, beans: number) => call('POST', null, '/api/local/admin/known-floor/exception', { memberPubkey: who.pk, amount_c: hc(beans) }, owner);
    const twoAdmins = (on: boolean) => db.prepare(`INSERT INTO node_config (key, value) VALUES ('names_two_admins', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(on ? 'true' : 'false');
    const leftOwing = async (name: string, beans: number): Promise<any> => {
        const entry = makeEntry();
        await call('POST', await debtor(name, beans, entry), '/api/member/purge', { action: 'purge_account' });
        return debtsOf(entry)[0];
    };
    const workOffAs = (debt: any, who: Id) => call('POST', ada, `/api/names/debts/${debt?.id}/work-off`, { memberPubkey: who.pk });
    const revoke = (c: Res) => call('POST', ada, `/api/names/confirmations/${c.body?.id}/revoke`);
    // The deciding review's sequence (R1): the floor an older work-off lowered is no business of a later one.
    const niaDebt = await leftOwing('Nia', 30);
    const nia = makeMember('Nia again');
    const nia300 = await setFloor(nia, 300);
    const niaFirst = await workOffAs(niaDebt, nia);
    const niaFirstFloor = floorOf(nia);
    const niaFirstRevoke = await revoke(niaFirst);
    assert(nia300.status === 200 && niaFirst.body?.status === 'confirmed' && niaFirstFloor?.amount === 0 && niaFirstRevoke.status === 200 && floorOf(nia)?.amount === 300,
        `setup: Nia's floor of 300 goes to 0 for a work-off and back to 300 when it is revoked (${show(niaFirst)}; ${JSON.stringify(niaFirstFloor)} → ${JSON.stringify(floorOf(nia))})`);
    const nia0 = await setFloor(nia, 0);
    twoAdmins(true);
    const niaSecond = await workOffAs(niaDebt, nia);
    const niaLogBefore = floorLog(nia).length;
    const niaSecondRevoke = await revoke(niaSecond);
    twoAdmins(false);
    assert(nia0.status === 200 && niaSecond.body?.status === 'awaiting_second' && niaSecondRevoke.status === 200,
        `setup: the owner sets Nia's floor to 0; with two admins, Ada confirms her against the debt again and revokes it before a second (${show(niaSecond)}; ${show(niaSecondRevoke)})`);
    assert(floorOf(nia)?.amount === 0 && floorOf(nia)?.frozen === 0 && floorLog(nia).length === niaLogBefore,
        `that work-off never set a floor, so its revoke puts nothing back: the owner's 0 stands, never the 300 an older work-off lowered (${JSON.stringify(floorOf(nia))}; ${JSON.stringify(floorLog(nia).slice(niaLogBefore))})`);
    // Two work-offs for one member over time (R1b): a 0 kept after a settled work-off is not the next one's to undo.
    const moFirstDebt = await leftOwing('Mo', 10);
    const mo = makeMember('Mo again');
    const moFirst = await workOffAs(moFirstDebt, mo);
    transfer('genesis', mo.pk, hc(10), 'Mo stacks wood', 'direct', true);
    const moFirstRevoke = await revoke(moFirst);
    assert(moFirst.body?.status === 'confirmed' && debtsOf(moFirstDebt.entry_id)[0].settled_how === 'work_off' && moFirstRevoke.status === 200 && floorOf(mo)?.amount === 0,
        `setup: Mo works a 10-Bean debt off; his floor stays 0 once it is settled, and revoking that confirmation leaves it at 0 (${JSON.stringify(debtsOf(moFirstDebt.entry_id)[0])}; ${JSON.stringify(floorOf(mo))})`);
    const moSecondDebt = await leftOwing('Mo two', 20);
    twoAdmins(true);
    const moSecond = await workOffAs(moSecondDebt, mo);
    const moLogBefore = floorLog(mo).length;
    const moSecondRevoke = await revoke(moSecond);
    twoAdmins(false);
    assert(moSecond.body?.status === 'awaiting_second' && moSecondRevoke.status === 200 && floorOf(mo)?.amount === 0 && floorLog(mo).length === moLogBefore,
        `a second work-off revoked before a second admin agreed: Mo's 0 stays, never the community's default from the first work-off (${JSON.stringify(floorOf(mo))}; ${JSON.stringify(floorLog(mo).slice(moLogBefore))})`);
    const mo200 = await setFloor(mo, 200);
    const moThird = await workOffAs(moSecondDebt, mo);
    const moThirdFloor = floorOf(mo);
    const moThirdRevoke = await revoke(moThird);
    const moLast = floorLog(mo).at(-1);
    assert(mo200.status === 200 && moThird.body?.status === 'confirmed' && moThirdFloor?.amount === 0 && moThirdRevoke.status === 200 && floorOf(mo)?.amount === 200
        && moLast?.action === 'exception_restored' && moLast.new_value.startsWith(`${hc(200)} `),
        `the owner sets Mo's floor to 200; a live work-off lowers it to 0, and its revoke puts back exactly the 200 this work-off lowered (${JSON.stringify(moThirdFloor)} → ${JSON.stringify(floorOf(mo))}; ${JSON.stringify(moLast)})`);
    // An admin's exception set during a work-off stands: even a 0, which looks like the work-off's own.
    const otDebt = await leftOwing('Ot', 30);
    const ot = makeMember('Ot again');
    const otWork = await workOffAs(otDebt, ot);
    const otLogWork = floorLog(ot).length;
    const otMid = await setFloor(ot, 0);
    const otLogMid = floorLog(ot).length;
    // The same 0 again is a change that changes nothing (#1631 review r4179579785): no line. The first 0 was a change:
    // it took the floor over from the work-off.
    const otMidAgain = await setFloor(ot, 0);
    const otLogAgain = floorLog(ot).length;
    const otRevoke = await revoke(otWork);
    const otLast = floorLog(ot).at(-1);
    assert(otMid.status === 200 && otLogMid === otLogWork + 1 && otMidAgain.status === 200 && otMidAgain.body?.exception?.amount_c === 0 && otLogAgain === otLogMid,
        `the owner's 0 over the work-off's 0 is a line; the same 0 again is none (${otLogWork} → ${otLogMid}; ${JSON.stringify(floorLog(ot).slice(otLogWork))})`);
    assert(otWork.body?.status === 'confirmed' && otMid.status === 200 && otRevoke.status === 200 && floorOf(ot)?.amount === 0
        && otLast?.action === 'exception_kept' && /admin/.test(otLast.new_value),
        `the owner sets Ot's floor to 0 during his work-off: the revoke keeps the owner's 0, not the default he had before, and the log says why (${JSON.stringify(floorOf(ot))}; ${JSON.stringify(otLast)})`);
    const pipDebt = await leftOwing('Pip', 30);
    const pip = makeMember('Pip again');
    const pip300 = await setFloor(pip, 300);
    const pipWork = await workOffAs(pipDebt, pip);
    const pipMid = await setFloor(pip, 50);
    const pipRevoke = await revoke(pipWork);
    const pipLast = floorLog(pip).at(-1);
    assert(pip300.status === 200 && pipWork.body?.status === 'confirmed' && pipMid.status === 200 && pipRevoke.status === 200 && floorOf(pip)?.amount === 50
        && pipLast?.action === 'exception_kept' && pipLast.new_value.startsWith(`${hc(50)} `),
        `the owner sets Pip's floor to 50 during her work-off: the revoke keeps 50, never back up to her 300, and the log says why (${JSON.stringify(floorOf(pip))}; ${JSON.stringify(pipLast)})`);
    assert(nodeTotal() === total, `every Bean is still counted (${nodeTotal()})`);

    // ── 14. an invite bound to an entry obeys the rule (#1589 × debts) ─────────────────────────
    console.log('── 14. an invite bound to an entry with a debt ──');
    const bindInvite = (entryId: string) => call('POST', ada, `/api/names/entries/${entryId}/invite`, {});
    const redeem = (who: Id, code: string) => call('POST', who, '/api/invite/redeem', { code, publicKey: who.pk, callsign: who.name });
    const redeemTicket = (who: Id, ticketB64: string) => call('POST', who, '/api/invite/redeem-offline', { ticketB64, publicKey: who.pk, callsign: who.name });
    const adaSigns = async (b: Uint8Array) => new Uint8Array(crypto.sign(null, Buffer.from(b), ada.priv));
    const invitesTo = (entryId: string) => db.prepare('SELECT used_by, names_bind_outcome FROM invite_codes WHERE names_entry_id = ? ORDER BY created_at').all(entryId) as { used_by: string | null; names_bind_outcome: string | null }[];
    const usedBy = (who: Id) => db.prepare('SELECT names_entry_id, names_bind_outcome FROM invite_codes WHERE used_by = ?').get(who.pk) as { names_entry_id: string | null; names_bind_outcome: string | null } | undefined;
    const liveEntryOf = (who: Id) => (db.prepare('SELECT entry_id FROM confirmations WHERE member_pubkey = ? AND revoked_at IS NULL').get(who.pk) as { entry_id: string } | undefined)?.entry_id;
    const statusOf = (who: Id) => (db.prepare('SELECT status FROM members WHERE public_key = ?').get(who.pk) as { status: string } | undefined)?.status;
    const inviteCount = () => (db.prepare('SELECT COUNT(*) n FROM invite_codes').get() as any).n as number;

    // (a) Made for an entry with an open debt: refused, as confirmMember refuses, and nothing is written.
    const ivyDebt = await leftOwing('Ivy', 40);
    const invitesBefore = inviteCount();
    const ivyInvite = await bindInvite(ivyDebt?.entry_id);
    assert(ivyDebt?.status === 'open' && ivyInvite.status === 409 && ivyInvite.body?.code === 'open_debt' && ivyInvite.body?.debtId === ivyDebt.id && /40 Beans/.test(ivyInvite.body?.error ?? ''),
        `an invite bound to an entry with an open debt is refused, saying why (${show(ivyInvite)})`);
    assert(inviteCount() === invitesBefore && invitesTo(ivyDebt.entry_id).length === 0, 'and no invite is written');

    // (b) Made while the entry was clean; its person then left owing. The joiner is a member, unconfirmed, never stranded.
    const jonEntry = makeEntry();
    const jonInvite = await bindInvite(jonEntry);
    assert(jonInvite.status === 201 && /^INV-/.test(jonInvite.body?.invite?.code ?? ''), `setup: Ada makes an invite bound to a clean entry (${show(jonInvite)})`);
    await call('POST', await debtor('Jon', 60, jonEntry), '/api/member/purge', { action: 'purge_account' });
    const jonDebt = debtsOf(jonEntry)[0];
    assert(jonDebt?.status === 'open' && jonDebt.amount === 60, `setup: then Jon, confirmed against it, deletes his account at -60 (${JSON.stringify(jonDebt)})`);
    const jon2 = keypair('Jon again');
    const jonJoins = await redeem(jon2, jonInvite.body?.invite?.code);
    assert(jonJoins.status === 200 && jonJoins.body?.success === true && statusOf(jon2) === 'active', `the invite still makes its joiner an active member (${show(jonJoins)}, ${statusOf(jon2)})`);
    assert(!liveEntryOf(jon2) && invitesTo(jonEntry)[0]?.used_by === jon2.pk && invitesTo(jonEntry)[0]?.names_bind_outcome === 'open_debt',
        `but doesn't confirm them, and the invite says why (${JSON.stringify(invitesTo(jonEntry))})`);
    assert(debtsOf(jonEntry)[0].status === 'open' && debtsOf(jonEntry)[0].repaying_pubkey === null, 'the debt stays open, and nobody is working it off');

    // (c) An offline ticket bound to the entry, signed while it was clean, redeemed after a debt opened: the same.
    const kitEntry = makeEntry();
    const kitTicket = await buildInviteTicket(BASE, ada.pk, adaSigns, { namesEntryId: kitEntry });
    await call('POST', await debtor('Kit', 70, kitEntry), '/api/member/purge', { action: 'purge_account' });
    const kitDebt = debtsOf(kitEntry)[0];
    assert(kitDebt?.status === 'open' && kitDebt.amount === 70, `setup: Ada signs a ticket bound to a clean entry; then Kit, confirmed against it, deletes her account at -70 (${JSON.stringify(kitDebt)})`);
    const kit2 = keypair('Kit again');
    const kitJoins = await redeemTicket(kit2, kitTicket);
    assert(kitJoins.status === 200 && kitJoins.body?.success === true && statusOf(kit2) === 'active', `the ticket still makes its joiner an active member (${show(kitJoins)}, ${statusOf(kit2)})`);
    assert(!liveEntryOf(kit2) && usedBy(kit2)?.names_entry_id === kitEntry && usedBy(kit2)?.names_bind_outcome === 'open_debt',
        `but doesn't confirm them, and the ticket's row says why (${JSON.stringify(usedBy(kit2))})`);

    // (d) Once the debt is settled, a bound invite (or ticket) for the entry is made and confirms its joiner.
    transfer('genesis', jon2.pk, hc(60), 'Jon again earns', 'direct', true);
    const jonPays = await call('POST', jon2, '/api/commons/pay', { amount_c: hc(60), debtId: jonDebt.id });
    assert(jonPays.status === 200 && jonPays.body?.settled === true && debtRecordOf(jonDebt.id)?.status === 'settled', `setup: Jon pays the 60 back, and that settles it (${show(jonPays)})`);
    const jonAgain = await bindInvite(jonEntry);
    assert(jonAgain.status === 201 && /^INV-/.test(jonAgain.body?.invite?.code ?? ''), `a new invite bound to the entry is made now (${show(jonAgain)})`);
    const jon3 = keypair('Jon third');
    const jon3Joins = await redeem(jon3, jonAgain.body?.invite?.code);
    assert(jon3Joins.status === 200 && liveEntryOf(jon3) === jonEntry && invitesTo(jonEntry)[1]?.names_bind_outcome === 'confirmed',
        `and redeeming it confirms the joiner against the entry (${show(jon3Joins)}; ${JSON.stringify(invitesTo(jonEntry))})`);
    const kitForgive = createDecision({ authorPubkey: proposer().pk, title: 'Forgive Kit', description: 'Kit had a hard year', touches: 'pool', effect: 'forgive_debt', subject: kitDebt.id });
    assert(executeDecision(kitForgive.id).success && debtsOf(kitEntry)[0].status === 'forgiven', `setup: a Decision forgives Kit's debt (${JSON.stringify(debtsOf(kitEntry)[0])})`);
    const kit3 = keypair('Kit third');
    const kit3Joins = await redeemTicket(kit3, await buildInviteTicket(BASE, ada.pk, adaSigns, { namesEntryId: kitEntry }));
    assert(kit3Joins.status === 200 && liveEntryOf(kit3) === kitEntry && usedBy(kit3)?.names_bind_outcome === 'confirmed',
        `a new ticket bound to the entry confirms its joiner (${show(kit3Joins)}; ${JSON.stringify(usedBy(kit3))})`);
    assert(nodeTotal() === total, `every Bean is still counted (${nodeTotal()})`);

    // ── 15. a stale pay-back link; paying all one holds ────────────────────────────────────────
    console.log('── 15. a stale pay-back link meets what is left; all one holds, to the cent ──');
    const louEntry = makeEntry();
    const louOld = await debtor('Lou', 300, louEntry);
    await call('POST', louOld, '/api/member/purge', { action: 'purge_account' });
    const louDebt = debtsOf(louEntry)[0];
    const lou = makeMember('Lou again');
    const louWork = await call('POST', ada, `/api/names/debts/${louDebt?.id}/work-off`, { memberPubkey: lou.pk });
    transfer('genesis', lou.pk, hc(100), 'Lou digs a drain', 'direct', true);
    const louRevoke = await call('POST', ada, `/api/names/confirmations/${louWork.body?.id}/revoke`);
    transfer('genesis', lou.pk, hc(560), 'Lou is paid for a season', 'direct', true);
    const louWhy = await call('GET', lou, '/api/commons/repayment');
    assert(louWork.status === 201 && louRevoke.status === 200 && debtsOf(louEntry)[0].repaid === 100 && balanceRow(lou) === 560 && louWhy.body?.repayment === null,
        `setup: a 300-Bean debt shared as a link, then 100 worked off and the work-off ended; Lou holds 560 and his app can't see the debt (${JSON.stringify(debtsOf(louEntry)[0])}; ${show(louWhy)})`);
    const louCommons = getCommonsBalanceExact();
    const staleId = hex(16);
    const stale = await call('POST', lou, '/api/commons/pay', { amount_c: hc(300), debtId: louDebt.id, requestId: staleId });
    assert(stale.status === 409 && /^That debt has only 200 Beans left on it\./.test(stale.body?.error ?? '') && balanceRow(lou) === 560 && getCommonsBalanceExact() === louCommons,
        `the link's 300 is refused in plain words with the true 200 left, and nothing moves (${show(stale)}; ${balanceRow(lou)})`);
    const staleRow = db.prepare('SELECT 1 FROM money_requests WHERE payer_pubkey = ? AND request_id = ?').get(lou.pk, staleId);
    const staleAgain = await call('POST', lou, '/api/commons/pay', { amount_c: hc(300), debtId: louDebt.id, requestId: staleId });
    assert(!staleRow && staleAgain.status === 409 && staleAgain.body?.error === stale.body?.error && balanceRow(lou) === 560,
        `a refusal records nothing: the same id sent again is refused again, in the same words (${show(staleAgain)})`);
    const linkCount = () => (db.prepare('SELECT COUNT(*) n FROM names_debt_payments WHERE debt_id = ?').get(louDebt.id) as any).n as number;
    assert(linkCount() === 0, 'and no payment is linked to the debt');
    const louPays = await call('POST', lou, '/api/commons/pay', { amount_c: hc(200), debtId: louDebt.id, requestId: hex(16) });
    const louSettled = debtsOf(louEntry)[0];
    assert(louPays.status === 200 && louPays.body?.left_c === hc(200) && louPays.body?.settled === true && balanceRow(lou) === 360 && louSettled.settled_how === 'pay_back' && louSettled.status === 'settled' && louSettled.repaid === 300,
        `200, what is left, is paid and settles the debt: Lou keeps 360 (${show(louPays)}; ${JSON.stringify(louSettled)})`);
    // Under float Beans decay left fractions of a cent, and getBalance rounded: 4.996 was shown as 5. A balance is whole
    // hundredths now (a circulation charge is truncated once), so what is shown is what is held: Ivy holds exactly 4.99.
    // The check before the transaction tests what ledger.moveToCommons tests inside it, so 5 is refused there, in plain
    // words, and all 4.99 she holds is paid, leaving exactly 0.
    const ivy = makeMember('Ivy');
    transfer('genesis', ivy.pk, hc(4.99), 'Ivy is paid', 'direct', true);
    const ivyShown = await call('GET', ivy, `/api/ledger/balance/${ivy.pk}`);
    const ivyAll = await call('POST', ivy, '/api/commons/pay', { amount_c: hc(5) });
    assert(ivyShown.body?.balance_c === hc(4.99) && ivyAll.status === 409 && ivyAll.body?.error === 'You hold 4.99 Beans: you can pay the Commons only what you hold.',
        `holding 4.99 (shown as exactly ${ivyShown.body?.balance_c} hundredths), paying 5 is refused before the transaction, saying 4.99 (${show(ivyAll)})`);
    const ivyHeld = await call('POST', ivy, '/api/commons/pay', { amount_c: hc(4.99) });
    assert(ivyHeld.status === 200 && balanceRow(ivy) === 0, `4.99, all she holds, is paid: exactly 0 left (${show(ivyHeld)}; ${balanceRow(ivy)})`);
    assert(nodeTotal() === total, `every Bean is still counted (${nodeTotal()})`);

    // ── 16. a debt is paid once ────────────────────────────────────────────────────────────────
    console.log('── 16. a debt is paid once: what a payment for it pays counts at once ──');
    const linksTo = (debtId: string) => (db.prepare('SELECT COUNT(*) n FROM names_debt_payments WHERE debt_id = ?').get(debtId) as any).n as number;
    const requestRow = (who: Id, id: string) => db.prepare('SELECT 1 FROM money_requests WHERE payer_pubkey = ? AND request_id = ?').get(who.pk, id);
    const leftDebt = async (name: string, beans: number) => {
        const entry = makeEntry();
        await call('POST', await debtor(name, beans, entry), '/api/member/purge', { action: 'purge_account' });
        return debtsOf(entry)[0];
    };
    /** The debt's record, with its figures in Beans for the checks too (debtView). */
    const recordOf = (id: string) => debtView(debtRecordOf(id)!);
    // (a) one after the other, a replay, another member, and the admin's settle
    const maxDebt = await leftDebt('Max', 200);
    const moe = makeMember('Moe', 1000);
    const payOnceCommons = getCommonsBalanceExact();
    const firstId = hex(16);
    const payOnce1 = await call('POST', moe, '/api/commons/pay', { amount_c: hc(200), debtId: maxDebt.id, requestId: firstId });
    assert(maxDebt?.status === 'open' && payOnce1.status === 200 && payOnce1.body?.left_c === hc(200) && payOnce1.body?.leftAfter_c === 0 && payOnce1.body?.settled === true && balanceRow(moe) === 800
        && recordOf(maxDebt.id).status === 'settled' && recordOf(maxDebt.id).settle_ref === payOnce1.body?.transactionId && recordOf(maxDebt.id).repaid === 200,
        `Moe pays the 200 left on a 200-Bean debt, and that settles it (${show(payOnce1)})`);
    const secondId = hex(16);
    const payOnce2 = await call('POST', moe, '/api/commons/pay', { amount_c: hc(200), debtId: maxDebt.id, requestId: secondId });
    assert(payOnce2.status === 409 && payOnce2.body?.error === 'That debt is settled already.', `a second 200 is refused: nothing is left (${show(payOnce2)})`);
    assert(balanceRow(moe) === 800 && getCommonsBalanceExact() - payOnceCommons === hc(200) && linksTo(maxDebt.id) === 1 && !requestRow(moe, secondId),
        `and nothing moves: Moe holds 800, the Commons has the one 200, one payment is linked, and the refusal records nothing (${balanceRow(moe)})`);
    const payOnceSmall = await call('POST', moe, '/api/commons/pay', { amount_c: hc(0.01), debtId: maxDebt.id, requestId: hex(16) });
    assert(payOnceSmall.status === 409 && payOnceSmall.body?.error === payOnce2.body?.error && balanceRow(moe) === 800, `so is a cent (${show(payOnceSmall)})`);
    const payOnceReplay = await call('POST', moe, '/api/commons/pay', { amount_c: hc(200), debtId: maxDebt.id, requestId: firstId });
    assert(payOnceReplay.status === 200 && JSON.stringify(payOnceReplay.body) === JSON.stringify(payOnce1.body) && balanceRow(moe) === 800,
        `the first payment's id sent again gets its first answer, and pays nothing (${show(payOnceReplay)})`);
    const pat = makeMember('Pat', 500);
    const patPays = await call('POST', pat, '/api/commons/pay', { amount_c: hc(200), debtId: maxDebt.id, requestId: hex(16) });
    assert(patPays.status === 409 && patPays.body?.error === 'That debt is settled already.' && balanceRow(pat) === 500,
        `another member's payment is refused too, and Pat's Beans don't move (${show(patPays)})`);
    const maxSettled = await call('POST', ada, `/api/names/debts/${maxDebt.id}/settle`, { transactionId: payOnce1.body?.transactionId });
    assert(maxSettled.status === 409 && maxSettled.body?.code === 'not_open' && recordOf(maxDebt.id).repaid === 200,
        `the admin can't settle it again with the payment that settled it (${show(maxSettled)})`);
    // (b) two, then five, sent at once: one is paid, every other is refused
    for (const n of [2, 5]) {
        const debt = await leftDebt(`Nat${n}`, 200);
        const payer = makeMember(`Ola${n}`, 1000);
        const commons = getCommonsBalanceExact();
        const answers = await Promise.all(Array.from({ length: n }, () => call('POST', payer, '/api/commons/pay', { amount_c: hc(200), debtId: debt.id, requestId: hex(16) })));
        const paid = answers.filter((a) => a.status === 200);
        const refused = answers.filter((a) => a.status === 409);
        assert(paid.length === 1 && refused.length === n - 1 && refused.every((a) => a.body?.error === 'That debt is settled already.'),
            `${n} payments of 200 sent at once: one is paid, ${n - 1} refused (${answers.map(show).join('; ')})`);
        assert(balanceRow(payer) === 800 && getCommonsBalanceExact() - commons === hc(200) && linksTo(debt.id) === 1 && recordOf(debt.id).repaid === 200
            && recordOf(debt.id).settle_ref === paid[0]?.body?.transactionId
            && (db.prepare('SELECT COUNT(*) n FROM money_requests WHERE payer_pubkey = ?').get(payer.pk) as any).n === 1,
            `and 200 moved once, one payment is linked and settled it, one request is recorded (${balanceRow(payer)})`);
    }
    // (c) payments that don't cover what is left count too: 150 + 150 settles a 300-Bean debt
    const quinDebt = await leftDebt('Quin', 300);
    const rae = makeMember('Rae', 1000);
    const part1 = await call('POST', rae, '/api/commons/pay', { amount_c: hc(150), debtId: quinDebt.id, requestId: hex(16) });
    assert(part1.status === 200 && part1.body?.left_c === hc(300) && part1.body?.leftAfter_c === hc(150) && part1.body?.settled === false && recordOf(quinDebt.id).repaid === 150 && recordOf(quinDebt.id).status === 'open',
        `150 on a 300-Bean debt counts at once: 150 left (${show(part1)})`);
    const raeOver = await call('POST', rae, '/api/commons/pay', { amount_c: hc(200), debtId: quinDebt.id, requestId: hex(16) });
    assert(raeOver.status === 409 && raeOver.body?.error === 'That debt has only 150 Beans left on it. Pay 150 Beans to settle it.' && balanceRow(rae) === 850,
        `200 is more than the 150 left: refused, nothing moves (${show(raeOver)})`);
    const part2 = await call('POST', rae, '/api/commons/pay', { amount_c: hc(150), debtId: quinDebt.id, requestId: hex(16) });
    assert(part2.status === 200 && part2.body?.left_c === hc(150) && part2.body?.settled === true && recordOf(quinDebt.id).status === 'settled' && recordOf(quinDebt.id).settle_ref === part2.body?.transactionId
        && recordOf(quinDebt.id).repaid === 300 && balanceRow(rae) === 700, `the second 150 settles it: Rae paid 300, what was owed (${show(part2)})`);
    const raeMore = await call('POST', rae, '/api/commons/pay', { amount_c: hc(1), debtId: quinDebt.id, requestId: hex(16) });
    assert(raeMore.status === 409 && raeMore.body?.error === 'That debt is settled already.' && balanceRow(rae) === 700, `and once settled, nothing more is taken (${show(raeMore)})`);
    // (d) five partial payments sent at once never take repaid past the amount
    const uteDebt = await leftDebt('Ute', 300);
    const uma = makeMember('Uma', 1000);
    const una5 = await Promise.all(Array.from({ length: 5 }, () => call('POST', uma, '/api/commons/pay', { amount_c: hc(100), debtId: uteDebt.id, requestId: hex(16) })));
    assert(una5.filter((a) => a.status === 200).length === 3 && una5.filter((a) => a.status === 409).length === 2 && recordOf(uteDebt.id).repaid === 300
        && recordOf(uteDebt.id).status === 'settled' && balanceRow(uma) === 700 && linksTo(uteDebt.id) === 3,
        `5 payments of 100 at once on a 300-Bean debt: 3 are paid, 2 refused, and 300 is repaid (${una5.map(show).join('; ')})`);
    assert(nodeTotal() === total, `every Bean is still counted (${nodeTotal()})`);

    // ── 17. a payment and a work-off, or a forgiveness, read the same repaid (confirmation 3) ──
    console.log('── 17. a payment, a work-off and a forgiveness read the same repaid ──');
    const workOffOf = async (debtId: string, member: Id) => call('POST', ada, `/api/names/debts/${debtId}/work-off`, { memberPubkey: member.pk });
    // Whole hundredths, exact, as nodeTotal is (under float Beans this was the unrounded sum, beside a rounded nodeTotal).
    const exactTotal = () => (db.prepare(`SELECT COALESCE(SUM(balance_c), 0) t FROM accounts WHERE public_key != 'COMMONS_POOL'`).get() as any).t + getCommonsBalanceExact();
    const total17 = exactTotal();
    // (a) working it off, then paying it back: the next receipt sweeps nothing
    const wrkDebt = await leftDebt('Wrk old', 200);
    const wrk = makeMember('Wrk', 510);
    const wrkWork = await workOffOf(wrkDebt.id, wrk);
    const wrkCommons = getCommonsBalanceExact();
    const wrkPays = await call('POST', wrk, '/api/commons/pay', { amount_c: hc(200), debtId: wrkDebt.id, requestId: hex(16) });
    transfer('genesis', wrk.pk, hc(10), 'Wrk is paid 10', 'direct', true);
    const wrkAfter = recordOf(wrkDebt.id);
    assert(wrkWork.status === 201 && wrkPays.status === 200 && wrkPays.body?.settled === true && wrkAfter.status === 'settled' && wrkAfter.settled_how === 'pay_back' && wrkAfter.repaid === 200
        && balanceRow(wrk) === 320 && getCommonsBalanceExact() - wrkCommons === hc(200),
        `work-off, then Wrk pays the 200: settled by the payment, and the next 10 received stays Wrk's (510 → ${balanceRow(wrk)}; ${JSON.stringify(wrkAfter)})`);
    // (b) paid in part, then a work-off: the sweep takes only what is left
    const pbDebt = await leftDebt('Pb old', 200);
    const pb = makeMember('Pb', 150);
    const pbPays = await call('POST', pb, '/api/commons/pay', { amount_c: hc(150), debtId: pbDebt.id, requestId: hex(16) });
    const pbWork = await workOffOf(pbDebt.id, pb);
    transfer('genesis', pb.pk, hc(100), 'Pb is paid 100', 'direct', true);
    const pbAfter = recordOf(pbDebt.id);
    assert(pbPays.status === 200 && pbWork.status === 201 && pbAfter.status === 'settled' && pbAfter.settled_how === 'work_off' && pbAfter.repaid === 200 && balanceRow(pb) === 50,
        `150 paid, then a work-off: of the next 100 received only the 50 left is swept (Pb holds ${balanceRow(pb)}; ${JSON.stringify(pbAfter)})`);
    // (c) paid in full: no work-off can start
    const pcDebt = await leftDebt('Pc old', 200);
    const pc = makeMember('Pc', 300);
    const pcPays = await call('POST', pc, '/api/commons/pay', { amount_c: hc(200), debtId: pcDebt.id, requestId: hex(16) });
    const pcWork = await workOffOf(pcDebt.id, pc);
    transfer('genesis', pc.pk, hc(10), 'Pc is paid 10', 'direct', true);
    assert(pcPays.status === 200 && pcWork.status === 409 && recordOf(pcDebt.id).repaid === 200 && balanceRow(pc) === 110,
        `paid in full, then a work-off is refused, and the next 10 received stays Pc's (${show(pcWork)}; ${balanceRow(pc)})`);
    // (d) paid in part, then forgiven: what is left is forgiven, and what was paid stays recorded
    const pdDebt = await leftDebt('Pd old', 200);
    const pd = makeMember('Pd', 500);
    const pdPays = await call('POST', pd, '/api/commons/pay', { amount_c: hc(80), debtId: pdDebt.id, requestId: hex(16) });
    const pdForgive = createDecision({ authorPubkey: proposer().pk, title: 'Forgive Pd', description: 'The rest of it', touches: 'pool', effect: 'forgive_debt', subject: pdDebt.id });
    const pdRan = executeDecision(pdForgive.id);
    const pdAfter = recordOf(pdDebt.id);
    const pdAgain = await call('POST', pd, '/api/commons/pay', { amount_c: hc(120), debtId: pdDebt.id, requestId: hex(16) });
    const pdSettle = await call('POST', ada, `/api/names/debts/${pdDebt.id}/settle`, { transactionId: pdPays.body?.transactionId });
    assert(pdPays.status === 200 && pdRan.success && pdAfter.status === 'forgiven' && pdAfter.repaid === 80 && pdAgain.status === 409 && pdAgain.body?.error === 'That debt is forgiven already.'
        && pdSettle.status === 409 && balanceRow(pd) === 420,
        `80 paid, then forgiven: 80 stays recorded as repaid, the 120 left is forgiven, and Pd paid 80, never more (${JSON.stringify(pdAfter)}; ${show(pdAgain)}; ${balanceRow(pd)})`);
    // (e) confirmation 4: the work-off banner's Pay the Commons pays with the code the repayment answer carries (both apps
    // fill it in from it), so a payment made there comes off the debt, and the next receipt sweeps nothing
    const peDebt = await leftDebt('Pe old', 200);
    const pe = makeMember('Pe', 510);
    const peWork = await workOffOf(peDebt.id, pe);
    const peWhy = await call('GET', pe, '/api/commons/repayment');
    const notPe = await call('GET', sam, '/api/commons/repayment');
    const peCode = peWhy.body?.repayment?.debtId;
    assert(peWork.status === 201 && peWhy.status === 200 && peCode === peDebt.id && notPe.status === 200 && notPe.body?.repayment === null,
        `Pe reads her own debt's code in her repayment; another member reads none (${show(peWhy)}; ${show(notPe)})`);
    const peCommons = getCommonsBalanceExact();
    const pePays = await call('POST', pe, '/api/commons/pay', { amount_c: hc(200), ...(peCode ? { debtId: peCode } : {}), requestId: hex(16) });
    const peMid = recordOf(peDebt.id);
    transfer('genesis', pe.pk, hc(10), 'Pe is paid 10', 'direct', true);
    const peAfter = recordOf(peDebt.id);
    assert(pePays.status === 200 && pePays.body?.settled === true && peMid.repaid === 200 && peAfter.status === 'settled' && peAfter.settled_how === 'pay_back'
        && balanceRow(pe) === 320 && getCommonsBalanceExact() - peCommons === hc(200),
        `Pe pays 200 from the banner with that code: it comes off the debt at once, the next 10 received stays hers, and 200 was paid once (510 → ${balanceRow(pe)}; ${JSON.stringify(peAfter)})`);
    assert(exactTotal() === total17, `every Bean is still counted, exactly (${total17} → ${exactTotal()} hundredths)`);

    // ── 7. the 3-year sweep ────────────────────────────────────────────────────────────────────
    console.log('── 7. the 3-year sweep ──');
    const count = () => (db.prepare('SELECT COUNT(*) n FROM names_debts').get() as any).n as number;
    const kept = count();
    assert(sweepExpiredDebts(Date.now() + DEBT_RECORD_KEPT_MS - DAY) === 0 && count() === kept, `a day short of 3 years, every record stays (${kept})`);
    const ids = (db.prepare('SELECT id FROM names_debts').all() as { id: string }[]).map((r) => r.id);
    const gone = sweepExpiredDebts(Date.now() + DEBT_RECORD_KEPT_MS + DAY);
    const tombs = db.prepare(`SELECT COUNT(*) n FROM tombstones WHERE table_name = 'names_debts'`).get() as any;
    assert(gone === kept && count() === 0 && tombs.n === ids.length, `past 3 years every record goes, each with a tombstone for a standby (${gone}, ${tombs.n})`);

    console.log(`\n${passed}/${run} passed`);
    process.exit(process.exitCode ?? 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
