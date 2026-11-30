/**
 * The server's interests, as one table (issue #3408, slice I2; scratch/fable-design/DESIGN-interests-beyond-market-fable.md
 * §10 "I2"). Over REAL HTTPS through the real signature middleware, on a local node as it ships.
 *
 * The invariant: the server has one list of interests and one rule, both core's (@beanpool/core interests.ts). A listing
 * is starred for a reader exactly when core's isStarred says so, and three answers must agree with it for every row:
 *   - the notice: askedRecipients names the member for that Need, or not;
 *   - Home's Asked near you puts that Need above a newer, unstarred control Need;
 *   - Home's New in the Market puts that Offer above a newer, unstarred control Offer.
 *
 *   1. the hand table: each row a listing (category, tags) and a member's stars, "starred" written by hand: a category
 *      star alone; a theme by its root and by a tag under it; a Need filed under Education and tagged Guitar (Music, not
 *      Sport, not Arts); an overlap tag with both stars; a tag from a newer library; no tags; an older category word; a
 *      theme id typed as a category; stars holding an id the server does not know; tags as a list and as stored text
 *   2. the sweep: every interest core names against every sample listing, the three answers equal to core's isStarred; and
 *      for a category star, to the rule before themes (`star === normalizeCategory(category)`)
 *   3. the notice's refusals crossed with a theme match, never told: blocked either way, on holiday, either switch off,
 *      told already today, no phone, suspended, a visitor's row, an enterprise's account, the author, the member who posted
 *      it for an enterprise; and by the Need: a group's, an assistant's, a copy, an Offer, one not active, the global
 *      community. An overlap tag with both stars held is told once. The log holds a count, never who
 *   4. a Need posted through the route with a tag tells the theme's star and no other (state-engine hands the notice the
 *      Need's tags as stored: the read-back's `tags`, measured here on what createPost returns)
 *   5. once: a save of 22 is kept, a 23rd entry is refused whole; `features.interestIds` is core's list for a member, a
 *      visitor and /api/community/info; a tagged row carries its `tags`, an untagged one none
 *
 * Run: via scripts/run-server-suites.mjs (SERVER_SUITES_ONLY=test-interests-table)
 */
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
delete process.env.CF_RECORD_NAME;
delete process.env.NODE_PROFILE;
delete process.env.ENFORCE_READ_AUTH;

import crypto from 'node:crypto';
import { INTEREST_IDS, isStarred, normalizeCategory, storedPostTags, postTagsOf } from '@beanpool/core';
import { setMemberPhoto } from '@beanpool/engine';
import { TEST_PHOTOS } from './post-test-helper.js';
import { localFetch } from './keepalive-test-fetch.js';
import { signRequest, SIGNED_FOR_HEADER, signedForHost } from './signed-request-test-helper.js';

let BASE = '';
let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else console.error(`✗ FAIL: ${msg}`);
}
/** Many checks, one line: the sweep's cells pass quietly and each one that fails is named. */
function assertAll(failures: string[], total: number, msg: string): void {
    run++;
    if (failures.length === 0) { passed++; console.log(`✓ ${msg} (${total} cells)`); return; }
    console.error(`✗ FAIL: ${msg}: ${failures.length} of ${total} cells wrong`);
    for (const f of failures.slice(0, 40)) console.error(`    ${f}`);
}
const show = (v: unknown) => JSON.stringify(v)?.slice(0, 400);
const HOUR = 3_600_000;
const DAY = 86_400_000;
const AVATAR = 'data:image/png;base64,iVBORw0KGgo=';
const hc = (beans: number) => Math.round(beans * 100);

type Id = { pubKeyHex: string; privateKey: crypto.KeyObject; name: string };

/** One row of the hand table: a listing, a member's stars, and whether the listing is starred for them, by hand. */
interface Row { what: string; category: string; tags: readonly string[] | string; stars: string[]; starred: boolean }

const GUITAR = 'arts.music.guitar';
/** The five themes (core interests.ts), written out: every other id core names is a Market category. */
const THEME_IDS = ['sport', 'music', 'fun', 'clothing', 'culture'];
const ROWS: Row[] = [
    { what: 'a category star alone', category: 'garden', tags: [], stars: ['garden'], starred: true },
    { what: 'another category star', category: 'garden', tags: [], stars: ['tools'], starred: false },
    { what: 'a theme star by its root itself', category: 'arts', tags: ['arts.music'], stars: ['music'], starred: true },
    { what: 'a theme star by a root that is a group', category: 'general', tags: ['general.hire'], stars: ['fun'], starred: true },
    { what: 'a theme star by a tag under a root', category: 'goods', tags: ['goods.outdoor.surfboards'], stars: ['sport'], starred: true },
    { what: 'Education tagged Guitar, a Music star', category: 'education', tags: [GUITAR], stars: ['music'], starred: true },
    { what: 'Education tagged Guitar, a Sport star', category: 'education', tags: [GUITAR], stars: ['sport'], starred: false },
    { what: 'Education tagged Guitar, an Arts star (a category is its category only, never its tags)', category: 'education', tags: [GUITAR], stars: ['arts'], starred: false },
    { what: 'Education tagged Guitar, an Education star', category: 'education', tags: [GUITAR], stars: ['education'], starred: true },
    { what: 'an overlap tag with both stars held', category: 'general', tags: ['general.hire.sound-hire'], stars: ['music', 'fun'], starred: true },
    { what: 'an overlap tag, Music alone', category: 'general', tags: ['general.hire.sound-hire'], stars: ['music'], starred: true },
    { what: 'an overlap tag, Fun & Games alone', category: 'general', tags: ['general.hire.sound-hire'], stars: ['fun'], starred: true },
    { what: 'DJ is Fun & Games as well as Music', category: 'arts', tags: ['arts.music.dj'], stars: ['fun'], starred: true },
    { what: 'a tag from a newer library under a root, Music', category: 'arts', tags: ['arts.music.kazoo'], stars: ['music'], starred: true },
    { what: 'a tag from a newer library under a root, Sport', category: 'arts', tags: ['arts.music.kazoo'], stars: ['sport'], starred: false },
    { what: 'a neighbour under no root (pottery)', category: 'arts', tags: ['arts.crafts.pottery'], stars: ['clothing'], starred: false },
    { what: 'a root that is a leaf (knitting is Clothing)', category: 'arts', tags: ['arts.crafts.knitting'], stars: ['clothing'], starred: true },
    { what: 'the dot trap (general.hire-x is not under general.hire)', category: 'general', tags: ['general.hire-x'], stars: ['fun'], starred: false },
    { what: 'no tags, a theme star', category: 'education', tags: [], stars: ['music'], starred: false },
    { what: 'an older category word, its category star', category: 'food_produce', tags: [], stars: ['food'], starred: true },
    { what: 'an older category word, a General star', category: 'food_produce', tags: [], stars: ['general'], starred: false },
    { what: 'a theme id typed as a category is General, never the theme', category: 'music', tags: [], stars: ['music'], starred: false },
    { what: 'a theme id typed as a category, a General star', category: 'music', tags: [], stars: ['general'], starred: true },
    { what: 'no category at all is General', category: '', tags: [], stars: ['general'], starred: true },
    { what: 'stars holding an id the server does not know beside Music', category: 'education', tags: [GUITAR], stars: ['zzz-future', 'music'], starred: true },
    { what: 'stars holding only an id the server does not know', category: 'garden', tags: [], stars: ['zzz-future'], starred: false },
    { what: 'no stars', category: 'garden', tags: [GUITAR], stars: [], starred: false },
    { what: 'tags as stored text, Sport', category: 'transport', tags: 'transport.bikes.cargo-bike health.fitness.yoga', stars: ['sport'], starred: true },
    { what: 'tags as stored text, Music', category: 'transport', tags: 'transport.bikes.cargo-bike health.fitness.yoga', stars: ['music'], starred: false },
    { what: 'a second tag finds the theme', category: 'goods', tags: ['goods.tools.spade', 'services.sewing.tailor'], stars: ['clothing'], starred: true },
    { what: 'Language & Culture by translation', category: 'services', tags: ['services.business.translation'], stars: ['culture'], starred: true },
    { what: 'a tag in capitals is no tag of the library', category: 'arts', tags: 'ARTS.MUSIC.GUITAR', stars: ['music'], starred: false },
];

/** The sweep's listings: every interest core names is starred alone against each. */
const SAMPLES: { category: string; tags: readonly string[] | string }[] = [
    { category: 'garden', tags: [] },
    { category: 'education', tags: [GUITAR] },
    { category: 'general', tags: ['general.hire.sound-hire'] },
    { category: 'goods', tags: ['goods.clothing.shoes', 'health.fitness.yoga'] },
    { category: 'arts', tags: ['arts.music.kazoo'] },
    { category: 'arts', tags: ['arts.crafts.pottery'] },
    { category: 'general', tags: ['general.hire-x'] },
    { category: 'food_produce', tags: [] },
    { category: 'music', tags: [] },
    { category: 'services', tags: 'services.business.translation education.lessons.languages' },
    { category: 'care', tags: ['care.children.baby-clothes'] },
    { category: 'general', tags: ['general.events.parties'] },
    { category: 'transport', tags: ['transport.bikes.cargo-bike'] },
    { category: 'energy', tags: ['education.courses.sewing-classes'] },
    { category: 'mindset', tags: [] },
];

async function main(): Promise<void> {
    console.log('\n=== Interests: one list, one rule, three answers (#3408 I2) ===\n');
    const { initTls } = await import('./services/tls.js');
    const se = await import('./state-engine.js');
    const { startHttpsServer } = await import('./https-server.js');
    const { db } = await import('./db/db.js');
    const { resetGatewayRateLimit } = await import('./gateway-rate-limit.js');
    const { putPushTokenRow } = await import('./services/push-token-seal.js');
    const { addBlocks } = await import('./engine/member-blocks.js');
    const { bumpPostsVersion } = await import('./engine/versions.js');
    const asked = await import('./engine/asked-push.js');

    await initTls();
    se.initStateEngine();
    const port = await startHttpsServer(0);
    BASE = `https://localhost:${port}`;

    // What goes to Expo stays here: the dispatcher's only way out is answered in-process.
    const realFetch = globalThis.fetch;
    (globalThis as any).fetch = async (input: any, init?: any) => {
        const url = String(input instanceof Request ? input.url : input);
        if (new URL(url).hostname === 'exp.host') {
            const batch = JSON.parse(init?.body ?? '[]');
            return new Response(JSON.stringify({ data: batch.map(() => ({ status: 'ok', id: crypto.randomUUID() })) }), { status: 200 });
        }
        return realFetch(input, init);
    };

    function setPref(pk: string, key: string, value: string): void {
        db.prepare('INSERT INTO member_preferences (public_key, pref_key, pref_value) VALUES (?, ?, ?) ON CONFLICT(public_key, pref_key) DO UPDATE SET pref_value = excluded.pref_value')
            .run(pk, key, value);
    }
    const setStars = (id: Id, stars: string[]) => setPref(id.pubKeyHex, 'interests', JSON.stringify(stars));
    function makeIdentity(name: string, opts: { stars?: string[]; phone?: boolean } = {}): Id {
        const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
        const pubKeyHex = (publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex');
        db.prepare(`INSERT OR IGNORE INTO members (public_key, callsign, status, joined_at, updated_at)
                    VALUES (?, ?, 'active', ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`)
            .run(pubKeyHex, name, new Date(Date.now() - 60 * DAY).toISOString());
        setMemberPhoto(db, pubKeyHex, AVATAR);
        db.prepare(`INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, 0)`).run(pubKeyHex);
        if (opts.stars) setPref(pubKeyHex, 'interests', JSON.stringify(opts.stars));
        if (opts.phone !== false) putPushTokenRow(pubKeyHex, `ExponentPushToken[${name}]`, 'android');
        return { pubKeyHex, privateKey, name };
    }
    async function signed(method: 'GET' | 'POST', pathAndQuery: string, body: unknown, id: Id) {
        resetGatewayRateLimit();
        const bodyString = method === 'GET' ? '' : JSON.stringify(body ?? {});
        const ts = Date.now();
        const nonce = crypto.randomBytes(16).toString('hex');
        const canonical = { method, path: pathAndQuery.split('?')[0], timestamp: ts, nonce, body: bodyString };
        const headers: Record<string, string> = {
            'X-Public-Key': id.pubKeyHex,
            'X-Signature': signRequest(id.privateKey, canonical),
            [SIGNED_FOR_HEADER]: signedForHost(),
            'X-Timestamp': String(ts), 'X-Nonce': nonce,
        };
        if (method === 'POST') headers['Content-Type'] = 'application/json';
        const res = await localFetch(`${BASE}${pathAndQuery}`, { method, headers, body: method === 'POST' ? bodyString : undefined });
        const text = await res.text();
        let json: any;
        try { json = JSON.parse(text); } catch { /* empty */ }
        return { status: res.status, body: json, text, error: json?.error as string | undefined };
    }
    let n = 0;
    const post = async (who: Id, type: 'offer' | 'need', body: Record<string, unknown> = {}): Promise<string> => {
        n++;
        const r = await signed('POST', '/api/marketplace/posts', {
            type, category: 'energy', title: `${who.name} ${type} ${n}`, description: 'Words', price_c: hc(20), priceType: 'fixed',
            authorPublicKey: who.pubKeyHex, photos: TEST_PHOTOS, lat: -28.6, lng: 153.5, ...body,
        }, who);
        const id = r.body?.post?.id ?? r.body?.id;
        if (!id) throw new Error(`could not post a ${type}: ${r.status} ${r.error}`);
        return id as string;
    };
    const STAMP = asked.ASKED_PUSH_STAMP_KEY;
    const clearStamps = () => db.prepare('DELETE FROM member_preferences WHERE pref_key = ?').run(STAMP);

    // ── The listings every row is read through ───────────────────────────────────────────────────────────────────────
    // The asker's control Offer first (a Need needs a listed Offer where Beans are on), then the two Needs and the subject
    // Offer. The four are the only listings while the table and the sweep run, so each card shows all four (the Market
    // card holds four, Asked near you five). The controls are the newer, by when they were made and when they changed.
    const asker = makeIdentity('Asker');
    se.reconcileLedgerFromDb();
    const controlOffer = await post(asker, 'offer', { title: 'Control offer' });
    const subjectNeed = await post(asker, 'need', { title: 'Subject need' });
    const controlNeed = await post(asker, 'need', { title: 'Control need' });
    const subjectOffer = await post(asker, 'offer', { title: 'Subject offer' });
    let tick = 0;
    /** A time a little after `base` that no row holds yet: the touch trigger leaves an `updated_at` that changed. */
    const at = (base: number) => new Date(base + (++tick)).toISOString();
    const subjectBase = Date.now() - 2 * HOUR;
    const controlBase = Date.now() - HOUR;
    for (const id of [subjectNeed, subjectOffer]) db.prepare('UPDATE posts SET created_at = ?, updated_at = ? WHERE id = ?').run(at(subjectBase), at(subjectBase), id);
    for (const id of [controlNeed, controlOffer]) db.prepare('UPDATE posts SET created_at = ?, updated_at = ?, tags = \'\' WHERE id = ?').run(at(controlBase), at(controlBase), id);
    let controlCategory = '';
    /** The controls in a category none of these stars hold, no tags: unstarred for the reader whatever the row. */
    function controlsUnstarredFor(stars: string[]): void {
        const want = ['energy', 'tech'].find(c => !stars.includes(c))!;
        if (want === controlCategory) return;
        db.prepare('UPDATE posts SET category = ?, updated_at = ? WHERE id = ?').run(want, at(controlBase), controlNeed);
        db.prepare('UPDATE posts SET category = ?, updated_at = ? WHERE id = ?').run(want, at(controlBase), controlOffer);
        controlCategory = want;
        bumpPostsVersion();
    }
    /** The subject Need and Offer filed and tagged as the row says, as the column holds tags (space-separated text). */
    function subjectsAre(category: string, tags: readonly string[] | string): void {
        const stored = typeof tags === 'string' ? tags : storedPostTags(tags);
        for (const id of [subjectNeed, subjectOffer]) {
            db.prepare('UPDATE posts SET category = ?, tags = ?, updated_at = ? WHERE id = ?').run(category, stored, at(subjectBase), id);
        }
        bumpPostsVersion();
    }
    const need = (category: string, tags: readonly string[] | string, extra: Partial<Parameters<typeof asked.askedRecipients>[0]> = {}) =>
        ({ id: subjectNeed, type: 'need', status: 'active', category, tags, author: asker.pubKeyHex, ...extra });

    /** The three answers for one reader: told of the subject Need; the subject Need above its control; the subject Offer above its. */
    async function threeAnswers(reader: Id, category: string, tags: readonly string[] | string, told: string[] | null = null) {
        const toldNow = told ?? asked.askedRecipients(need(category, tags));
        const r = await signed('GET', '/api/home?cards=asked,market', undefined, reader);
        const askedIds: string[] = (r.body?.cards?.asked?.items ?? []).map((i: any) => i.id);
        const marketIds: string[] = (r.body?.cards?.market?.items ?? []).map((i: any) => i.id);
        const before = (ids: string[], a: string, b: string): boolean | 'missing' =>
            ids.includes(a) && ids.includes(b) ? ids.indexOf(a) < ids.indexOf(b) : 'missing';
        return {
            status: r.status,
            told: toldNow.includes(reader.pubKeyHex),
            asked: before(askedIds, subjectNeed, controlNeed),
            market: before(marketIds, subjectOffer, controlOffer),
        };
    }

    // ── 1. The hand table ────────────────────────────────────────────────────────────────────────────────────────────
    console.log('— 1. the hand table —');
    const reader = makeIdentity('Reader');
    for (const row of ROWS) {
        setStars(reader, row.stars);
        controlsUnstarredFor(row.stars);
        subjectsAre(row.category, row.tags);
        const got = await threeAnswers(reader, row.category, row.tags);
        const coreSays = isStarred(new Set(row.stars), row.category, row.tags);
        assert(got.status === 200 && coreSays === row.starred && got.told === row.starred && got.asked === row.starred && got.market === row.starred,
            `${row.what}: ${row.starred ? 'starred' : 'not starred'} (${show({ category: row.category, tags: row.tags, stars: row.stars })} → core ${coreSays}, told ${got.told}, asked first ${got.asked}, market first ${got.market}, ${got.status})`);
    }

    // ── 2. The sweep ─────────────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 2. the sweep: every interest against every sample listing —');
    assert(INTEREST_IDS.length === 22, `core names 22 interests (${INTEREST_IDS.length})`);
    const sweepers = new Map<string, Id>(INTEREST_IDS.map(id => [id, makeIdentity(`Star-${id}`, { stars: [id] })]));
    const sweepFails: string[] = [];
    const oldRuleFails: string[] = [];
    let cells = 0, oldRuleCells = 0;
    for (const sample of SAMPLES) {
        subjectsAre(sample.category, sample.tags);
        const told = asked.askedRecipients(need(sample.category, sample.tags));
        for (const [interest, who] of sweepers) {
            controlsUnstarredFor([interest]);
            const want = isStarred(new Set([interest]), sample.category, sample.tags);
            const got = await threeAnswers(who, sample.category, sample.tags, told);
            cells++;
            if (got.status !== 200 || got.told !== want || got.asked !== want || got.market !== want) {
                sweepFails.push(`${interest} × ${show(sample)}: core ${want}, told ${got.told}, asked ${got.asked}, market ${got.market} (${got.status})`);
            }
            if (!THEME_IDS.includes(interest)) {
                oldRuleCells++;
                if (want !== (interest === normalizeCategory(sample.category))) oldRuleFails.push(`${interest} × ${show(sample)}`);
            }
        }
    }
    assertAll(sweepFails, cells, 'for every interest against every sample listing, who is told, Asked near you and New in the Market all equal core\'s isStarred');
    assertAll(oldRuleFails, oldRuleCells, 'and a category star is starred exactly as before themes: its category, normalised, and nothing else');
    const everyStar = makeIdentity('Every', { stars: [...INTEREST_IDS] });
    const allFails: string[] = [];
    for (const sample of SAMPLES) {
        subjectsAre(sample.category, sample.tags);
        controlsUnstarredFor([]);
        const got = await threeAnswers(everyStar, sample.category, sample.tags);
        // Every star held: the control is starred too (its own category), so the subject keeps the read's order below it.
        if (!got.told) allFails.push(`not told of ${show(sample)}`);
    }
    assertAll(allFails, SAMPLES.length, 'a member with every star is told of every sample Need');

    // ── 3. The notice's refusals, crossed with a theme match ─────────────────────────────────────────────────────────
    console.log('\n— 3. every refusal still refuses a theme match —');
    clearStamps();
    subjectsAre('education', [GUITAR]);
    const yes = makeIdentity('Yes', { stars: ['music'] });
    const both = makeIdentity('Both', { stars: ['music', 'fun'] });
    const refused: [Id, string][] = [];
    const refuse = (name: string, why: string, set: (id: Id) => void, opts: { phone?: boolean } = {}) => {
        const id = makeIdentity(name, { stars: ['music'], ...opts });
        set(id);
        refused.push([id, why]);
        return id;
    };
    refuse('Blk', 'a member who blocked the asker', id => addBlocks(id.pubKeyHex, [asker.pubKeyHex]));
    refuse('ByA', 'a member the asker blocked', id => addBlocks(asker.pubKeyHex, [id.pubKeyHex]));
    refuse('Hol', 'a member on holiday', id => setPref(id.pubKeyHex, 'holiday_mode', 'true'));
    refuse('Off', 'a member with the switch off', id => setPref(id.pubKeyHex, asked.ASKED_PUSH_PREF, 'false'));
    refuse('Mkt', 'a member with Marketplace Activity off', id => setPref(id.pubKeyHex, 'notify_marketplace', 'false'));
    const toldToday = refuse('Tdy', 'a member told already today', id => setPref(id.pubKeyHex, STAMP, String(Math.floor(Date.now() / 1000) - 60)));
    refuse('Nop', 'a member with no phone here', () => undefined, { phone: false });
    refuse('Sus', 'a suspended member', id => db.prepare("UPDATE members SET status = 'suspended' WHERE public_key = ?").run(id.pubKeyHex));
    refuse('Vis', "a visitor's row", id => db.prepare('UPDATE members SET is_visitor = 1 WHERE public_key = ?').run(id.pubKeyHex));
    refuse('Ent', "an enterprise's account", id => db.prepare('UPDATE members SET is_treasury = 1 WHERE public_key = ?').run(id.pubKeyHex));
    const poster = refuse('Pst', 'the member who posted it for an enterprise', () => undefined);
    setStars(asker, ['music']);
    refused.push([asker, 'its author']);
    const toldOfGuitar = asked.askedRecipients(need('education', [GUITAR], { actor: poster.pubKeyHex }));
    assert(toldOfGuitar.includes(yes.pubKeyHex) && toldOfGuitar.includes(both.pubKeyHex),
        `setup: a Need under Education tagged Guitar tells a plain Music star (${toldOfGuitar.length} told)`);
    for (const [id, why] of refused) assert(!toldOfGuitar.includes(id.pubKeyHex), `never ${why}, Music star or not`);

    const pushed: string[][] = [];
    const push = (targets: string[]) => { pushed.push([...targets]); return targets.length; };
    const byNeed: [string, Record<string, unknown>][] = [
        ["a group's Need", { audienceScope: 'group' }],
        ["one person's Need", { audienceScope: 'direct' }],
        ["an assistant's Need", { createdVia: 'assistant:test-grant' }],
        ['a copy from another community', { copied: true }],
        ['an Offer', { type: 'offer' }],
        ['a Need already answered', { status: 'pending' }],
    ];
    for (const [what, extra] of byNeed) {
        pushed.length = 0;
        const chosen = asked.noticeNeedAsked(need('education', [GUITAR], extra) as any, push as any);
        assert(chosen === 0 && pushed.length === 0, `${what} tagged Guitar tells nobody (${chosen})`);
    }
    process.env.NODE_PROFILE = 'global';
    try {
        pushed.length = 0;
        const chosen = asked.noticeNeedAsked(need('education', [GUITAR]) as any, push as any);
        assert(chosen === 0 && pushed.length === 0, `on the global community a Need tagged Guitar tells nobody (${chosen})`);
    } finally {
        delete process.env.NODE_PROFILE;
    }

    pushed.length = 0;
    const logged: string[] = [];
    const realLog = console.log;
    console.log = (...a: unknown[]) => { logged.push(a.map(String).join(' ')); };
    let chosenOverlap: number;
    try {
        chosenOverlap = asked.noticeNeedAsked(need('general', ['general.hire.sound-hire']) as any, push as any);
    } finally {
        console.log = realLog;
    }
    const sentTo = pushed.flat();
    assert(chosenOverlap > 0 && sentTo.filter(pk => pk === both.pubKeyHex).length === 1,
        `an overlap tag with both stars held (Music, Fun & Games) is told once (${sentTo.filter(pk => pk === both.pubKeyHex).length} times among ${chosenOverlap})`);
    assert(!sentTo.includes(toldToday.pubKeyHex) && !sentTo.includes(asker.pubKeyHex), 'and the day\'s cap and the author still hold on that send');
    const pushLine = logged.find(l => l.includes('[Push]')) ?? '';
    const named = [yes, both, asker, ...sweepers.values()].some(i => pushLine.includes(i.pubKeyHex) || pushLine.includes(i.name));
    assert(new RegExp(`told ${chosenOverlap} member`).test(pushLine) && !named, `the log holds a count, never who (${pushLine})`);
    setStars(asker, []);
    clearStamps();

    // ── 4. Through the route: the Need's tags reach the notice ───────────────────────────────────────────────────────
    console.log('\n— 4. a Need posted with a tag —');
    const musicStar = makeIdentity('MusicStar', { stars: ['music'] });
    const sportStar = makeIdentity('SportStar', { stars: ['sport'] });
    const artsStar = makeIdentity('ArtsStar', { stars: ['arts'] });
    const mark = (db.prepare('SELECT COALESCE(MAX(rowid), 0) AS m FROM push_notices').get() as { m: number }).m;
    const routeNeed = await post(asker, 'need', { title: 'Guitar lessons wanted', category: 'education', tags: [GUITAR] });
    await new Promise(r => setTimeout(r, 50));
    const toldByRoute = (db.prepare("SELECT recipient FROM push_notices WHERE kind = 'market.asked' AND rowid > ?").all(mark) as { recipient: string }[]).map(r => r.recipient);
    assert(!!routeNeed && toldByRoute.includes(musicStar.pubKeyHex) && toldByRoute.includes(sweepers.get('music')!.pubKeyHex)
        && toldByRoute.includes(sweepers.get('education')!.pubKeyHex),
        `a Need posted under Education tagged Guitar tells the Music stars and the Education star (${toldByRoute.length} told)`);
    assert(!toldByRoute.includes(sportStar.pubKeyHex) && !toldByRoute.includes(artsStar.pubKeyHex) && !toldByRoute.includes(sweepers.get('sport')!.pubKeyHex),
        'and never a Sport star or an Arts star');
    // The field the notice is handed: what createPost returns carries the Need's tags as stored.
    clearStamps();
    const made = se.createPost('need', 'education', 'Piano lessons wanted', '', hc(10), 'fixed', asker.pubKeyHex, -28.6, 153.5, TEST_PHOTOS,
        false, undefined, undefined, { tags: ['arts.music.piano'] });
    assert(!!made && JSON.stringify(made.tags) === '["arts.music.piano"]'
        && JSON.stringify(postTagsOf((db.prepare('SELECT tags FROM posts WHERE id = ?').get(made.id) as { tags: string }).tags)) === JSON.stringify(made.tags),
        `what createPost returns names the stored tags as \`tags\` (${show(made?.tags)})`);
    clearStamps();

    // ── 5. Once ──────────────────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 5. the list itself —');
    const saver = makeIdentity('Saver');
    const all22 = await signed('POST', '/api/members/preferences', { publicKey: saver.pubKeyHex, preferences: { interests: [...INTEREST_IDS] } }, saver);
    assert(all22.status === 200 && JSON.stringify(all22.body?.interests) === JSON.stringify(INTEREST_IDS),
        `a save of all 22 is kept, themes included, in the order sent (${all22.status} ${show(all22.body?.interests)})`);
    const rowsBefore = (db.prepare('SELECT COUNT(*) AS c, GROUP_CONCAT(pref_value) AS v FROM member_preferences WHERE public_key = ?').get(saver.pubKeyHex) as any);
    const too = await signed('POST', '/api/members/preferences', { publicKey: saver.pubKeyHex, preferences: { interests: [...INTEREST_IDS, 'zzz-future'] } }, saver);
    const rowsAfter = (db.prepare('SELECT COUNT(*) AS c, GROUP_CONCAT(pref_value) AS v FROM member_preferences WHERE public_key = ?').get(saver.pubKeyHex) as any);
    assert(too.status === 400 && /\b22\b/.test(too.error ?? '') && JSON.stringify(rowsBefore) === JSON.stringify(rowsAfter),
        `a 23rd entry, even one the server would drop, is refused whole with the limit in words, nothing written (${too.status} ${too.error})`);

    const memberHome = await signed('GET', '/api/home?cards=community', undefined, saver);
    assert(memberHome.status === 200 && JSON.stringify(memberHome.body?.features?.interestIds) === JSON.stringify(INTEREST_IDS),
        `features.interestIds is core's list for a member (${show(memberHome.body?.features?.interestIds)})`);
    const visitor = makeIdentity('Visitor');
    db.prepare('UPDATE members SET is_visitor = 1 WHERE public_key = ?').run(visitor.pubKeyHex);
    // A local community keeps Home for its members (homeReaderStanding); a visitor reads the community's info there, and
    // Home only where visitors see the listings (the global profile's guestListingsOnly).
    const info = await signed('GET', '/api/community/info', undefined, visitor);
    assert(info.status === 200 && JSON.stringify(info.body?.features?.interestIds) === JSON.stringify(INTEREST_IDS),
        `and for a visitor: /api/community/info says the same list (${info.status} ${show(info.body?.features?.interestIds)})`);
    process.env.NODE_PROFILE = 'global';
    try {
        const visitorHome = await signed('GET', '/api/home?cards=community', undefined, visitor);
        assert(visitorHome.status === 200 && JSON.stringify(visitorHome.body?.features?.interestIds) === JSON.stringify(INTEREST_IDS),
            `and a visitor's Home where visitors have one (the global community) says it too (${visitorHome.status} ${show(visitorHome.body?.features?.interestIds)})`);
    } finally {
        delete process.env.NODE_PROFILE;
    }
    assert(info.status === 200 && !info.text.includes(saver.pubKeyHex) && !info.text.includes('"interests"'),
        'the list of what can be starred, never who starred what (no member\'s stars in the community\'s info)');

    // A tagged row carries its tags, an untagged one none. The two Needs of step 4 out of the way: the four are the cards' again.
    db.prepare("UPDATE posts SET status = 'cancelled' WHERE id IN (?, ?)").run(routeNeed, made!.id);
    subjectsAre('education', [GUITAR, 'arts.music.piano']);
    controlsUnstarredFor([]);
    const rows = await signed('GET', '/api/home?cards=asked,market', undefined, reader);
    const askedRow = (id: string) => rows.body?.cards?.asked?.items?.find((i: any) => i.id === id);
    const marketRow = (id: string) => rows.body?.cards?.market?.items?.find((i: any) => i.id === id);
    assert(JSON.stringify(askedRow(subjectNeed)?.tags) === JSON.stringify([GUITAR, 'arts.music.piano'])
        && JSON.stringify(marketRow(subjectOffer)?.tags) === JSON.stringify([GUITAR, 'arts.music.piano']),
        `a tagged row carries its stored tags on Asked near you and New in the Market (${show(askedRow(subjectNeed)?.tags)}, ${show(marketRow(subjectOffer)?.tags)})`);
    assert(!!askedRow(controlNeed) && !('tags' in askedRow(controlNeed)) && !!marketRow(controlOffer) && !('tags' in marketRow(controlOffer)),
        'and an untagged row none, so it reads as before');

    console.log(`\n${passed}/${run} passed`);
    process.exit(passed === run ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
