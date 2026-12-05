/**
 * Test Suite: credit someone gave you opens with your first Offer (engine/credit-unlock.ts; DESIGN-credit-unlock-offer-fable.md
 * §2.3). DECIDED (Marty, 4 Dec 2026, "go"; 5 Dec 2026, "yes to all credit unlock picks, go").
 *
 * One table: every member state × every door × every amount, each cell checked against the decided rule (an oracle written
 * here from the decision, never from the helper), against the helper's spendCheck, and against what actually moved:
 *
 *   doors    take up an Offer (Pay now runs this same engine call: routes/take-up-and-release.ts)
 *            · ask and the seller says yes · answer a Need and the asker says yes · post a Need
 *            · the top-up at the end of an hourly deal · the first period of a standing deal (the take-up, under the
 *            authorisation the payer signs) · a later period of a standing deal (the node's own tick)
 *            · pay a first bill (held Beans only) · pay a later bill (bill_gift_waiting, run) · buy from another community
 *            (the settlement's escrow, gift_waiting run) · buy for an enterprise (the keeper's own gift never moves)
 *            · Send Beans (held Beans only, never credit)
 *   states   the 20 of DESIGN §2.3, the two edge cases of §1.5 named as their own rows
 *   amounts  zero · within the Beans they hold · needs part of the gift · more than the gift would cover
 *
 * And over every state, two properties: (1) `shared` is never false while the live count is 1 or more, except the two
 * named edge cases (an Offer to one named person; a listing pulled from a linked community under the member's own key),
 * which the director kept out of the live count's change (D7 to the letter); (2) the usable figure under the new rule is
 * never smaller than under today's, except those same two.
 *
 * Doors are the state engine's own calls, the ones the routes make (requestPost, approvePostRequest, acceptPost,
 * completePostTransaction, createPost, transfer): the HTTP rows of the same table are the routes' own suites' (the
 * middleware is the same for every refusal). The guard that every money door has a row: test-credit-unlock-guard.ts.
 *
 * Fail-first: run on origin/main before this change, the table fails (the PR quotes the run). It imports the helper only
 * if it is there, so today's node runs it too.
 *
 * Run: SERVER_SUITES_ONLY=test-credit-unlock TEST_ALL_JOBS=2 node scripts/run-server-suites.mjs
 */
import crypto from 'node:crypto';

let run = 0, passed = 0;
const failures: string[] = [];
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) passed++;
    else { failures.push(msg); console.error(`✗ ${msg}`); }
}

const hc = (beans: number) => Math.round(beans * 100);
const OFFER_BANDS = [0, 200, 500, 1000, 1500, 2000].map(hc);
const band = (live: number) => OFFER_BANDS[Math.max(0, Math.min(5, live))];
const CAP = hc(2000);
const GIFT = hc(100);
const EARNED = hc(300);

/** One member state: how to build it, and the decided reading of it (DESIGN §1.4, D2, D6, D7). */
interface State {
    name: string;
    gift: boolean;
    earned?: boolean;
    frozen?: boolean;
    /** The decided answer: has this member shared an Offer that counts? */
    shared: boolean;
    /** Today's live count, unchanged (D7). */
    live: number;
    /** One of the two edge cases of §1.5: live, not shared. */
    edge?: 'direct' | 'pulled';
    build: (m: string, mk: Makers) => void;
}
interface Makers {
    post: (author: string, type: string, extra?: Record<string, unknown>) => string;
    enterprise: (name: string) => string;
    member: (name: string) => string;
}

const STATES: State[] = [
    { name: 'no gift and no Offer', gift: false, shared: false, live: 0, build: () => {} },
    { name: 'a gift and no Offer', gift: true, shared: false, live: 0, build: () => {} },
    { name: 'a gift and only a Need', gift: true, shared: false, live: 0, build: (m, k) => { k.post(m, 'need'); } },
    { name: 'a gift and only an event and a poll', gift: true, shared: false, live: 0, build: (m, k) => { k.post(m, 'event'); k.post(m, 'poll'); } },
    { name: 'a gift and only a copy from another community', gift: true, shared: false, live: 0, build: (m, k) => { k.post(m, 'offer', { shown_from_host: 'riverside.example' }); } },
    // Edge case 2 of §1.5: today's live count counts it; it is not shared (a pulled listing is the peer's).
    { name: 'a gift and only a pulled listing that carries their key', gift: true, shared: false, live: 1, edge: 'pulled', build: (m, k) => { k.post(m, 'offer', { origin_node: 'riverside.example' }); } },
    // Edge case 1 of §1.5: today's live count counts it; nobody else can see or take it, so it is not shared.
    { name: 'a gift and only an Offer to one named person', gift: true, shared: false, live: 1, edge: 'direct', build: (m, k) => { k.post(m, 'offer', { audience_scope: 'direct' }); } },
    { name: 'a gift and one live Offer', gift: true, shared: true, live: 1, build: (m, k) => { k.post(m, 'offer'); } },
    { name: 'a gift and a paused Offer', gift: true, shared: true, live: 0, build: (m, k) => { k.post(m, 'offer', { active: 0, status: 'paused' }); } },
    { name: 'a gift and a sold one-off Offer', gift: true, shared: true, live: 0, build: (m, k) => { k.post(m, 'offer', { status: 'completed' }); } },
    { name: 'a gift and an Offer they took down', gift: true, shared: true, live: 0, build: (m, k) => { k.post(m, 'offer', { active: 0, status: 'cancelled' }); } },
    // D6: an assistant's takedown in its 7 days is active = 1 with the removal stamp: it still counts.
    { name: 'a gift and an Offer taken down and on hold', gift: true, shared: true, live: 1, build: (m, k) => { k.post(m, 'offer', { removed_by_moderator_at: new Date().toISOString() }); } },
    { name: 'a gift and an Offer put back', gift: true, shared: true, live: 1, build: (m, k) => { k.post(m, 'offer', { removed_by_moderator_at: null }); } },
    { name: 'a gift and an Offer removed by a person', gift: true, shared: false, live: 0, build: (m, k) => { k.post(m, 'offer', { active: 0, removed_by_moderator_at: new Date().toISOString() }); } },
    { name: 'a gift and a takedown gone final', gift: true, shared: false, live: 0, build: (m, k) => { k.post(m, 'offer', { active: 0, status: 'active', removed_by_moderator_at: new Date(Date.now() - 8 * 86400000).toISOString() }); } },
    { name: 'a gift, an Offer removed, then a new Offer', gift: true, shared: true, live: 1, build: (m, k) => { k.post(m, 'offer', { active: 0, removed_by_moderator_at: new Date().toISOString() }); k.post(m, 'offer'); } },
    // D2: a keeper who posted an Offer for their enterprise opens their own gift; it never adds to their live count (D7).
    { name: 'a gift and only an enterprise Offer they posted', gift: true, shared: true, live: 0, build: (m, k) => { const e = k.enterprise('Orchard'); k.post(e, 'offer', { created_by: m }); } },
    { name: 'a gift and only an enterprise Offer another keeper posted', gift: true, shared: false, live: 0, build: (m, k) => { const e = k.enterprise('Mill'); const other = k.member('Kit'); k.post(e, 'offer', { created_by: other }); } },
    { name: 'a gift and earned credit, first Offer shared and none live', gift: true, earned: true, shared: true, live: 0, build: (m, k) => { k.post(m, 'offer', { active: 0, status: 'cancelled' }); } },
    { name: 'the line frozen by an admin, with a gift', gift: true, frozen: true, shared: false, live: 0, build: () => {} },
];

/** The amounts: what the member holds, and the price. */
const AMOUNTS = [
    { name: 'zero', held: 0, price: 0 },
    { name: 'within the Beans they hold', held: hc(30), price: hc(20) },
    { name: 'needs part of the gift', held: 0, price: hc(50) },
    { name: 'more than the gift would cover', held: 0, price: hc(150) },
];

type Code = 'ok' | 'gift_waiting' | 'offers_needed' | 'short';

/** The decided rule (DESIGN §2.1-2.2), written from the decision: never from the helper. */
function oracle(s: State, held: number, price: number, earnedExtra = 0): { code: Code; usableNew: number; usableToday: number } {
    const gift = s.gift && !s.frozen ? GIFT : 0;
    const earned = s.frozen ? 0 : (s.earned ? EARNED : 0) + earnedExtra;
    const usable = (shared: boolean, live: number) => Math.min(CAP, (shared ? gift : 0) + Math.min(earned, band(live)));
    const usableNew = usable(s.shared, s.live);
    const usableToday = usable(s.live >= 1, s.live);
    const whole = Math.min(CAP, gift + earned);
    const after = held - price;
    let code: Code;
    if (after >= -usableNew) code = 'ok';
    else if (!s.shared && gift > 0 && after >= -usable(true, Math.max(1, s.live))) code = 'gift_waiting';
    else if (after >= -whole) code = 'offers_needed';
    else code = 'short';
    return { code, usableNew, usableToday };
}

const giftSentence = /^Your 100 Beans from Ana are waiting\. Share one thing you could offer, and they're yours to use\.$/;

async function main() {
    console.log('Credit someone gave you opens with your first Offer: the table...\n');
    const se: any = await import('./state-engine.js');
    const xc: any = await import('./federation-settlement-exchange.js');
    const fields: any = await import('./federation-settlement.js');
    const { standingAuthorisationText } = await import('@beanpool/core');
    const { db } = await import('./db/db.js');
    const { setMemberPhoto } = await import('@beanpool/engine');
    const cu: any = await import('./engine/credit-unlock.js').catch(() => null);
    if (!cu) console.error('✗ engine/credit-unlock.ts is not there: today\'s node, no one rule to cross-check against');
    assert(!!cu, 'the one helper exists (engine/credit-unlock.ts)');
    assert(typeof se.sharedOffer === 'function', 'the node reads `shared` (state-engine sharedOffer)');

    se.initStateEngine();
    se.seedGenesisMember('genesis_admin', 'Admin');
    const longAgo = new Date(Date.now() - 400 * 86400000).toISOString();
    let seq = 0;
    const named = new Set<string>();
    const mkMember = (wanted: string, extra: { earned?: number; frozen?: boolean; treasury?: boolean; pk?: string } = {}): string => {
        const pk = extra.pk ?? crypto.randomBytes(32).toString('hex');
        const name = named.has(wanted) ? `${wanted} ${seq++}` : wanted;
        named.add(name);
        db.prepare(`INSERT INTO members (public_key, callsign, status, joined_at, invited_by, invite_code, is_treasury, earned_credit_c, credit_frozen, updated_at)
                    VALUES (?, ?, 'active', ?, 'genesis', 'TEST', ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`)
            .run(pk, name, longAgo, extra.treasury ? 1 : 0, extra.earned ?? 0, extra.frozen ? 1 : 0);
        setMemberPhoto(db, pk, 'data:image/png;base64,iVBORw0KGgo=');
        db.prepare('INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, 0)').run(pk);
        return pk;
    };
    const giver = mkMember('Ana');
    const makers: Makers = {
        post: (author, type, extra = {}) => {
            const id = `cu-${seq++}-${crypto.randomBytes(4).toString('hex')}`;
            const row: Record<string, unknown> = {
                id, type, category: 'misc', title: `${type} ${seq}`, description: 'Made for the table', price_c: hc(10), price_type: 'fixed',
                author_pubkey: author, active: 1, status: 'active', lat: -28.7, lng: 153.5, ...extra,
            };
            if (type === 'poll') Object.assign(row, { poll_options: JSON.stringify([{ id: 'a', text: 'Yes' }, { id: 'b', text: 'No' }]) });
            if (type === 'event') Object.assign(row, { event_start_at: new Date(Date.now() + 86400000).toISOString() });
            const cols = Object.keys(row);
            db.prepare(`INSERT INTO posts (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map(c => row[c] as any));
            return id;
        },
        enterprise: (name) => mkMember(name, { treasury: true }),
        member: (name) => mkMember(name),
    };
    const setHeld = (pk: string, c: number) => {
        db.prepare('UPDATE accounts SET balance_c = ? WHERE public_key = ?').run(c, pk);
        se.reconcileLedgerFromDb();
    };
    const held = (pk: string) => se.getBalance(pk).balance_c as number;
    /** A member in state `s`, holding `beans` (hundredths); `pk`: a key of their own, for a row where they sign. */
    const memberIn = (s: State, beans: number, label: string, pk?: string): string => {
        const m = mkMember(`M${seq++}`, { earned: s.earned ? EARNED : 0, frozen: s.frozen, pk });
        if (s.gift) {
            db.prepare(`INSERT INTO room_gifts (id, from_pubkey, to_pubkey, root_pubkey, kind, amount_c) VALUES (?, ?, ?, ?, 'vouch', ?)`)
                .run(crypto.randomUUID(), giver, m, giver, GIFT);
        }
        s.build(m, makers);
        setHeld(m, beans);
        void label;
        return m;
    };
    const attempt = (fn: () => unknown): { ok: true; value: any } | { ok: false; error: any } => {
        try { return { ok: true, value: fn() }; } catch (e) { return { ok: false, error: e }; }
    };
    const codeOf = (e: any): Code => {
        const msg = String(e?.message ?? e);
        if (msg.startsWith('GIFT_WAITING')) return 'gift_waiting';
        if (msg.startsWith('FLOOR_LOCKED')) return 'offers_needed';
        return 'short';
    };

    // ── The two properties, over every state ──
    for (const s of STATES) {
        const m = memberIn(s, 0, s.name);
        const live = se.liveOfferCount(m) as number;
        const shared = typeof se.sharedOffer === 'function' ? se.sharedOffer(m) as boolean : false;
        assert(live === s.live, `${s.name}: the live count is today's (${s.live}), unchanged (D7) [${live}]`);
        assert(shared === s.shared, `${s.name}: shared is ${s.shared} [${shared}]`);
        if (s.edge) {
            // The named exceptions to property 1 (director's call: LIVE_OFFER_WHERE and the earned bands untouched).
            assert(live >= 1 && !shared, `${s.name}: one of the two named edge cases: live ${live}, not shared`);
        } else {
            assert(!(live >= 1 && !shared), `property 1, ${s.name}: shared is never false while the live count is 1 or more`);
        }
        const { usableNew, usableToday } = oracle(s, 0, 0);
        const nodeUsable = -(se.getBalance(m).usableFloor_c as number);
        assert(nodeUsable === usableNew, `${s.name}: the node's usable figure is the decided one (${usableNew}) [${nodeUsable}]`);
        if (s.edge) assert(nodeUsable < usableToday, `${s.name}: the edge case is smaller than today's (${usableToday} → ${nodeUsable}), named`);
        else assert(nodeUsable >= usableToday, `property 2, ${s.name}: never smaller than today's (${usableToday}) [${nodeUsable}]`);
    }

    // ── The doors ──
    /** The first-period row's own tally: its cells both start deals and refuse them (else it proves nothing). */
    const standingStarts = { started: 0, refused: 0 };
    type Door = { name: string; spends: boolean; run: (s: State, a: typeof AMOUNTS[number]) => void };
    const counter = () => mkMember(`C${seq++}`);
    const sellerOffer = (price: number, extra: Record<string, unknown> = {}) => {
        const seller = counter();
        makers.post(seller, 'offer'); // the seller's own standing
        const id = makers.post(seller, 'offer', { price_c: price, repeatable: 1, ...extra });
        return { seller, id };
    };
    /** Check one spending cell: outcome, code, words, the other party's sentence, the helper's answer, and that nothing moved on a refusal. */
    const checkSpend = (door: string, s: State, a: typeof AMOUNTS[number], m: string, r: ReturnType<typeof attempt>, opts: { reader?: 'payer' | 'other'; before: number; earnedExtra?: number }) => {
        const want = oracle(s, a.held, a.price, opts.earnedExtra ?? 0).code;
        const cell = `${door} · ${s.name} · ${a.name}`;
        if (cu && opts.earnedExtra === undefined) {
            const got = cu.spendCheck(m, a.price).code;
            // After a spend that went through, the helper reads the new balance: only compare on refusal or before.
            if (!r.ok) assert(got === want, `${cell}: spendCheck says ${want} [${got}]`);
        }
        if (want === 'ok') {
            assert(r.ok, `${cell}: goes through [${r.ok ? 'ok' : String((r as any).error?.message).slice(0, 90)}]`);
            return;
        }
        assert(!r.ok, `${cell}: refused (${want})`);
        if (r.ok) return;
        const msg = String(r.error?.message ?? r.error);
        if (opts.reader === 'other') {
            assert(/can't pay for this just now\.$/.test(msg) && !/GIFT_WAITING|FLOOR_LOCKED|Insufficient/.test(msg), `${cell}: the other party reads only "{name} can't pay for this just now." [${msg.slice(0, 90)}]`);
            // What the route sends beside it (federation-settlement.ts creditRefusalFields): the code, never the payer's gift.
            const sent = fields.creditRefusalFields(r.error);
            assert(sent.code === 'payer_cant_pay' && !('gift' in sent) && r.error?.gift === undefined, `${cell}: the answer carries code payer_cant_pay and no gift [${JSON.stringify(sent)}]`);
        } else {
            assert(codeOf(r.error) === want, `${cell}: code ${want} [${msg.slice(0, 90)}]`);
            if (want === 'gift_waiting') assert(giftSentence.test(msg.replace(/^GIFT_WAITING: /, '')), `${cell}: the gift's own sentence [${msg.slice(0, 120)}]`);
            if (want === 'offers_needed') assert(/^FLOOR_LOCKED:\d+:\d+:\d+:\d+: /.test(msg), `${cell}: FLOOR_LOCKED keeps its prefix and four fields [${msg.slice(0, 60)}]`);
        }
        assert(held(m) === opts.before, `${cell}: no Bean moves on a refusal`);
    };

    const DOORS: Door[] = [
        {
            name: 'take up an Offer', spends: true,
            run: (s, a) => {
                const m = memberIn(s, a.held, 'take up');
                const { id } = sellerOffer(a.price);
                const before = held(m);
                checkSpend('take up an Offer', s, a, m, attempt(() => se.acceptPost(id, m)), { before });
            },
        },
        {
            name: 'ask and the seller says yes', spends: true,
            run: (s, a) => {
                const m = memberIn(s, a.held, 'ask');
                const { id, seller } = sellerOffer(a.price);
                const before = held(m);
                const r = attempt(() => { const tx = se.requestPost(id, m); return se.approvePostRequest(tx.id, seller); });
                checkSpend('ask and the seller says yes', s, a, m, r, { before });
            },
        },
        {
            name: 'answer a Need and the asker says yes', spends: true,
            run: (s, a) => {
                const m = memberIn(s, a.held, 'need answered');
                const need = makers.post(m, 'need', { price_c: a.price });
                const helper = counter();
                const before = held(m);
                // The helper asks: a refusal they read never names the asker's reason.
                const asked = attempt(() => se.requestPost(need, helper));
                checkSpend('answer a Need (the helper asks)', s, a, m, asked, { reader: 'other', before });
                if (asked.ok) {
                    const yes = attempt(() => se.approvePostRequest(asked.value.id, m));
                    checkSpend('answer a Need and the asker says yes', s, a, m, yes, { before });
                }
            },
        },
        {
            name: 'post a Need', spends: false,
            run: (s, a) => {
                const m = memberIn(s, a.held, 'post a Need');
                const r = attempt(() => se.createPost('need', 'misc', 'Help with a fence', 'An afternoon', a.price, 'fixed', m, -28.7, 153.5, ['data:image/png;base64,iVBORw0KGgo=']));
                const cell = `post a Need · ${s.name} · ${a.name}`;
                const gift = s.gift && !s.frozen;
                // D1: fine once shared, or when the Beans they hold cover the price; otherwise the invitation.
                const okWant = s.shared || a.held >= a.price;
                assert(r.ok === okWant, `${cell}: ${okWant ? 'posts' : 'refused'} [${r.ok ? 'posted' : String((r as any).error?.message).slice(0, 90)}]`);
                if (!r.ok && !okWant) {
                    const msg = String((r as any).error?.message);
                    if (gift) assert(giftSentence.test(msg), `${cell}: the gift's sentence, no code in front [${msg.slice(0, 90)}]`);
                    else assert(msg === 'Share one thing you could offer first. Then ask for anything.', `${cell}: "Share one thing you could offer first." [${msg.slice(0, 90)}]`);
                }
            },
        },
        {
            name: 'the top-up at the end of an hourly deal', spends: true,
            run: (s, a) => {
                // One hour held from Beans held for it; then the member holds the cell's Beans, and a second hour at the end
                // is the cell's amount: the top-up. The node marks the deal completed before it tops up, so the trade's own
                // earned credit already counts at the check (today's order, untouched): a probe in the same state runs the
                // same deal with Beans to spare and says how much that is.
                const hourly = (beans: number) => {
                    const m = memberIn(s, a.price, 'top-up');
                    const seller = counter();
                    makers.post(seller, 'offer');
                    const id = makers.post(seller, 'offer', { price_c: a.price, price_type: 'hourly', repeatable: 1 });
                    const deal = attempt(() => se.acceptPost(id, m, 1));
                    if (deal.ok) setHeld(m, beans);
                    return { m, deal };
                };
                const probe = hourly(hc(5000));
                if (probe.deal.ok) se.completePostTransaction(probe.deal.value.id, probe.m, 2);
                const earnedExtra = probe.deal.ok ? se.getMemberTrustProfile(probe.m).earnedCredit as number : 0;
                const { m, deal } = hourly(a.held);
                if (!deal.ok) { assert(false, `top-up · ${s.name} · ${a.name}: the deal opens [${String((deal as any).error?.message).slice(0, 90)}]`); return; }
                const before = held(m);
                const r = attempt(() => se.completePostTransaction(deal.value.id, m, 2));
                checkSpend('the top-up at the end of an hourly deal', s, a, m, r, { before, earnedExtra });
            },
        },
        {
            name: 'the first period of a standing deal', spends: true,
            run: (s, a) => {
                // A take-up of a listing priced per week under the authorisation the payer signs (DESIGN-standing-deals-upfront-fable
                // §1): the first period is paid now, through the take-up's own checks, or refused with nothing moved and no deal.
                if (a.price === 0) return; // a period of nothing moves nothing
                const key = crypto.generateKeyPairSync('ed25519');
                const m = memberIn(s, a.held, 'standing start', (key.publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex'));
                const { seller, id } = sellerOffer(a.price, { price_type: 'weekly' });
                const sdId = crypto.randomUUID();
                const startsAt = new Date().toISOString();
                const payload = standingAuthorisationText({ host: 'riverside.example', standingId: sdId, listingId: id, payee: seller, beansPerPeriod_c: a.price,
                    unit: 'week', maxPeriods: null, startsAt, nonce: crypto.randomBytes(8).toString('hex') });
                // Signed as every member statement is: 0xFF, then the text's UTF-8 bytes (engine/standing-deals.ts signedBy).
                const signature = crypto.sign(null, Buffer.concat([Buffer.from([0xff]), Buffer.from(payload, 'utf-8')]), key.privateKey).toString('base64');
                const before = held(m);
                const r = attempt(() => se.acceptPost(id, m, undefined, {
                    authSigner: m, standing: { authorisation: { payload, signature }, untilStopped: true, startsAt, requestHost: 'riverside.example' },
                }));
                checkSpend('the first period of a standing deal', s, a, m, r, { before });
                const cell = `the first period of a standing deal · ${s.name} · ${a.name}`;
                const row = db.prepare('SELECT phase, periods_done FROM standing_deals WHERE id = ?').get(sdId) as { phase: string; periods_done: number } | undefined;
                if (r.ok) assert(row?.phase === 'paid' && row.periods_done === 1 && held(m) === before - a.price, `${cell}: the deal starts, its first period paid [${row?.phase} ${row?.periods_done}, ${before} → ${held(m)}]`);
                else assert(!row, `${cell}: no standing deal is written on a refusal`);
                standingStarts[r.ok ? 'started' : 'refused']++;
            },
        },
        {
            name: 'a later period of a standing deal', spends: true,
            run: (s, a) => {
                // A deal already running (its first period paid), its next period due now: the node's own tick pays it, or marks
                // it short with no Bean moved. The tick has no reader to tell: the payer's own short notice says what is owed.
                if (a.price === 0) return; // a period of nothing moves nothing
                const m = memberIn(s, a.held, 'standing');
                const { seller, id } = sellerOffer(a.price);
                const now = Date.now();
                const sdId = `sd-period-${seq++}`;
                const startsAt = new Date(now - 7 * 86_400_000 - 60_000).toISOString();
                // The text the payer signed, as the row must match it (standing-deals.ts boundsRow); the tick never re-checks the signature.
                const payload = standingAuthorisationText({ host: 'riverside.example', standingId: sdId, listingId: id, payee: seller, beansPerPeriod_c: a.price,
                    unit: 'week', maxPeriods: null, startsAt, nonce: crypto.randomBytes(8).toString('hex') });
                db.prepare(`INSERT INTO standing_deals (id, post_id, payer_pubkey, payee_pubkey, beans_per_period_c, period_unit, starts_at, max_periods, phase,
                    periods_done, next_due_at, auth_signer, auth_signature, auth_payload) VALUES (?, ?, ?, ?, ?, 'week', ?, NULL, 'paid', 1, ?, ?, 'sig', ?)`)
                    .run(sdId, id, m, seller, a.price, startsAt, new Date(now - 60_000).toISOString(), m, payload);
                const want = oracle(s, a.held, a.price).code;
                const cell = `a later period of a standing deal · ${s.name} · ${a.name}`;
                if (cu && want !== 'ok') assert(cu.spendCheck(m, a.price).code === want, `${cell}: spendCheck says ${want} [${cu.spendCheck(m, a.price).code}]`);
                const before = held(m);
                se.runStandingDeals(now);
                const row = db.prepare('SELECT phase, periods_done FROM standing_deals WHERE id = ?').get(sdId) as { phase: string; periods_done: number };
                if (want === 'ok') {
                    assert(row.phase === 'paid' && row.periods_done === 2 && held(m) === before - a.price, `${cell}: paid [${row.phase} ${row.periods_done}, ${before} → ${held(m)}]`);
                } else {
                    assert(row.phase === 'short' && row.periods_done === 1, `${cell}: short (${want}) [${row.phase} ${row.periods_done}]`);
                    assert(held(m) === before, `${cell}: no Bean moves on a refusal`);
                }
            },
        },
        {
            name: 'pay a first bill', spends: true,
            run: (s, a) => {
                // A bill from someone they never dealt with is paid from Beans held only, in every state (DESIGN-bills §4.2):
                // never credit, so a waiting gift never comes into it.
                if (a.price === 0) return; // a bill is for one Bean or more
                const m = memberIn(s, a.held, 'first bill');
                const biller = counter();
                const billId = `bill-first-${seq++}-${crypto.randomBytes(4).toString('hex')}`;
                se.sendBill(biller, { id: billId, to: m, amount_c: a.price, whatFor: 'Mowing the verge' });
                const before = held(m);
                const r = attempt(() => se.payBill(m, billId));
                const cell = `pay a first bill · ${s.name} · ${a.name}`;
                const okWant = a.held >= a.price;
                assert(r.ok === okWant, `${cell}: ${okWant ? 'paid from Beans held' : 'refused: never credit'} [${r.ok ? 'paid' : String((r as any).error?.message).slice(0, 90)}]`);
                if (!r.ok) {
                    assert(/^bill_(first_bill|nothing)$/.test(String((r as any).error?.code)), `${cell}: the first bill's own refusal [${(r as any).error?.code}]`);
                    assert(held(m) === before, `${cell}: no Bean moves on a refusal`);
                }
            },
        },
        {
            name: 'pay a later bill', spends: true,
            run: (s, a) => {
                // A bill from someone they have dealt with may go on credit: the one rule, its gift_waiting as the bill's own
                // code (bill_gift_waiting) with the same sentence and the gift beside it, run here, not read from the source.
                if (a.price === 0) return;
                const m = memberIn(s, a.held, 'later bill');
                const biller = counter();
                db.prepare(`INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, amount_c, status, created_at, completed_at)
                            VALUES (?, ?, ?, ?, ?, 'completed', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))`)
                    .run(crypto.randomUUID(), makers.post(biller, 'offer'), m, biller, hc(10));
                const billId = `bill-later-${seq++}-${crypto.randomBytes(4).toString('hex')}`;
                se.sendBill(biller, { id: billId, to: m, amount_c: a.price, whatFor: 'Mowing the verge' });
                const want = oracle(s, a.held, a.price).code;
                const cell = `pay a later bill · ${s.name} · ${a.name}`;
                if (cu && want !== 'ok') assert(cu.spendCheck(m, a.price).code === want, `${cell}: spendCheck says ${want} [${cu.spendCheck(m, a.price).code}]`);
                const before = held(m);
                const r = attempt(() => se.payBill(m, billId));
                if (want === 'ok') { assert(r.ok, `${cell}: paid [${r.ok ? 'ok' : String((r as any).error?.message).slice(0, 90)}]`); return; }
                assert(!r.ok, `${cell}: refused (${want})`);
                if (r.ok) return;
                const e = (r as any).error;
                if (want === 'gift_waiting') {
                    assert(e?.code === 'bill_gift_waiting' && giftSentence.test(String(e?.message)) && e?.gift?.held_c === GIFT && e?.gift?.open === false,
                        `${cell}: bill_gift_waiting, the gift's sentence, the gift beside it [${e?.code} ${String(e?.message).slice(0, 90)}]`);
                } else {
                    assert(/^bill_(open_line|nothing)$/.test(String(e?.code)), `${cell}: the bill's own refusal for ${want} [${e?.code}]`);
                }
                assert(held(m) === before, `${cell}: no Bean moves on a refusal`);
            },
        },
        {
            name: 'buy from another community', spends: true,
            run: (s, a) => {
                // The member's own escrow for a purchase on a linked community (step 1 of the settlement): the price and the
                // cross-community fee, held to the one rule; its gift_waiting carries the gift beside the sentence.
                if (a.price === 0) return; // a purchase of nothing is no purchase
                const m = memberIn(s, a.held, 'cross-community');
                const total = a.price + xc.crossNodeFee(a.price);
                const want = oracle(s, a.held, total).code;
                const cell = `buy from another community · ${s.name} · ${a.name}`;
                if (cu && want !== 'ok') assert(cu.spendCheck(m, total).code === want, `${cell}: spendCheck says ${want} [${cu.spendCheck(m, total).code}]`);
                const before = held(m);
                const r = attempt(() => xc.beginOutboundSettlement({ key: `xn-${crypto.randomUUID()}`, peerId: 'peer-riverside', buyerPublicKey: m, sellerPublicKey: 'riverside-seller', amount_c: a.price }));
                if (want === 'ok') {
                    assert(r.ok && held(m) === before - total, `${cell}: held in escrow, price and fee [${r.ok ? `${before} → ${held(m)}` : String((r as any).error?.message).slice(0, 90)}]`);
                    return;
                }
                assert(!r.ok, `${cell}: refused (${want})`);
                if (r.ok) return;
                const e = (r as any).error;
                if (want === 'gift_waiting') {
                    assert(e?.reason === 'gift_waiting' && giftSentence.test(String(e?.message)) && e?.gift?.held_c === GIFT, `${cell}: gift_waiting, the gift's sentence, the gift beside it [${e?.reason} ${String(e?.message).slice(0, 90)}]`);
                } else {
                    assert(e?.reason === 'insufficient_credit', `${cell}: not enough credit (${want}) [${e?.reason}]`);
                }
                assert(held(m) === before, `${cell}: no Bean moves on a refusal`);
            },
        },
        {
            name: 'buy for an enterprise', spends: true,
            run: (s, a) => {
                // A keeper in any state buys for an enterprise they keep: the enterprise pays, and the keeper's own Beans and
                // gift never move (DESIGN §2.3). An enterprise with nothing held and no Offer of its own is refused by its own
                // line, and still nothing of the keeper's moves.
                const keeper = memberIn(s, a.held, 'keeper');
                const { publicKey: ent } = se.createTreasury(`Stall ${seq++}`, 'data:image/png;base64,iVBORw0KGgo=', 0);
                se.adminAssignTreasuryOperator(ent, keeper);
                const cell = `buy for an enterprise · ${s.name} · ${a.name}`;
                const keeperBefore = held(keeper);
                setHeld(ent, hc(200));
                const { id } = sellerOffer(a.price);
                const r = attempt(() => se.acceptPost(id, ent, undefined, { authSigner: keeper }));
                assert(r.ok && held(ent) === hc(200) - a.price, `${cell}: the enterprise pays from what it holds [${r.ok ? held(ent) : String((r as any).error?.message).slice(0, 90)}]`);
                assert(held(keeper) === keeperBefore, `${cell}: the keeper's own Beans and gift never move [${keeperBefore} → ${held(keeper)}]`);
                if (a.price === 0) return;
                setHeld(ent, 0);
                const { id: again } = sellerOffer(a.price);
                const no = attempt(() => se.acceptPost(again, ent, undefined, { authSigner: keeper }));
                const said = no.ok ? 'went' : String((no as any).error?.message);
                assert(!no.ok && !/GIFT_WAITING|are waiting|earned by trading/.test(said),
                    `${cell}: with nothing held and no line, the enterprise's own refusal, never the keeper's gift [${said.slice(0, 90)}]`);
                assert(held(keeper) === keeperBefore && held(ent) === 0, `${cell}: and nothing of the keeper's moves`);
            },
        },
        {
            name: 'Send Beans', spends: false,
            run: (s, a) => {
                if (a.price === 0) return; // a send of nothing is no send
                const m = memberIn(s, a.held, 'send');
                const to = counter();
                // The send gate (state-engine transfer: a completed trade first) is not this rule: one completed trade, so it passes.
                db.prepare(`INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, amount_c, status, created_at, completed_at)
                            VALUES (?, ?, ?, ?, ?, 'completed', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))`)
                    .run(crypto.randomUUID(), makers.post(to, 'offer'), m, to, hc(10));
                const before = held(m);
                const r = attempt(() => se.transfer(m, to, a.price, 'thanks', 'direct'));
                const went = r.ok && !!r.value;
                const cell = `Send Beans · ${s.name} · ${a.name}`;
                // Held Beans only, in every state: credit never moves here.
                assert(went === (a.held >= a.price), `${cell}: ${a.held >= a.price ? 'sends from held Beans' : 'refused: never credit'} [${went}]`);
                if (!went) assert(held(m) === before, `${cell}: no Bean moves on a refusal`);
            },
        },
    ];

    for (const door of DOORS) for (const s of STATES) for (const a of AMOUNTS) door.run(s, a);
    console.log(`the first period of a standing deal: ${standingStarts.started} started, ${standingStarts.refused} refused`);
    assert(standingStarts.started > 0 && standingStarts.refused > 0, `the first-period row both starts deals and refuses them (${standingStarts.started} · ${standingStarts.refused})`);

    // ── A member with Beans and no Offer spends them, and posts a Need they cover (D1) ──
    {
        const s = STATES[0];
        const m = memberIn(s, hc(40), 'D1');
        const { id } = sellerOffer(hc(25));
        assert(attempt(() => se.acceptPost(id, m)).ok, 'D1: Beans held, no Offer ever: takes up an Offer with them');
        assert(attempt(() => se.createPost('need', 'misc', 'Lemons', 'A bag', hc(10), 'fixed', m, -28.7, 153.5, ['data:image/png;base64,iVBORw0KGgo='])).ok,
            'D1: and posts a Need the Beans they hold cover');
    }

    // ── A standing deal's short-ahead notice reads the rule (DESIGN §2.2): a gift sharing would open is named ──
    {
        const shortAhead = (s: State, label: string): string => {
            const payer = memberIn(s, 0, label);
            const { seller, id } = sellerOffer(hc(20));
            const now = Date.now();
            const sdId = `sd-${label}-${seq++}`;
            db.prepare(`INSERT INTO standing_deals (id, post_id, payer_pubkey, payee_pubkey, beans_per_period_c, period_unit, starts_at, max_periods, phase,
                periods_done, next_due_at, auth_signer, auth_signature, auth_payload) VALUES (?, ?, ?, ?, ?, 'week', ?, NULL, 'paid', 1, ?, ?, 'sig', 'payload')`)
                .run(sdId, id, payer, seller, hc(20), new Date(now - 6 * 86_400_000).toISOString(), new Date(now + 12 * 3_600_000).toISOString(), payer);
            se.runStandingDeals(now);
            const row = db.prepare(`SELECT body FROM moderation_notices WHERE recipient = ? AND data LIKE ? ORDER BY rowid DESC LIMIT 1`).get(payer, `%"standing":"${sdId}"%`) as { body?: string } | undefined;
            return row?.body ?? '';
        };
        const withGift = shortAhead(STATES[1], 'SA1');
        assert(/short\./.test(withGift) && /Beans from .+ are waiting\. Share one thing you could offer, and they're yours to use\.$/.test(withGift),
            `standing short-ahead, a gift and no Offer: the notice names the waiting gift [${withGift.slice(0, 160)}]`);
        const noGift = shortAhead(STATES[0], 'SA0');
        assert(/short\./.test(noGift) && !/are waiting/.test(noGift), `standing short-ahead, no gift: the notice as before [${noGift.slice(0, 160)}]`);
    }

    // ── The release check (DESIGN §5), on this table's own database through a read-only handle ──
    {
        const rc: any = await import('./credit-unlock-release-check.js').catch(() => null);
        assert(!!rc?.releaseCheckCounts, 'the release check exists (credit-unlock-release-check.ts)');
        if (rc?.releaseCheckCounts) {
            const { default: Database } = await import('better-sqlite3');
            const ro = new Database((db as any).name, { readonly: true, fileMustExist: true });
            let c: any = null;
            try { c = rc.releaseCheckCounts(ro); } catch (e) { assert(false, `the release check reads through a read-only handle (${(e as Error).message})`); }
            ro.close();
            if (c) {
                console.log(`release check on this table's database: ${JSON.stringify(c)}`);
                assert(c.members > 0 && c.withGift > 0 && c.giftWaiting > 0, `release check: it counts members, gifts and gifts waiting (${JSON.stringify(c)})`);
                assert(c.smallerDirect > 0 && c.smallerPulled > 0, 'release check: both named edge cases are counted as smaller');
                assert(c.smallerOther === 0 && c.smaller === c.smallerDirect + c.smallerPulled, `release check: nothing else is smaller (${c.smallerOther} outside the two cases)`);
                assert(c.larger > 0, 'release check: a gift opened by an Offer shared before, now not live, counts as larger');
                // The command itself, as an owner runs it: counts only, never a key or a name.
                const { spawnSync } = await import('node:child_process');
                const { fileURLToPath } = await import('node:url');
                const cli = fileURLToPath(new URL('./credit-unlock-release-check.ts', import.meta.url));
                const out = spawnSync(process.execPath, [...process.execArgv, cli, (db as any).name], { encoding: 'utf8', timeout: 60_000 });
                const said = `${out.stdout ?? ''}${out.stderr ?? ''}`;
                assert(out.status === 0 && new RegExp(`SMALLER under the new rule\\s+${c.smaller}\\b`).test(said), `release check, the command: exit 0 and the same count (${out.status} ${said.slice(0, 200)})`);
                const people = db.prepare('SELECT public_key, callsign FROM members').all() as Array<{ public_key: string; callsign: string }>;
                assert(!people.some(p => said.includes(p.public_key) || (p.callsign.length > 3 && said.includes(p.callsign))), 'release check, the command: no key and no name in what it prints');
            }
        }
    }

    console.log(`\n${passed}/${run} passed`);
    if (failures.length) console.error(`${failures.length} failed; the first: ${failures.slice(0, 5).join(' | ')}`);
    process.exit(passed === run ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
