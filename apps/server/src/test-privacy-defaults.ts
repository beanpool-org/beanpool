/**
 * Privacy by default (Marty, 2026-09-28): balances and trades are private, a local community's listings are its
 * members', and polls are anonymous unless their creator chose an open vote.
 *
 *   1. Balances and trades. A member reads their own balance, transactions and export; another member's is refused
 *      (403 own_only), and so is every transaction with no key. An enterprise's balance stays open to members, and its
 *      keepers read its history. The Commons pot and the community's info stay public. A visitor's row reads its own
 *      only. The enterprises' list is its members' (section 9).
 *   2. A Decision about a member: its voters read that member's balance in it, and nobody else does, anywhere: not a
 *      member who joined after it opened, not the live feed, not the balance route. Anyone who is no member here is
 *      refused the Decision itself (section 9).
 *   3. The activity feed: a completed trade reaches its two people only, and one reader's copy is never confirmed to
 *      another with a 304.
 *   4. An enterprise's book: every amount is open to members, but who paid it and what they wrote only to its keepers
 *      and to that member. Its page's flow carries no memo to another member, and is refused to a stranger. A deferred
 *      wage it pays goes on the live feed to the keeper it paid and its keepers, and to no other socket.
 *   5. Who took a listing: the author and the taker read it, on the board and on the live feed; nobody else does.
 *   6. A local community's listings: a stranger (unsigned), a key that is no member here and a visitor's row are refused
 *      the board, one listing, a sync and a delta, with code members_only and the global community's address; a member
 *      reads them, a suspended one included. No public read hands a stranger a listing's id, the pricing guide's
 *      thumbnails included, an enterprise's page (which lists its listings to a member) is refused to one, and a key-less
 *      socket hears no listing doorbell. A listing's photo opens only at the keyed URL a read of the listing hands out (an <img> cannot sign): not
 *      without its key, signed or not, nor with a wrong key, another photo's, or its own after the photo changed. The
 *      pricing guide shows a listing's photo to a member, by its keyed URL, and to nobody else.
 *   7. Polls: one made without the choice (every app before this one) is anonymous, and nobody gets its voters, the
 *      author and the voter included, on a read or on the live feed, which no longer carries the voter's own choice
 *      either. An open vote gives members its voters, and a suspended member none. The choice can change until the
 *      first vote, and never after.
 *   8. The landing card (/api/global/home), where an operator keeps the directory on a local node: a member's count of
 *      the listings near a point is from their places, anyone else's from their areas (as the visitors' view is), a
 *      suspended member's and a visitor's included.
 *   9. The rest of a local community is its members' too (Marty's rule of 2026-09-28; the Fable privacy review's F1, F2,
 *      F3, F5): the enterprises and treasuries (their keepers, backers with amounts, map pins), the Commons Decisions,
 *      projects and crowdfunds, and the Pulse feed are refused to a stranger (401), a key that is no member here and a
 *      visitor's row (403), with code members_only and the global community's address, trailing slash and HEAD too; a
 *      member reads each in full, naming its people, and so does a suspended one. The totals stay public (the Commons
 *      pot, the community's info). The recovery lookup matches the whole name only, with no photo or join date; the
 *      membership probe answers only the key it asks about, whether it is a member as well as its name (multi-community
 *      review F3); the name check is rate-limited per address; the trust
 *      profile answers only a member, and a redeem gives an existing member's card only to that member's own key.
 *      Settings lists the enterprises to an owner's key session. A key-less socket hears no doorbell for any of them.
 *
 * The real server, every request over TLS through the signature middleware, with every ENFORCE_* variable removed
 * (the fresh-download default) on a local node (NODE_PROFILE unset). The global node's guest view is the business of
 * test-guest-view, which runs unchanged.
 *
 * Run: BEANPOOL_DATA_DIR=$(mktemp -d) pnpm exec tsx src/test-privacy-defaults.ts
 */
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
delete process.env.CF_RECORD_NAME;
// Module consts read at import: settled before the dynamic imports in main().
delete process.env.ENFORCE_READ_AUTH;
delete process.env.ENFORCE_WS_AUTH;
delete process.env.ENFORCE_LEDGER_AUTH;
delete process.env.NODE_PROFILE;

import crypto from 'node:crypto';
import WebSocket from 'ws';
import { setMemberPhoto } from '@beanpool/engine';
import { signRequest, signSocket, socketBinding, SIGNED_FOR_HEADER, signedForHost } from './signed-request-test-helper.js';

let BASE = '';
let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else console.error(`✗ ${msg}`);
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const DAY = 24 * 60 * 60 * 1000;
/**
 * The story's figures are Beans; the node's are whole hundredths (1 Bean = 100): `hc` turns a Beans figure into hundredths
 * for a row, a call or a check.
 */
const hc = (beans: number) => Math.round(beans * 100);
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/58BAwAI/AL+n1z9zwAAAABJRU5ErkJggg==';

type Id = { pk: string; privateKey: crypto.KeyObject };
function newId(): Id {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return { pk: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex'), privateKey };
}

function signedHeaders(method: string, path: string, body: string, id: Id): Record<string, string> {
    const ts = Date.now();
    const nonce = crypto.randomBytes(16).toString('hex');
    const canonical = { method, path: path.split('?')[0], timestamp: ts, nonce, body };
    return {
        'X-Public-Key': id.pk,
        'X-Signature': signRequest(id.privateKey, canonical),
        [SIGNED_FOR_HEADER]: signedForHost(),
        'X-Timestamp': String(ts),
        'X-Nonce': nonce,
    };
}

let beforeCall: () => void = () => {};

type Res = { status: number; text: string; body: any; etag: string | null };
async function get(path: string, id?: Id, extra: Record<string, string> = {}): Promise<Res> {
    beforeCall();
    const res = await fetch(`${BASE}${path}`, { headers: { ...(id ? signedHeaders('GET', path, '', id) : {}), ...extra } });
    const text = await res.text();
    let body: any;
    try { body = JSON.parse(text); } catch { /* empty */ }
    return { status: res.status, text, body, etag: res.headers.get('etag') };
}
async function post(path: string, payload: unknown, id: Id): Promise<Res> {
    beforeCall();
    const body = JSON.stringify(payload);
    const res = await fetch(`${BASE}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...signedHeaders('POST', path, body, id) },
        body,
    });
    const text = await res.text();
    let json: any;
    try { json = JSON.parse(text); } catch { /* empty */ }
    return { status: res.status, text, body: json, etag: res.headers.get('etag') };
}

function signedWsQuery(id: Id): string {
    const ts = Date.now();
    const nonce = crypto.randomBytes(16).toString('hex');
    const sig = signSocket(id.privateKey, ts, nonce);
    return `pubkey=${id.pk}&ts=${ts}&nonce=${nonce}&sig=${encodeURIComponent(sig)}&${socketBinding()}`;
}
type Sock = { ws: WebSocket; events: any[]; raw: string[] };
function openSocket(url: string): Promise<Sock> {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(url, { rejectUnauthorized: false });
        const events: any[] = [];
        const raw: string[] = [];
        ws.on('message', (d) => { raw.push(d.toString()); try { events.push(JSON.parse(d.toString())); } catch { /* */ } });
        ws.on('open', () => resolve({ ws, events, raw }));
        ws.on('error', reject);
        setTimeout(() => reject(new Error('socket did not open')), 3000);
    });
}

async function main() {
    console.log('Privacy by default, on a local node as it ships...\n');
    const { initTls } = await import('./services/tls.js');
    const { wrapCreatePost } = await import('./post-test-helper.js');
    const se = await import('./state-engine.js');
    const createPost = wrapCreatePost(se.createPost);
    const { startHttpsServer, PUBLIC_READ_EXACT } = await import('./https-server.js');
    const GLOBAL_COMMUNITY = 'https://global.beanpool.org';
    const { db } = await import('./db/db.js');
    const { recordActivity } = await import('./db/activity-feed-db.js');
    const { getProfileSwitches, setSwitchOverride } = await import('./config/node-profile.js');
    const { runPricingAggregationCycle } = await import('./pricing-aggregator.js');
    const { resetGatewayRateLimit } = await import('./gateway-rate-limit.js');
    const { pruneAuthAttempts } = await import('./auth-rate-limit.js');
    beforeCall = () => { resetGatewayRateLimit(); pruneAuthAttempts(Date.now() + 120_000); };

    await initTls();
    se.initStateEngine();
    const port = await startHttpsServer(0);
    BASE = `https://localhost:${port}`;
    assert(getProfileSwitches().guestListingsOnly === false, 'setup: a local node, without the visitors\' view');

    const member = (callsign: string, opts: { status?: string; visitor?: boolean; earned?: number; balance?: number; joinedAt?: string } = {}): Id => {
        const id = newId();
        db.prepare(`INSERT INTO members (public_key, callsign, status, joined_at, invited_by, invite_code, is_visitor, earned_credit_c)
                    VALUES (?, ?, ?, ?, 'seed', ?, ?, ?)`)
            .run(id.pk, callsign, opts.status ?? 'active', opts.joinedAt ?? new Date(Date.now() - 60 * DAY).toISOString(),
                `INV-${callsign.toUpperCase()}`, opts.visitor ? 1 : 0, hc(opts.earned ?? 0));
        setMemberPhoto(db, id.pk, TINY_PNG);
        db.prepare('INSERT OR REPLACE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, ?, 0)').run(id.pk, hc(opts.balance ?? 0));
        return id;
    };
    const alice = member('PrivAlice', { earned: 10, balance: 42.5 });
    const bob = member('PrivBob', { balance: -12 });
    const carol = member('PrivCarol');
    const sam = member('PrivSam', { status: 'disabled' }); // suspended: still a member, reads as a non-member
    const vera = member('PrivVera', { visitor: true, balance: 3 }); // a visitor's row
    const outsider = newId(); // signs, but no member here
    // The community's owner, for Settings' reads (the node has no admin password: Settings signs in with an owner's key).
    // Seeded where first needed (section 5), so every section before it runs on the members above alone.
    let settingsOwner: string | null = null;
    const asSettingsOwner = async (): Promise<Record<string, string>> => {
        const { ownerSessionHeaders, seedOwnerForTests } = await import('./admin-auth-test-harness.js');
        settingsOwner ??= seedOwnerForTests('Olwen');
        return ownerSessionHeaders(settingsOwner);
    };

    const tx = (id: string, from: string, to: string, beans: number, memo: string) =>
        db.prepare('INSERT INTO transactions (id, from_pubkey, to_pubkey, amount_c, memo, timestamp) VALUES (?, ?, ?, ?, ?, ?)')
            .run(id, from, to, hc(beans), memo, new Date().toISOString());
    tx('tx-priv-ab', alice.pk, bob.pk, 5, 'Sentinel memo alice to bob');
    tx('tx-priv-bc', bob.pk, carol.pk, 2, 'Sentinel memo bob to carol');
    tx('tx-priv-v', carol.pk, vera.pk, 1, 'Sentinel memo carol to vera');

    // ── 1. balances and trades ─────────────────────────────────────────────────────────────────
    console.log('── 1. balances and trades ──');
    {
        const own = await get(`/api/ledger/balance/${alice.pk}`, alice);
        assert(own.status === 200 && typeof own.body?.balance_c === 'number', `Alice reads her own balance (got ${own.status} ${own.text.slice(0, 80)})`);
        const other = await get(`/api/ledger/balance/${alice.pk}`, carol);
        assert(other.status === 403 && other.body?.code === 'own_only', `Carol is refused Alice's balance, 403 own_only (got ${other.status} ${other.text.slice(0, 80)})`);
        assert(!other.text.includes(String(hc(42.5))) && !other.text.includes('42.5') && !other.text.includes('trustStats'), "the refusal carries none of Alice's figures");
        const missing = await get(`/api/ledger/balance/${newId().pk}`, carol);
        assert(missing.status === 403, `a key that is no member here is refused the same way, never "not found" (got ${missing.status})`);
        const unsigned = await get(`/api/ledger/balance/${alice.pk}`);
        assert(unsigned.status === 401, `an unsigned read of a balance is refused (got ${unsigned.status})`);
        const outsiderRead = await get(`/api/ledger/balance/${alice.pk}`, outsider);
        assert(outsiderRead.status === 403, `a key that is no member here is refused Alice's balance (got ${outsiderRead.status})`);
        const suspended = await get(`/api/ledger/balance/${sam.pk}`, sam);
        assert(suspended.status === 200, `a suspended member still reads their own balance (got ${suspended.status})`);

        const ownTx = await get(`/api/ledger/transactions?publicKey=${bob.pk}`, bob);
        assert(ownTx.status === 200 && Array.isArray(ownTx.body) && ownTx.body.some((t: any) => t.id === 'tx-priv-ab') && ownTx.body.some((t: any) => t.id === 'tx-priv-bc'),
            `Bob reads his own transactions, both sides (got ${ownTx.status})`);
        const otherTx = await get(`/api/ledger/transactions?publicKey=${bob.pk}`, alice);
        assert(otherTx.status === 403 && otherTx.body?.code === 'own_only' && !otherTx.text.includes('Sentinel memo'),
            `Alice, who traded with Bob, is refused his history (got ${otherTx.status})`);
        const noKey = await get('/api/ledger/transactions', carol);
        assert(noKey.status === 403 && noKey.body?.code === 'own_only' && !noKey.text.includes('Sentinel memo'),
            `every transaction on the node, with no key, is refused (got ${noKey.status} ${noKey.text.slice(0, 80)})`);
        const noKeyUnsigned = await get('/api/ledger/transactions');
        assert(noKeyUnsigned.status === 401, `and refused unsigned (got ${noKeyUnsigned.status})`);

        const exp = await get('/api/ledger/export', alice);
        assert(exp.status === 200 && typeof exp.body?.transactionsCsv === 'string' && typeof exp.body?.balancesCsv === 'string',
            `Alice downloads her export (got ${exp.status})`);
        assert(exp.body?.transactionsCsv.includes('tx-priv-ab') && !exp.body?.transactionsCsv.includes('tx-priv-bc') && !exp.body?.transactionsCsv.includes('Sentinel memo bob to carol'),
            'her export holds her own transaction and nobody else\'s');
        assert(exp.body?.balancesCsv.includes(alice.pk) && !exp.body?.balancesCsv.includes(bob.pk) && !exp.body?.balancesCsv.includes(carol.pk)
            && exp.body?.balancesCsv.includes('Community Pool'),
            'its balances hold hers and the Community Pool, and no other member\'s');
        const expUnsigned = await get('/api/ledger/export');
        assert(expUnsigned.status === 401, `an unsigned export is refused (got ${expUnsigned.status})`);

        const vOwn = await get(`/api/ledger/balance/${vera.pk}`, vera);
        const vOther = await get(`/api/ledger/balance/${carol.pk}`, vera);
        const vTx = await get(`/api/ledger/transactions?publicKey=${vera.pk}`, vera);
        assert(vOwn.status === 200 && vTx.status === 200 && vOther.status === 403,
            `a visitor's row reads its own Beans and history and no one else's (own ${vOwn.status}, history ${vTx.status}, Carol's ${vOther.status})`);

        const pool = await get('/api/commons/balance');
        assert(pool.status === 200 && typeof pool.body?.balance_c === 'number', `the Commons pot stays public (got ${pool.status})`);
        const info = await get('/api/community/info');
        assert(info.status === 200, `the community's info stays public (got ${info.status})`);
    }

    // An enterprise Alice leads; Bob pays it for bread.
    const enterprise = se.createTreasury('Priv Bakery', TINY_PNG, 0, { leadKeeperPubkey: alice.pk, purpose: 'Bread' }).publicKey;
    tx('tx-priv-bread', bob.pk, enterprise, 4, 'Sentinel memo for the rye loaf');
    {
        const bal = await get(`/api/ledger/balance/${enterprise}`, carol);
        assert(bal.status === 200 && typeof bal.body?.balance_c === 'number', `an enterprise's balance stays open to a member (got ${bal.status})`);
        const keeperTx = await get(`/api/ledger/transactions?publicKey=${enterprise}`, alice);
        assert(keeperTx.status === 200 && Array.isArray(keeperTx.body) && keeperTx.body.some((t: any) => t.id === 'tx-priv-bread'),
            `its keeper reads its history (got ${keeperTx.status})`);
        const memberTx = await get(`/api/ledger/transactions?publicKey=${enterprise}`, carol);
        assert(memberTx.status === 403 && !memberTx.text.includes('Sentinel memo'), `a member who keeps nothing there is refused it (got ${memberTx.status})`);

        // Each row names the enterprise on its other side and no person (engine/ledger-enterprise.ts), through the real reads.
        tx('tx-priv-tip', enterprise, vera.pk, 1, 'Sentinel memo tip to vera');
        const rowOf = async (who: Id, id: string, of = who.pk) => (await get(`/api/ledger/transactions?publicKey=${of}`, who)).body.find((t: any) => t.id === id);
        const csvOf = async (who: Id, id: string) => String((await get('/api/ledger/export', who)).body?.transactionsCsv).split('\n').find(l => l.includes(id)) ?? '';
        const bread = await rowOf(bob, 'tx-priv-bread');
        assert(bread?.enterprise?.name === 'Priv Bakery' && Object.keys(bread.enterprise).join() === 'name', `Bob's row for the bread names the enterprise, and says nothing else of it (got ${JSON.stringify(bread?.enterprise)})`);
        const toCarol = await rowOf(bob, 'tx-priv-bc');
        assert(toCarol?.enterprise === null && !JSON.stringify(toCarol).includes('PrivCarol'), 'a row with a member says it is no enterprise, and names nobody');
        assert((await rowOf(alice, 'tx-priv-bread', enterprise))?.enterprise === null, "the enterprise's own history, read by its keeper: Bob's row is no enterprise's");
        assert((await rowOf(vera, 'tx-priv-tip'))?.enterprise?.name === null,
            'a visitor, who may not read an enterprise here, is told it is one and not its name');
        assert((await get('/api/ledger/export', vera)).status === 403, 'and has no export, so none names it');
        const header = String((await get('/api/ledger/export', bob)).body?.transactionsCsv).split('\n')[0];
        assert(header === 'Timestamp,Transaction_ID,From_Account,To_Account,Amount,Memo,Enterprise', `the export has a column for it, last (got ${header})`);
        assert((await csvOf(bob, 'tx-priv-bread')).endsWith(',Priv Bakery') && (await csvOf(bob, 'tx-priv-bc')).endsWith(','), 'the export names the enterprise on its row, and nobody on a row with a member');
        const setRow = (status: string, name = 'Priv Bakery') => db.prepare('UPDATE members SET status = ?, callsign = ? WHERE public_key = ?').run(status, name, enterprise);
        setRow('completed');
        assert((await rowOf(bob, 'tx-priv-bread'))?.enterprise?.name === 'Priv Bakery', 'wound up, it keeps its name on the row');
        setRow('pruned');
        assert((await rowOf(bob, 'tx-priv-bread'))?.enterprise?.name === null && (await csvOf(bob, 'tx-priv-bread')).endsWith(',An enterprise'), 'removed, it is an enterprise with no name');
        setRow('active', '=SUM(A1), "Bread"');
        assert((await csvOf(bob, 'tx-priv-bread')).endsWith(`,'=SUM(A1); 'Bread'`), `a name that starts like a formula is text in the export, in one column (got ${await csvOf(bob, 'tx-priv-bread')})`);
        setRow('active');
        const list = await get('/api/treasuries');
        assert(list.status === 401 && list.body?.code === 'members_only' && !list.text.includes(enterprise),
            `the treasuries list is its members': a stranger is refused it, 401 members_only (got ${list.status} ${list.text.slice(0, 80)})`);
        const memberList = await get('/api/treasuries', carol);
        assert(memberList.status === 200 && memberList.text.includes(enterprise), `a member reads it (got ${memberList.status})`);
    }

    // ── 2. a Decision about a member ───────────────────────────────────────────────────────────
    console.log('\n── 2. a Decision about a member shows their balance to its voters only ──');
    const wsBase = `${BASE.replace('https', 'wss')}/ws`;
    const carolSock = await openSocket(`${wsBase}?${signedWsQuery(carol)}`);
    const strangerSock = await openSocket(wsBase);
    await sleep(200);
    // A completed trade is Alice's standing to propose (her earned_credit badge is none).
    const tradedAt = new Date().toISOString();
    db.prepare(`INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, amount_c, status, created_at, completed_at)
                VALUES (?, ?, ?, ?, ?, 'completed', ?, ?)`).run(crypto.randomUUID(), crypto.randomUUID(), alice.pk, carol.pk, hc(5), tradedAt, tradedAt);
    // A removal Alice proposed before removal by vote S3 (since then only an admin's pause opens one), still open: what it
    // records about Bob is what each reader is served below.
    const { removalProposedFromBefore } = await import('./decisions-from-before-test-fixture.js');
    const decisionId = removalProposedFromBefore({ authorPubkey: alice.pk, title: 'Remove PrivBob', description: 'A privacy test Decision about Bob', subject: bob.pk }).id as string | undefined;
    const proposed = await get(`/api/commons/decisions/${decisionId}`, alice);
    assert(proposed.status === 200 && !!decisionId, `Alice's removal of Bob is open (got ${proposed.status} ${proposed.text.slice(0, 160)})`);
    assert(proposed.body?.decision?.params?.balance_c === hc(-12) && proposed.body?.decision?.params?.debt_c === hc(12),
        'Alice, who may vote in it, is answered with his balance and debt');
    await sleep(300);
    // Joined after it opened: a member, with no vote in it.
    const dora = member('PrivDora', { joinedAt: new Date(Date.now() + 1000).toISOString() });
    {
        const card = (r: Res) => (r.body?.decisions ?? []).find((d: any) => d.id === decisionId);
        const voterList = await get('/api/commons/decisions', carol);
        const voterOne = await get(`/api/commons/decisions/${decisionId}`, carol);
        assert(card(voterList)?.params?.balance_c === hc(-12) && card(voterList)?.params?.debt_c === hc(12),
            `Carol, a voter, reads Bob's balance on its card in the list (got ${JSON.stringify(card(voterList)?.params)})`);
        assert(voterOne.body?.decision?.params?.balance_c === hc(-12), 'and in the Decision itself');
        const subject = await get(`/api/commons/decisions/${decisionId}`, bob);
        assert(subject.body?.decision?.params?.balance_c === hc(-12), 'Bob reads his own');
        for (const [who, id] of [['Dora, who joined after it opened', dora], ['a suspended member', sam]] as const) {
            const l = await get('/api/commons/decisions', id);
            const one = await get(`/api/commons/decisions/${decisionId}`, id);
            const p1 = card(l)?.params ?? {};
            const p2 = one.body?.decision?.params ?? {};
            assert(l.status === 200 && !!card(l) && !('balance_c' in p1) && !('debt_c' in p1) && !('balance' in p1) && !('debt' in p1) && p1.memberName === 'PrivBob',
                `${who} sees the card, and not Bob's balance or debt, in the list (got ${l.status} ${JSON.stringify(p1)})`);
            assert(one.status === 200 && !('balance_c' in p2) && !('debt_c' in p2) && !('balance' in p2) && !('debt' in p2), `${who} does not see them in the Decision either (got ${one.status})`);
        }
        // Anyone who is no member here is refused the Decision itself, and so learns nothing of whom it is about (section 9).
        for (const [who, id, status] of [["a visitor's row", vera, 403], ['a key that is no member here', outsider, 403], ['a stranger (unsigned)', undefined, 401]] as const) {
            const l = await get('/api/commons/decisions', id);
            const one = await get(`/api/commons/decisions/${decisionId}`, id);
            assert(l.status === status && one.status === status && l.body?.code === 'members_only' && one.body?.code === 'members_only'
                && ![l.text, one.text].some(t => t.includes('PrivBob') || t.includes(bob.pk) || t.includes('"debt"') || t.includes('"debt_c"')),
                `${who} is refused the list and the Decision, ${status} members_only, naming nobody (got ${l.status}/${one.status})`);
        }
        const created = carolSock.events.find(e => e.type === 'decision_created');
        assert(!!created && !('balance_c' in (created.decision?.params ?? {})) && !('debt_c' in (created.decision?.params ?? {}))
            && !('balance' in (created.decision?.params ?? {})) && !('debt' in (created.decision?.params ?? {})),
            "the live feed's decision_created carries neither, even to a voter's socket (she reads them from the Decision)");
        assert(!strangerSock.raw.some(r => r.includes('"debt"') || r.includes('"debt_c"')), "a stranger's socket is sent nothing with a debt in it");
        const outside = await get(`/api/ledger/balance/${bob.pk}`, carol);
        assert(outside.status === 403, `outside the Decision, Carol still may not read Bob's balance (got ${outside.status})`);
    }
    carolSock.ws.close();
    strangerSock.ws.close();

    // ── 3. the activity feed ───────────────────────────────────────────────────────────────────
    console.log('\n── 3. the activity feed shows a trade to its two people only ──');
    {
        recordActivity('member_joined', dora.pk, null, { callsign: 'PrivDora' });
        recordActivity('trade_completed', alice.pk, bob.pk, { postId: 'post-priv', postTitle: 'Sentinel loaf', amount_c: hc(6) });
        const feedOf = async (id: Id, extra: Record<string, string> = {}) => get('/api/activity/feed', id, extra);
        const a = await feedOf(alice);
        const b = await feedOf(bob);
        const c = await feedOf(carol);
        const trades = (r: Res) => (r.body?.feed ?? []).filter((e: any) => e.eventType === 'trade_completed');
        assert(a.status === 200 && trades(a).length === 1, `Alice, the seller, sees the trade (got ${trades(a).length})`);
        assert(trades(b).length === 1, `Bob, the buyer, sees it (got ${trades(b).length})`);
        assert(c.status === 200 && trades(c).length === 0 && !c.text.includes('Sentinel loaf'), `Carol does not (got ${trades(c).length})`);
        assert((c.body?.feed ?? []).some((e: any) => e.eventType === 'member_joined'), 'Carol still sees who joined');
        const cached = await feedOf(carol, { 'If-None-Match': a.etag ?? '' });
        assert(cached.status === 200 && trades(cached).length === 0, `Alice's ETag is never confirmed to Carol (got ${cached.status})`);
        const again = await feedOf(alice, { 'If-None-Match': a.etag ?? '' });
        assert(again.status === 304, `Alice's own copy still revalidates (got ${again.status})`);
    }

    // ── 4. an enterprise's book ────────────────────────────────────────────────────────────────
    console.log("\n── 4. an enterprise's book: the amounts are open, the people only to its keepers ──");
    {
        const line = (r: Res) => (r.body?.entries ?? []).find((e: any) => e.id === 'tx-priv-bread');
        const keeper = await get(`/api/treasury/${enterprise}/ledger`, alice);
        assert(keeper.status === 200 && line(keeper)?.counterparty === bob.pk && line(keeper)?.memo === 'Sentinel memo for the rye loaf',
            `its keeper reads who paid and the memo (got ${keeper.status} ${JSON.stringify(line(keeper))})`);
        const payer = await get(`/api/treasury/${enterprise}/ledger`, bob);
        assert(line(payer)?.counterparty === bob.pk && line(payer)?.memo === 'Sentinel memo for the rye loaf', 'Bob reads his own line in full');
        const other = await get(`/api/treasury/${enterprise}/ledger`, carol);
        assert(other.status === 200 && line(other)?.amount_c === hc(4) && line(other)?.counterpartyName === 'A member'
            && line(other)?.memo === '' && line(other)?.counterparty === '' && !other.text.includes(bob.pk) && !other.text.includes('rye loaf'),
            `Carol reads the amount, not who paid or what they wrote (got ${JSON.stringify(line(other))})`);
        const flowOther = await get(`/api/treasury/${enterprise}`, carol);
        assert(flowOther.status === 200 && Array.isArray(flowOther.body?.flow) && flowOther.body.flow.some((f: any) => f.amount_c === hc(4))
            && !flowOther.text.includes('rye loaf'), `its page shows Carol, a member who keeps nothing there, the flow's amounts and no memo (got ${flowOther.status})`);
        const flowUnsigned = await get(`/api/treasury/${enterprise}`);
        assert(flowUnsigned.status === 401 && flowUnsigned.body?.code === 'members_only' && !flowUnsigned.text.includes('rye loaf') && !flowUnsigned.text.includes(alice.pk),
            `and is refused to a stranger (got ${flowUnsigned.status})`);
        const flowKeeper = await get(`/api/treasury/${enterprise}`, alice);
        assert(flowKeeper.text.includes('rye loaf'), 'and the memo to its keeper');

        // A deferred wage paid out names its keeper and the amount (the deciding review's 4125322206): it goes to that
        // keeper and the enterprise's keepers, and never to another member's socket.
        const kim = member('PrivKim');
        se.adminAssignTreasuryOperator(enterprise, kim.pk);
        se.transfer('genesis', enterprise, hc(20), 'Seed the bakery', 'direct', true);
        db.prepare('UPDATE members SET earned_surplus_c = ? WHERE public_key = ?').run(hc(20), enterprise);
        const kimSock = await openSocket(`${wsBase}?${signedWsQuery(kim)}`);
        const aliceSock = await openSocket(`${wsBase}?${signedWsQuery(alice)}`);
        const bystanderSock = await openSocket(`${wsBase}?${signedWsQuery(carol)}`);
        const keylessSock = await openSocket(wsBase);
        await sleep(200);
        se.recordDeferredWageClaim(enterprise, kim.pk, hc(7));
        assert(se.processDeferredWageClaims(enterprise) === 1, 'setup: the bakery pays Kim, a keeper, a deferred wage of 7');
        await sleep(300);
        const wage = (s: Sock) => s.events.find(e => e.type === 'deferred_wage_paid');
        assert(wage(kimSock)?.keeper === kim.pk && wage(kimSock)?.amount_c === hc(7), `Kim, the keeper it paid, hears it (got ${JSON.stringify(wage(kimSock))})`);
        assert(wage(aliceSock)?.keeper === kim.pk, "Alice, the bakery's lead keeper, hears it");
        assert(!bystanderSock.raw.some(r => r.includes('deferred_wage_paid')), "Carol, a member who keeps nothing there, hears no wage");
        assert(!keylessSock.raw.some(r => r.includes('deferred_wage_paid') || r.includes(kim.pk)), "a key-less socket hears no wage, and nothing that names Kim");
        for (const s of [kimSock, aliceSock, bystanderSock, keylessSock]) s.ws.close();
    }

    // ── 5 and 6. listings ──────────────────────────────────────────────────────────────────────
    console.log('\n── 5. who took a listing ──');
    const made = await post('/api/marketplace/posts', {
        type: 'offer', category: 'other', title: 'Sentinel ladder', description: 'A privacy test offer', authorPublicKey: alice.pk,
        lat: -28.5, lng: 153.5, photos: [TINY_PNG],
    }, alice);
    const offerId = made.body?.post?.id as string | undefined;
    assert(made.status === 200 && !!offerId, `Alice lists an offer with a photo (got ${made.status} ${made.text.slice(0, 120)})`);
    const photoUrl = made.body?.post?.photos?.[0] as string | undefined;
    const taken = await post('/api/marketplace/posts', {
        type: 'offer', category: 'other', title: 'Sentinel pumpkins', description: 'Taken by Bob', authorPublicKey: alice.pk, lat: -28.5, lng: 153.5, photos: [TINY_PNG],
    }, alice);
    const takenId = taken.body?.post?.id as string;
    db.prepare("UPDATE posts SET status = 'pending', accepted_by = ?, accepted_at = ?, pending_transaction_id = 'mtx-priv' WHERE id = ?")
        .run(bob.pk, new Date().toISOString(), takenId);
    {
        const byId = (r: Res, id: string) => (Array.isArray(r.body) ? r.body : []).find((p: any) => p.id === id);
        for (const [who, id, party] of [['Alice, its author', alice, true], ['Bob, who took it', bob, true], ['Carol', carol, false]] as const) {
            const r = await get(`/api/marketplace/posts?id=${takenId}`, id);
            const p = byId(r, takenId);
            if (party) assert(p?.acceptedBy === bob.pk && p?.pendingTransactionId === 'mtx-priv', `${who} reads who took it (got ${JSON.stringify({ by: p?.acceptedBy })})`);
            else assert(!!p && p.status === 'pending' && !('acceptedBy' in p) && !('acceptedByCallsign' in p) && !('pendingTransactionId' in p) && !r.text.includes(bob.pk),
                `${who} reads it spoken for, and not by whom (got ${JSON.stringify(p && { status: p.status, by: p.acceptedBy })})`);
        }
        const bobSock = await openSocket(`${wsBase}?${signedWsQuery(bob)}`);
        const carolSock2 = await openSocket(`${wsBase}?${signedWsQuery(carol)}`);
        await sleep(200);
        const full = se.getPosts({ id: takenId, includeAllScopes: true })[0];
        se.broadcast({ type: 'post_updated', post: full });
        await sleep(300);
        const ev = (s: Sock) => s.events.find(e => e.type === 'post_updated' && e.post?.id === takenId);
        assert(ev(bobSock)?.post?.acceptedBy === bob.pk, "Bob's socket gets who took it");
        assert(!!ev(carolSock2) && !('acceptedBy' in ev(carolSock2).post) && !carolSock2.raw.some(r => r.includes(bob.pk)),
            "Carol's socket gets the listing, without who took it");
        bobSock.ws.close();
        carolSock2.ws.close();

        // An admin is neither of its two people: the manager's data (/admin/data) lists it spoken for, and not by whom or
        // in which deal. An admin's look at a trade is the logged one (/admin/disputes, queue item 29, Marty 4 Oct).
        const { resetAdminAuthTarpit } = await import('./admin-auth.js');
        resetAdminAuthTarpit();
        const ownerHeaders = await asSettingsOwner();
        beforeCall();
        const dataRes = await fetch(`${BASE}/api/local/admin/data`, {
            method: 'POST', headers: { 'Content-Type': 'application/json', ...ownerHeaders }, body: JSON.stringify({}),
        });
        resetAdminAuthTarpit();
        const dataText = await dataRes.text();
        const adminPost = (JSON.parse(dataText)?.posts ?? []).find((p: any) => p.id === takenId);
        const adminPostText = JSON.stringify(adminPost ?? null);
        assert(dataRes.status === 200 && !!adminPost && adminPost.status === 'pending',
            `the admin's data lists it, spoken for (got ${dataRes.status} ${adminPost ? adminPost.status : dataText.slice(0, 120)})`);
        assert(!!adminPost && !('acceptedBy' in adminPost) && !('acceptedByCallsign' in adminPost) && !('pendingTransactionId' in adminPost)
            && !adminPostText.includes(bob.pk) && !adminPostText.includes('PrivBob') && !dataText.includes('mtx-priv'),
            `and not by whom or in which deal (got ${JSON.stringify(adminPost && { by: adminPost.acceptedBy, name: adminPost.acceptedByCallsign, deal: adminPost.pendingTransactionId })})`);
    }

    console.log("\n── 6. a local community's listings are its members' ──");
    {
        const reads = [
            '/api/marketplace/posts',
            `/api/marketplace/posts?id=${offerId}`,
            '/api/marketplace/posts?sync=true',
            '/api/marketplace/posts?updatedAfter=2000-01-01T00:00:00.000Z',
            '/api/marketplace/posts?lat=-28.5&lng=153.5&radiusKm=10',
        ];
        for (const path of reads) {
            for (const [who, id, status] of [['a stranger (unsigned)', undefined, 401], ['a key that is no member here', outsider, 403], ["a visitor's row", vera, 403]] as const) {
                const r = await get(path, id);
                assert(r.status === status && r.body?.code === 'members_only' && r.body?.global === GLOBAL_COMMUNITY && !r.text.includes('Sentinel ladder'),
                    `${who} is refused ${path}, ${status} members_only with the global community's address (got ${r.status} ${r.text.slice(0, 100)})`);
            }
            for (const [who, id] of [['Carol, a member', carol], ['a suspended member', sam]] as const) {
                const r = await get(path, id);
                assert(r.status === 200 && Array.isArray(r.body), `${who} reads ${path} (got ${r.status})`);
            }
        }
        const board = await get('/api/marketplace/posts', carol);
        assert(board.body?.some((p: any) => p.id === offerId && typeof p.lat === 'number'), 'the member reads the listing and its pin');

        // A visitor's row may still hold a listing from before visitors were refused one, and may take it down: it reads
        // its own listings, and nothing else of the board.
        db.prepare("INSERT INTO posts (id, type, category, title, description, price_c, author_pubkey, active, status) VALUES ('priv-vera-old', 'offer', 'other', 'Sentinel old visitor offer', 'd', 100, ?, 1, 'active')").run(vera.pk); // 1 Bean
        const own = await get(`/api/marketplace/posts?author=${vera.pk}`, vera);
        assert(own.status === 200 && Array.isArray(own.body) && own.body.length === 1 && own.body[0].id === 'priv-vera-old',
            `a visitor's row reads its own listing (got ${own.status} ${own.text.slice(0, 100)})`);
        const others = await get(`/api/marketplace/posts?author=${alice.pk}`, vera);
        assert(others.status === 403 && others.body?.code === 'members_only', `and is refused another's (got ${others.status})`);
        const sneaky = await get(`/api/marketplace/posts?author=${vera.pk}&id=${offerId}`, vera);
        assert(sneaky.status === 200 && Array.isArray(sneaky.body) && sneaky.body.length === 0, `its own read never carries anyone else's listing (got ${sneaky.text.slice(0, 80)})`);
        const takeDown = await post('/api/marketplace/posts/remove', { id: 'priv-vera-old', authorPublicKey: vera.pk }, vera);
        assert(takeDown.status === 200, `and takes it down (got ${takeDown.status} ${takeDown.text.slice(0, 100)})`);

        // The pricing guide, public on every node, takes a matching listing's photo as an item's thumbnail: a listing whose
        // title is a catalogue item's name (#1286's open question 3, measured).
        const eggs = await post('/api/marketplace/posts', {
            type: 'offer', category: 'food', title: 'Free-range Eggs (Dozen)', description: 'Sentinel eggs', price_c: hc(6), authorPublicKey: alice.pk,
            lat: -28.5, lng: 153.5, photos: [TINY_PNG],
        }, alice);
        const eggsId = eggs.body?.post?.id as string;
        runPricingAggregationCycle();
        const thumb = (db.prepare("SELECT thumbnail_url FROM pricing_guide_items WHERE id = 'fp-001'").get() as { thumbnail_url: string | null } | undefined)?.thumbnail_url;
        assert(eggs.status === 200 && !!eggsId && typeof thumb === 'string' && thumb.includes(eggsId),
            `setup: Alice lists eggs with a photo, and the pricing guide takes it as the eggs' thumbnail (${thumb})`);

        // No public read gives a stranger a listing's id, or a URL of its photo.
        let leaks = 0;
        const carriesListing = (text: string) => [offerId!, takenId, eggsId].some(id => text.includes(id));
        for (const path of PUBLIC_READ_EXACT) {
            const r = await get(path);
            if (carriesListing(r.text)) { leaks++; console.error(`  ${path} carries a listing id`); }
        }
        for (const path of [`/api/treasury/${enterprise}`, `/api/enterprise/${enterprise}`, `/api/community/membership/${alice.pk}`, '/api/pricing-guide?category=food']) {
            for (const id of [undefined, outsider, vera]) {
                const r = await get(path, id);
                if (carriesListing(r.text)) { leaks++; console.error(`  ${path} carries a listing id to ${id ? 'a non-member' : 'a stranger'}`); }
            }
        }
        assert(leaks === 0, `no public read hands a stranger, a key that is no member here or a visitor's row a listing's id (${leaks} did)`);

        // A listing's photo is its listing's: its URL carries a key (132 bits) that only a read of the listing hands out,
        // and the photo is served to that URL only, unsigned, as an <img> asks.
        const guessed = await get(`/api/marketplace/posts/${crypto.randomUUID()}/photos/0`);
        assert(guessed.status === 404, `a made-up listing's photo is 404 (${guessed.status})`);
        assert(typeof photoUrl === 'string' && photoUrl.includes(offerId!) && /[?&]k=[A-Za-z0-9_-]{22}$/.test(photoUrl),
            `the photo's URL Alice is answered with carries its key (${photoUrl})`);
        const withKey = await get(photoUrl!);
        assert(withKey.status === 200 && withKey.text.length > 0, `that URL opens the photo, unsigned (${withKey.status})`);
        const bare = `/api/marketplace/posts/${offerId}/photos/0`;
        const v = new URL(photoUrl!, BASE).searchParams.get('v')!;
        const eggsUrl = (await get(`/api/marketplace/posts?id=${eggsId}`, carol)).body?.[0]?.photos?.[0] as string | undefined;
        const eggsKey = eggsUrl ? new URL(eggsUrl, BASE).searchParams.get('k') : null;
        for (const [what, path, id] of [
            ['with no key, unsigned', bare, undefined],
            ['with no key, signed by a member', bare, carol],
            ['with its version and no key', `${bare}?v=${v}`, undefined],
            ['with a wrong key', `${bare}?v=${v}&k=${'A'.repeat(22)}`, undefined],
            ["with another listing's photo key", `${bare}?v=${v}&k=${eggsKey}`, undefined],
        ] as const) {
            const r = await get(path, id);
            assert(r.status === 404 && r.body?.error === 'Photo not found', `the photo ${what} is 404, as no photo (${r.status})`);
        }
        const memberRead = await get(`/api/marketplace/posts?id=${offerId}`, carol);
        const memberUrl = memberRead.body?.[0]?.photos?.[0] as string | undefined;
        assert(memberUrl === photoUrl && (await get(memberUrl!)).status === 200, 'a member reading the listing gets the same keyed URL, which opens it');
        const synced = await get('/api/marketplace/posts?sync=true', sam);
        const samUrl = (synced.body as any[] | undefined)?.find(p => p.id === offerId)?.photos?.[0];
        assert(samUrl === photoUrl, "a suspended member's sync, which reads the board, gets it too");

        // A photo replaced is a new key: the old one opens nothing.
        db.prepare("UPDATE post_photos SET updated_at = '2031-01-01T00:00:00.000Z' WHERE post_id = ? AND order_num = 0").run(eggsId);
        const staleEggs = await get(eggsUrl!);
        const freshEggs = (await get(`/api/marketplace/posts?id=${eggsId}`, carol)).body?.[0]?.photos?.[0] as string | undefined;
        assert(staleEggs.status === 404 && !!freshEggs && freshEggs !== eggsUrl && (await get(freshEggs)).status === 200,
            `after a photo changes, its old URL and key are 404 and the listing's new one opens it (${staleEggs.status})`);

        // The pricing guide's thumbnail of a listing's photo: for a member, its keyed URL; for nobody else, none.
        const eggsItem = (r: Res) => (r.body?.items ?? []).find((i: any) => i.id === 'fp-001');
        const guideMember = await get('/api/pricing-guide?category=food', carol);
        const memberThumb = eggsItem(guideMember)?.thumbnailUrl as string | undefined;
        assert(memberThumb === freshEggs && (await get(memberThumb!)).status === 200,
            `a member's pricing guide shows the eggs listing's photo, by its keyed URL (${memberThumb})`);
        for (const [who, id] of [['a stranger (unsigned)', undefined], ['a key that is no member here', outsider], ["a visitor's row", vera]] as const) {
            const r = await get('/api/pricing-guide?category=food', id);
            assert(r.status === 200 && !!eggsItem(r) && eggsItem(r).thumbnailUrl === undefined && !r.text.includes(eggsId),
                `${who} reads the pricing guide's eggs, without the listing's photo (${r.status} ${JSON.stringify(eggsItem(r)?.thumbnailUrl)})`);
        }

        const entPost = createPost('offer', 'food', 'Sentinel bakery loaf', 'Enterprise listing', hc(1), 'fixed', enterprise, -28.5, 153.5, undefined, false, undefined, false, { createdBy: alice.pk });
        assert(!!entPost?.id, 'setup: the enterprise lists a loaf');
        const pageStranger = await get(`/api/treasury/${enterprise}`);
        const pageMember = await get(`/api/treasury/${enterprise}`, carol);
        assert(pageStranger.status === 401 && pageStranger.body?.code === 'members_only' && !pageStranger.text.includes('Sentinel bakery loaf') && !pageStranger.text.includes(entPost!.id),
            `the enterprise's page, with its listings, is refused to a stranger (got ${pageStranger.status})`);
        assert(pageMember.body?.posts?.some((p: any) => p.id === entPost!.id), 'and lists them to a member');

        const unsignedSock = await openSocket(wsBase);
        const outsiderSock = await openSocket(`${wsBase}?${signedWsQuery(outsider)}`);
        const memberSock = await openSocket(`${wsBase}?${signedWsQuery(carol)}`);
        await sleep(200);
        const another = await post('/api/marketplace/posts', {
            type: 'offer', category: 'other', title: 'Sentinel spade', description: 'Doorbell check', authorPublicKey: alice.pk, lat: -28.5, lng: 153.5, photos: [TINY_PNG],
        }, alice);
        assert(another.status === 200, 'Alice lists another offer');
        await sleep(400);
        assert(memberSock.events.some(e => e.type === 'new_post'), "a member's socket hears it");
        for (const [who, s] of [['an unsigned', unsignedSock], ['a non-member-signed', outsiderSock]] as const) {
            assert(!s.events.some(e => ['new_post', 'post_updated', 'post_removed'].includes(e.type)), `${who} socket hears no listing doorbell: it may not read the listings here`);
        }
        for (const s of [unsignedSock, outsiderSock, memberSock]) s.ws.close();
    }

    // ── 7. polls ───────────────────────────────────────────────────────────────────────────────
    console.log('\n── 7. polls are anonymous unless their creator chose an open vote ──');
    {
        // Alice's poll is made as every app before the choice made one: nothing said.
        const anon = await post('/api/marketplace/posts', {
            type: 'poll', title: 'Sentinel anonymous poll', description: '', authorPublicKey: alice.pk,
            pollOptions: [{ id: 'opt_a', text: 'Yes' }, { id: 'opt_b', text: 'No' }], durationDays: 7,
        }, alice);
        const anonId = anon.body?.post?.id as string;
        assert(anon.status === 200 && anon.body?.post?.pollOpenVote === false, `a poll made without the choice is anonymous (got ${anon.status} ${JSON.stringify(anon.body?.post?.pollOpenVote)})`);
        const open = await post('/api/marketplace/posts', {
            type: 'poll', title: 'Sentinel open poll', description: '', authorPublicKey: carol.pk, pollOpenVote: true,
            pollOptions: [{ id: 'opt_a', text: 'Yes' }, { id: 'opt_b', text: 'No' }], durationDays: 7,
        }, carol);
        const openId = open.body?.post?.id as string;
        assert(open.status === 200 && open.body?.post?.pollOpenVote === true, `Carol makes an open vote (got ${open.status} ${open.text.slice(0, 120)})`);
        const notQuite = await post('/api/marketplace/posts', {
            type: 'poll', title: 'Sentinel not-quite-open poll', description: '', authorPublicKey: dora.pk, pollOpenVote: 'true',
            pollOptions: [{ id: 'opt_a', text: 'Yes' }, { id: 'opt_b', text: 'No' }], durationDays: 7,
        }, dora);
        assert(notQuite.status === 200 && notQuite.body?.post?.pollOpenVote === false, 'only `true` opens a vote: anything else is anonymous');

        const carolSock3 = await openSocket(`${wsBase}?${signedWsQuery(carol)}`);
        await sleep(200);
        const v1 = await post(`/api/marketplace/posts/${anonId}/vote`, { optionId: 'opt_b' }, bob);
        assert(v1.status === 200 && v1.body?.post?.userVotedOptionId === 'opt_b' && !('pollVotes' in (v1.body?.post ?? {})),
            `Bob votes on the anonymous poll: told his own choice, and no voter list (got ${v1.status} ${v1.text.slice(0, 120)})`);
        const v2 = await post(`/api/marketplace/posts/${openId}/vote`, { optionId: 'opt_a' }, bob);
        assert(v2.status === 200 && Array.isArray(v2.body?.post?.pollVotes) && v2.body.post.pollVotes.some((v: any) => v.voterPubkey === bob.pk),
            `Bob votes on the open one, and a member is answered with its voters (got ${v2.status})`);
        await sleep(400);
        const anonEv = carolSock3.events.filter(e => e.type === 'post_updated' && e.post?.id === anonId);
        assert(anonEv.length > 0 && anonEv.every(e => !('pollVotes' in e.post) && !('userVotedOptionId' in e.post)),
            "a member's socket hears the anonymous poll change, with neither its voters nor Bob's own choice");
        const openEv = carolSock3.events.filter(e => e.type === 'post_updated' && e.post?.id === openId);
        assert(openEv.some(e => Array.isArray(e.post.pollVotes)) && openEv.every(e => !('userVotedOptionId' in e.post)),
            "and hears the open vote's voters, without Bob's own choice riding along as hers");
        carolSock3.ws.close();

        const find = (r: Res, id: string) => (Array.isArray(r.body) ? r.body : []).find((p: any) => p.id === id);
        for (const [who, id] of [['Alice, its author', alice], ['Bob, the voter', bob], ['Carol', carol], ['a suspended member', sam]] as const) {
            for (const path of ['/api/marketplace/posts?type=poll', `/api/marketplace/posts?id=${anonId}`, '/api/marketplace/posts?sync=true']) {
                const r = await get(path, id);
                const p = find(r, anonId);
                if (path.includes('sync') && !p) continue;
                assert(!!p && p.totalVotes === 1 && p.pollOptions?.find((o: any) => o.id === 'opt_b')?.votes === 1 && !('pollVotes' in p) && p.pollOpenVote === false,
                    `${who} reads the anonymous poll's counts and no voters on ${path}`);
            }
        }
        for (const [who, id, voters] of [['Alice', alice, true], ['Bob', bob, true], ['Carol, its creator', carol, true], ['a suspended member', sam, false]] as const) {
            const r = await get(`/api/marketplace/posts?id=${openId}`, id);
            const p = find(r, openId);
            if (voters) assert(p?.pollOpenVote === true && Array.isArray(p?.pollVotes) && p.pollVotes.some((v: any) => v.voterPubkey === bob.pk && v.optionId === 'opt_a'),
                `${who}, a member, reads the open vote's voters`);
            else assert(!!p && !('pollVotes' in p), `${who} reads its counts only`);
        }

        const flipAfter = await post('/api/marketplace/posts/update', { id: openId, authorPublicKey: carol.pk, pollOpenVote: false }, carol);
        assert(flipAfter.status === 400 && /open vote/.test(flipAfter.body?.error ?? ''), `the open vote can't be made anonymous once voted on (got ${flipAfter.status} ${flipAfter.text.slice(0, 120)})`);
        const flipAnon = await post('/api/marketplace/posts/update', { id: anonId, authorPublicKey: alice.pk, pollOpenVote: true }, alice);
        assert(flipAnon.status === 400, `nor the anonymous one opened (got ${flipAnon.status})`);
        const stillAnon = find(await get(`/api/marketplace/posts?id=${anonId}`, carol), anonId);
        assert(stillAnon?.pollOpenVote === false && !('pollVotes' in stillAnon), 'the anonymous poll is still anonymous');
        const flipBefore = await post('/api/marketplace/posts/update', { id: notQuite.body?.post?.id, authorPublicKey: dora.pk, pollOpenVote: true }, dora);
        assert(flipBefore.status === 200 && flipBefore.body?.post?.pollOpenVote === true, `before anyone votes, its creator may still change it (got ${flipBefore.status} ${flipBefore.text.slice(0, 120)})`);

        let stored: number | null = null;
        try { stored = (db.prepare('SELECT poll_open_vote FROM posts WHERE id = ?').get(openId) as { poll_open_vote: number }).poll_open_vote; } catch { /* no such column */ }
        assert(stored === 1, 'the choice is stored with the post');
        const payload = await se.exportSyncState('privacy-test');
        const exported = (payload.posts ?? []).filter((p: any) => p.id === openId || p.id === anonId);
        assert(exported.find((p: any) => p.id === openId)?.pollOpenVote === true && exported.find((p: any) => p.id === anonId)?.pollOpenVote === false,
            'and replicates with it');
    }

    // ── 8. the landing card ────────────────────────────────────────────────────────────────────
    console.log("\n── 8. where a local node keeps the directory, the landing card's count is exact for members only ──");
    {
        // A lone listing 0.04° (4.45 km) south of its area's centre, and a point 49.9 km further south: within the card's
        // 50 km of the listing, 54.35 km from its area's centre. A stranger's exact count here would find the listing to
        // the metre by bisection (#1159); the deciding review of #1286 found this count was the one public way left to.
        const lone = createPost('offer', 'other', 'Sentinel lone offer', 'Far from the rest', 0, 'fixed', alice.pk, -35.04, 140.6);
        assert(!!lone?.id, 'setup: Alice lists a lone offer');
        setSwitchOverride('directoryMirror', true);
        const q = { lat: -35.04 - 49.9 / (6371 * Math.PI / 180), lng: 140.6 };
        const count = async (id?: Id) => {
            const r = await get(`/api/global/home?lat=${q.lat}&lng=${q.lng}`, id);
            return r.status === 200 ? r.body?.nearbyPosts?.count : -r.status;
        };
        const memberCount = await count(carol);
        assert(memberCount === 1, `a member's count is of the listings within 50 km of the point, the lone one among them (got ${memberCount})`);
        for (const [who, id] of [['a stranger (unsigned)', undefined], ['a key that is no member here', outsider], ["a visitor's row", vera], ['a suspended member', sam]] as const) {
            const n = await count(id);
            assert(n === 0, `${who}: the count is from each listing's area, whose centre is 54 km away, so the lone listing is not counted (got ${n})`);
        }
        setSwitchOverride('directoryMirror', false);
    }

    // ── 9. the rest of a local community ───────────────────────────────────────────────────────
    console.log("\n── 9. the rest of a local community is its members' too ──");
    {
        const { createCrowdfundProject } = await import('./db/db.js');
        const { resetAdminAuthTarpit } = await import('./admin-auth.js');
        // Bob backs the bakery, which is placed on the map; Bob runs a crowdfund; Alice proposes a Commons project; Alice's
        // Pulse channel lists a video on her own page elsewhere.
        db.prepare("INSERT INTO enterprise_pledges (id, keeper, enterprise, amount_c) VALUES ('pledge-priv', ?, ?, ?)").run(bob.pk, enterprise, hc(5));
        db.prepare('UPDATE members SET lat = ?, lng = ? WHERE public_key = ?').run(-28.5123457, 153.5123457, enterprise);
        const crowdfund = newId().pk;
        createCrowdfundProject(crowdfund, bob.pk, 'Sentinel priv roof fund', 'Sentinel roof for the hall', [TINY_PNG], hc(100), null);
        const project = se.createProject(alice.pk, 'Sentinel priv garden', 'Sentinel beds by the hall', hc(50));
        assert(!!project?.id, 'setup: Alice proposes a Commons project');
        db.prepare(`INSERT INTO creator_channels (id, owner_pubkey, platform, url, handle, category) VALUES ('chan-priv', ?, 'youtube', 'https://youtube.example/@privalice', 'privalice', 'food')`)
            .run(alice.pk);
        db.prepare(`INSERT INTO pulse_items (id, channel_id, owner_pubkey, platform, url, title, published_at, category, source)
                    VALUES ('item_priv', 'chan-priv', ?, 'youtube', 'https://youtube.example/watch?v=priv', 'Sentinel priv video', ?, 'food', 'manual')`)
            .run(alice.pk, new Date().toISOString());

        // Each read, and what a member reads in it: its people.
        const reads: Array<[string, (r: Res) => boolean]> = [
            ['/api/enterprises', r => r.text.includes(enterprise) && r.body?.treasuries?.some((t: any) => t.keepers?.some((k: any) => k.publicKey === alice.pk)
                && t.pledges?.some((p: any) => p.keeper === bob.pk && p.amount_c === hc(5)))],
            ['/api/treasuries', r => r.text.includes(enterprise) && r.text.includes(alice.pk)],
            ['/api/enterprises/map', r => r.body?.enterprises?.some((e: any) => e.publicKey === enterprise && e.lat === -28.5123457)],
            ['/api/map/enterprises', r => r.text.includes(enterprise)],
            ['/api/treasuries/map', r => r.text.includes(enterprise)],
            [`/api/enterprise/${enterprise}`, r => r.body?.keepers?.some((k: any) => k.publicKey === alice.pk) && r.body?.pledges?.some((p: any) => p.keeper === bob.pk && p.amount_c === hc(5))],
            [`/api/treasury/${enterprise}`, r => r.text.includes(alice.pk) && r.text.includes('PrivBob')],
            ['/api/commons/decisions', r => r.body?.decisions?.some((d: any) => d.id === decisionId && d.params?.memberName === 'PrivBob' && d.authorPubkey === alice.pk)],
            [`/api/commons/decisions/${decisionId}`, r => r.body?.decision?.params?.memberName === 'PrivBob'],
            ['/api/commons/projects', r => r.body?.projects?.some((p: any) => p.id === project!.id && p.proposerPubkey === alice.pk && p.proposerCallsign === 'PrivAlice')],
            ['/api/crowdfund/projects', r => r.text.includes(crowdfund) && r.text.includes(bob.pk)],
            [`/api/crowdfund/projects/${crowdfund}`, r => r.text.includes(crowdfund) && r.text.includes(bob.pk)],
            ['/api/pulse/feed', r => r.body?.items?.some((i: any) => i.id === 'item_priv' && i.ownerPubkey === alice.pk && i.callsign === 'PrivAlice' && i.url === 'https://youtube.example/watch?v=priv')],
        ];
        // What a refusal must never carry.
        const people = [alice.pk, bob.pk, 'PrivAlice', 'PrivBob', 'Priv Bakery', 'Sentinel priv', 'youtube.example', '-28.5123457'];
        const head = async (path: string, id?: Id): Promise<number> => {
            beforeCall();
            return (await fetch(`${BASE}${path}`, { method: 'HEAD', headers: id ? signedHeaders('HEAD', path, '', id) : {} })).status;
        };
        for (const [path, full] of reads) {
            for (const variant of [path, `${path}/`]) {
                for (const [who, id, status] of [['a stranger (unsigned)', undefined, 401], ['a key that is no member here', outsider, 403], ["a visitor's row", vera, 403]] as const) {
                    const r = await get(variant, id);
                    const named = people.filter(p => r.text.includes(p));
                    assert(r.status === status && r.body?.code === 'members_only' && r.body?.global === GLOBAL_COMMUNITY && named.length === 0,
                        `${who} is refused ${variant}, ${status} members_only with the global community's address (got ${r.status} ${r.text.slice(0, 90)}${named.length ? `; names ${named.join(', ')}` : ''})`);
                    const h = await head(variant, id);
                    assert(h === status, `${who}: a HEAD to ${variant} is ${status}, as its GET (got ${h})`);
                }
            }
            const member = await get(path, carol);
            assert(member.status === 200 && full(member), `Carol, a member, reads ${path} in full, naming its people (got ${member.status} ${member.text.slice(0, 90)})`);
            const suspended = await get(path, sam);
            assert(suspended.status === 200, `a suspended member reads ${path}, as the listings (got ${suspended.status})`);
        }

        // The totals stay public: the Commons pot and the community's counts, which name nobody.
        const pot = await get('/api/commons/balance');
        const info = await get('/api/community/info');
        assert(pot.status === 200 && typeof pot.body?.balance_c === 'number' && info.status === 200 && typeof info.body?.memberCount === 'number'
            && typeof info.body?.commonsBalance_c === 'number' && !people.some(p => pot.text.includes(p) || info.text.includes(p)),
            `the Commons pot and the community's counts stay public, naming nobody (${pot.status}, ${info.status})`);

        // F2: the recovery lookup by name is gone (S3): a restore finds its account from a verified sign-in. Asked by a prefix
        // or by the whole name, for a member with a sign-in copy, it answers 404 and names nobody.
        db.prepare(`INSERT INTO recovery_shares (owner_pubkey, holder_type, holder_ref, share_index, encrypted_share, share_iv, share_tag)
                    VALUES (?, 'sso', 'google', 1, 'c2hhcmU=', 'aXY=', 'dGFn')`).run(alice.pk);
        for (const typed of ['priv', 'privalice', 'PrivAlice']) {
            const r = await get(`/api/recovery/lookup/${typed}`);
            assert(r.status === 404 && r.body?.code === 'no_restore_by_name' && !r.text.includes(alice.pk) && !r.text.includes('PrivAlice') && !r.text.includes('data:image'),
                `the lookup by name for "${typed}" answers 404, naming nobody (got ${r.status} ${r.text.slice(0, 90)})`);
        }

        // F3: the membership probe answers only the key it asks about (multi-community review F3, 2026-10-01): to anyone
        // else, whether the key is a member is as private as its name.
        for (const [who, id] of [['a stranger (unsigned)', undefined], ['a key that is no member here', outsider], ["a visitor's row", vera], ['Carol, another member', carol]] as const) {
            const r = await get(`/api/community/membership/${alice.pk}`, id);
            assert(r.status === (id ? 403 : 401) && !('isMember' in (r.body ?? {})) && !r.text.includes('PrivAlice'),
                `${who}: the membership probe is refused, and says nothing of Alice's key (got ${r.status} ${r.text.slice(0, 90)})`);
        }
        const own = await get(`/api/community/membership/${alice.pk}`, alice);
        assert(own.body?.isMember === true && own.body?.callsign === 'PrivAlice', `signed by Alice's own key, it names her (got ${own.text.slice(0, 90)})`);

        // F5: the name check stays public (the join wizard asks it before there is a member), rate-limited per address: 15
        // a minute. What it tells anyone: whether a name is taken here.
        pruneAuthAttempts(Date.now() + 120_000);
        resetGatewayRateLimit();
        const statuses: number[] = [];
        for (let i = 0; i < 16; i++) statuses.push((await fetch(`${BASE}/api/members/callsign-available/PrivAlice`)).status);
        assert(statuses.slice(0, 15).every(st => st === 200) && statuses[15] === 429,
            `the name check answers 15 times a minute from one address, then 429 (got ${statuses.join(',')})`);
        pruneAuthAttempts(Date.now() + 120_000);
        const check = await get('/api/members/callsign-available/PrivAlice');
        assert(check.body?.available === false && !check.text.includes(alice.pk), `and says only that the name is taken (got ${check.text.slice(0, 90)})`);

        // Public-routes audit NEW-2: `?exclude=<key>` answered "available" exactly when that key held that name, so anyone
        // could confirm the name behind a key. The node ignores it, and takes whose name it is from the verified signer.
        pruneAuthAttempts(Date.now() + 120_000);
        resetGatewayRateLimit();
        const byExclude = await get(`/api/members/callsign-available/PrivAlice?exclude=${alice.pk}`);
        assert(byExclude.status === 200 && byExclude.body?.available === false,
            `an unsigned check of Alice's name with ?exclude=<her key> says taken, as for anyone (got ${byExclude.status} ${byExclude.text.slice(0, 90)})`);
        const byCarol = await get(`/api/members/callsign-available/PrivAlice?exclude=${alice.pk}`, carol);
        assert(byCarol.body?.available === false, `so does Carol's signed check naming Alice's key (got ${byCarol.text.slice(0, 90)})`);
        const ownName = await get('/api/members/callsign-available/PrivAlice', alice);
        assert(ownName.status === 200 && ownName.body?.available === true,
            `signed by Alice's own key, her own name reads as hers to keep for a rename (got ${ownName.status} ${ownName.text.slice(0, 90)})`);
        const othersName = await get('/api/members/callsign-available/PrivBob', alice);
        assert(othersName.body?.available === false, `and Bob's name is still taken for her (got ${othersName.text.slice(0, 90)})`);
        const joiner = newId();
        const freeForJoiner = await get('/api/members/callsign-available/Sentinel%20newcomer', joiner);
        const takenForJoiner = await get('/api/members/callsign-available/PrivAlice', joiner);
        assert(freeForJoiner.body?.available === true && takenForJoiner.body?.available === false,
            `a joining key that holds no name: a free name free, a member's name taken (got ${freeForJoiner.text.slice(0, 60)} / ${takenForJoiner.text.slice(0, 60)})`);
        pruneAuthAttempts(Date.now() + 120_000);
        resetGatewayRateLimit();

        // Beside the allowlist: the trust profile, a read of a member's standing and who brought them in, answers only a
        // member; a redeem gives an existing member's card only to that member's own key.
        // A visitor's row is refused it one step earlier, as every POST it may not make (visitor-allowlist.ts): not_a_member.
        for (const [who, id, code] of [['a key that is no member here', outsider, 'members_only'], ["a visitor's row", vera, 'not_a_member'], ['a suspended member', sam, 'members_only']] as const) {
            const r = await post('/api/trust/profile', { targetPubkey: alice.pk }, id);
            assert(r.status === 403 && r.body?.code === code && !r.text.includes('PrivAlice'),
                `${who} is refused Alice's trust profile, 403 ${code} (got ${r.status} ${r.text.slice(0, 90)})`);
        }
        const tp = await post('/api/trust/profile', { targetPubkey: alice.pk }, carol);
        assert(tp.status === 200 && tp.body?.callsign === 'PrivAlice', `Carol, a member, reads it (got ${tp.status})`);
        const code = se.generateInvite(bob.pk)!.code;
        const redeemBody = { code, publicKey: alice.pk, callsign: 'Sentinel joiner' };
        beforeCall();
        const unsignedRedeem = await fetch(`${BASE}/api/invite/redeem`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(redeemBody) });
        const unsignedCard = await unsignedRedeem.text();
        const outsiderCard = await post('/api/invite/redeem', redeemBody, outsider);
        assert(!unsignedCard.includes('PrivAlice') && !outsiderCard.text.includes('PrivAlice'),
            `a code's holder naming Alice's key, unsigned or signed by another key, gets no card of hers (got ${unsignedRedeem.status} ${unsignedCard.slice(0, 80)} / ${outsiderCard.status})`);
        const ownCard = await post('/api/invite/redeem', redeemBody, alice);
        assert(ownCard.body?.alreadyMember === true && ownCard.body?.member?.callsign === 'PrivAlice', `Alice, signing with her own key, gets her own card (got ${ownCard.status} ${ownCard.text.slice(0, 90)})`);

        // Settings reads the enterprises with an owner's key session, and nobody reads them there without one.
        resetAdminAuthTarpit();
        const admin = await get('/api/local/admin/treasury', undefined, await asSettingsOwner());
        assert(admin.status === 200 && admin.body?.treasuries?.some((t: any) => t.publicKey === enterprise && t.keepers?.some((k: any) => k.publicKey === alice.pk)),
            `Settings lists the enterprises to an owner's key session (got ${admin.status} ${admin.text.slice(0, 90)})`);
        resetAdminAuthTarpit();
        const noAdmin = await get('/api/local/admin/treasury');
        assert((noAdmin.status === 401 || noAdmin.status === 403) && !noAdmin.text.includes(enterprise), `and nobody without it (got ${noAdmin.status})`);
        resetAdminAuthTarpit();

        // A key-less socket hears no doorbell for any of them: it may read none of them here.
        const unsignedSock = await openSocket(wsBase);
        const outsiderSock = await openSocket(`${wsBase}?${signedWsQuery(outsider)}`);
        const memberSock = await openSocket(`${wsBase}?${signedWsQuery(carol)}`);
        await sleep(200);
        const COMMONS_EVENTS = ['project_created', 'project_updated', 'decision_created', 'decision_vote_cast', 'enterprise_location_updated', 'enterprise_wound_up'];
        for (const type of COMMONS_EVENTS) se.broadcast({ type, id: 'priv-doorbell' });
        await sleep(400);
        assert(COMMONS_EVENTS.every(t => memberSock.events.some(e => e.type === t)), "a member's socket hears each");
        for (const [who, s] of [['an unsigned', unsignedSock], ['a non-member-signed', outsiderSock]] as const) {
            const heard = s.events.filter(e => COMMONS_EVENTS.includes(e.type)).map(e => e.type);
            assert(heard.length === 0, `${who} socket hears none of them (heard ${JSON.stringify(heard)})`);
        }
        for (const s of [unsignedSock, outsiderSock, memberSock]) s.ws.close();
    }

    console.log(`\n${passed}/${run} checks passed.`);
    if (passed !== run) throw new Error(`${run - passed} check(s) failed`);
    console.log('⭐️ Balances and trades are private, local listings are members-only, and polls are anonymous by default.');
}

main().then(() => process.exit(0)).catch(e => { console.error('❌ Test failed:', e); process.exit(1); });
