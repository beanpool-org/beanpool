/**
 * What an enterprise's page says of each row of its account, as each reader gets it (engine/enterprise-rows.ts): its Recent
 * Activity (GET /api/treasury/:key, `flow`) and its Income & Spend (GET /api/treasury/:key/ledger, `row`). Sweep 23 Dec 2026,
 * row D: a keeper read "Escrow hold for offer <id>", and any other member only "Transfer".
 *
 *   1. The table: every kind of row an enterprise can have, and the exact words a keeper, the member on the other side and any
 *      other member read, made by the core function both apps draw it with (enterpriseRowName) from what the node sent.
 *   2. Nobody is sent the node's own note as a row's words, in either list; both lists say the same of the same row.
 *   3. To a member who is on neither side, no answer holds the other side's name or key, the deal's title, or what a person wrote.
 *   4. The notes this file tells apart are the ones the server writes, and its rows' memos are records: not one is reworded.
 *      Every note the server writes on a row with the Commons or another community is listed, with what an enterprise's page
 *      says of it or why it is on none: a new one turns this red, so it can't lose its reason unseen.
 *
 * Real deals through the engine, read over real HTTPS through the signature middleware.
 * Run: SERVER_SUITES_ONLY=test-enterprise-row-words node scripts/run-server-suites.mjs
 */
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
for (const k of ['CF_RECORD_NAME', 'NODE_ROLE', 'NODE_PROFILE', 'ENFORCE_READ_AUTH', 'ENFORCE_LEDGER_AUTH']) delete process.env[k];

import crypto from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { setMemberPhoto } from '@beanpool/engine';
import { enterpriseRowName, type EnterpriseRowFacts } from '@beanpool/core';
import { signRequest, SIGNED_FOR_HEADER, signedForHost } from './signed-request-test-helper.js';
import { TEST_PHOTO, wrapCreatePost } from './post-test-helper.js';

let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else console.error(`✗ ${msg}`);
}
/** The story's figures are Beans; the node's are whole hundredths. */
const hc = (beans: number) => Math.round(beans * 100);

interface Id { pk: string; priv: crypto.KeyObject; name: string }
function newId(name: string): Id {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return { pk: (publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex'), priv: privateKey, name };
}
let BASE = '';
let beforeCall: () => void = () => {};
async function get(id: Id, route: string): Promise<{ status: number; text: string; body: any }> {
    beforeCall();
    const ts = Date.now(); const nonce = crypto.randomBytes(16).toString('hex');
    const res = await fetch(`${BASE}${route}`, { headers: {
        'X-Public-Key': id.pk, 'X-Timestamp': String(ts), 'X-Nonce': nonce,
        'X-Signature': signRequest(id.priv, { method: 'GET', path: route.split('?')[0], timestamp: ts, nonce, body: '' }),
        [SIGNED_FOR_HEADER]: signedForHost(),
    } });
    const text = await res.text(); let body: any; try { body = JSON.parse(text); } catch { /* */ }
    return { status: res.status, text, body };
}

/** A row as each reader's page says it: `line` or `line / second line`. */
type Said = { keeper: string; party?: string; other: string };

async function main(): Promise<void> {
    console.log("An enterprise's rows, in the Ledger's words, as each reader may read them...\n");
    if (!process.env.BEANPOOL_DATA_DIR) throw new Error('BEANPOOL_DATA_DIR must be set to a fresh directory');
    const { initTls } = await import('./services/tls.js');
    const se = await import('./state-engine.js');
    const createPost = wrapCreatePost(se.createPost);
    const { startHttpsServer } = await import('./https-server.js');
    const { db } = await import('./db/db.js');
    const { resetGatewayRateLimit } = await import('./gateway-rate-limit.js');
    const { pruneAuthAttempts } = await import('./auth-rate-limit.js');
    beforeCall = () => { resetGatewayRateLimit(); pruneAuthAttempts(Date.now() + 120_000); };
    await initTls();
    se.initStateEngine();
    BASE = `https://localhost:${await startHttpsServer(0)}`;

    const olive = newId('Olive');
    se.seedGenesisMember(olive.pk, 'Olive');
    const member = (name: string): Id => {
        const id = newId(name);
        db.prepare(`INSERT INTO members (public_key, callsign, joined_at, invited_by, invite_code, status) VALUES (?, ?, ?, ?, ?, 'active')`)
            .run(id.pk, name, new Date(Date.now() - 60 * 86400_000).toISOString(), olive.pk, `INV-${name.toUpperCase()}`);
        setMemberPhoto(db, id.pk, 'https://example.com/a.jpg');
        db.prepare('INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, 0)').run(id.pk);
        if (!se.transfer('genesis', id.pk, hc(300), 'Seed grant', 'direct', true)) throw new Error('seed grant failed');
        createPost('offer', 'goods', `${name} seeds`, 'A packet', hc(1), 'fixed', id.pk, -28.55, 153.5, [], false);
        return id;
    };
    const kit = member('Kitkeeper'), mia = member('Miamaker'), rob = member('Robreader');
    const bakery = se.createTreasury('Riverside Bakery', TEST_PHOTO, 0, { leadKeeperPubkey: kit.pk, purpose: 'Bread' }).publicKey;
    const library = se.createTreasury('Tool Library', TEST_PHOTO, 0, { leadKeeperPubkey: olive.pk, purpose: 'Tools' }).publicKey;
    if (!se.transfer('genesis', bakery, hc(500), 'Seed grant', 'direct', true)) throw new Error('seed grant failed');
    db.prepare('DELETE FROM transactions WHERE to_pubkey = ?').run(bakery); // its page lists 20 rows, and this one is no part of the story

    let clock = Date.now() - 3600_000;
    /** Every row written since the last call gets the next minute, so each list's order is the order here. */
    const stamped = new Set<string>();
    const rowsMade = (): string[] => {
        const ids = (db.prepare('SELECT id FROM transactions WHERE from_pubkey = ? OR to_pubkey = ? ORDER BY rowid').all(bakery, bakery) as { id: string }[])
            .map(r => r.id).filter(id => !stamped.has(id));
        for (const id of ids) { stamped.add(id); clock += 60_000; db.prepare('UPDATE transactions SET timestamp = ? WHERE id = ?').run(new Date(clock).toISOString(), id); }
        return ids;
    };
    /** A row as the server writes it, where making the event itself is another suite's work (section 4 holds the note to the source). */
    const row = (from: string, to: string, memo: string) => {
        db.prepare('INSERT INTO transactions (id, from_pubkey, to_pubkey, amount_c, memo, timestamp) VALUES (?, ?, ?, ?, ?, ?)')
            .run(crypto.randomUUID(), from, to, hc(2), memo, new Date().toISOString());
    };
    const offerOf = (author: string, title: string) => createPost('offer', 'goods', title, 'One of a kind', hc(20), 'fixed', author, -28.55, 153.5, [], false)!.id;
    const buys = (title: string) => se.acceptPost(offerOf(mia.pk, title), bakery, undefined, { authSigner: kit.pk }).id;

    // ── 1. The table ────────────────────────────────────────────────────────────────────────────────────────────────
    console.log('--- 1. Each row, to a keeper, to the member on the other side, and to any other member ---');
    type Story = { what: string; make: () => void; rows: Said[] }[];
    const story: Story = [
        { what: 'it pays into trust', make: () => { buys('zqFlour'); },
            rows: [{ keeper: 'Held in trust: zqFlour (for Miamaker)', party: 'Held in trust: zqFlour (for Miamaker)', other: 'Held in trust: Market deal (for the seller)' }] },
        { what: 'a deal done', make: () => { se.completePostTransaction(buys('zqSalt'), bakery, undefined, { authSigner: kit.pk }); },
            rows: [{ keeper: 'Paid Miamaker: zqSalt', party: 'Paid Miamaker: zqSalt', other: 'Paid the seller: Market deal' }] },
        { what: 'a deal cancelled', make: () => { se.cancelPostTransaction(buys('zqYeast'), mia.pk); },
            rows: [
                { keeper: 'Held, then sent back: zqYeast', party: 'Held, then sent back: zqYeast', other: 'Held, then sent back: Market deal' },
                { keeper: 'Sent back: zqYeast', party: 'Sent back: zqYeast', other: 'Sent back: Market deal' },
            ] },
        { what: 'a buyer pays it', make: () => { se.completePostTransaction(se.acceptPost(offerOf(bakery, 'zqLoaf'), mia.pk).id, mia.pk); },
            rows: [{ keeper: 'Miamaker paid: zqLoaf', party: 'Miamaker paid: zqLoaf', other: 'The buyer paid: Market deal' }] },
        { what: 'a member sends it Beans', make: () => { se.transfer(mia.pk, bakery, hc(3), 'zqthanks for the rye'); },
            rows: [{ keeper: 'Received from Miamaker / zqthanks for the rye', party: 'Received from Miamaker / zqthanks for the rye', other: 'Received from a member' }] },
        { what: 'it sends a member Beans', make: () => { row(bakery, mia.pk, 'zqtray money'); },
            rows: [{ keeper: 'Sent to Miamaker / zqtray money', party: 'Sent to Miamaker / zqtray money', other: 'Sent to a member' }] },
        { what: 'a wage that waited', make: () => { row(bakery, mia.pk, `Deferred wage claim payout for ${crypto.randomUUID()}`); },
            rows: [{ keeper: 'Sent to Miamaker / Pay that was waiting', party: 'Sent to Miamaker / Pay that was waiting', other: 'Sent to a member' }] },
        { what: "a leaving member's gift", make: () => { row(mia.pk, bakery, 'Offboarding gift from Miamaker'); },
            rows: [{ keeper: 'Received from Miamaker', party: 'Received from Miamaker', other: 'Received from a member' }] },
        { what: 'another enterprise pays it', make: () => { row(library, bakery, 'Cakes for the open day'); },
            rows: [{ keeper: 'Received from Tool Library / Cakes for the open day', other: 'Received from Tool Library / Cakes for the open day' }] },
        { what: 'a grant', make: () => { row('COMMONS_POOL', bakery, 'Commons grant: A new oven'); }, rows: [{ keeper: 'The Commons / Grant: A new oven', other: 'The Commons / Grant: A new oven' }] },
        { what: 'a debt written off', make: () => { row('COMMONS_POOL', bakery, 'Deficit write-off: The flood'); }, rows: [{ keeper: 'The Commons / Debt written off: The flood', other: 'The Commons / Debt written off: The flood' }] },
        { what: 'its surplus', make: () => { row(bakery, 'COMMONS_POOL', 'Surplus swept to Commons above working capital ceiling (500 Beans)'); },
            rows: [{ keeper: 'The Commons / Surplus sent to the Commons', other: 'The Commons / Surplus sent to the Commons' }] },
        { what: 'its surplus, sent by a keeper', make: () => { row(bakery, 'COMMONS_POOL', `Surplus swept to Commons from ${bakery.slice(0, 8)}`); },
            rows: [{ keeper: 'The Commons / Surplus sent to the Commons', other: 'The Commons / Surplus sent to the Commons' }] },
        { what: 'its wind-up', make: () => { row(bakery, 'COMMONS_POOL', `Final wind-up sweep from ${bakery.slice(0, 8)}`); },
            rows: [{ keeper: 'The Commons / What was left when it wound up', other: 'The Commons / What was left when it wound up' }] },
        { what: 'its pledges', make: () => { row(`escrow_${bakery}`, bakery, 'Escrow Release: Funding Goal Reached'); }, rows: [{ keeper: 'Pledges to the project', other: 'Pledges to the project' }] },
        { what: 'a hold the node has no deal for', make: () => { row(`escrow_${crypto.randomUUID()}`, bakery, `Escrow refund for cancelled post ${crypto.randomUUID()}`); },
            rows: [{ keeper: 'Market deal', other: 'Market deal' }] },
    ];
    /** With another community, as the settlement and the commission write them: the key a note ends with is sent to nobody. A page lists 20 rows, so they are a second part. */
    const settlement = `xn-${crypto.randomUUID()}`;
    const elsewhere: Story = ([
        ['bridge_abcdef', `Cross-community sale (${settlement})`, 'Another community / Sale to another community'],
        ['bridge_abcdef', `Refunded — the other community had reached its credit limit (${settlement})`, 'Another community / Sent back: the other community had reached its credit limit'],
        ['bridge_abcdef', `Refunded — the other community did not complete the sale (${settlement})`, 'Another community / Sent back: the other community did not complete the sale'],
        ['bridge_abcdef', `Refunded — this purchase could not be confirmed with the other community (${settlement})`, 'Another community / Sent back: the purchase could not be confirmed with the other community'],
        ['bridge_abcdef', `Refunded — this cross-community purchase could not be completed (${settlement})`, 'Another community / Sent back: the purchase could not be completed'],
        ['COMMONS_POOL', `Refunded cross-community fee (${settlement})`, 'The Commons / Fee sent back for a purchase in another community'],
        ['COMMONS_POOL', 'Commissioning across the Riverside Link boundary', 'The Commons / To pay for a purchase in another community'],
        [`escrow_${settlement}`, `Released cross-community hold (${settlement})`, 'Sent back: Purchase in another community'],
    ] as const).map(([from, memo, said]) => ({ what: memo.replace(settlement, 'key'), make: () => row(from, bakery, memo), rows: [{ keeper: said, other: said }] }));

    const words = (facts: EnterpriseRowFacts | undefined): string => {
        if (!facts) return '(no facts)';
        const { text, note } = enterpriseRowName(facts);
        return note ? `${text} / ${note}` : text;
    };
    const readers = [['keeper', kit], ['party', mia], ['other', rob]] as const;
    /** Makes a part of the story, and holds what each reader's two lists say of its rows to the table. */
    const tell = async (part: Story) => {
        const expected: { id: string; what: string; said: Said }[] = [];
        for (const s of part) {
            s.make();
            const ids = rowsMade();
            assert(ids.length === s.rows.length, `setup: ${s.what} writes ${s.rows.length} row(s) on its account (${ids.length})`);
            ids.forEach((id, i) => expected.push({ id, what: s.what, said: s.rows[i] }));
        }
        const answers = new Map<string, { page: Awaited<ReturnType<typeof get>>; book: Awaited<ReturnType<typeof get>> }>();
        for (const [who, reader] of readers) {
            const page = await get(reader, `/api/treasury/${bakery}`);
            const book = await get(reader, `/api/treasury/${bakery}/ledger`);
            answers.set(who, { page, book });
            const flow = [...(page.body?.flow ?? [])].reverse().slice(-expected.length);
            assert(page.status === 200 && book.status === 200 && flow.length === expected.length, `${reader.name} reads both lists, ${expected.length} rows (${page.status}, ${book.status}, ${flow.length})`);
            expected.forEach(({ id, what, said }, i) => {
                const want = (who === 'party' ? said.party : undefined) ?? (who === 'keeper' ? said.keeper : said.other);
                const entry = (book.body?.entries ?? []).find((e: any) => e.id === id);
                const inFlow = words(flow[i]), inBook = words(entry?.row);
                assert(inFlow === want && inBook === want, `${what}, to ${who === 'keeper' ? 'a keeper' : who === 'party' ? 'the member on it' : 'another member'}: "${want}" (${JSON.stringify([inFlow, inBook])})`);
            });
        }
        return answers;
    };
    const answers = await tell(story);
    const withElsewhere = await tell(elsewhere);
    const memosBefore = JSON.stringify(db.prepare('SELECT id, memo FROM transactions ORDER BY rowid').all());

    // ── 2. The node's note ──────────────────────────────────────────────────────────────────────────────────────────
    console.log("\n--- 2. The node's own note is no row's words ---");
    const NODE_WORDS = /escrow|swept|sweep|payout|offboarding|write-off:|Commons grant:|cross-community|refunded|commissioning|boundary|x[nc]-|[0-9a-f]{8}-[0-9a-f]{4}-/i;
    for (const [who, { page, book }] of [...answers, ...withElsewhere]) {
        const flow = JSON.stringify(page.body?.flow), rows = JSON.stringify((book.body?.entries ?? []).map((e: any) => e.row));
        assert(!NODE_WORDS.test(flow) && !NODE_WORDS.test(rows), `${who}: neither list's facts hold a word or an id from it`);
        assert((page.body?.flow ?? []).every((f: any) => Number.isInteger(f.amount_c) && typeof f.incoming === 'boolean' && !!f.timestamp), `${who}: every row still has its amount, its way and its time`);
    }

    // ── 3. Nothing a reader may not know ────────────────────────────────────────────────────────────────────────────
    console.log('\n--- 3. A member on neither side ---');
    const other = answers.get('other')!;
    const flowText = JSON.stringify(other.page.body.flow);
    for (const [what, secret] of [["the other member's name", 'Miamaker'], ["the other member's key", mia.pk], ["a deal's title or a member's words", 'zq']] as const) {
        assert(!flowText.includes(secret) && !other.book.text.includes(secret), `neither list holds ${what}`);
        assert(JSON.stringify(answers.get('keeper')!.book.body.entries).includes(secret), `(a keeper's does: ${what})`);
    }
    // A removed member's name is on no page: a keeper reads the row without it.
    db.prepare("UPDATE members SET status = 'pruned' WHERE public_key = ?").run(mia.pk);
    const later = ((await get(kit, `/api/treasury/${bakery}/ledger`)).body?.entries ?? []).map((e: any) => e.row);
    assert(words(later[1]) === 'Paid the seller: zqSalt' && ![later, (await get(kit, `/api/treasury/${bakery}`)).body?.flow].some(rows => JSON.stringify(rows).includes('"name":"Miamaker"')), `a member since removed is not named (${words(later[1])})`);

    // ── 4. The notes ────────────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n--- 4. The notes are the ones the server writes, and stay as they are ---');
    const source = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const [file, note] of [
        ['./state-engine.ts', '`Deferred wage claim payout for '], ['./engine/member-wizards.ts', '`Offboarding gift from '],
        ['./decisions-engine.ts', '`Commons grant: '], ['./decisions-engine.ts', '`Deficit write-off: '],
        ['./federation-settlement-exchange.ts', "'Refunded — the other community had reached its credit limit'"],
        ['./federation-settlement-exchange.ts', "'Refunded — the other community did not complete the sale'"],
        ['./federation-settlement-exchange.ts', "'Refunded — this purchase could not be confirmed with the other community'"],
        ['./federation-settlement-exchange.ts', "'Refunded — this cross-community purchase could not be completed'"],
    ] as const) assert(source(file).includes(note), `${file} writes ${note}`);
    const cases = /function reversalMemo[\s\S]*?\n}\n/.exec(source('./federation-settlement-exchange.ts'))?.[0].match(/return '/g)?.length;
    assert(cases === 4, `a purchase that came back has those four notes and no other (${cases})`);

    // Every note on a row with the Commons or another community, by who writes it. ON: section 1 has its row. Else why no
    // enterprise's page shows it. A note that is a name (`memo`) is given by that function's own caller.
    const ON = 'on the page';
    const GONE = "a removed account's: its page answers 404 (below)";
    const PERSON = "a member's own row: nobody signs as an enterprise, and a debt is a member's";
    const HOLD = 'on the row of a hold, not of its enterprise';
    const NOTES: Record<string, string> = {
        'state-engine.ts `Surplus swept to Commons above working capital ceiling (': ON,
        'routes/treasury.ts `Surplus swept to Commons from ': ON,
        'state-engine.ts `Final wind-up sweep from ': ON,
        'federation-commission.ts `Commissioning across the ': ON,
        'federation-settlement-exchange.ts `Refunded cross-community fee (': ON,
        'federation-settlement-exchange.ts `Cross-community sale (': ON,
        'federation-settlement-exchange.ts `reversalMemo': ON,
        'federation-settlement-exchange.ts `Released cross-community hold (': ON,
        'federation-settlement-exchange.ts `Cross-community purchase (': HOLD,
        'federation-settlement-exchange.ts `Cross-community purchase fee (': HOLD,
        'engine/escrow-write-off.ts memo': HOLD,
        'engine/unfunded-pledges.ts CLOSED_ACCOUNT_PLEDGE_MEMO': HOLD,
        "state-engine.ts 'Working off a debt to the Commons'": PERSON,
        'state-engine.ts PAID_TO_COMMONS_MEMO': PERSON,
        'state-engine.ts `Settle bad debt for self-purged user: ': PERSON,
        'state-engine.ts `Return balance to Commons for self-purged user: ': PERSON,
        'state-engine.ts `Settle bad debt for pruned user: ': GONE,
        'state-engine.ts `Confiscate credit for pruned user: ': GONE,
        'engine/member-wizards.ts `Donation to Commons on member offboarding: ': GONE,
        'state-engine.ts memo': 'the hooks other files call these through',
        'state-engine.ts fromFloor': "the in-memory ledger's own move, inside moveToCommons: it writes no note",
    };
    /** The statements that write such a row themselves: a grant, a hardship grant (never an enterprise's), a write-off, and the monthly fee (an enterprise pays none). */
    const INSERTS: Record<string, number> = { 'decisions-engine.ts': 3, 'engine/audit.ts': 1 };
    const found = new Set<string>(), inserts: Record<string, number> = {};
    const here = new URL('./', import.meta.url);
    for (const file of (readdirSync(here, { recursive: true }) as string[]).filter(f => f.endsWith('.ts') && !/(^|\/)test-|harness|\.test\.ts$/.test(f))) {
        const code = source(`./${file}`).replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, '');
        for (const m of code.matchAll(/\b(?:(?:moveToCommons|payFromCommons)\((?:[^,;`':]+,){2}|mustTransfer\((?:[^,;`':]+,){3})\s*(`(?:\$\{)?[^`$(]*\(?|'[^']*'|[A-Za-z_]\w*)/g)) {
            found.add(`${file} ${m[1].replace('${', '').replace(/^`reversalMemo\($/, '`reversalMemo')}`);
        }
        const n = code.match(/INSERT (?:OR IGNORE )?INTO transactions[^`]*'COMMONS_POOL'/g)?.length;
        if (n) inserts[file] = n;
    }
    const unlisted = [...found].filter(n => !NOTES[n]), stale = Object.keys(NOTES).filter(n => !found.has(n));
    assert(unlisted.length === 0 && stale.length === 0, `every note on a Commons or another community's row is listed here (new: ${JSON.stringify(unlisted)}, gone: ${JSON.stringify(stale)})`);
    assert(JSON.stringify(inserts) === JSON.stringify(INSERTS), `and every statement that writes one (${JSON.stringify(inserts)})`);
    for (const [note, where] of Object.entries(NOTES)) {
        const text = /`(.+)$/.exec(note)?.[1];
        if (where === ON && text && text !== 'reversalMemo') assert(memosBefore.includes(text), `section 1 has a row with ${note}…`);
    }
    assert(JSON.stringify(db.prepare('SELECT id, memo FROM transactions ORDER BY rowid').all()) === memosBefore, 'and reading them rewrote none');
    db.prepare("UPDATE members SET status = 'pruned' WHERE public_key = ?").run(library);
    const gone = await get(kit, `/api/treasury/${library}`);
    assert(gone.status === 404, `a removed enterprise has no page (${gone.status})`);

    console.log(`\n${passed}/${run} passed`);
    process.exit(passed === run ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
