/**
 * A standing deal's next period and the status of the two who make it (Marty, 6 Dec 2026, from the #3427 deciding review).
 *
 * THE RULE, one invariant on both sides: a scheduled period never holds or pays Beans to a payee whose account is paused
 * ('disabled') or removed ('pruned'); the standing deal ends, 'account_closed', with the same notice on a Need as on an
 * Offer. A 'suspended' payee is paid as agreed, as before: today only a re-key code writes 'suspended' (the old key it holds
 * while an admin helps a member back in), and the key move then carries the account and the deal on to the new key. The
 * payer's own status is checked as it was, and stays so: paused or removed ends it; a 'suspended' payer's period is refused
 * by the transfer itself (state-engine assertMemberActive, "Account is suspended or disabled"), rolled back with nothing
 * moved, and tried again on the next tick.
 *
 * Before: a Need's period read no payee status at all (escrow.ts requestHoldChecks skipped the payee when `scheduled`), so a
 * helper paused or removed after the first week was paid every week after; on an Offer the same case already ended the deal
 * 'account_closed'.
 *
 * THE TABLE: payer state × payee state (active, suspended, disabled, pruned) × side (Offer, Need), 32 standing deals, each
 * started with both active, its first week paid, then the states set and the tick run at the second week's start. Each
 * asserts whether the week was paid (its row, both balances), the phase and the end code, the notices both get, that an
 * ended Need's notices are word for word an ended Offer's, and that the ledger audit stays at 0 drift with the node's total 0.
 *
 * Then the reviewer's case as it happens: a Need's standing deal, the helper paused through the real pause after week 1;
 * week 2 holds nothing and the deal ends 'account_closed'. And a payee whose old key a re-key code holds, on each side:
 * week 2 is paid to the held key, the key move carries the Beans and the deal to the new key, and week 3 is paid there.
 *
 * Over real HTTP with real signatures for the starts; the node's minute tick as the main server runs it, with a pinned `now`.
 *
 * Run: SERVER_SUITES_ONLY=test-standing-payee-status TEST_ALL_JOBS=2 node scripts/run-server-suites.mjs
 */

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
delete process.env.CF_RECORD_NAME;
delete process.env.ENFORCE_READ_AUTH;
delete process.env.ENFORCE_WS_AUTH;
delete process.env.NODE_PROFILE;

import crypto from 'node:crypto';
import { initTls } from './services/tls.js';
import { wrapCreatePost } from './post-test-helper.js';
import * as se from './state-engine.js';
import { initStateEngine, transfer, createPost as rawCreatePost, getCommonsBalanceExact, runLedgerAudit } from './state-engine.js';
import { startHttpsServer } from './https-server.js';
import { resetGatewayRateLimit } from './gateway-rate-limit.js';
import { db } from './db/db.js';
import { setMemberPhoto } from '@beanpool/engine';
import { feeOf, periodEnd, standingAuthorisationText } from '@beanpool/core';
import { signRequest, SIGNED_FOR_HEADER, signedForHost } from './signed-request-test-helper.js';
const createPost = wrapCreatePost(rawCreatePost);

let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else { console.error(`✗ FAIL: ${msg}`); }
}

const AVATAR = 'data:image/png;base64,iVBORw0KGgo=';
const WEEK_BEANS = 20;
let BASE = '';
let HOST = '';
type Id = { pk: string; priv: crypto.KeyObject; name: string };
type Res = { status: number; body: any };
const show = (r: Res) => `${r.status} ${JSON.stringify(r.body)?.slice(0, 200)}`;
const hc = (beans: number) => Math.round(beans * 100);

let made = 0;
function makeMember(name: string, beans: number): Id {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const id = { pk: (publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex'), priv: privateKey, name: `${name}${++made}` };
    db.prepare(`INSERT INTO members (public_key, callsign, joined_at, invited_by, invite_code, status, is_treasury)
                VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'genesis', 'TEST', 'active', 0)`).run(id.pk, id.name);
    setMemberPhoto(db, id.pk, AVATAR);
    db.prepare(`INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, 0)`).run(id.pk);
    if (beans > 0) transfer('genesis', id.pk, hc(beans), `seed ${id.name}`, 'direct', true);
    // Every member has listed an Offer of their own (the contribution rule).
    createPost('offer', 'general', `${id.name}'s jam`, 'A jar of plum jam', 500, 'fixed', id.pk);
    return id;
}

async function post(id: Id, path: string, body: Record<string, unknown>): Promise<Res> {
    resetGatewayRateLimit();
    const bodyString = JSON.stringify(body);
    const ts = Date.now();
    const nonce = crypto.randomBytes(16).toString('hex');
    const res = await fetch(`${BASE}${path}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Public-Key': id.pk,
            'X-Signature': signRequest(id.priv, { method: 'POST', path, timestamp: ts, nonce, body: bodyString }),
            [SIGNED_FOR_HEADER]: signedForHost(),
            'X-Timestamp': String(ts),
            'X-Nonce': nonce,
        },
        body: bodyString,
    });
    let json: any; try { json = await res.json(); } catch { /* empty */ }
    return { status: res.status, body: json };
}

/** A weekly standing authorisation, as an app signs one (@beanpool/core signStandingAuthorisation): 0xFF, then the text. */
function authorise(signer: Id, postId: string, payee: string): { id: string; startsAt: string; standing: Record<string, unknown> } {
    const id = crypto.randomUUID();
    const startsAt = new Date().toISOString();
    const payload = standingAuthorisationText({
        host: HOST, standingId: id, listingId: postId, payee, beansPerPeriod_c: hc(WEEK_BEANS), unit: 'week', maxPeriods: null, startsAt,
        nonce: crypto.randomBytes(12).toString('hex'),
    });
    const signature = crypto.sign(null, Buffer.concat([Buffer.from([0xff]), Buffer.from(payload, 'utf-8')]), signer.priv).toString('base64');
    return { id, startsAt, standing: { authorisation: { payload, signature }, untilStopped: true, startsAt } };
}

const standingRow = (id: string) => db.prepare('SELECT * FROM standing_deals WHERE id = ?').get(id) as any;
const periodRows = (id: string) => db.prepare('SELECT * FROM marketplace_transactions WHERE standing_id = ? ORDER BY period_no').all(id) as any[];
const bal = (pk: string) => (db.prepare('SELECT balance_c FROM accounts WHERE public_key = ?').get(pk) as { balance_c: number } | undefined)?.balance_c ?? 0;
const payRows = (id: string) => (db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE auth_payload LIKE ?').get(`standing:${id}:%`) as { n: number }).n;
/** The notices a member keeps about one standing deal, as "kind/reason: body". */
const keptAbout = (pk: string, standingId: string) => (db.prepare('SELECT body, data FROM moderation_notices WHERE recipient = ? ORDER BY created_at, rowid').all(pk) as { body: string; data: string }[])
    .map(r => { try { return { body: r.body, d: JSON.parse(r.data) }; } catch { return { body: r.body, d: {} as any }; } })
    .filter(r => r.d.standing === standingId).map(r => `${r.d.kind}/${r.d.reason ?? ''}: ${r.body}`);
function nodeTotal(): number {
    const accounts = (db.prepare(`SELECT COALESCE(SUM(balance_c), 0) t FROM accounts WHERE public_key != 'COMMONS_POOL'`).get() as any).t;
    return accounts + getCommonsBalanceExact();
}
function assertConserved(step: string): void {
    const audit = runLedgerAudit();
    assert(audit.ok && audit.drift === 0 && nodeTotal() === 0, `${step}: the ledger audit holds (audit ${audit.ok ? 'ok' : 'FAILED'}, drift ${audit.drift}, total ${nodeTotal()})`);
}
const tick = (now: number) => (se as any).runStandingDeals(now, (h: any) => h) as { paid: number; short: number; ended: number };

const STATES = ['active', 'suspended', 'disabled', 'pruned'] as const;
type State = typeof STATES[number];
type Side = 'Offer' | 'Need';

/**
 * A state as the node writes it: 'suspended' as a report's suspension from before the pause left it (and as a re-key code
 * leaves the old key); 'disabled' as the pause writes it (setUserStatusRow); 'pruned' the status alone (adminPruneUser
 * also ends the member's standing deals itself, endStandingDealsOf, so the tick never meets one: this is the tick's own
 * guard, for a removed account it meets however it got there).
 */
function setState(who: Id, s: State): void {
    if (s === 'active') return;
    if (s === 'suspended') db.prepare(`UPDATE members SET status = 'suspended' WHERE public_key = ?`).run(who.pk);
    else se.adminSetUserStatus(who.pk, s);
}

/** A weekly standing deal on `side`, started with both active, its first week paid at once. */
async function startDeal(side: Side, payer: Id, payee: Id, title: string): Promise<{ id: string; startsAt: string; postId: string } | null> {
    if (side === 'Offer') {
        const listing = createPost('offer', 'services', title, 'Two hours each week', hc(WEEK_BEANS), 'weekly', payee.pk, undefined, undefined, undefined, true) as any;
        const a = authorise(payer, listing.id, payee.pk);
        const r = await post(payer, '/api/marketplace/posts/accept', { postId: listing.id, buyerPublicKey: payer.pk, standing: a.standing });
        if (r.status !== 200 || r.body?.transaction?.standingId !== a.id) { console.error(`  the Offer's start: ${show(r)}`); return null; }
        return { id: a.id, startsAt: a.startsAt, postId: listing.id };
    }
    const listing = createPost('need', 'services', title, 'Two hours each week', hc(WEEK_BEANS), 'weekly', payer.pk, undefined, undefined, undefined, true) as any;
    const asked = await post(payee, '/api/marketplace/posts/request', { postId: listing.id, buyerPublicKey: payee.pk, hours: 1 });
    if (asked.status !== 200) { console.error(`  the helper's ask: ${show(asked)}`); return null; }
    const a = authorise(payer, listing.id, payee.pk);
    const r = await post(payer, '/api/marketplace/transactions/approve', { transactionId: asked.body?.transaction?.id, authorPublicKey: payer.pk, standing: a.standing });
    if (r.status !== 200 || r.body?.transaction?.standingId !== a.id) { console.error(`  the Need's start: ${show(r)}`); return null; }
    return { id: a.id, startsAt: a.startsAt, postId: listing.id };
}

const closed = (s: State) => s === 'disabled' || s === 'pruned';
type Outcome = 'paid' | 'ended account_closed' | 'payer refused';
/** The rule: what a week does for these two states. A suspended payee is paid, as before. */
function expected(payerState: State, payeeState: State): Outcome {
    if (closed(payerState) || closed(payeeState)) return 'ended account_closed';
    // As before this change: the transfer refuses a suspended payer, nothing moves, and the next tick tries again.
    if (payerState === 'suspended') return 'payer refused';
    return 'paid';
}

async function main(): Promise<void> {
    console.log('\nA standing deal\'s next period, by the status of its payer and its payee\n');
    await initTls();
    initStateEngine();
    BASE = `https://localhost:${await startHttpsServer(0)}`;
    HOST = new URL(BASE).hostname;
    const share = hc(WEEK_BEANS) - feeOf(hc(WEEK_BEANS));

    // ── The table ──────────────────────────────────────────────────────────────────────────────────────────────────────
    /** The notices an ended deal left both sides, per state pair and side, to hold a Need's to an Offer's. */
    const endNotices = new Map<string, { payer: string[]; payee: string[] }>();
    for (const side of ['Offer', 'Need'] as Side[]) {
        console.log(`── ${side}s ──`);
        for (const payerState of STATES) {
            for (const payeeState of STATES) {
                const cell = `${side}, payer ${payerState}, payee ${payeeState}`;
                const payer = makeMember('Payer', 200);
                const payee = makeMember('Payee', 0);
                // The same title on both sides, so an ended Need's notice reads word for word as an ended Offer's.
                const title = `Garden help ${payerState} ${payeeState}`;
                const deal = await startDeal(side, payer, payee, title);
                assert(!!deal && periodRows(deal.id).length === 1 && standingRow(deal.id)?.phase === 'paid', `${cell}: started with both active, week 1 paid`);
                if (!deal) continue;
                setState(payer, payerState);
                setState(payee, payeeState);
                const status = (pk: string) => (db.prepare('SELECT status FROM members WHERE public_key = ?').get(pk) as { status: string }).status;
                assert(status(payer.pk) === payerState && status(payee.pk) === payeeState, `${cell}: the states are set (${status(payer.pk)}, ${status(payee.pk)})`);
                const before = { payer: bal(payer.pk), payee: bal(payee.pk), commons: getCommonsBalanceExact(), pays: payRows(deal.id) };
                tick(Date.parse(periodEnd(deal.startsAt, 'week', 1)) + 1000);
                const sd = standingRow(deal.id);
                const rows = periodRows(deal.id);
                const moved = { payer: bal(payer.pk) - before.payer, payee: bal(payee.pk) - before.payee, commons: getCommonsBalanceExact() - before.commons, pays: payRows(deal.id) - before.pays };
                const want = expected(payerState, payeeState);
                const at = `(${sd.phase}/${sd.ended_reason ?? '-'}, ${sd.periods_done} done, ${rows.length} rows, payer ${moved.payer}, payee ${moved.payee})`;
                if (want === 'paid') {
                    assert(sd.phase === 'paid' && sd.ended_reason === null && rows.length === 2 && rows[1].period_no === 2 && moved.pays === 1
                        && moved.payer === -hc(WEEK_BEANS) && moved.payee === share && moved.commons === feeOf(hc(WEEK_BEANS)),
                        `${cell}: week 2 is paid, as agreed ${at}`);
                    const ends = [...keptAbout(payer.pk, deal.id), ...keptAbout(payee.pk, deal.id)].filter(n => n.startsWith('standing_ended/'));
                    assert(ends.length === 0, `${cell}: nothing ends, and nobody is told it did (${JSON.stringify(ends)})`);
                } else {
                    assert(rows.length === 1 && moved.pays === 0 && moved.payer === 0 && moved.payee === 0 && moved.commons === 0,
                        `${cell}: week 2 holds and pays nothing ${at}`);
                }
                if (want === 'ended account_closed') {
                    assert(sd.phase === 'ended' && sd.ended_reason === 'account_closed', `${cell}: the standing deal ends, account_closed ${at}`);
                    const told = { payer: keptAbout(payer.pk, deal.id), payee: keptAbout(payee.pk, deal.id) };
                    // Each side told once, as the end is told (standing_ended, account_closed); a removed account keeps no
                    // notice (kept-notices.ts canHold), so a pruned side has none.
                    const once = (got: string[], s: State) => s === 'pruned' ? got.length === 0 : got.length === 1 && got[0].startsWith('standing_ended/account_closed: ');
                    assert(once(told.payer, payerState) && once(told.payee, payeeState), `${cell}: the end is told to each side that keeps notices (${JSON.stringify(told)})`);
                    endNotices.set(`${side}|${payerState}|${payeeState}`, told);
                }
                if (want === 'payer refused') {
                    assert(sd.phase === 'paid' && sd.ended_reason === null && sd.periods_done === 1, `${cell}: the payer's week is refused and tried again, as before ${at}`);
                }
                assertConserved(cell);
            }
        }
    }
    // The same notices: every state pair that ended a Need ended the Offer with the same words to the same sides.
    for (const payerState of STATES) {
        for (const payeeState of STATES) {
            if (expected(payerState, payeeState) !== 'ended account_closed') continue;
            const offer = endNotices.get(`Offer|${payerState}|${payeeState}`);
            const need = endNotices.get(`Need|${payerState}|${payeeState}`);
            assert(!!offer && !!need && JSON.stringify(offer) === JSON.stringify(need),
                `payer ${payerState}, payee ${payeeState}: a Need's end is told as an Offer's, word for word (${JSON.stringify(need)} / ${JSON.stringify(offer)})`);
        }
    }

    // ── The reviewer's case: a Need, the helper paused after week 1 ────────────────────────────────────────────────────
    console.log('── A Need\'s helper paused through the real pause ──');
    const de = await import('./decisions-engine.js');
    const gen = makeMember('Gen', 0);
    se.seedGenesisMember(gen.pk, gen.name);
    const nan = makeMember('Nan', 200);
    const hal = makeMember('Hal', 0);
    const deal = await startDeal('Need', nan, hal, 'Weekly Garden Help');
    assert(!!deal && periodRows(deal.id).length === 1 && bal(hal.pk) === share, 'the helper is paid week 1 when the author approves');
    if (deal) {
        db.transaction(() => { de.pauseMember(se.getMember(hal.pk)!, gen.pk, 'Threats in the market chat', { actor: gen.pk, how: 'suspended' }); })();
        assert((db.prepare('SELECT status FROM members WHERE public_key = ?').get(hal.pk) as { status: string }).status === 'disabled', 'an admin pauses the helper');
        const nanBefore = bal(nan.pk);
        const halBefore = bal(hal.pk);
        tick(Date.parse(periodEnd(deal.startsAt, 'week', 1)) + 1000);
        const sd = standingRow(deal.id);
        assert(periodRows(deal.id).length === 1 && payRows(deal.id) === 1 && bal(nan.pk) === nanBefore && bal(hal.pk) === halBefore,
            `week 2 holds nothing: no row, no ledger row, both balances as they were (${periodRows(deal.id).length} rows)`);
        assert(sd.phase === 'ended' && sd.ended_reason === 'account_closed', `the standing deal ends, account_closed (${sd.phase}/${sd.ended_reason})`);
        assert(keptAbout(nan.pk, deal.id).some(n => n.startsWith('standing_ended/account_closed: ') && n.includes('Weekly Garden Help')),
            `the author is told it ended (${JSON.stringify(keptAbout(nan.pk, deal.id))})`);
        // A later tick moves nothing more.
        tick(Date.parse(periodEnd(deal.startsAt, 'week', 2)) + 1000);
        assert(periodRows(deal.id).length === 1 && bal(nan.pk) === nanBefore && bal(hal.pk) === halBefore, 'week 3 moves nothing either: the deal has ended');
        assertConserved('after the paused helper');
    }

    // ── A payee whose old key a re-key code holds (the one way 'suspended' is written today) ──────────────────────────────
    console.log('── A payee re-keying after a lost phone ──');
    const { issueRekeyCode, completeRekey } = await import('./engine/member-wizards.js');
    for (const side of ['Offer', 'Need'] as Side[]) {
        const payer = makeMember('Ivy', 200);
        const payee = makeMember('Joe', 0);
        const kd = await startDeal(side, payer, payee, `Weekly Mending ${side}`);
        assert(!!kd && periodRows(kd.id).length === 1 && bal(payee.pk) === share, `${side}, re-key: week 1 is paid to the payee`);
        if (!kd) continue;
        // An admin makes the payee a re-key code: the old key is held 'suspended' until the new phone claims it.
        const code = issueRekeyCode(payee.pk, 'owner:password').code;
        const held = (db.prepare('SELECT status FROM members WHERE public_key = ?').get(payee.pk) as { status: string }).status;
        assert(held === 'suspended', `${side}, re-key: the code holds the old key 'suspended' (${held})`);
        const payerBefore = bal(payer.pk);
        tick(Date.parse(periodEnd(kd.startsAt, 'week', 1)) + 1000);
        const sd2 = standingRow(kd.id);
        const rows2 = periodRows(kd.id);
        assert(sd2.phase === 'paid' && sd2.ended_reason === null && rows2.length === 2 && rows2[1].period_no === 2 && bal(payee.pk) === 2 * share
            && payerBefore - bal(payer.pk) === hc(WEEK_BEANS),
            `${side}, re-key: week 2 is paid to the held key, as agreed (${sd2.phase}/${sd2.ended_reason ?? '-'}, ${rows2.length} rows, payee ${bal(payee.pk)})`);
        // The new phone claims the code: the account and the standing deal move to the new key.
        const fresh = crypto.generateKeyPairSync('ed25519');
        const freshPk = (fresh.publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex');
        completeRekey(payee.pk, freshPk, code, 'owner:password');
        assert(standingRow(kd.id).payee_pubkey === freshPk && bal(freshPk) === 2 * share,
            `${side}, re-key: the Beans and the standing deal move to the new key (${bal(freshPk)})`);
        tick(Date.parse(periodEnd(kd.startsAt, 'week', 2)) + 1000);
        const sd3 = standingRow(kd.id);
        const rows3 = periodRows(kd.id);
        assert(sd3.phase === 'paid' && sd3.periods_done === 3 && rows3.length === 3 && rows3[2].seller_pubkey === freshPk && bal(freshPk) === 3 * share,
            `${side}, re-key: week 3 is paid to the new key (${sd3.phase}, ${sd3.periods_done} done, ${bal(freshPk)})`);
        assertConserved(`${side}, after the re-key`);
    }

    assertConserved('at the end');
    console.log(`\n${passed}/${run} assertions passed`);
    process.exit(passed === run ? 0 : 1);
}

main().catch((e) => {
    console.error('Unhandled failure:', e);
    process.exit(1);
});
