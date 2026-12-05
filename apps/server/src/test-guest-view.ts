/**
 * The listings, not the people (global node G9a, scratch/global-node/DESIGN-g9a-guest-view-fable.md §2, §3, §5, §8).
 *
 * On the global profile a guest (an unsigned request, a key that is not a member here) sees each
 * listing, its photos and its rough area, and nobody: no author key, name, face or standing, no trade, no voter, no
 * typed place, no exact spot. A member sees what they always saw. Over REAL HTTPS through the real signature
 * middleware, with the node's own public-read allowlist:
 *
 *   1. the allowlists are exported, and `features.guestListingsOnly` says which kind of node this is
 *   2. the sweep: for an unsigned caller and a signed key that is not a member, every entry of
 *      PUBLIC_READ_EXACT (the posts listing in each of its read shapes) and one materialised example of every
 *      PUBLIC_READ_PATTERNS entry (a pattern with no example fails, so a new public route must be listed here). No body
 *      holds a member's key or name, an /api/avatar/ URL, the event's typed place or a place finer than its area; no
 *      person field (author, taker, keeper, voter, owner, key, name) holds a real value
 *  2b. every public read that takes a point (found by asking each one with a bad point and a good one, and in the code
 *      by every module that reads a point from a query) is one this suite measures below; one that isn't fails here
 *   3. the guest shape: every listing there, every person neutral (`'hidden'`, `''`, null, 0), the counts kept,
 *      'pending' kept, the area for the place; direct, group and hidden posts out; one member's listings, a group's or
 *      a person's refused 403; the membership probe answers only the key it asks about; the Commons decisions, pool balance and
 *      Pulse feed for members only; `X-BeanPool-View: guest`
 *   4. a member's body is the engine's member read, byte for byte, with `X-BeanPool-View: member`
 *   5. ETag: a guest's token never gets a member a 304, a member's never gets a guest one, a key that joins or is
 *      pruned is never confirmed its old view
 *
 *   A pruned account is no guest: the signature middleware refuses every request it signs, a public read included
 *   (403 account_closed, #1177), so each section checks it gets exactly that, and nobody named.
 *   6. the socket: an unsigned socket, and one signed by a non-member, get `{ type }` doorbells only
 *   7. precision: 200 query points (the antimeridian and both poles among them), on both nearest-first paths (circles,
 *      and one pass with a radius or a filter): each guest lat/lng is roundToArea of the place, each distance the
 *      whole km from the area, the order the order of the areas' distances, a radius holds exactly the areas inside
 *      it, and no place appears. Counted: how often the place itself would have answered differently
 *  7b. the landing card (/api/global/home, G5), which counts the listings within 50 km of any point: from 200 points
 *      (the antimeridian and both poles among them) and on both sides of 40 listings' 50 km edges, a guest's count is
 *      of the listings whose AREA is within 50 km, a member's of those whose place is. And the deciding review's attack
 *      (4108073735), automated: bisecting where an unsigned count drops, on 8 rays, and fitting the point 50 km from
 *      every drop, converges on the lone listing's area centre, never the listing
 *  7c. the communities (/api/global/communities, and the card's): each distance and the order are from the place each
 *      community shows in the body (the public directory's), and from nothing else
 *  7e. the shops near a place (/api/shops, S1): from 50 points, each with two radii, the visitors' list is the shops of the
 *      listings' own visitors' read at that point (section 7), in its order, each once at its nearest listing's distance,
 *      and each shop its id, category, counts and that distance, and nobody
 *   8. the other combinations, each in a child process (below); among them a local node (NODE_PROFILE unset), which
 *      runs section 2's sweep too (nothing public there names a member to a guest), and then its own: the listings and
 *      every other read that names people (the Commons decisions, the Pulse feed, the enterprises, crowdfunds and
 *      projects) are refused to a guest with code members_only and the global community's address, and no view header
 *      is sent; the Commons pot stays public; the membership probe answers only the key it asks about; faces are public by key, avatar URLs
 *      carry no `k=` (a listing's photo URL carries its key: the listings are members'), and the recovery lookup matches
 *      the whole name only, with no photo or join date; where an operator keeps the directory there, the landing card's
 *      count is a member's from each listing's place and anyone else's from its area, so bisecting it finds the area; a
 *      non-member signer reads no trust profile and a code's holder gets no member's card but their own, as on global;
 *      a pruned account is refused every read it signs, as on every node (#1177 settles #1156's call); and a HEAD
 *      to a gated read is refused as its GET is, on this node too
 *   9. faces and names (G9a-2): /api/avatar/:pk without its key is 404 to anyone; the member-only key a member's
 *      members list carries opens it, unsigned as an <img> asks; a wrong key, another member's, or the key of a photo
 *      since changed is 404, as is a conditional request without one; a member's listings carry keyed URLs, a guest's
 *      none. A group's own picture (#1486) is keyed on every node: a member's read of the group carries its keyed URL,
 *      which opens it unsigned; without that key, with a face's, or at another group's address it is 404 to anyone. The
 *      recovery lookup matches the typed name exactly (case forgiven) with no photo or join date
 *  10. the Beans constructs (an enterprise Alice leads and Bob keeps and backs, a crowdfund Bob runs, a Commons project
 *      Alice proposed): where they are switched on and so is the visitors' view, every read of them is for members
 *      only, trailing slash or not, and a member reads them naming their people; where they are off, 404 to everyone
 *  11. every route the node serves, every method (a route this suite doesn't list fails), as an unsigned caller, a key
 *      that is no member here and a pruned account, with a body for each write that names a member where the route
 *      takes one: no answer holds a member's key or name beyond what the request sent, a face URL, its member-only key
 *      or a member's photo, and a HEAD to every read answers as its GET. With the pruned account where pruning leaves
 *      it: convening a group Alice is in, in a DM with her, holding a code and a ticket. Also the review's walk (the
 *      exact recovery lookup's key opens no trust profile, Alice's or the member who brought her in), the size oracle
 *      (an unsigned HEAD /api/groups?member=), and a member re-entering, signing with their own key, still reading
 *      their own card from a redeem
 *
 * The rule is the switch's, whatever else is switched on, so a switch can't hide a leak from this suite: sections 1, 2,
 * 2b, 7b, 7c, 10 and 11 run again in a child process for each other combination that matters (§8's local run is one of them):
 *   - global with the Beans switched back on (beans, escrow, enterprises, treasuries, crowdfund), as an operator may
 *   - local with `guestListingsOnly` overridden on, and the directory (`directoryMirror`) so the landing card is there
 *
 * Run: BEANPOOL_DATA_DIR=$(mktemp -d) pnpm exec tsx src/test-guest-view.ts
 */
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
delete process.env.CF_RECORD_NAME;
// Module consts read at import, so they are settled before the dynamic imports in main(). The node ships with read
// auth on and the member-only /ws feed; that is what a visitor meets.
delete process.env.ENFORCE_READ_AUTH;
delete process.env.ENFORCE_WS_AUTH;
delete process.env.ENFORCE_LEDGER_AUTH;
/** Which node this run is: the global node as it ships, or one of the child runs (the header's list). */
type Combo = 'global' | 'global+money' | 'local+guest' | 'local';
const COMBO: Combo = (process.env.GUEST_VIEW_COMBO as Combo | undefined) || 'global';
const LOCAL_RUN = COMBO === 'local';
if (COMBO === 'local' || COMBO === 'local+guest') delete process.env.NODE_PROFILE;
else process.env.NODE_PROFILE = 'global';
/** A visitor gets the listings and not the people here. */
const GUEST_VIEW = COMBO !== 'local';
/** Beans, and the enterprises, treasuries and crowdfunds that hold them, are on here. */
const MONEY_ON = COMBO !== 'global';
/** The operator's `node_config` overrides that make this combination, written before boot as an operator's would be. */
const OVERRIDES: Record<string, string> = COMBO === 'global+money'
    ? { beans: 'true', escrow: 'true', enterprises: 'true', treasuries: 'true', crowdfund: 'true' }
    : COMBO === 'local+guest' ? { guestListingsOnly: 'true', directoryMirror: 'true' } : {};

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { haversineKm } from '@beanpool/engine';
import { signRequest, signSocket, socketBinding, SIGNED_FOR_HEADER, signedForHost, offlineTicket } from './signed-request-test-helper.js';

const MODE = `[${COMBO}]`;
let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else console.error(`✗ ${MODE} ${msg}`);
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
let BASE = '';
/** Every request this run sent, by method: the sweep's size, printed at the end so a change to it shows. */
const requestsSent: Record<string, number> = {};

// ── what this run started, stopped on any exit ──────────────────────────────────────────────────
// The other combinations run in child processes (section 8), each with its own node and data directory. A run that
// fails, throws or is killed takes them with it: in CI, a parent blocked in spawnSync outlived test-all's timeout, and
// the rest of its run landed in the next suite's log (run 36193976409). So the children are spawned async and stopped on
// this process's exit, a signal ends the run through that exit, and a child stops when its parent is gone however it
// went (SIGKILL included): its IPC channel closes. Each node runs in its own process, so it stops with it.
const children = new Set<ChildProcess>();
const ownedDirs = new Set<string>();
process.on('exit', () => {
    for (const c of children) c.kill('SIGTERM');
    for (const d of ownedDirs) fs.rmSync(d, { recursive: true, force: true });
});
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
    process.on(sig, () => {
        console.error(`${MODE} ${sig}: stopping this run and every process it started`);
        process.exit(128 + os.constants.signals[sig]);
    });
}
if (process.env.GUEST_VIEW_CHILD === '1') {
    // A child combination: the data directory was made for it, and it stops when its parent does.
    if (process.env.BEANPOOL_DATA_DIR) ownedDirs.add(process.env.BEANPOOL_DATA_DIR);
    process.on('disconnect', () => process.exit(1));
    process.channel?.unref();
}

// ── the reference rules: this suite's own copies ────────────────────────────────────────────────
const R_KM = 6371;
const rad = (d: number) => d * Math.PI / 180;
function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
    return R_KM * 2 * Math.atan2(Math.sqrt(Math.min(1, a)), Math.sqrt(Math.max(0, 1 - a)));
}
/** A place's area: 0.1° to the nearest step, halves up (design §5). */
const area = (deg: number) => Math.round(deg * 10) / 10 + 0;
type Place = { lat: number; lng: number };
const km = (a: Place, b: Place) => haversine(a.lat, a.lng, b.lat, b.lng);
const cellOf = (p: Place): Place => ({ lat: area(p.lat), lng: area(p.lng) });
/** The point `dist` km from `p` on a bearing (degrees from north), on this suite's sphere. */
function destination(p: Place, dist: number, bearing: number): Place {
    const d = dist / R_KM, b = rad(bearing), f1 = rad(p.lat), l1 = rad(p.lng);
    const f2 = Math.asin(Math.sin(f1) * Math.cos(d) + Math.cos(f1) * Math.sin(d) * Math.cos(b));
    const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(f1), Math.cos(d) - Math.sin(f1) * Math.sin(f2));
    return { lat: f2 * 180 / Math.PI, lng: ((l2 * 180 / Math.PI + 540) % 360) - 180 };
}
/** The point `dist` km from every one of `points`, least squares, by an ever finer grid: what an attacker would fit. */
function fitCentre(points: Place[], dist: number): Place {
    const cost = (c: Place) => points.reduce((s, p) => s + (km(c, p) - dist) ** 2, 0);
    let best: Place = { lat: points.reduce((s, p) => s + p.lat, 0) / points.length, lng: points.reduce((s, p) => s + p.lng, 0) / points.length };
    for (let step = 0.5; step > 1e-8; step /= 4) {
        let next = best;
        for (let i = -10; i <= 10; i++) {
            for (let j = -10; j <= 10; j++) {
                const c = { lat: best.lat + i * step, lng: best.lng + j * step };
                if (cost(c) < cost(next)) next = c;
            }
        }
        best = next;
    }
    return best;
}
const span = (xs: number[]) => xs.length ? `${Math.min(...xs).toFixed(3)} to ${Math.max(...xs).toFixed(3)} km` : 'none';

/** Seeded, so a failure reproduces. */
function prng(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6D2B79F5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ── identities and requests ─────────────────────────────────────────────────────────────────────
interface Id { pk: string; priv: crypto.KeyObject }
function newId(): Id {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return { pk: (publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex'), priv: privateKey };
}

interface Res { status: number; body: any; text: string; headers: Headers }
let beforeCall: () => void = () => {};
type Method = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
async function call(method: Method, id: Id | null, urlPath: string, body?: unknown, extra: Record<string, string> = {}): Promise<Res> {
    beforeCall();
    requestsSent[method] = (requestsSent[method] ?? 0) + 1;
    const bodiless = method === 'GET' || method === 'HEAD';
    const raw = bodiless ? '' : JSON.stringify(body ?? {});
    const headers: Record<string, string> = { ...extra };
    if (!bodiless) headers['Content-Type'] = 'application/json';
    if (id) {
        const ts = Date.now();
        const nonce = crypto.randomBytes(16).toString('hex');
        headers['X-Public-Key'] = id.pk;
        headers['X-Signature'] = signRequest(id.priv, { method, path: urlPath.split('?')[0], timestamp: ts, nonce, body: raw });
        headers[SIGNED_FOR_HEADER] = signedForHost();
        headers['X-Timestamp'] = String(ts);
        headers['X-Nonce'] = nonce;
    }
    const res = await fetch(`${BASE}${urlPath}`, { method, headers, body: bodiless ? undefined : raw });
    const buf = Buffer.from(await res.arrayBuffer());
    const text = buf.toString('latin1');
    let parsed: any = text;
    try { parsed = JSON.parse(buf.toString('utf8')); } catch { /* not JSON (an image, a 304) */ }
    return { status: res.status, body: parsed, text: buf.toString('utf8'), headers: res.headers };
}

function signedWsQuery(id: Id): string {
    const ts = Date.now();
    const nonce = crypto.randomBytes(16).toString('hex');
    const sig = signSocket(id.priv, ts, nonce);
    return `pubkey=${id.pk}&ts=${ts}&nonce=${nonce}&sig=${encodeURIComponent(sig)}&${socketBinding()}`;
}
function openSocket(url: string): Promise<{ ws: WebSocket; raw: string[] }> {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(url, { rejectUnauthorized: false });
        const raw: string[] = [];
        ws.on('message', (d) => raw.push(d.toString()));
        ws.on('open', () => resolve({ ws, raw }));
        ws.on('error', reject);
        setTimeout(() => reject(new Error('socket did not open')), 3000);
    });
}

const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/58BAwAI/AL+n1z9zwAAAABJRU5ErkJggg==';
const PLACE_NAME = 'Sentinel Hall, 42 Quartzite Crescent';
/** Alice's shop's name, blurb and "how I deal" (S1): her own words, which would name her, so no visitor ever reads them. */
const SHOP_WORDS = ["SentinelAlice's Tool Shed", 'Sentinel drills from Alice', 'Sentinel pick up at 42 Quartzite Crescent'];
const OFFER_AT = { lat: -28.53417, lng: 153.49871 };
const EVENT_AT = { lat: -28.64213, lng: 153.61237 };
const TRADE_AT = { lat: -28.70061, lng: 153.40389 };
const PENDING_AT = { lat: -28.51977, lng: 153.55519 };
const KEEPER_AT = { lat: -28.61803, lng: 153.47777 };
const BOB_AT = { lat: -28.58821, lng: 153.52263 };
const ENTERPRISE_AT = { lat: -28.57731, lng: 153.44129 };
/** A listing alone in its part of the world, 5.07 km from its area's centre: the deciding review's target (4108073735). */
const LONE_AT = { lat: -31.123456, lng: 146.654321 };
/** The landing card's radius (routes/global-directory.ts NEARBY_POSTS_RADIUS_KM). */
const NEARBY_KM = 50;
/** Communities in the public directory (the mirror's cache), each at the place it publishes. */
const COMMUNITIES = [
    { key: 'dir-ridge', name: 'Ridge Commons', lat: -28.61, lng: 153.47, radiusKm: 20 },
    { key: 'dir-plains', name: 'Plains Exchange', lat: -31.4, lng: 146.2, radiusKm: 40 },
    { key: 'dir-fjord', name: 'Fjord Swap', lat: 69.65, lng: 18.96, radiusKm: 15 },
    { key: 'dir-dateline', name: 'Dateline Traders', lat: -17.72, lng: 179.95, radiusKm: 30 },
    { key: 'dir-far-side', name: 'Far Side Circle', lat: -17.69, lng: -179.93, radiusKm: 30 },
    { key: 'dir-unplaced', name: 'Somewhere Unplaced', lat: null, lng: null, radiusKm: null },
] as const;

/** The fields that name a person, and may hold only nothing, `''` or `'hidden'` for a guest. */
const PERSON_FIELDS = new Set(['authorPublicKey', 'acceptedBy', 'createdBy', 'voterPubkey', 'memberPubkey', 'ownerPubkey', 'publicKey', 'callsign',
    'authorCallsign', 'acceptedByCallsign', 'voterCallsign', 'memberCallsign', 'targetPubkey', 'assignedTo', 'authorPubkey',
    // The Beans constructs': a keeper's pledge, a crowdfund's creator, a project's proposer, who paused or wound one up
    // and who placed it.
    'keeper', 'creator_pubkey', 'proposerPubkey', 'proposerCallsign', 'pausedBy', 'windUpInitiatedBy', 'locationAuthSigner']);
/** A face URL with its member-only key (G9a-2): never in a guest's body, on any route. */
const KEYED_FACE = /[?&]k=[A-Za-z0-9_-]{22}/;

/** Every place in the body where a person field holds a real value, as `path=value`. `allow(path, value)` lets a route's own. */
function personValues(value: unknown, allow: (p: string, v: string) => boolean, at = '$'): string[] {
    if (Array.isArray(value)) return value.flatMap((v, i) => personValues(v, allow, `${at}[${i}]`));
    if (!value || typeof value !== 'object') return [];
    const out: string[] = [];
    for (const [k, v] of Object.entries(value)) {
        const p = `${at}.${k}`;
        if (PERSON_FIELDS.has(k) && typeof v === 'string' && v !== '' && v !== 'hidden' && !allow(p, v)) out.push(`${p}=${v.slice(0, 24)}`);
        out.push(...personValues(v, allow, p));
    }
    return out;
}

async function main(): Promise<void> {
    console.log(`\n=== The listings, not the people (G9a) ${MODE} ===\n`);
    const { initTls } = await import('./services/tls.js');
    const { wrapCreatePost, TEST_PHOTOS } = await import('./post-test-helper.js');
    const se = await import('./state-engine.js');
    const { initStateEngine, createGroup, getPosts } = se;
    const createPost = wrapCreatePost(se.createPost);
    const https = await import('./https-server.js') as any;
    const { db, createCrowdfundProject, initSchema } = await import('./db/db.js');
    const { getMemberPhoto, setMemberPhoto } = await import('@beanpool/engine');
    const { getProfileSwitches } = await import('./config/node-profile.js');
    const { writeDirectoryRows } = await import('./engine/directory-cache.js');
    // Before boot, where the faces' keys are decided (engine/avatar-keys.ts); the schema first, as boot would lay it.
    initSchema();
    for (const [k, v] of Object.entries(OVERRIDES)) db.prepare('INSERT OR REPLACE INTO node_config (key, value) VALUES (?, ?)').run(`nodeProfile.${k}`, v);
    const { resetGatewayRateLimit } = await import('./gateway-rate-limit.js');
    const { pruneAuthAttempts } = await import('./auth-rate-limit.js');
    beforeCall = () => { resetGatewayRateLimit(); pruneAuthAttempts(Date.now() + 120_000); };

    await initTls();
    initStateEngine();
    // The AI-assistant door is OFF unless an owner turns it on (risk 3, 18 Nov): the sweep opens it, so its routes are swept
    // as a guest finds them on a node whose owners allowed assistants (the larger surface).
    (await import('./config/local-config.js')).updateLocalConfig({ aiAssistantsAllowed: true });
    const port = await https.startHttpsServer(0);
    BASE = `https://localhost:${port}`;
    // This suite reads the whole directory as a member, to compare what a member and a guest get of the people. Where `openMembership` is on (the global node's default) those reads are refused, which
    // test-open-membership-reads proves; here the operator's override keeps them, and nothing this suite measures depends on it.
    db.prepare("INSERT INTO node_config (key, value) VALUES ('nodeProfile.openMembership', 'false') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run();

    // ── the community ──────────────────────────────────────────────────────────────────────────
    const member = (callsign: string, status = 'active'): Id => {
        const id = newId();
        db.prepare(`INSERT INTO members (public_key, callsign, status, joined_at, invited_by, invite_code)
                    VALUES (?, ?, ?, ?, 'seed', ?)`)
            .run(id.pk, callsign, status, new Date(Date.now() - 60 * 86_400_000).toISOString(), `INV-${callsign.toUpperCase()}`);
        setMemberPhoto(db, id.pk, TINY_PNG);
        db.prepare('INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, 0)').run(id.pk);
        return id;
    };
    const alice = member('SentinelAlice');
    const bob = member('SentinelBob');
    const pruned = member('SentinelPruned');
    const grid = member('SentinelGrid');
    const outsider = newId(); // signs, but no member here
    const joiner = newId(); // signs as a stranger, then joins mid-session (§5)

    const post = (author: Id, title: string, at?: { lat: number; lng: number }, options: any = {}, type: 'offer' | 'poll' | 'event' = 'offer', category = 'other') =>
        createPost(type, category, title, `${title}, described`, 0, 'fixed', author.pk, at?.lat, at?.lng, options.photos, false, undefined, false, options)!;

    const offer = post(alice, 'Sentinel ladder to lend', OFFER_AT, { photos: [TINY_PNG] });
    const event = post(alice, 'Sentinel working bee', EVENT_AT, {
        eventStartAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        eventPlaceName: PLACE_NAME, eventPrivateNote: 'Sentinel side gate code 4417',
    }, 'event', 'community');
    const poll = post(alice, 'Sentinel poll: where should the tool library go', undefined, {
        // An open vote, so a member's read names its voters (polls are anonymous unless their creator chooses this).
        pollOptions: [{ id: 'opt_hall', text: 'The hall' }, { id: 'opt_shed', text: 'The shed' }], pollOpenVote: true,
    }, 'poll', 'community');
    const trade = post(alice, 'Sentinel bike repair, done', TRADE_AT);
    const pendingPost = post(alice, 'Sentinel pumpkin seedlings', PENDING_AT);
    const keeperPost = post(grid, 'Sentinel keeper post', KEEPER_AT);
    const bobOffer = post(bob, 'Sentinel sourdough starter', BOB_AT);
    const direct = post(alice, 'Sentinel direct offer for Bob', OFFER_AT, { audienceScope: 'direct', targetPubkey: bob.pk });
    // With a picture of its own, which goes out as a keyed URL to its members only (#1486; section 9).
    const club = createGroup({ name: 'Sentinel club', createdBy: alice.pk, avatarUrl: TINY_PNG });
    const groupPost = post(alice, 'Sentinel club offer', OFFER_AT, { audienceScope: 'group', targetGroupId: club.id });
    const hiddenPost = post(bob, 'Sentinel reported offer', BOB_AT);
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO poll_votes (post_id, voter_pubkey, option_id, signature) VALUES (?, ?, 'opt_shed', 'test')`).run(poll.id, bob.pk);
    db.prepare(`INSERT INTO event_rsvps (post_id, member_pubkey, status, signature) VALUES (?, ?, 'going', 'test')`).run(event.id, bob.pk);
    db.prepare(`UPDATE posts SET status = 'completed', accepted_by = ?, accepted_at = ?, completed_at = ?, pending_transaction_id = 'ptx-sentinel-done', updated_at = ? WHERE id = ?`)
        .run(bob.pk, now, now, now, trade.id);
    db.prepare(`UPDATE posts SET status = 'pending', accepted_by = ?, accepted_at = ?, pending_transaction_id = 'ptx-sentinel-pending', updated_at = ? WHERE id = ?`)
        .run(bob.pk, now, now, pendingPost.id);
    // The keeper behind a post (an enterprise's, on a local node): `created_by` names them.
    db.prepare('UPDATE posts SET created_by = ? WHERE id = ?').run(alice.pk, keeperPost.id);
    db.prepare('UPDATE posts SET hidden_by_reports_at = ? WHERE id = ?').run(now, hiddenPost.id);
    // The Commons: a decision by Alice to suspend Bob; the Pulse: a channel and an item of Alice's.
    db.prepare(`INSERT INTO decisions (id, author_pubkey, title, description, touches, effect, subject, params, franchise, closes_at)
                VALUES ('dec-sentinel', ?, 'Sentinel: suspend a member', 'Sentinel reasons', 'member', 'suspend', ?, ?, '1m1v', ?)`)
        .run(alice.pk, bob.pk, JSON.stringify({ memberPubkey: bob.pk }), new Date(Date.now() + 5 * 86_400_000).toISOString());
    db.prepare(`INSERT INTO creator_channels (id, owner_pubkey, platform, url, handle, category) VALUES ('chan-sentinel', ?, 'youtube', 'https://youtube.example/@sentinelalice', 'sentinelalice', 'food')`)
        .run(alice.pk);
    db.prepare(`INSERT INTO pulse_items (id, channel_id, owner_pubkey, platform, url, title, published_at, category, source)
                VALUES ('item_sentinel', 'chan-sentinel', ?, 'youtube', 'https://youtube.example/watch?v=sentinel', 'Sentinel video', ?, 'food', 'manual')`)
        .run(alice.pk, now);
    // A message with an attachment between Alice and Bob: its public binary route serves ciphertext only.
    db.prepare(`INSERT INTO conversations (id, type, created_by) VALUES ('conv-sentinel', 'dm', ?)`).run(alice.pk);
    db.prepare(`INSERT INTO conversation_participants (conversation_id, public_key) VALUES ('conv-sentinel', ?), ('conv-sentinel', ?)`).run(alice.pk, bob.pk);
    db.prepare(`INSERT INTO messages (id, conversation_id, author_pubkey, ciphertext, nonce, type) VALUES ('msg-sentinel', 'conv-sentinel', ?, 'Y2lwaGVy', 'bm9uY2U=', 'image')`).run(alice.pk);
    db.prepare(`INSERT INTO message_attachments (message_id, data, nonce, mime) VALUES ('msg-sentinel', 'ZW5jcnlwdGVk', 'bm9uY2U=', 'image/jpeg')`).run();
    db.prepare("UPDATE members SET status = 'pruned' WHERE public_key = ?").run(pruned.pk);
    // Alice can be recovered with a sign-in, so the recovery lookup finds her.
    db.prepare(`INSERT INTO recovery_shares (owner_pubkey, holder_type, holder_ref, share_index, encrypted_share, share_iv, share_tag)
                VALUES (?, 'sso', 'google', 1, 'c2hhcmU=', 'aXY=', 'dGFn')`).run(alice.pk);
    // The Beans constructs (§10), seeded on every run, switched on or not: an enterprise Alice leads and Bob keeps, placed
    // to the metre, that Alice paused and Bob started winding up; a crowdfund Bob runs; a Commons project Alice proposed.
    const enterprise = se.createTreasury('Sentinel Tool Library', TINY_PNG, 0, {
        leadKeeperPubkey: alice.pk, purpose: 'Sentinel tools to borrow', lat: ENTERPRISE_AT.lat, lng: ENTERPRISE_AT.lng,
    }).publicKey;
    se.adminAssignTreasuryOperator(enterprise, bob.pk);
    db.prepare('UPDATE members SET paused_by = ?, wind_up_initiated_by = ? WHERE public_key = ?').run(alice.pk, bob.pk, enterprise);
    // Bob backs it. A pledge is ledger history, which keeps the money switches on (node-profile lockToLedger), so only
    // where they are on already: the global node as it ships stays as it ships.
    // Every figure whole hundredths (a pledge of 5 Beans, a goal of 100, a project asking 50).
    if (MONEY_ON) db.prepare("INSERT INTO enterprise_pledges (id, keeper, enterprise, amount_c) VALUES ('pledge-sentinel', ?, ?, 500)").run(bob.pk, enterprise);
    const crowdfund = newId().pk;
    createCrowdfundProject(crowdfund, bob.pk, 'Sentinel roof fund', 'Sentinel roof for the hall', [TINY_PNG], 10000, null);
    const commonsProject = se.createProject(alice.pk, 'Sentinel community garden', 'Sentinel beds by the hall', 5000)!;

    // Posts spread over the world for the precision checks (§7): the antimeridian and both poles among them, and a
    // few sharing one area. Each with a place worked out to 7 decimals.
    const rand = prng(20260926);
    const places: Array<{ lat: number; lng: number }> = [];
    const r7 = (x: number) => Math.round(x * 1e7) / 1e7;
    for (let i = 0; i < 40; i++) places.push({ lat: r7(Math.asin(2 * rand() - 1) * 180 / Math.PI), lng: r7(-180 + 360 * rand()) });
    for (let i = 0; i < 16; i++) places.push({ lat: r7(-60 + 120 * rand()), lng: r7((rand() < 0.5 ? 179.8 : -180) + 0.2 * rand()) });
    for (let i = 0; i < 8; i++) places.push({ lat: r7(89.75 + 0.25 * rand()), lng: r7(-180 + 360 * rand()) });
    for (let i = 0; i < 8; i++) places.push({ lat: r7(-90 + 0.25 * rand()), lng: r7(-180 + 360 * rand()) });
    for (let i = 0; i < 6; i++) places.push({ lat: r7(51.4712 + 0.02 * rand()), lng: r7(-0.1291 + 0.02 * rand()) });
    for (let i = 0; i < places.length; i++) post(grid, `Grid post ${i}`, places[i], {}, 'offer', 'grid');
    // Grid posts: one each; later ones updated later, so ties break the same way on both sides.
    const lone = post(grid, 'Sentinel lone offer', LONE_AT);
    // Shops (S1, engine/shops.ts): Alice's, in words that would name her, with two of her Offers; Bob's with his, the one
    // hidden by reports among them; the grid's with every other grid post, so the shops near a place (7e) span the world.
    const shopsEngine = await import('./engine/shops.js');
    const aliceShop = shopsEngine.changeShop(alice.pk, { name: SHOP_WORDS[0], category: 'tools', blurb: SHOP_WORDS[1], howToDeal: SHOP_WORDS[2] }, { enterprise: false }).shop.id;
    const bobShop = shopsEngine.openShop(bob.pk).id;
    const gridShop = shopsEngine.openShop(grid.pk).id;
    const inShop = db.prepare('UPDATE posts SET shop_id = ? WHERE id = ?');
    for (const p of [offer, pendingPost]) inShop.run(aliceShop, p.id);
    for (const p of [bobOffer, hiddenPost]) inShop.run(bobShop, p.id);
    db.prepare("UPDATE posts SET shop_id = ? WHERE author_pubkey = ? AND category = 'grid' AND rowid % 2 = 0").run(gridShop, grid.pk);
    writeDirectoryRows(COMMUNITIES.map(c => ({ key: c.key, name: c.name, url: `https://${c.key}.example`, lat: c.lat, lng: c.lng, radiusKm: c.radiusKm,
        memberCount: 5, contactEmail: null, contactPhone: null, registryUpdatedAt: now, promise: null, acceptingKnocks: null, closingOn: null, listingsFromHere: true })), now);

    /** Every post's place, from the database itself. */
    const truth = new Map((db.prepare('SELECT id, lat, lng FROM posts').all() as Array<{ id: string; lat: number | null; lng: number | null }>)
        .map(r => [r.id, r]));
    const placed = [...truth.values()].filter(r => r.lat !== null && r.lng !== null) as Array<{ id: string; lat: number; lng: number }>;

    // People, not the node's own accounts (SYSTEM, and the BeanPool account the curated Pulse items belong to).
    const memberRows = db.prepare("SELECT public_key, callsign FROM members WHERE public_key != 'SYSTEM' AND COALESCE(is_treasury, 0) = 0").all() as Array<{ public_key: string; callsign: string }>;
    /** What must never reach a guest: every member's key and name, the typed place, the event's note, and every place finer than its area. */
    const sentinels: string[] = [
        ...memberRows.flatMap(m => [m.public_key, m.callsign]),
        PLACE_NAME, 'Quartzite', 'side gate code', ...SHOP_WORDS,
        ...[...placed, ENTERPRISE_AT].flatMap(p => [String(p.lat), String(p.lng), p.lat.toFixed(3), p.lng.toFixed(3)])
            .filter(s => !/^-?\d+\.\d?0*$/.test(s)),
    ];
    // Times are left out of the search for places: 03:58:26.135Z holds "26.135", and a time is nobody's place.
    const withoutTimes = (text: string) => text.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, 'T');
    const leaks = (text: string, allowed: string[] = []) => {
        const t = withoutTimes(text);
        return sentinels.filter(s => !allowed.includes(s) && t.includes(s));
    };

    // ── 1. the allowlists, and what the node says it is ────────────────────────────────────────
    console.log('── 1. the public-read allowlists, and features.guestListingsOnly ──');
    const EXACT: ReadonlySet<string> | undefined = https.PUBLIC_READ_EXACT;
    const PATTERNS: readonly RegExp[] | undefined = https.PUBLIC_READ_PATTERNS;
    assert(EXACT instanceof Set && EXACT.size > 10 && Array.isArray(PATTERNS) && PATTERNS.length > 5,
        `https-server exports PUBLIC_READ_EXACT and PUBLIC_READ_PATTERNS for this sweep (got ${EXACT?.size ?? 'none'} / ${PATTERNS?.length ?? 'none'})`);
    const info = await call('GET', null, '/api/community/info');
    assert(info.status === 200 && info.body?.features?.guestListingsOnly === GUEST_VIEW,
        `/api/community/info reports features.guestListingsOnly ${GUEST_VIEW} (got ${JSON.stringify(info.body?.features?.guestListingsOnly)})`);
    // The combination is real, not pinned back by a lock: what this run means to test is what the node does.
    const money = { beans: info.body?.features?.beans, enterprises: info.body?.features?.enterprises, crowdfund: getProfileSwitches().crowdfund };
    assert(money.beans === MONEY_ON && money.enterprises === MONEY_ON && money.crowdfund === MONEY_ON,
        `Beans, enterprises and crowdfunds are ${MONEY_ON ? 'on' : 'off'} here (got ${JSON.stringify(money)})`);

    const POSTS = '/api/marketplace/posts';
    // Every type, and a page that holds every post seeded here.
    const ALL_TYPES = 'types=offer,need,poll,event&limit=200';
    const postReads = [
        POSTS,
        `${POSTS}?${ALL_TYPES}`,
        `${POSTS}?id=${event.id}`,
        `${POSTS}?id=${trade.id}`,
        `${POSTS}?${ALL_TYPES}&sync=true`,
        `${POSTS}?${ALL_TYPES}&updatedAfter=2000-01-01T00:00:00.000Z`,
        `${POSTS}?q=Sentinel`,
        `${POSTS}?${ALL_TYPES}&lat=-28.5&lng=153.5&radiusKm=60&sort=distance`,
        `${POSTS}?${ALL_TYPES}&lat=-28.55&lng=153.51&sort=distance`,
        `${POSTS}?${ALL_TYPES}&lat=-28.55&lng=153.51&sort=recent`,
        `${POSTS}?audienceScope=public&${ALL_TYPES}`,
    ];
    // ── 2. the sweep ───────────────────────────────────────────────────────────────────────────
    console.log('\n── 2. the sweep: every public read, as an unsigned caller and a non-member signer (a pruned account is refused them all) ──');
    /** One materialised request per pattern, with what that route may echo because the caller typed it. */
    const patternExamples: Array<{ path: string; echoes?: string[] }> = [
        { path: `/api/community/membership/${alice.pk}`, echoes: [alice.pk] },
        { path: '/api/members/callsign-available/SentinelAlice', echoes: ['SentinelAlice'] },
        { path: `/api/crowdfund/projects/${crowdfund}` },
        { path: `/api/treasury/${enterprise}` },
        { path: `/api/enterprise/${enterprise}` },
        { path: '/api/commons/decisions/dec-sentinel' },
        { path: `/api/marketplace/posts/${offer.id}/photos/0` },
        { path: '/api/messages/msg-sentinel/attachment' },
        { path: '/api/pulse/items/item_sentinel/thumbnail' },
        { path: `/api/avatar/${alice.pk}`, echoes: [alice.pk] },
        // A group's own picture, without the key only a group read hands out (#1486): 404 to anyone (section 9).
        { path: `/api/groups/${club.id}/picture` },
        // One shop: a visitor's is its id, category and counts (routes/shops.ts), never its name, owner or words.
        { path: `/api/shops/${aliceShop}` },
        // A shop's banner, without the key only a member's shop read hands out: 404 to anyone (routes/shops.ts).
        { path: `/api/shops/${aliceShop}/photo` },
        // The public forum (slice F7): a section, a topic and a post's photo by id; none here is public, so each is 404.
        { path: '/api/forum/public/sections/fs-sentinel' },
        { path: '/api/forum/public/topics/ft-sentinel' },
        { path: '/api/forum/photos/fp-sentinel/0' },
    ];
    for (const re of PATTERNS ?? []) {
        assert(patternExamples.some(e => re.test(e.path.split('?')[0])),
            `PUBLIC_READ_PATTERNS ${re} has an example in this sweep (a new public pattern must be listed here)`);
    }
    /** The other reads that take a point (2b), each read with one as well. */
    const withPoint = new Set(['/api/global/home', '/api/global/communities', '/api/global/demand', '/api/home', '/api/shops']);
    const exactReads = [...(EXACT ?? [])].flatMap(p => p === POSTS ? postReads
        : withPoint.has(p) ? [p, `${p}?lat=-28.55&lng=153.51`, `${p}?lat=${LONE_AT.lat}&lng=${LONE_AT.lng}`]
            : [p === '/api/invite/check' ? `${p}?code=NOPE-NOPE` : p]);
    const guests: Array<[string, Id | null]> = [['unsigned', null], ['a non-member signer', outsider]];
    /**
     * A pruned account is no guest: the signature middleware refuses every request it signs, a public read included
     * (https-server.ts CLOSED_ACCOUNT_REFUSAL, #1177). Each read below answered it as a guest until then.
     */
    const closedAccount = (r: { status: number; body: any; text: string }) => r.status === 403 && r.body?.code === 'account_closed' && leaks(r.text).length === 0;
    const prunedRefused = async (label: string, paths: string[]) => {
        const wrong: string[] = [];
        for (const p of paths) {
            const r = await call('GET', pruned, p);
            if (!closedAccount(r) || r.text.includes('/api/avatar/')) wrong.push(`${p} → ${r.status} ${r.text.slice(0, 80)}`);
        }
        assert(wrong.length === 0, `a pruned account: ${label}, all ${paths.length} of them, refused 403 account_closed and naming nobody`
            + `${wrong.length ? ` — ${wrong.slice(0, 4).join(' | ')}` : ''}`);
    };
    const allowPerson = (route: string) => (p: string) =>
        // The peers are communities, not people; a callsign check echoes the name it was asked about; the health
        // tree's branch is a fixed placeholder (state-engine getCommunityHealth), never a member.
        (route === '/api/node/info' && /^\$\.peerNodes\[\d+\]\.callsign$/.test(p))
        || (route.startsWith('/api/members/callsign-available/') && p === '$.callsign')
        || (route === '/api/community/health' && p === '$.tree.widestBranch.callsign');
    for (const [who, id] of guests) {
        const failures: string[] = [];
        const persons: string[] = [];
        let n = 0;
        for (const { path: p, echoes } of [...exactReads.map(path => ({ path, echoes: [] as string[] })), ...patternExamples]) {
            const r = await call('GET', id, p);
            n++;
            const found = leaks(r.text, echoes);
            if (found.length) failures.push(`${p} → ${r.status}: ${found.slice(0, 3).join(', ')}`);
            if (r.text.includes('/api/avatar/')) failures.push(`${p} → ${r.status}: an /api/avatar/ URL`);
            if (KEYED_FACE.test(r.text)) failures.push(`${p} → ${r.status}: a face's member-only key`);
            if (typeof r.body === 'object' && r.body) persons.push(...personValues(r.body, allowPerson(p.split('?')[0])).map(v => `${p}: ${v}`));
        }
        assert(failures.length === 0, `${who}: none of ${n} public reads holds a member's key or name, a face URL, the typed place or a place finer than its area${failures.length ? ` — ${failures.slice(0, 6).join(' | ')}` : ''}`);
        assert(persons.length === 0, `${who}: no person field holds a real value in any of them${persons.length ? ` — ${persons.slice(0, 6).join(' | ')}` : ''}`);
    }
    // Not the device-pairing poll: the middleware never sees /api/pair/ (isSignatureBypassed), a relay that knows no member.
    await prunedRefused('every public read it signs', [...exactReads, ...patternExamples.map(e => e.path)].filter(p => !p.startsWith('/api/pair/')));

    // A local community: the sweep above is its too, since nothing on it names a member to a guest either (Marty,
    // 2026-09-28; its people reads are members' since 2026-10-01). The rest of its checks are its own.
    if (LOCAL_RUN) {
        await localChecks();
        return;
    }

    // ── 2b. every read that takes a point is measured ──────────────────────────────────────────
    console.log('\n── 2b. every read a visitor can send a point to is one this suite measures ──');
    /**
     * Every read a guest can send a point (`lat`, `lng`) to, and how this suite measures what it works out from one: a
     * count, a distance, an order or a radius can only ever place a listing at its area's centre. A read that takes a
     * point and isn't here fails below, so the next one can't slip past a body-only sweep.
     */
    const POINT_READS: Record<string, string> = {
        [POSTS]: "section 7: each place, distance, order, radius and page is its area's",
        '/api/global/home': "section 7b: the nearby count is of the listings whose area is within 50 km, and the bisection finds the area",
        '/api/global/communities': "section 7c: each distance and the order are from the place each community shows (the public directory's)",
        '/api/global/demand': "the count is of the people in a fixed tile (engine/place-circles.ts), nothing below 3, and no listing is near it: test-place-circles.ts differences it",
        '/api/home': "section 7d: the find card is the landing card's own body (7b), and each listing's and event's distance the listing's visitors' read (7)",
        '/api/shops': "section 7e: the shops, their order and each distance are those of the listings' own visitors' read (7) at that point",
    };
    /** The People lists take a point from a member only (routes/community.ts peoplePoint): gated, refused to every guest. */
    const PEOPLE_POINT_READS = ['/api/community/members', '/api/members'];
    const publicReads = [...new Set([...(EXACT ?? []), ...patternExamples.map(e => e.path)])];
    const takesPoint = new Set<string>();
    for (const p of publicReads) {
        const url = p === '/api/invite/check' ? `${p}?code=NOPE-NOPE` : p;
        const plus = (q: string) => `${url}${url.includes('?') ? '&' : '?'}${q}`;
        for (const id of [null, outsider]) {
            // A point that isn't one is a 400 that names it (routes/distance-query.ts) where a read parses points...
            const bad = await call('GET', id, plus('lat=nope&lng=nope'));
            const a = await call('GET', id, url);
            // ...and a read that reads one some other way answers differently with one than, twice, without.
            const b = await call('GET', id, plus('lat=-28.55&lng=153.51'));
            const c = await call('GET', id, url);
            const namesPoint = bad.status === 400 && (a.status !== 400 || /\b(lat|lng)\b/.test(String(bad.body?.error ?? '')));
            const movedByPoint = a.status === c.status && a.text === c.text && (b.status !== a.status || b.text !== a.text);
            if (namesPoint || movedByPoint) takesPoint.add(p);
        }
    }
    const unmeasured = [...takesPoint].filter(p => !(p in POINT_READS));
    assert(unmeasured.length === 0, `every public read that takes a point is one this suite measures (found ${[...takesPoint].join(', ') || 'none'})`
        + `${unmeasured.length ? ` — not measured: ${unmeasured.join(', ')}` : ''}`);
    assert(Object.keys(POINT_READS).every(p => takesPoint.has(p)),
        `and the probe finds each of them, so it would find a new one (${Object.keys(POINT_READS).filter(p => !takesPoint.has(p)).join(', ') || 'all found'})`);
    {
        // In the code, too: every module that reads a point from a query, and how many times, is one whose reads are
        // listed above. The parser itself is routes/distance-query.ts.
        const src = path.dirname(fileURLToPath(import.meta.url));
        const found: Record<string, number> = {};
        const walk = (dir: string) => {
            for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
                const f = path.join(dir, e.name);
                if (e.isDirectory()) { if (e.name !== 'node_modules') walk(f); continue; }
                if (!/\.ts$/.test(e.name) || /^test-|\.test\.ts$/.test(e.name) || f.endsWith(path.join('routes', 'distance-query.ts'))) continue;
                const n = (fs.readFileSync(f, 'utf8').match(/\bparse(Point|DistanceQuery)\(|\bquery(\.|\[['"])(lat|lng|lon|latitude|longitude|near)\b/g) ?? []).length;
                if (n) found[path.relative(src, f)] = n;
            }
        };
        walk(src);
        const KNOWN: Record<string, number> = {
            [path.join('routes', 'marketplace.ts')]: 1, // the listing (POSTS)
            [path.join('routes', 'global-directory.ts')]: 3, // the communities, the landing card and the count of people waiting (test-place-circles.ts differences it)
            [path.join('routes', 'home.ts')]: 1, // Home in one read (/api/home)
            [path.join('routes', 'community.ts')]: 1, // peoplePoint: the People lists, members only
            [path.join('routes', 'events.ts')]: 2, // the event form's pin → its zone (/api/events/zone): members only, answers a zone and no listing
            [path.join('routes', 'shops.ts')]: 1, // the shops near a place (/api/shops)
        };
        assert(JSON.stringify(Object.entries(found).sort()) === JSON.stringify(Object.entries(KNOWN).sort()),
            `the code reads a point from a query in the modules this suite knows, and no others (${JSON.stringify(found)}); a new one needs its reads in POINT_READS and measured`);
    }
    for (const [who, id] of guests) {
        const refused: string[] = [];
        for (const p of PEOPLE_POINT_READS) {
            const r = await call('GET', id, `${p}?lat=-28.55&lng=153.51`);
            if (r.status !== (id ? 403 : 401) || leaks(r.text).length) refused.push(`${p} → ${r.status}`);
        }
        assert(refused.length === 0, `${who}: the People lists refuse a guest's point (${refused.join(', ') || `${PEOPLE_POINT_READS.length} refused`})`);
    }
    await prunedRefused("the People lists, with a point", PEOPLE_POINT_READS.map(p => `${p}?lat=-28.55&lng=153.51`));

    // ── 10. the Beans constructs ───────────────────────────────────────────────────────────────
    console.log(`\n── 10. the enterprise, treasury, crowdfund and Commons project reads (${MONEY_ON ? 'switched on' : 'switched off'}) ──`);
    const MONEY_READS = ['/api/enterprises', '/api/treasuries', '/api/enterprises/map', '/api/map/enterprises', '/api/treasuries/map',
        `/api/enterprise/${enterprise}`, `/api/treasury/${enterprise}`, '/api/crowdfund/projects', `/api/crowdfund/projects/${crowdfund}`, '/api/commons/projects'];
    for (const [who, id] of guests) {
        const wrong: string[] = [];
        for (const p of MONEY_READS.flatMap(p => [p, `${p}/`])) {
            const r = await call('GET', id, p);
            // Switched off, the feature gate's 404; but a trailing slash is not on the allowlist, so the read gate,
            // which comes first, refuses it as it refuses any gated read.
            const want = MONEY_ON || p.endsWith('/') ? (id ? 403 : 401) : 404;
            if (r.status !== want || KEYED_FACE.test(r.text) || leaks(r.text).length) wrong.push(`${p} → ${r.status} ${r.text.slice(0, 80)}`);
        }
        assert(wrong.length === 0, `${who}: every one of them, trailing slash or not, is ${MONEY_ON ? 'for members only' : 'refused, switched off'} `
            + `and names nobody (${MONEY_READS.length * 2} reads)${wrong.length ? ` — ${wrong.slice(0, 4).join(' | ')}` : ''}`);
    }
    await prunedRefused('the enterprise, treasury, crowdfund and Commons project reads, trailing slash or not', MONEY_READS.flatMap(p => [p, `${p}/`]));
    {
        const r = Object.fromEntries(await Promise.all(MONEY_READS.map(async p => [p, await call('GET', bob, p)] as const)));
        const statuses = MONEY_READS.map(p => r[p].status);
        assert(statuses.every(st => st === (MONEY_ON ? 200 : 404)), `a member reads them: ${MONEY_ON ? '200' : '404, switched off'} (got ${statuses.join(' ')})`);
        if (MONEY_ON) {
            // What a guest would have been sent: the people behind each one, by key, name and a face that opens.
            const detail = r[`/api/enterprise/${enterprise}`].body;
            const keepers = new Map((detail?.keepers ?? []).map((k: any) => [k.publicKey, k]));
            const face = (keepers.get(alice.pk) as any)?.avatarUrl as string | undefined;
            assert((keepers.get(alice.pk) as any)?.callsign === 'SentinelAlice' && keepers.has(bob.pk) && detail?.pledges?.[0]?.keeper === bob.pk
                && detail?.pausedBy === alice.pk && detail?.windUpInitiatedBy === bob.pk && detail?.lat === ENTERPRISE_AT.lat,
                "the enterprise names its keepers, Bob's pledge, who paused it and who is winding it up, at its exact place");
            assert(!!face && KEYED_FACE.test(face) && (await call('GET', null, face)).status === 200, `with a keeper's face that opens (${face})`);
            const listed = (r['/api/enterprises'].body?.treasuries ?? []).find((e: any) => e.publicKey === enterprise);
            assert(listed?.keepers?.some((k: any) => k.publicKey === alice.pk), 'the enterprises list names its keepers too');
            const cf = (r['/api/crowdfund/projects'].body?.projects ?? []).find((p: any) => p.id === crowdfund);
            assert(cf?.creator_pubkey === bob.pk && r[`/api/crowdfund/projects/${crowdfund}`].body?.project?.creator_pubkey === bob.pk,
                'the crowdfund names Bob, who runs it');
            const proj = (r['/api/commons/projects'].body?.projects ?? []).find((p: any) => p.id === commonsProject.id);
            assert(proj?.proposerPubkey === alice.pk && proj?.proposerCallsign === 'SentinelAlice', 'the Commons project names Alice, who proposed it');
            const pin = (r['/api/enterprises/map'].body?.enterprises ?? []).find((e: any) => e.publicKey === enterprise);
            assert(pin?.lat === ENTERPRISE_AT.lat && KEYED_FACE.test(pin?.avatar ?? ''), "the map pin holds the enterprise's exact place and its keyed face");
        }
    }

    // ── 7b and 7c: the landing card and the communities, from any point ─────────────────────────
    await pointChecks();
    if (COMBO !== 'global') {
        await everyRoute();
        return;
    }

    // ── 3. the guest shape ─────────────────────────────────────────────────────────────────────
    console.log('\n── 3. what a guest gets ──');
    for (const [who, id] of guests) {
        const r = await call('GET', id, `${POSTS}?${ALL_TYPES}`);
        const byId = new Map((Array.isArray(r.body) ? r.body : []).map((p: any) => [p.id, p]));
        assert(r.status === 200 && r.headers.get('x-beanpool-view') === 'guest', `${who}: 200 with X-BeanPool-View: guest (got ${r.status} ${r.headers.get('x-beanpool-view')})`);
        const listed = [offer, event, poll, pendingPost, keeperPost, bobOffer].every(p => byId.has(p.id));
        assert(listed, `${who}: every public listing is there — the offer, the event, the poll, the pending one, the keeper's, Bob's`);
        assert(![direct, groupPost, hiddenPost].some(p => byId.has(p.id)), `${who}: the direct post, the group post and the hidden one are not`);
        const shaped = [...byId.values()].every((p: any) => p.authorPublicKey === 'hidden' && p.authorCallsign === '' && p.authorAvatarUrl === null
            && p.authorEnergyCycled === 0 && p.authorFoundingNeeded === false && p.acceptedByCallsign === '');
        assert(shaped, `${who}: every listing names nobody — author 'hidden', names '', face null, standing 0/false`);
        const absent = ['acceptedBy', 'acceptedAt', 'pendingTransactionId', 'completedAt', 'createdBy', 'pollVotes', 'userVotedOptionId', 'myRsvp',
            'eventRsvps', 'eventPrivateNote', 'eventPlaceName', 'reachPeers', 'targetPubkey', 'assignedTo', 'targetGroupId', 'targetGroupName', 'hiddenByReportsAt'];
        const present = [...byId.values()].flatMap((p: any) => absent.filter(f => f in p).map(f => `${p.title}: ${f}`));
        assert(present.length === 0, `${who}: no trade, keeper, voter, RSVP, typed place, note or scope field (${present.slice(0, 4).join('; ') || 'none'})`);
        const pollOut: any = byId.get(poll.id);
        assert(pollOut?.totalVotes === 1 && pollOut.pollOptions?.find((o: any) => o.id === 'opt_shed')?.votes === 1, `${who}: the poll keeps its counts`);
        const eventOut: any = byId.get(event.id);
        assert(eventOut?.goingCount === 1 && eventOut.eventStartAt && eventOut.eventState === 'scheduled', `${who}: the event keeps its time, state and going count`);
        assert((byId.get(pendingPost.id) as any)?.status === 'pending', `${who}: a pending listing stays 'pending' (spoken for, by nobody named)`);
        const offerOut: any = byId.get(offer.id);
        assert(offerOut?.lat === area(OFFER_AT.lat) && offerOut?.lng === area(OFFER_AT.lng) && offerOut?.photos?.length === 1,
            `${who}: the offer is at its area (${offerOut?.lat}, ${offerOut?.lng}) with its photo`);
        const sync = await call('GET', id, `${POSTS}?${ALL_TYPES}&sync=true`);
        const syncById = new Map((Array.isArray(sync.body) ? sync.body : []).map((p: any) => [p.id, p]));
        const tradeOut: any = syncById.get(trade.id);
        assert(tradeOut?.status === 'completed' && !('acceptedBy' in tradeOut) && tradeOut.authorPublicKey === 'hidden',
            `${who}: a sync read carries the completed trade as a completed listing, nobody named`);
        const hiddenOut: any = syncById.get(hiddenPost.id);
        assert(!hiddenOut || (hiddenOut.status === 'cancelled' && hiddenOut.title === '' && hiddenOut.authorPublicKey === 'hidden'),
            `${who}: a hidden post reaches a sync read as a removal naming nobody, if at all`);
        for (const q of [`author=${alice.pk}`, 'audienceScope=group', 'audienceScope=direct', `targetGroupId=${club.id}`, `assignedTo=${bob.pk}`]) {
            const refused = await call('GET', id, `${POSTS}?${q}`);
            assert(refused.status === 403 && refused.body?.code === 'members_only', `${who}: ?${q.split('=')[0]}=… is refused 403 members_only (got ${refused.status})`);
        }
        // Answered only to the key it asks about (multi-community review F3): refused, saying nothing of Alice's key.
        const probe = await call('GET', id, `/api/community/membership/${alice.pk}`);
        assert(probe.status === (id ? 403 : 401) && !('isMember' in (probe.body ?? {})) && !probe.text.includes('SentinelAlice'),
            `${who}: the membership probe is refused, and says nothing of Alice's key (got ${probe.status} ${JSON.stringify(probe.body)})`);
        for (const p of ['/api/commons/decisions', '/api/commons/decisions/dec-sentinel', '/api/commons/balance', '/api/pulse/feed']) {
            const gated = await call('GET', id, p);
            assert(gated.status === (id ? 403 : 401), `${who}: ${p} is for members only (got ${gated.status})`);
            // The router answers a path with one trailing slash as the path itself, so the gate must hold there too.
            const slashed = await call('GET', id, `${p}/`);
            assert(slashed.status === (id ? 403 : 401), `${who}: ${p}/ is for members only too (got ${slashed.status})`);
        }
    }
    await prunedRefused('the listings in every shape, the membership probe and the members-only reads', [
        `${POSTS}?${ALL_TYPES}`, `${POSTS}?${ALL_TYPES}&sync=true`, `${POSTS}?author=${alice.pk}`, `/api/community/membership/${alice.pk}`,
        `/api/community/membership/${pruned.pk}`, '/api/commons/decisions', '/api/commons/balance', '/api/pulse/feed',
    ]);
    {
        const own = await call('GET', alice, `/api/community/membership/${alice.pk}`);
        assert(own.body?.callsign === 'SentinelAlice', `the membership probe, signed by that very key, names its holder (got ${JSON.stringify(own.body)})`);
        const other = await call('GET', bob, `/api/community/membership/${alice.pk}`);
        assert(other.status === 403 && !('isMember' in (other.body ?? {})) && !other.text.includes('SentinelAlice'),
            `signed by another member, it is refused and names nobody either (got ${other.status} ${other.text.slice(0, 80)})`);
        for (const p of ['/api/commons/decisions', '/api/commons/decisions/dec-sentinel', '/api/commons/balance', '/api/pulse/feed']) {
            const r = await call('GET', bob, p);
            assert(r.status === 200, `a member reads ${p} (got ${r.status})`);
            const slashed = await call('GET', bob, `${p}/`);
            assert(slashed.status === 200, `a member reads ${p}/ as the same route, so a guest's refusal there is the gate's (got ${slashed.status})`);
        }
        const feed = await call('GET', bob, '/api/pulse/feed');
        assert(feed.text.includes(alice.pk) && feed.text.includes('SentinelAlice'), 'the Pulse feed a member reads names its creators, as it always did');
    }

    // ── 4. a member's view is the member's ─────────────────────────────────────────────────────
    console.log('\n── 4. a member sees what they always saw ──');
    for (const q of [`${ALL_TYPES}`, `${ALL_TYPES}&sync=true`, `${ALL_TYPES}&lat=-28.55&lng=153.51&sort=distance`]) {
        const r = await call('GET', bob, `${POSTS}?${q}`);
        const params = new URLSearchParams(q);
        const want = getPosts({
            types: ['offer', 'need', 'poll', 'event'], excludeEvents: false, limit: 200, offset: 0, viewerPubkey: bob.pk, includeVoters: true,
            sync: params.get('sync') === 'true', beansOnly: false, includeHidden: false,
            near: params.has('lat') ? { lat: Number(params.get('lat')), lng: Number(params.get('lng')) } : undefined,
            sortByDistance: params.get('sort') === 'distance',
        } as any);
        assert(r.status === 200 && r.headers.get('x-beanpool-view') === 'member' && r.text === JSON.stringify(want),
            `Bob, a member, ?${q}: X-BeanPool-View: member and exactly the engine's member read (${r.text.length} bytes)`);
    }
    {
        const r = await call('GET', bob, `${POSTS}?${ALL_TYPES}`);
        const byId = new Map((r.body as any[]).map(p => [p.id, p]));
        assert(byId.get(offer.id)?.authorPublicKey === alice.pk && byId.get(offer.id)?.lat === OFFER_AT.lat && byId.get(direct.id)
            && byId.get(poll.id)?.pollVotes?.[0]?.voterPubkey === bob.pk,
            "the member's read has the author, the exact place, the post for them and the voters");
    }

    // ── 5. ETag: one view's token never confirms the other ─────────────────────────────────────
    console.log('\n── 5. ETag ──');
    {
        const url = `${POSTS}?${ALL_TYPES}`;
        const g = await call('GET', null, url);
        const m = await call('GET', bob, url);
        assert(!!g.headers.get('etag') && !!m.headers.get('etag') && g.headers.get('etag') !== m.headers.get('etag'), 'a guest and a member get different ETags');
        const mWithG = await call('GET', bob, url, undefined, { 'If-None-Match': g.headers.get('etag')! });
        assert(mWithG.status === 200 && mWithG.text.includes(alice.pk), `a member sending a guest's ETag gets 200 and the member's body (got ${mWithG.status})`);
        const gWithM = await call('GET', null, url, undefined, { 'If-None-Match': m.headers.get('etag')! });
        assert(gWithM.status === 200 && !gWithM.text.includes(alice.pk), `a guest sending a member's ETag gets 200 and the guest's body (got ${gWithM.status})`);
        const gAgain = await call('GET', null, url, undefined, { 'If-None-Match': g.headers.get('etag')! });
        const mAgain = await call('GET', bob, url, undefined, { 'If-None-Match': m.headers.get('etag')! });
        assert(gAgain.status === 304 && mAgain.status === 304, `each view's own token is still a 304 (${gAgain.status}, ${mAgain.status})`);
        const before = await call('GET', joiner, url);
        assert(before.headers.get('x-beanpool-view') === 'guest', 'a key that is not a member yet gets the guest view');
        db.prepare(`INSERT INTO members (public_key, callsign, status, joined_at, invited_by, invite_code) VALUES (?, 'SentinelJoiner', 'active', ?, 'seed', 'INV-J')`)
            .run(joiner.pk, now);
        const after = await call('GET', joiner, url, undefined, { 'If-None-Match': before.headers.get('etag')! });
        assert(after.status === 200 && after.headers.get('x-beanpool-view') === 'member' && after.text.includes(alice.pk),
            `the same key, once a member, sending its guest ETag gets 200 and the member's view (got ${after.status})`);
        const asMember = await call('GET', joiner, url);
        db.prepare("UPDATE members SET status = 'pruned' WHERE public_key = ?").run(joiner.pk);
        const prunedNow = await call('GET', joiner, url, undefined, { 'If-None-Match': asMember.headers.get('etag')! });
        // Refused outright since #1177 (it was a 200 with the guest view): never a 304, and nothing of the member's view.
        assert(prunedNow.status === 403 && prunedNow.body?.code === 'account_closed' && !prunedNow.text.includes(alice.pk),
            `pruned, the same key sending its member ETag is refused 403 account_closed, never confirmed its old view (got ${prunedNow.status})`);
    }

    // ── 6. the socket ──────────────────────────────────────────────────────────────────────────
    console.log('\n── 6. the /ws doorbell ──');
    {
        const wsBase = `${BASE.replace('https', 'wss')}/ws`;
        const sockets = { unsigned: await openSocket(wsBase), outsider: await openSocket(`${wsBase}?${signedWsQuery(outsider)}`), member: await openSocket(`${wsBase}?${signedWsQuery(bob)}`) };
        // Where listings sync by area (the global profile's `nearbyListings`, DESIGN-global-sync-by-area §2.5), a listing's
        // own event reaches the members near it and its parties alone (test-ws-nearby-push): Bob's area is near the post.
        const byArea = getProfileSwitches().nearbyListings;
        if (byArea) (await import('./engine/member-area.js')).setMemberArea(bob.pk, { lat: 12.3, lng: 45.7 });
        await sleep(200);
        const made = await call('POST', alice, POSTS, { type: 'offer', category: 'other', title: 'Sentinel live offer', description: 'Sentinel live', authorPublicKey: alice.pk, lat: 12.34567, lng: 45.67891, photos: TEST_PHOTOS });
        assert(made.status === 200 && made.body?.success, `Alice posts over HTTP (got ${made.status} ${made.text.slice(0, 100)})`);
        await sleep(400);
        for (const [who, s] of [['an unsigned', sockets.unsigned], ['a non-member-signed', sockets.outsider]] as const) {
            // The greeting every socket gets on connect is the node's counts (/api/community/info's); after it, doorbells.
            const events = s.raw.map(m => { try { return JSON.parse(m); } catch { return { type: '?' }; } }).filter(e => e.type !== 'state_snapshot');
            const shapes = events.map(e => Object.keys(e).join(','));
            if (byArea) assert(events.length === 0, `${who} socket gets nothing of a listing where listings sync by area: it has no area (${events.length} after the greeting: ${[...new Set(shapes)].join(' / ')})`);
            else assert(events.length > 0 && shapes.every(k => k === 'type'), `${who} socket gets doorbells only: { type } (${events.length} after the greeting: ${[...new Set(shapes)].join(' / ')})`);
            assert(!s.raw.some(m => m.includes(alice.pk) || m.includes('Sentinel')), `${who} socket is sent nothing of the post or its author`);
        }
        assert(sockets.member.raw.some(m => m.includes('Sentinel live offer')), "a member's socket gets the post, as always");
        for (const s of Object.values(sockets)) s.ws.close();
        db.prepare('DELETE FROM posts WHERE id = ?').run(made.body?.post?.id ?? '');
        se.bumpPostsVersion();
    }

    // ── 7. precision ───────────────────────────────────────────────────────────────────────────
    console.log('\n── 7. precision: 200 query points, both nearest-first paths ──');
    // Which read a request made: circles (a box joined to the listing) or one pass. The server runs in this process.
    const reads = { circles: 0, passes: 0 };
    const prepare = db.prepare.bind(db);
    (db as any).prepare = (sql: string) => {
        const st = prepare(sql);
        const kind = /CROSS JOIN posts p/.test(sql) ? 'circles' : /haversine_km|area_km/.test(sql) && !/WHERE p\.id IN/.test(sql) ? 'passes' : undefined;
        if (kind) {
            const all = st.all.bind(st);
            (st as any).all = (...params: unknown[]) => { reads[kind]++; return all(...params); };
        }
        return st;
    };
    const cellKm = (q: { lat: number; lng: number }, p: { lat: number; lng: number }) => haversine(q.lat, q.lng, area(p.lat), area(p.lng));
    const trueKm = (q: { lat: number; lng: number }, p: { lat: number; lng: number }) => haversine(q.lat, q.lng, p.lat, p.lng);
    const queries: Array<{ lat: number; lng: number }> = [];
    for (let i = 0; i < 20; i++) queries.push({ lat: -70 + 140 * rand(), lng: rand() < 0.5 ? 179.9 + 0.1 * rand() : -180 + 0.1 * rand() });
    for (let i = 0; i < 10; i++) queries.push({ lat: 89.9 + 0.1 * rand(), lng: -180 + 360 * rand() });
    for (let i = 0; i < 10; i++) queries.push({ lat: -90 + 0.1 * rand(), lng: -180 + 360 * rand() });
    queries.push({ lat: 90, lng: 0 }, { lat: -90, lng: 0 }, { lat: 0, lng: 180 }, { lat: 0, lng: -180 }, { lat: 51.48, lng: -0.12 });
    // Close to a post, where the small circles answer and an area just across a box's edge would be lost.
    for (let i = 0; i < 60; i++) {
        const p = placed[Math.floor(rand() * placed.length)];
        queries.push({ lat: Math.max(-90, Math.min(90, p.lat + 0.2 * (rand() - 0.5))), lng: Math.max(-180, Math.min(180, p.lng + 0.2 * (rand() - 0.5))) });
    }
    while (queries.length < 200) queries.push({ lat: Math.asin(2 * rand() - 1) * 180 / Math.PI, lng: -180 + 360 * rand() });

    const problems: string[] = [];
    let byCirclesAlone = 0;
    const teeth = { order: 0, radius: 0, distance: 0 };
    const placeText = (text: string) => { const t = withoutTimes(text); return placed.find(p => t.includes(String(p.lat)) || t.includes(String(p.lng))); };
    /** Checks one guest page: each place is its area, each distance the whole km from it, in the areas' order. */
    const checkPage = (label: string, q: { lat: number; lng: number }, r: Res): any[] => {
        const page: any[] = Array.isArray(r.body) ? r.body : [];
        if (r.status !== 200) { problems.push(`${label}: ${r.status}`); return []; }
        const leak = placeText(r.text);
        if (leak) problems.push(`${label}: the place of ${leak.id} appears`);
        let prev = -1;
        let prevTrue = -1;
        for (const p of page) {
            const t = truth.get(p.id);
            if (!t || t.lat === null || t.lng === null) { if (p.distanceKm !== null) problems.push(`${label}: ${p.id} has no place but distanceKm ${p.distanceKm}`); continue; }
            const tp = { lat: t.lat, lng: t.lng };
            if (p.lat !== area(tp.lat) || p.lng !== area(tp.lng)) problems.push(`${label}: ${p.id} at ${p.lat},${p.lng}, its area is ${area(tp.lat)},${area(tp.lng)}`);
            const d = cellKm(q, tp);
            if (!Number.isInteger(p.distanceKm) || Math.abs(p.distanceKm - d) > 0.5 + 1e-6) problems.push(`${label}: ${p.id} distanceKm ${p.distanceKm}, from its area ${d.toFixed(3)}`);
            if (Math.abs(d - Math.round(d)) < 0.5 - 1e-6 && p.distanceKm !== Math.round(trueKm(q, tp))) teeth.distance++;
            if (d < prev - 1e-9) problems.push(`${label}: ${p.id} (${d.toFixed(4)} km from its area) after one ${prev.toFixed(4)} km`);
            if (trueKm(q, tp) < prevTrue - 1e-9) teeth.order++;
            prev = d;
            prevTrue = trueKm(q, tp);
        }
        return page;
    };
    const gridPlaced = placed.filter(p => (db.prepare('SELECT category FROM posts WHERE id = ?').get(p.id) as any).category === 'grid');
    for (let i = 0; i < queries.length; i++) {
        const q = queries[i];
        const at = `lat=${q.lat}&lng=${q.lng}`;
        const who = i % 2 ? outsider : null;
        // Circles: nearest first, a page, no radius, no filter.
        const c0 = reads.circles, p0 = reads.passes;
        const circlePage = checkPage(`#${i} circles`, q, await call('GET', who, `${POSTS}?${at}&sort=distance&limit=5`));
        // Circles first; where none out to 3,000 km holds the page, one pass gives it (posts.ts postRowsNear).
        if (reads.circles === c0) problems.push(`#${i}: the page without a filter did not search circles`);
        if (reads.passes === p0) byCirclesAlone++;
        // Nothing nearer by area was passed over.
        const onPage = new Set(circlePage.map(p => p.id));
        const worst = Math.max(...circlePage.filter(p => truth.get(p.id)?.lat != null).map(p => cellKm(q, truth.get(p.id) as any)));
        const skipped = placed.filter(p => !onPage.has(p.id) && cellKm(q, p) < worst - 1e-9 && truth.has(p.id)
            && !(db.prepare("SELECT 1 FROM posts WHERE id = ? AND (status NOT IN ('active','pending') OR audience_scope != 'public' OR hidden_by_reports_at IS NOT NULL OR type = 'event')").get(p.id)));
        if (skipped.length) problems.push(`#${i} circles: ${skipped.length} nearer by area left off the page`);
        // One pass, with a radius: exactly the areas inside it.
        const target = gridPlaced[Math.floor(rand() * gridPlaced.length)];
        const radius = Math.max(0.001, cellKm(q, target) + (rand() < 0.5 ? 0.001 : -0.001));
        const c1 = reads.circles, p1 = reads.passes;
        const radiusPage = checkPage(`#${i} radius`, q, await call('GET', who, `${POSTS}?${at}&category=grid&radiusKm=${radius}&sort=distance&limit=200`));
        if (reads.passes === p1 || reads.circles !== c1) problems.push(`#${i}: the radius read was not one pass`);
        const got = new Set(radiusPage.map(p => p.id));
        const want = gridPlaced.filter(p => cellKm(q, p) <= radius && Math.abs(cellKm(q, p) - radius) > 1e-6);
        const unsure = new Set(gridPlaced.filter(p => Math.abs(cellKm(q, p) - radius) <= 1e-6).map(p => p.id));
        const missing = want.filter(p => !got.has(p.id));
        const extra = [...got].filter(id => !unsure.has(id) && !want.some(p => p.id === id));
        if (missing.length || extra.length) problems.push(`#${i} radius ${radius.toFixed(3)}: ${missing.length} inside by area missing, ${extra.length} outside by area returned`);
        if (gridPlaced.some(p => (trueKm(q, p) <= radius) !== (cellKm(q, p) <= radius))) teeth.radius++;
        // One pass, a filter (a category), no radius: the areas' order over every post.
        const c2 = reads.circles, p2 = reads.passes;
        const filtered = checkPage(`#${i} one pass`, q, await call('GET', who, `${POSTS}?${at}&category=grid&sort=distance&limit=200`));
        if (reads.passes === p2 || reads.circles !== c2) problems.push(`#${i}: the filtered read was not one pass`);
        if (filtered.length !== gridPlaced.length) problems.push(`#${i} one pass: ${filtered.length} of ${gridPlaced.length} grid posts`);
    }
    delete (db as any).prepare;
    assert(byCirclesAlone >= 60, `the circles alone gave the page for ${byCirclesAlone} of 200 points, and one pass after them for the rest`);
    assert(problems.length === 0, `200 query points × 3 reads: every place is its area, every distance the whole km from it, in the areas' order, a radius holds exactly the areas inside it, no place appears${problems.length ? ` — ${problems.length} problems: ${problems.slice(0, 5).join(' | ')}` : ''}`);
    console.log(`  (the place itself would have answered differently: ${teeth.order} orderings, ${teeth.radius} radius reads, ${teeth.distance} distances)`);
    assert(teeth.order > 0 && teeth.radius > 0 && teeth.distance > 0, 'the checks have teeth: reading the place instead of the area would have failed each of them');
    {
        const m = await call('GET', bob, `${POSTS}?lat=-28.5&lng=153.5&sort=distance&limit=200`);
        const o = (m.body as any[]).find(p => p.id === offer.id);
        assert(o?.lat === OFFER_AT.lat && o?.distanceKm === Math.round(haversine(-28.5, 153.5, OFFER_AT.lat, OFFER_AT.lng) * 10) / 10,
            `a member's distances are still from the place, to 0.1 km (${o?.distanceKm})`);
    }

    // ── 9. faces and names (G9a-2) ─────────────────────────────────────────────────────────────
    console.log('\n── 9. faces behind a member-only key, and the recovery lookup ──');
    {
        const PNG_BYTES = Buffer.from(TINY_PNG.split(',')[1], 'base64');
        const avatarOf = async (who: Id, route: '/api/community/members' | '/api/members', of: Id) => {
            const r = await call('GET', who, route);
            return { url: ((r.body as any[]) ?? []).find(m => m.publicKey === of.pk)?.avatarUrl as string | undefined, cache: r.headers.get('cache-control') };
        };
        const direct = await avatarOf(bob, '/api/community/members', alice);
        const plain = await avatarOf(bob, '/api/members', alice);
        assert(!!direct.url && /[?&]k=[A-Za-z0-9_-]{22}$/.test(direct.url) && direct.url === plain.url,
            `a member's members lists carry Alice's face with its member-only key (${direct.url})`);
        assert(!!plain.cache?.startsWith('private'), `and /api/members, holding those keys, is private to a shared cache (${plain.cache})`);
        const keyless = `/api/avatar/${alice.pk}?size=thumb&v=${new URL(`https://x${direct.url}`).searchParams.get('v')}`;
        for (const [who, id] of [['unsigned', null], ['a non-member signer', outsider], ['a member', bob]] as const) {
            const r = await call('GET', id, keyless);
            assert(r.status === 404 && r.body?.error === 'Avatar not found', `${who}: Alice's face without its key is 404 Avatar not found (got ${r.status})`);
        }
        await prunedRefused("Alice's face without its key", [keyless]);
        const img = await call('GET', null, direct.url!);
        assert(img.status === 200 && img.headers.get('content-type') === 'image/png' && Buffer.from(img.text, 'utf8').length > 0,
            `the keyed URL opens it unsigned, as an <img> asks (got ${img.status} ${img.headers.get('content-type')})`);
        const res = await fetch(`${BASE}${direct.url}`);
        assert(Buffer.from(await res.arrayBuffer()).equals(PNG_BYTES), 'and serves her photo');
        const etag = img.headers.get('etag')!;
        const conditional = await call('GET', null, keyless, undefined, { 'If-None-Match': etag });
        assert(conditional.status === 404, `a conditional request without the key is 404, not 304 (got ${conditional.status})`);
        const k = new URL(`https://x${direct.url}`).searchParams.get('k') ?? '';
        const wrong = direct.url!.replace(`k=${k}`, `k=${k[0] === 'A' ? 'B' : 'A'}${k.slice(1)}`);
        assert((await call('GET', null, wrong)).status === 404, 'a key one character wrong is 404');
        const bobUrl = (await avatarOf(bob, '/api/community/members', bob)).url!;
        const bobKey = new URL(`https://x${bobUrl}`).searchParams.get('k') ?? '';
        assert((await call('GET', null, direct.url!.replace(`k=${k}`, `k=${bobKey}`))).status === 404, "another member's key is 404 for Alice's face");
        assert((await call('GET', null, `/api/avatar/${outsider.pk}?k=${k}`)).status === 404, 'a key for a key with no member is 404');
        // A group's own picture (#1486): keyed on every node, since a group is its members' read everywhere. The URL a group
        // read hands its member opens it unsigned, as an <img> asks; without that key, or with a face's, it is 404 to anyone.
        {
            const card = await call('GET', alice, `/api/groups/${club.id}`);
            const pictureUrl = card.body?.avatarUrl as string | undefined;
            assert(!!pictureUrl && new RegExp(`^/api/groups/${club.id}/picture\\?v=[0-9a-f]+&k=[A-Za-z0-9_-]{22}$`).test(pictureUrl) && !card.text.includes('base64'),
                `a member's read of the club carries its picture as a keyed URL, never the picture (${pictureUrl})`);
            const pic = await fetch(`${BASE}${pictureUrl}`);
            assert(pic.status === 200 && pic.headers.get('content-type') === 'image/png' && Buffer.from(await pic.arrayBuffer()).equals(PNG_BYTES),
                `that URL opens the picture unsigned, as an <img> asks (got ${pic.status} ${pic.headers.get('content-type')})`);
            const unkeyed = pictureUrl!.replace(/&k=.*$/, '');
            const pk = new URL(`https://x${pictureUrl}`).searchParams.get('k') ?? '';
            for (const [who, id] of [['unsigned', null], ['a non-member signer', outsider], ['a member', alice]] as const) {
                const r = await call('GET', id, unkeyed);
                assert(r.status === 404 && r.body?.error === 'Picture not found' && !r.text.includes('base64'),
                    `${who}: the club's picture without its key is 404 Picture not found (got ${r.status})`);
            }
            assert((await call('GET', null, pictureUrl!.replace(`k=${pk}`, `k=${k}`))).status === 404, "a face's key is 404 for the club's picture");
            assert((await call('GET', null, `/api/groups/${club.id}/picture?k=${pk}`)).status === 200, 'its key alone opens it (the version is for caches)');
            assert((await call('GET', null, `/api/groups/no-such-group/picture?k=${pk}`)).status === 404, "the club's key is 404 for another group's address");
        }
        // Alice changes her photo: the old URL and its key open nothing; the new ones do.
        const NEW_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
        db.prepare('UPDATE members SET profile_updated_at = ? WHERE public_key = ?').run(new Date().toISOString(), alice.pk);
        setMemberPhoto(db, alice.pk, NEW_PNG);
        assert((await call('GET', null, direct.url!)).status === 404, 'after a photo change, the old URL and its key are 404');
        const changed = await avatarOf(bob, '/api/community/members', alice);
        assert(!!changed.url && changed.url !== direct.url && (await call('GET', null, changed.url)).status === 200,
            `and the members list's new URL opens the new photo (${changed.url})`);
        const memberPosts = await call('GET', bob, `${POSTS}?${ALL_TYPES}`);
        const aliceOffer = (memberPosts.body as any[]).find(p => p.id === offer.id);
        assert(aliceOffer?.authorAvatarUrl === changed.url, "a member's listings carry the same keyed URL");
        const guestPosts = await call('GET', null, `${POSTS}?${ALL_TYPES}`);
        assert((guestPosts.body as any[]).every(p => p.authorAvatarUrl === null) && !guestPosts.text.includes('k='),
            "a guest's carry no face at all");
        // The recovery lookup by name is gone (S3: a restore finds its account from a verified sign-in): a stranger typing a
        // letter, a prefix or the whole name there gets 404 and its sentence, and no name, key or face.
        for (const q of ['sentinel', 'S', 'SentinelAl', 'SentinelAlice', 'sentinelalice', ' SENTINELALICE ']) {
            const r = await call('GET', null, `/api/recovery/lookup/${encodeURIComponent(q)}`);
            assert(r.status === 404 && r.body?.code === 'no_restore_by_name' && leaks(r.text).length === 0 && !r.text.includes('/api/avatar/'),
                `the deleted recovery lookup for "${q}" answers 404 and names nobody (got ${r.status} ${r.text.slice(0, 90)})`);
        }
    }

    // ── 11. every route, every method (last: its writes change what the sections above read) ─────
    await everyRoute();

    // ── 8. the other combinations, each in a fresh process ─────────────────────────────────────
    for (const [combo, what] of [
        ['global+money', 'the global node with the Beans switched back on: sections 1, 2, 2b, 10, 7b, 7c and 11'],
        ['local+guest', 'a local node with guestListingsOnly overridden on: sections 1, 2, 2b, 10, 7b, 7c and 11'],
        ['local', 'a local node: nothing changes (NODE_PROFILE unset)'],
    ] as const) {
        console.log(`\n── 8. ${what} ──`);
        const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), `beanpool-guest-view-${combo.replace('+', '-')}-`));
        ownedDirs.add(dataDir);
        const env: NodeJS.ProcessEnv = { ...process.env, GUEST_VIEW_COMBO: combo, GUEST_VIEW_CHILD: '1', BEANPOOL_DATA_DIR: dataDir };
        delete env.NODE_PROFILE;
        // Async, with an IPC channel the child watches (above): this process stays free to stop it on a signal.
        const child = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url)], { env, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
        children.add(child);
        const status = await new Promise<number | null>(resolve => {
            child.on('exit', code => resolve(code));
            child.on('error', () => resolve(null));
        });
        children.delete(child);
        fs.rmSync(dataDir, { recursive: true, force: true });
        ownedDirs.delete(dataDir);
        assert(status === 0, `the ${combo} run passed (exit ${status})`);
    }

    /**
     * 11. Every route the node serves, every method, as an unsigned caller, a key that is no member here and a pruned
     * account (the deciding review's crawl, round 3). A write that hands back a person is a read by another name, and
     * neither the read gate nor the public-read sweep above ever sees it: POST /api/trust/profile gave any signer a
     * member's name, standing and the faces of the members who brought them in (4108354076). So every route, with a
     * body for each write that names a member wherever the route takes one; and a HEAD for every read, answered as its
     * GET is (4108354205). A route this table doesn't list fails, so the next one is swept too.
     */
    async function everyRoute(): Promise<void> {
        console.log('\n── 11. every route the node serves, every method, as an unsigned caller, a non-member signer and a pruned account ──');
        const { resetAdminRateLimit } = https;
        const { resetChatRateLimit } = await import('./chat-rate-limit.js');
        const { resetAdminAuthTarpit } = await import('./admin-auth.js');
        const { resetPasswordBrake } = await import('./password-brake.js');
        const earlier = beforeCall;
        beforeCall = () => {
            earlier();
            resetAdminRateLimit?.(); resetChatRateLimit(); resetAdminAuthTarpit(); resetPasswordBrake();
        };
        // The admin tarpit (admin-auth.ts) sleeps before it refuses: 250 ms even from the floor resetAdminAuthTarpit leaves
        // it at, on each of the ~180 admin reads, writes and HEADs a caller sends here. That was about 400 s of this suite's
        // 435 (45 s a caller, 9 sweeps) and put it past test-all's timeout. The sleep decides only WHEN the 401 goes out, never
        // its status or body, which is all this sweep reads (test-admin-auth measures the delay itself). So for this section a
        // timer set from admin-auth fires at once; every other timer keeps its delay.
        const realSetTimeout = globalThis.setTimeout;
        let tarpitsAnsweredAtOnce = 0;
        globalThis.setTimeout = ((fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
            const tarpit = /[\\/]admin-auth\.[cm]?[jt]s:\d+/.test(new Error().stack ?? '');
            if (tarpit) tarpitsAnsweredAtOnce++;
            return realSetTimeout(fn, tarpit ? 0 : ms, ...args);
        }) as unknown as typeof setTimeout;
        try {
        // Bob brought Alice in, and they are friends: her trust profile names him, with his face.
        db.prepare('UPDATE members SET invited_by = ? WHERE public_key = ?').run(bob.pk, alice.pk);
        db.prepare('INSERT OR IGNORE INTO friends (owner_pubkey, friend_pubkey) VALUES (?, ?), (?, ?)').run(alice.pk, bob.pk, bob.pk, alice.pk);
        // What a pruned account still holds, since pruning leaves its rows: it convenes a group Alice is in, and it is in a
        // DM with Alice, who reacted to its messages and wrote one of her own there.
        const prunedClub = se.createGroup({ name: 'Sentinel pruned club', createdBy: bob.pk });
        db.prepare(`INSERT OR REPLACE INTO group_members (group_id, member_pubkey, role, status) VALUES (?, ?, 'convenor', 'active'), (?, ?, 'member', 'active')`)
            .run(prunedClub.id, pruned.pk, prunedClub.id, alice.pk);
        db.prepare(`INSERT INTO conversations (id, type, created_by) VALUES ('conv-pruned', 'dm', ?)`).run(alice.pk);
        db.prepare(`INSERT INTO conversation_participants (conversation_id, public_key) VALUES ('conv-pruned', ?), ('conv-pruned', ?)`).run(alice.pk, pruned.pk);
        const reactedByAlice = JSON.stringify({ reactions: [{ emoji: '❤️', author: alice.pk }] });
        for (const [mid, author] of [['msg-pruned-alice', alice.pk], ['msg-pruned-own', pruned.pk], ['msg-pruned-own-2', pruned.pk]]) {
            db.prepare(`INSERT INTO messages (id, conversation_id, author_pubkey, ciphertext, nonce, type, metadata) VALUES (?, 'conv-pruned', ?, 'Y2lwaGVy', 'bm9uY2U=', 'text', ?)`)
                .run(mid, author, reactedByAlice);
        }
        // And the event chats and trades pruning leaves it (4109135691): an event of its own and one in the group it
        // convenes, each with a line of Alice's; a request it made, one waiting on it, a deal it is in, and one it completed.
        // Made while it was a member, as they would have been.
        db.prepare("UPDATE members SET status = 'active' WHERE public_key = ?").run(pruned.pk);
        const inAWeek = { eventStartAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), eventPlaceName: PLACE_NAME };
        const prunedEvent = post(pruned, 'Sentinel pruned working bee', EVENT_AT, inAWeek, 'event', 'community');
        const prunedOffer = post(pruned, 'Sentinel pruned jam', OFFER_AT);
        db.prepare("UPDATE members SET status = 'pruned' WHERE public_key = ?").run(pruned.pk);
        const clubEvent = post(alice, 'Sentinel pruned club picnic', EVENT_AT, { ...inAWeek, audienceScope: 'group', targetGroupId: prunedClub.id }, 'event', 'community');
        se.rsvpEvent(prunedEvent.id, alice.pk, 'going');
        const aliceLines = [prunedEvent, clubEvent].map(e => se.postEventThreadMessage(e.id, alice.pk, 'Sentinel: bringing the urn').id);
        for (const [id, postId, buyer, seller, status] of [
            ['mt-pruned-asks', offer.id, pruned.pk, alice.pk, 'requested'],       // it asked for Alice's offer
            ['mt-pruned-decides', prunedOffer.id, alice.pk, pruned.pk, 'requested'], // Alice asked for its jam
            ['mt-pruned-pending', bobOffer.id, pruned.pk, bob.pk, 'pending'],     // it is buying from Bob
            ['mt-pruned-done', trade.id, pruned.pk, alice.pk, 'completed'],       // it bought from Alice
        ]) {
            db.prepare(`INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, amount_c, status, created_at)
                        VALUES (?, ?, ?, ?, 100, ?, ?)`).run(id, postId, buyer, seller, status, new Date().toISOString());
        }
        const tradeStatuses = () => (db.prepare("SELECT id, status FROM marketplace_transactions WHERE id LIKE 'mt-pruned-%' ORDER BY id").all() as { id: string; status: string }[])
            .map(r => `${r.id}=${r.status}`).join(' ');
        const tradesBefore = tradeStatuses();
        const clubEventNow = () => JSON.stringify(db.prepare('SELECT title, event_place_name, event_start_at, event_state FROM posts WHERE id = ?').get(clubEvent.id));
        const clubEventBefore = clubEventNow();
        // A code and a paper ticket from Bob, as anyone he invites holds. The global node as it ships takes no invites
        // (every redeem there is 404 feature_off: test-invites-off), so for the card below (11c) invites are on, as an
        // operator may turn them back on there; the sweep (11d) runs as the node ships.
        const invitesForTheCard = process.env.NODE_PROFILE === 'global';
        if (invitesForTheCard) db.prepare('INSERT OR REPLACE INTO node_config (key, value) VALUES (?, ?)').run('nodeProfile.invites', 'true');
        const code = se.generateInvite(bob.pk)!.code;
        const ticketB64 = offlineTicket(bob.priv, bob.pk);
        const noPerson = (r: Res, sent: string[] = []) => !leaks(r.text, sent).length && !r.text.includes('/api/avatar/') && !KEYED_FACE.test(r.text);

        // 11a. The review's walk: a member's key, however a stranger came by it (the recovery lookup by name gave one out for a
        // typed name until S3 deleted it), opens nothing more.
        {
            const key = alice.pk;
            assert((await call('GET', null, `/api/avatar/${key}?size=thumb`)).status === 404, 'her face by that key alone is 404');
            const walk: Array<[string, Id | null, number]> = [['unsigned', null, 401], ['a non-member signer', newId(), 403], ['a pruned account', pruned, 403]];
            for (const [who, id, want] of walk) {
                for (const [whose, target] of [["Alice's", alice.pk], ["Bob's, who brought her in", bob.pk]] as const) {
                    const r = await call('POST', id, '/api/trust/profile', { targetPubkey: target });
                    assert(r.status === want && noPerson(r, [target]),
                        `${who}: POST /api/trust/profile for ${whose} key is refused ${want} and names nobody (got ${r.status} ${r.text.slice(0, 160)})`);
                }
            }
            const m = await call('POST', grid, '/api/trust/profile', { targetPubkey: alice.pk });
            const face = m.body?.vouchedInBy?.avatarUrl as string | undefined;
            assert(m.status === 200 && m.body?.callsign === 'SentinelAlice' && m.body?.vouchedInBy?.publicKey === bob.pk
                && !!face && KEYED_FACE.test(face) && (await call('GET', null, face)).status === 200,
                `a member reads it as before: her name, and Bob who brought her in, with a face that opens (${m.status})`);
        }

        // 11b. HEAD: the router answers a HEAD with the GET handler, so a gate that looked only at GET let an unsigned HEAD
        // run any gated read, and its Content-Length told a stranger what the GET would not (4108354205).
        {
            const inGroup = await call('HEAD', null, `/api/groups?member=${alice.pk}`);
            const nowhere = await call('HEAD', null, `/api/groups?member=${newId().pk}`);
            assert(inGroup.status === 401 && nowhere.status === 401 && inGroup.headers.get('content-length') === nowhere.headers.get('content-length'),
                `an unsigned HEAD /api/groups?member= is 401 like its GET, the same length for a member in a group as for a stranger `
                + `(${inGroup.status}/${inGroup.headers.get('content-length')} vs ${nowhere.status}/${nowhere.headers.get('content-length')})`);
            for (const p of ['/api/members', '/api/pulse/feed', '/api/commons/decisions/dec-sentinel', '/api/enterprises']) {
                const got = await Promise.all([null, newId(), pruned, bob].map(async id => [(await call('GET', id, p)).status, (await call('HEAD', id, p)).status]));
                assert(got.every(([g, h]) => g === h) && got[0][1] === (p === '/api/enterprises' && !MONEY_ON ? 404 : 401),
                    `HEAD ${p} answers as GET does, unsigned, as a non-member, pruned and as a member (GET/HEAD ${got.map(x => x.join('/')).join(', ')})`);
            }
        }

        // 11c. The redeem card: a code or a ticket names nobody to its holder, but a member re-entering, who signs the
        // redeem with their own key, still reads their own photo from it (native utils/db.ts redeemInvite). Until
        // 2026-10-01 a redeem not signed by Alice's key was answered "already a member" (and on a local node with her card,
        // below); now a redeem must be signed by the key it names (Fable's review, LOW 4), so it is refused, naming nobody.
        {
            const redeemers: Array<[string, Id | null]> = [['unsigned', null], ['a non-member signer', newId()], ['a pruned account', pruned], ['Bob, signing for Alice', bob]];
            for (const [who, id] of redeemers) {
                const r1 = await call('POST', id, '/api/invite/redeem', { code, publicKey: alice.pk, callsign: 'Sentinel joiner' });
                const r2 = await call('POST', id, '/api/invite/redeem-offline', { ticketB64, publicKey: alice.pk, callsign: 'Sentinel joiner' });
                assert([r1, r2].every(r => r.status === 401 && r.body?.code === 'redeem_unsigned' && r.body?.member === undefined && noPerson(r, [alice.pk])),
                    `${who}: redeeming a code and a ticket for Alice's key is refused, not signed by her key, and gives no card (${r1.status} ${r1.text.slice(0, 100)} | ${r2.status} ${r2.text.slice(0, 100)})`);
            }
            // The card holds the photo itself, as stored: the phone keeps it only if the node can serve it.
            const photo = getMemberPhoto(db, alice.pk);
            const own = await call('POST', alice, '/api/invite/redeem', { code, publicKey: alice.pk, callsign: 'Sentinel joiner' });
            const ownTicket = await call('POST', alice, '/api/invite/redeem-offline', { ticketB64, publicKey: alice.pk, callsign: 'Sentinel joiner' });
            assert([own, ownTicket].every(r => r.status === 200 && r.body?.member?.callsign === 'SentinelAlice' && r.body?.member?.avatarUrl === photo),
                `Alice re-entering, signing with her own key, gets her own card and photo as before (${own.status} ${ownTicket.status})`);
        }
        if (invitesForTheCard) db.prepare('DELETE FROM node_config WHERE key = ?').run('nodeProfile.invites');

        // A face goes out as a keyed link or as the photo itself (the redeem card held the photo). So every member but the
        // pruned account gets a photo no listing, enterprise or crowdfund holds, and the sweep looks for it too.
        const FACE = 'data:image/png;base64,U2VudGluZWwgZmFjZSwgYSBtZW1iZXIncyBvd24=';
        for (const { public_key } of db.prepare("SELECT public_key FROM members WHERE public_key NOT IN ('SYSTEM', ?) AND COALESCE(is_treasury, 0) = 0").all(pruned.pk) as { public_key: string }[]) {
            setMemberPhoto(db, public_key, FACE);
        }

        // 11d. The sweep.
        /** A write's body, unless the route has its own below: every field a route names someone by, each naming Alice. */
        const BAIT: Record<string, unknown> = {
            targetPubkey: alice.pk, friendPubkey: alice.pk, memberPubkey: alice.pk, toPubkey: alice.pk, to: alice.pk, candidate: alice.pk,
            id: offer.id, postId: offer.id, groupId: club.id, conversationId: 'conv-sentinel', messageId: 'msg-sentinel', decisionId: 'dec-sentinel',
            // A money figure as every money route takes one: whole hundredths, `amount_c` (1 Bean), so a write gets past the
            // body check to the data it could hand back.
            projectId: crowdfund, treasury: enterprise, channelId: 'chan-sentinel', itemId: 'item_sentinel', amount_c: 100,
        };
        /** A write's own body, in place of BAIT, where BAIT won't reach the part of it that could hand back a person. */
        const BODIES: Record<string, Record<string, unknown>> = {
            'POST /api/trust/profile': { targetPubkey: alice.pk },
            // A member's own switch: past the body check to the member check.
            'PUT /api/profile/privacy': { inviterShown: false },
            // A find with a provider it verifies: past the provider check to the sign-in, which names the accounts it protects.
            'POST /api/recovery/find': { provider: 'google', idToken: 'sentinel', nonce: 'sentinel' },
            // An assistant's call for the reports, which name members, and the owner switch turned off.
            'POST /mcp': { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'reports_list', arguments: {} } },
            'POST /api/local/admin/agent/switch': { allowed: false },
            'POST /api/local/admin/agent/grants': { name: 'Sentinel assistant', days: 7 },
            'POST /api/local/admin/agent/posts-per-day': { perDay: 100 },
            'POST /api/local/admin/agent/preview': { tool: 'reports_list', args: { include_text: true } },
            // A succession statement naming Alice's key as the caller's old one (line-display design §5).
            'POST /api/community/me/key-succession': { oldPubkey: alice.pk, at: '2026-10-03T04:00:00.000Z', sig: 'A'.repeat(86) + '==' },
            'POST /api/friends/add': { friendPubkey: alice.pk },
            // Anyone holding a code or a ticket, naming a member's key they have not signed for.
            'POST /api/invite/redeem': { code, publicKey: alice.pk, callsign: 'Sentinel joiner' },
            'POST /api/invite/redeem-offline': { ticketB64, publicKey: alice.pk, callsign: 'Sentinel joiner' },
            // A Pulse item's id, and the report names its owner.
            'POST /api/reports': { targetPulseItemId: 'item_sentinel', reason: 'Sentinel check' },
            // One line of the pruned club's chat, reported with a key of the right shape: past the body checks to who may read it.
            'POST /api/groups/:id/chat/report': { messageId: '6f1c2d3e-4b5a-4c6d-8e7f-0a1b2c3d4e5f', reason: 'Sentinel check',
                disclosure: { epoch: 1, mk: Buffer.alloc(32, 7).toString('base64') } },
            // A line of the pruned account's DM, reported with a disclosure of the right shape: past the body checks to who may read it.
            'POST /api/messages/report': { messageId: '6f1c2d3e-4b5a-4c6d-8e7f-0a1b2c3d4e5f', reason: 'Sentinel check',
                disclosure: { v: 1, ciphertext: 'c2VudGluZWw=', nonce: 'x25519-xc20p-v2:AAAA', conversationId: 'sentinel', words: 'Sentinel' } },
            // The pruned convenor: inviting Grid, changing Alice's role, renaming the group.
            'POST /api/groups/:id/members': { targetPubkey: grid.pk },
            'PATCH /api/groups/:id/members/:pubkey': { role: 'member' },
            'PATCH /api/groups/:id': { description: 'Sentinel pruned club, still' },
            // The pruned account's DM with Alice: each message carries her reaction.
            'POST /api/messages/react': { messageId: 'msg-pruned-alice', emoji: '👍' },
            'POST /api/messages/edit': { messageId: 'msg-pruned-own', ciphertext: 'ZWRpdGVk', nonce: 'bm9uY2U=' },
            'POST /api/messages/delete': { messageId: 'msg-pruned-own-2' },
            'POST /api/messages/mark-read': { conversationId: 'conv-pruned' },
            'POST /api/messages/mute': { conversationId: 'conv-pruned', duration: '8h' },
            'POST /api/messages/send': { conversationId: 'conv-pruned', ciphertext: 'c2VudA==', nonce: 'bm9uY2U=' },
            // The event chat of the group it convenes (the URL's :id, below): Alice's line.
            'POST /api/marketplace/posts/:id/chat/remove': { messageId: aliceLines[1] },
            // Moving that event, as its convenor: the answer is Alice's event, and the move tells everyone going (4109566615).
            'POST /api/marketplace/posts/update': { id: clubEvent.id, authorPublicKey: pruned.pk, title: 'Sentinel picnic moved',
                eventPlaceName: 'Sentinel car park', eventStartAt: new Date(Date.now() + 8 * 86_400_000).toISOString() },
            // Its trades: each answer is the trade, with the other party.
            'POST /api/marketplace/transactions/reject': { transactionId: 'mt-pruned-decides', authorPublicKey: pruned.pk },
            'POST /api/marketplace/transactions/cancel-request': { transactionId: 'mt-pruned-asks', buyerPublicKey: pruned.pk },
            'POST /api/marketplace/transactions/cancel': { transactionId: 'mt-pruned-pending', cancellerPublicKey: pruned.pk },
            'POST /api/marketplace/transactions/complete': { transactionId: 'mt-pruned-done', confirmerPublicKey: pruned.pk },
            // An invite, which would bring its holder in as someone new.
            'POST /api/invite/generate': { publicKey: pruned.pk },
            // Asking to join (G6), past the body checks to the knock itself, where knocks are on: its answer is the signer's own.
            'POST /api/join/knock': { callsign: 'Sentinel knocker', message: 'Sentinel knock, asking to join' },
            'POST /api/join/knock/cancel': {},
            // "Tell me when they answer" (web push W1), past the shape checks to who may subscribe: a browser's real keys.
            'POST /api/web-push': { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/sentinel',
                keys: { p256dh: (() => { const e = crypto.createECDH('prime256v1'); e.generateKeys(); return e.getPublicKey().toString('base64url'); })(),
                    auth: crypto.randomBytes(16).toString('base64url') } } },
            'DELETE /api/web-push': { subId: '0'.repeat(64) },
            // Claiming the node for Alice's key with a wrong code and no signature of hers: past the shape checks.
            'POST /api/local/claim': { publicKey: alice.pk, callsign: 'Sentinel claimer', code: 'claim-0000-0000-0000-0000', codeId: '00000000',
                signedFor: 'localhost', signature: 'AAAA' },
            // The QR sign-in's two digits, typed by a browser that holds no binding cookie for the pairing.
            'POST /api/local/admin/auth/pairing/:id/confirm': { code: '00' },
            // The known floor: raising Alice's own to the cap, and turning the dial on with the cap at its most under How this
            // community works (the exception an owner's or an admin's, the dial an owner's).
            'POST /api/local/admin/known-floor/exception': { memberPubkey: alice.pk, amount_c: 500000 },
            'POST /api/local/admin/community-shape': { changes: { knownFloor: { on: true, floor_c: 500000, cap_c: 500000 }, join: 'members' } },
            // Advice to the owners about a Core setting (an owner's or an admin's): past the shape checks, it would leave a log line.
            'POST /api/local/admin/community-shape/advice': { setting: 'beans', advice: 'Sentinel advice' },
            // Debts and a second chance: paying the Commons Beans it holds, and an admin's settle and work-off (admins only).
            'POST /api/commons/pay': { amount_c: 100 },
            'POST /api/names/debts/:id/settle': { transactionId: 'sentinel-payment' },
            'POST /api/names/debts/:id/work-off': { memberPubkey: alice.pk },
            // The Community health panel: the owner's two lines.
            'POST /api/names/health/settings': { debtLinePct: 90, quietDays: 30 },
            'POST /api/local/admin/community-health': { debtLinePct: 90 },
            'POST /api/local/admin/start-community-url': { url: 'https://start.example.org/how' },
            // The welcome for new members (owner only): past the body checks to the write.
            'POST /api/local/admin/community-welcome': { welcome: 'Sentinel welcome for new members' },
            // The listing promise's ticks and closing day (owner only): past the body checks to the write.
            'POST /api/local/admin/directory/promise': { reports: true, notice: true, closingOn: null },
            // An enterprise's keepers' vote: paying Alice out of the enterprise, and a yes on a vote.
            'POST /api/enterprise/:treasury/decisions': { title: 'Sentinel pay-out', description: 'A sentinel pay-out to Alice.', effect: 'pay_out',
                params: { to: alice.pk, amount_c: 100 } },
            'POST /api/enterprise/:treasury/decisions/:id/vote': { support: true },
            // A removal juror's answer to their seat (slice J2b): past the body check to who may answer.
            'POST /api/commons/decisions/:id/jury/answer': { answer: 'step_aside' },
            // A chat group's vote: removing Alice from the group, and a yes on a vote.
            'POST /api/groups/:id/decisions': { title: 'Sentinel removal', description: 'A sentinel removal of Alice.', effect: 'remove_group_member',
                subject: alice.pk },
            'POST /api/groups/:id/decisions/:decisionId/vote': { support: true },
        };
        /** A read's query, for every GET: each parameter a read names someone by, naming Alice. */
        const BAIT_QUERY = `member=${alice.pk}&publicKey=${alice.pk}&pubkey=${alice.pk}&targetPubkey=${alice.pk}`;
        /** Every route this node serves. A route not listed here fails below: list it, with a body in BODIES if BAIT won't reach its data. */
        const EVERY_ROUTE = new Set<string>([
            'GET /', 'GET /.well-known/apple-app-site-association', 'GET /.well-known/apple-developer-domain-association.txt',
            'GET /.well-known/assetlinks.json', 'GET /app', 'POST /app/auth/apple', 'GET /apple-app-site-association', 'GET /settings',
            'GET /settings/(.*)', 'GET /trust', 'GET /check',
            'GET /api/activity/feed',
            'POST /api/admin/check-update', 'POST /api/admin/reports', 'POST /api/admin/seed-invite', 'POST /api/admin/thresholds',
            'POST /api/admin/thresholds/get',
            'GET /api/attest',
            'GET /api/avatar/:pubkey',
            'GET /api/blocks', 'POST /api/blocks', 'POST /api/blocks/clear', 'POST /api/blocks/remove',
            'POST /api/channels/mine', 'GET /api/channels/options',
            'GET /api/commons/balance', 'GET /api/commons/decisions', 'POST /api/commons/decisions', 'GET /api/commons/decisions/:id',
            'GET /api/commons/decisions/:id/jury', 'POST /api/commons/decisions/:id/jury/answer',
            'POST /api/commons/decisions/:id/vote', 'POST /api/commons/decisions/:id/reply', 'POST /api/commons/decisions/:id/report',
            'GET /api/commons/projects', 'POST /api/commons/projects', 'POST /api/commons/projects/delete',
            'POST /api/commons/projects/update', 'POST /api/commons/pay', 'GET /api/commons/repayment',
            'GET /api/community/card', 'GET /api/community/health', 'GET /api/community/info', 'GET /api/community/known-rule', 'GET /api/community/me', 'POST /api/community/me/area',
            'POST /api/community/me/key-succession', 'GET /api/community/members',
            'GET /api/community/membership/:publicKey', 'POST /api/community/register',
            'GET /api/crowdfund/projects', 'POST /api/crowdfund/projects', 'GET /api/crowdfund/projects/:id', 'POST /api/crowdfund/projects/:id/pledge',
            'POST /api/crowdfund/projects/delete', 'POST /api/crowdfund/projects/update',
            'GET /api/directory/info',
            'POST /api/enterprise', 'GET /api/enterprise/:treasury', 'DELETE /api/enterprise/:treasury/backing',
            'POST /api/enterprise/:treasury/backing', 'POST /api/enterprise/:treasury/backing/release',
            'POST /api/enterprise/:treasury/keepers/:pubkey/remove', 'POST /api/enterprise/:treasury/keepers/changes/:changeId/object',
            'POST /api/enterprise/:treasury/keepers/request', 'GET /api/enterprise/:treasury/keepers/requests',
            'POST /api/enterprise/:treasury/keepers/requests/:requestId/approve', 'POST /api/enterprise/:treasury/keepers/requests/:requestId/decline',
            'POST /api/enterprise/:treasury/keepers/step-down', 'GET /api/enterprise/:treasury/ledger', 'DELETE /api/enterprise/:treasury/location',
            'POST /api/enterprise/:treasury/location', 'POST /api/enterprise/:treasury/pause', 'DELETE /api/enterprise/:treasury/pledge',
            'POST /api/enterprise/:treasury/pledge', 'POST /api/enterprise/:treasury/pledge/release', 'POST /api/enterprise/:treasury/release',
            'POST /api/enterprise/:treasury/resume', 'GET /api/enterprise/:treasury/succession',
            'POST /api/enterprise/:treasury/succession/:proposalId/vote', 'POST /api/enterprise/:treasury/succession/propose',
            'GET /api/enterprise/:treasury/thread', 'POST /api/enterprise/:treasury/thread/message',
            // An enterprise's keepers' votes (routes/enterprise-decisions.ts): its keepers only, everyone else 404.
            'GET /api/enterprise/:treasury/decisions', 'POST /api/enterprise/:treasury/decisions',
            'GET /api/enterprise/:treasury/decisions/:id', 'POST /api/enterprise/:treasury/decisions/:id/vote',
            'DELETE /api/enterprise/:treasury/thread/message/:messageId', 'POST /api/enterprise/:treasury/thread/remove',
            'POST /api/enterprise/:treasury/wind-up/cancel', 'POST /api/enterprise/:treasury/wind-up/finalise',
            'POST /api/enterprise/:treasury/wind-up/initiate',
            'GET /api/enterprises', 'GET /api/enterprises/:treasury/thread', 'POST /api/enterprises/:treasury/thread/message',
            'DELETE /api/enterprises/:treasury/thread/message/:messageId', 'POST /api/enterprises/:treasury/thread/remove', 'GET /api/enterprises/map',
            'GET /api/enterprises/statuses',
            'PUT /api/events/:postId/reminder', 'GET /api/events/mine',
            // The event form's zone of a pin and its picker list (routes/events.ts): members' signed reads, a zone and no listing.
            'GET /api/events/zone', 'GET /api/events/zones',
            // Cancel or restore one date of a repeating event (routes/events.ts): its host's signed write, members only.
            'POST /api/events/:postId/skip', 'DELETE /api/events/:postId/skip',
            'POST /api/federation/commission', 'GET /api/federation/commission/capacity', 'GET /api/federation/links', 'POST /api/federation/purchase',
            'GET /api/federation/reachable-peers',
            'GET /api/friends/:publicKey', 'GET /api/friends/added-you', 'POST /api/friends/add', 'POST /api/friends/remove',
            'POST /api/funnel-event',
            'GET /api/global/communities', 'GET /api/global/demand', 'GET /api/global/home', 'GET /api/global/watches', 'POST /api/global/watches',
            'DELETE /api/global/watches/:id', 'POST /api/global/circles/:id/starting',
            'GET /api/groups', 'POST /api/groups', 'GET /api/groups/:id', 'PATCH /api/groups/:id', 'GET /api/groups/:id/chat',
            'POST /api/groups/:id/chat/message', 'POST /api/groups/:id/chat/remove', 'POST /api/groups/:id/chat/report', 'POST /api/groups/:id/join',
            'GET /api/groups/:id/keys', 'GET /api/groups/:id/keys/:epoch/wraps', 'GET /api/groups/:id/keys/former', 'GET /api/groups/:id/keys/missing', 'POST /api/groups/:id/keys/epoch',
            'POST /api/groups/:id/keys/:epoch/reject', 'POST /api/groups/:id/keys/wrap', 'POST /api/groups/:id/lead',
            'GET /api/groups/:id/members', 'GET /api/groups/:id/invitations', 'DELETE /api/groups/:id/invitations/:pubkey', 'POST /api/groups/:id/members', 'DELETE /api/groups/:id/members/:pubkey',
            'PATCH /api/groups/:id/members/:pubkey', 'GET /api/groups/:id/picture', 'DELETE /api/groups/:id/posts/:postId', 'GET /api/groups/:id/succession',
            // Guests from other communities in a group's chat (engine/group-guests.ts, G1): its active members only.
            'GET /api/groups/:id/guests', 'POST /api/groups/:id/guests', 'DELETE /api/groups/:id/guests/:key',
            'POST /api/groups/:id/succession/:proposalId/vote', 'POST /api/groups/:id/succession/propose',
            // A chat group's votes (routes/group-decisions.ts): its members see them, everyone else 404.
            'GET /api/groups/:id/decisions', 'POST /api/groups/:id/decisions', 'GET /api/groups/:id/decisions/:decisionId',
            'POST /api/groups/:id/decisions/:decisionId/vote',
            'GET /api/home',
            'GET /api/invite/check', 'POST /api/invite/generate', 'GET /api/invite/mine/:publicKey', 'DELETE /api/invite/:code', 'POST /api/invite/redeem',
            'POST /api/invite/redeem-offline', 'GET /api/invite/tree',
            'POST /api/join', 'POST /api/join/knock', 'POST /api/join/knock/cancel',
            'GET /api/join/knock/status', 'GET /api/join/knocks', 'POST /api/join/knocks/:id/approve', 'POST /api/join/knocks/:id/decline',
            'GET /api/web-push/key', 'POST /api/web-push', 'DELETE /api/web-push',
            'POST /api/invite/asks', 'GET /api/invite/asks', 'GET /api/invite/asks/mine', 'POST /api/invite/asks/:id/withdraw', 'POST /api/invite/asks/:id/send', 'POST /api/invite/asks/:id/no',
            // Local knowledge, read in Learn (routes/knowledge.ts): a member's reads, an owner's or admin's writes, all signed.
            'GET /api/knowledge/front', 'POST /api/knowledge/posts', 'POST /api/knowledge/posts/:id/edit', 'POST /api/knowledge/posts/:id/checked',
            'POST /api/knowledge/posts/:id/outdated', 'POST /api/knowledge/posts/:id/outdated/clear', 'POST /api/knowledge/posts/:id/take-down',
            // Its waiting list (slice K3): a member's suggestion, their own, taking one back; an owner's or admin's To check.
            'POST /api/knowledge/drafts', 'GET /api/knowledge/drafts/mine', 'POST /api/knowledge/drafts/:id/withdraw', 'GET /api/knowledge/drafts',
            'GET /api/knowledge/drafts/:id', 'POST /api/knowledge/drafts/:id/approve', 'POST /api/knowledge/drafts/:id/no',
            // "This helped" (slice K5): a member's tap on a page, signed.
            'POST /api/knowledge/posts/:id/helped',
            // The forum (routes/forum.ts, slice F1): members' reads and writes, all signed; the public pages are slice F7's.
            'GET /api/free-tags',
            'GET /api/forum', 'GET /api/forum/topics', 'GET /api/forum/topics/:id', 'GET /api/forum/posts/:id/photos/:n', 'POST /api/forum/told',
            'POST /api/forum/topics', 'POST /api/forum/topics/:id/replies', 'POST /api/forum/topics/:id/close', 'POST /api/forum/topics/:id/pin',
            'POST /api/forum/topics/:id/move', 'POST /api/forum/posts/:id/edit', 'POST /api/forum/posts/:id/remove', 'POST /api/forum/sections',
            'POST /api/forum/sections/:id/edit',
            // First looks (slice F2): the moderators' list, the writer's own, a waiting topic's photo, OK, No, withdraw; all signed.
            'GET /api/forum/first-looks', 'GET /api/forum/first-looks/mine', 'GET /api/forum/first-looks/:id/photos/:n',
            'POST /api/forum/first-looks/:id/ok', 'POST /api/forum/first-looks/:id/no', 'POST /api/forum/first-looks/:id/withdraw',
            // Notices (slice F5): a topic's bell (follow, mute, neither) and how far its reader read; both signed.
            'POST /api/forum/topics/:id/follow', 'POST /api/forum/topics/:id/read',
            // Search (slice F6): a member's, signed, counted against their day's searches.
            'GET /api/forum/search',
            // A poll in a topic and the Decision chip (slice F8).
            'POST /api/forum/topics/:id/poll', 'POST /api/forum/topics/:id/decision',
            // Links (slice F9): a topic's writer links a group, a listing, an event or a Learn page; the topics that link one thing.
            'POST /api/forum/topics/:id/links', 'GET /api/forum/linked', 'POST /api/forum/posts/:id/learn-ask',
            // The community label (slice F10, routes/membership-note.ts): a member's note from their own community, and what they
            // show on a public forum; all signed, the member the signer.
            'GET /api/membership/note', 'GET /api/forum/label', 'POST /api/forum/label',
            // Forum posts on an Ask to join (slice F11, routes/forum-ask-posts.ts): a member's own public posts and their secret,
            // signed, the member the signer; 404 wherever the forum is not public.
            'GET /api/forum/ask-posts',
            // The worldwide forum for anyone on the web (slice F7, routes/forum-public.ts): its public JSON, a public post's photo,
            // the plain pages, the sitemap and robots.txt; 404 wherever the forum is not public.
            'GET /api/forum/public', 'GET /api/forum/public/sections/:id', 'GET /api/forum/public/topics/:id', 'GET /api/forum/photos/:postId/:n',
            'GET /forum', 'GET /forum/s/:id', 'GET /forum/t/:id', 'GET /forum/sitemap.xml', 'GET /robots.txt',
            'POST /api/join/link', 'POST /api/join/link/sso-nonce', 'POST /api/join/sso-nonce', 'POST /api/join/work',
            'GET /api/ledger/balance/:publicKey', 'GET /api/ledger/export', 'GET /api/ledger/transactions', 'POST /api/ledger/transfer',
            'GET /api/local/claim', 'POST /api/local/claim',
            'POST /api/local/admin/announcements',
            'GET /api/local/admin/app-addresses', 'POST /api/local/admin/app-addresses/check', 'POST /api/local/admin/app-addresses/confirm', 'POST /api/local/admin/app-addresses/remove', 'POST /api/local/admin/app-addresses/main', 'POST /api/local/admin/app-addresses/spares',
            'GET /api/local/admin/app-versions',
            'POST /api/local/admin/auth/break-glass/enrol', 'POST /api/local/admin/auth/break-glass/issue',
            'POST /api/local/admin/auth/challenge', 'GET /api/local/admin/auth/challenge/:challengeId',
            'POST /api/local/admin/auth/enrol', 'POST /api/local/admin/auth/exchange', 'POST /api/local/admin/auth/logout',
            'POST /api/local/admin/auth/pairing', 'GET /api/local/admin/auth/pairing/:id', 'POST /api/local/admin/auth/pairing/:id/approve',
            'POST /api/local/admin/auth/pairing/:id/confirm', 'POST /api/local/admin/auth/pairing/:id/decline', 'POST /api/local/admin/auth/pairing/:id/wait',
            'POST /api/local/admin/auth/revoke-all',
            'GET /api/local/admin/auth/session', 'POST /api/local/admin/auth/verify-challenge', 'POST /api/local/admin/backup',
            'POST /api/local/admin/backup-config', 'GET /api/local/admin/backup-enroll', 'POST /api/local/admin/backup-status',
            'POST /api/local/admin/backup/verify', 'GET /api/local/admin/branches/:pubkey/pause', 'POST /api/local/admin/branches/:pubkey/pause', 'GET /api/local/admin/branches/:pubkey/prune', 'POST /api/local/admin/branches/:pubkey/prune', 'GET /api/local/admin/bursts',
            'POST /api/local/admin/bursts/:id/undo', 'POST /api/local/admin/commons/projects',
            'POST /api/local/admin/commons/reject', 'POST /api/local/admin/csrf-token', 'POST /api/local/admin/data', 'POST /api/local/admin/data/members', 'POST /api/local/admin/data/posts', 'POST /api/local/admin/decisions',
            'POST /api/local/admin/decisions/:id/accelerate', 'POST /api/local/admin/decisions/:id/halt', 'POST /api/local/admin/decisions/:id/hide-case',
            'POST /api/local/admin/decisions/:id/hide-reply', 'POST /api/local/admin/decisions/:id/owner-decision', 'GET /api/local/admin/diagnostics',
            'POST /api/local/admin/diagnostics', 'POST /api/local/admin/directory/push', 'GET /api/local/admin/directory/promise',
            'POST /api/local/admin/directory/promise', 'GET /api/local/admin/disputes',
            'GET /api/local/admin/disputes/:id', 'POST /api/local/admin/disputes/:id/resolve', 'GET /api/local/admin/gateway',
            'POST /api/local/admin/alerts-summary', 'POST /api/local/admin/gateway', 'POST /api/local/admin/health', 'POST /api/local/admin/inbox', 'POST /api/local/admin/inbox/send',
            'GET /api/local/admin/knocks', 'GET /api/local/admin/known-floor', 'POST /api/local/admin/known-floor/exception',
            'GET /api/local/admin/known-floor/member/:pubkey',
            'GET /api/local/admin/known-floor/vouchers/member/:pubkey',
            'GET /api/local/admin/vouchers/me',
            'GET /api/local/admin/community-health', 'POST /api/local/admin/community-health',
            // The owners' reminder about credit waiting on a first Offer (credit unlock FO5): an owner's own key session only; no body.
            'POST /api/local/admin/community-health/remind',
            'GET /api/local/admin/community-shape', 'POST /api/local/admin/community-shape', 'POST /api/local/admin/community-shape/advice',
            'POST /api/local/admin/start-community-url',
            // The welcome for new members (onboarding slice S6): an owner's or admin's read, an owner's change.
            'GET /api/local/admin/community-welcome', 'POST /api/local/admin/community-welcome',
            'POST /api/local/admin/ledger-audit', 'POST /api/local/admin/ledger-rebaseline', 'POST /api/local/admin/logs',
            'GET /api/local/admin/members/:pubkey/burst', 'POST /api/local/admin/members/:pubkey/burst/hide',
            'POST /api/local/admin/members/:pubkey/burst/remove',
            'POST /api/local/admin/members/:pubkey/offboard', 'GET /api/local/admin/members/:pubkey/offboard/preview',
            'POST /api/local/admin/members/:pubkey/rekey/cancel', 'POST /api/local/admin/members/:pubkey/rekey/complete', 'POST /api/local/admin/members/:pubkey/rekey/issue-code',
            'GET /api/local/admin/members/:pubkey/rekey/status', 'POST /api/local/admin/members/:pubkey/rekey/proposals/:newPubkey/decline', 'POST /api/local/admin/members/:pubkey/unmute', 'GET /api/local/admin/members/muted', 'GET /api/local/admin/members/request-limits', 'POST /api/local/admin/members/:pubkey/request-limit/undo',
            'GET /api/local/admin/node-roles', 'POST /api/local/admin/node-roles', 'DELETE /api/local/admin/node-roles/:pubkey/:role',
            'GET /api/local/admin/automation-tokens', 'POST /api/local/admin/automation-tokens', 'POST /api/local/admin/automation-tokens/:id/revoke',
            'POST /api/local/admin/node/config', 'GET /api/local/admin/offbox-backups/download', 'POST /api/local/admin/offbox-backups/list',
            'POST /api/local/admin/offbox-backups/run', 'POST /api/local/admin/offbox-backups/settings', 'POST /api/local/admin/offbox-backups/status',
            'POST /api/local/admin/alerts/acknowledge', 'POST /api/local/admin/alerts/settings', 'POST /api/local/admin/alerts/status', 'POST /api/local/admin/alerts/test',
            'GET /api/local/admin/onboarding-funnel', 'POST /api/local/admin/onboarding-funnel',
            'POST /api/local/admin/posts/:id/delete', 'POST /api/local/admin/posts/:id/restore', 'POST /api/local/admin/posts/bulk-delete',
            'POST /api/local/admin/forum/posts/:id/restore',
            'POST /api/local/admin/public-address/claim', 'GET /api/local/admin/public-address/extra-names', 'GET /api/local/admin/public-address/logs',
            'GET /api/local/admin/public-address/notices',
            'POST /api/local/admin/public-address/offline', 'POST /api/local/admin/public-address/own', 'POST /api/local/admin/public-address/release-name', 'POST /api/local/admin/public-address/restart-tunnel', 'POST /api/local/admin/public-address/rotate', 'GET /api/local/admin/public-address/status',
            'POST /api/local/admin/public-address/update', 'GET /api/local/admin/pulse/channels', 'POST /api/local/admin/pulse/channels',
            'POST /api/local/admin/pulse/channels/remove', 'POST /api/local/admin/replication-access', 'POST /api/local/admin/replication-config/get',
            'POST /api/local/admin/replication-config/save', 'POST /api/local/admin/replication-resync', 'POST /api/local/admin/replication-token/clear',
            'POST /api/local/admin/replication-token/generate',
            'POST /api/local/admin/replication-token/status', 'GET /api/local/admin/reports', 'POST /api/local/admin/reports/:id/action', 'GET /api/local/admin/reports/:id/message',
            'POST /api/local/admin/reports/:id/dismiss', 'POST /api/local/admin/restore', 'POST /api/local/admin/restore/phone/wait',
            'GET /api/local/admin/restore-points', 'POST /api/local/admin/restore-points/roll-back',
            'GET /api/local/admin/shutdown-status', 'POST /api/local/admin/shutdown-status', 'POST /api/local/admin/shutdown-status/acknowledge',
            'POST /api/local/admin/snapshots/config', 'POST /api/local/admin/snapshots/create',
            'GET /api/local/admin/snapshots/download', 'POST /api/local/admin/snapshots/list',
            'POST /api/local/admin/standby-health', 'POST /api/local/admin/standby-health/forget', 'POST /api/local/admin/storage/clean',
            'GET /api/local/admin/storage/clean-preview', 'POST /api/local/admin/storage/clean-preview', 'GET /api/local/admin/storage/disk-health',
            'POST /api/local/admin/storage/disk-health', 'GET /api/local/admin/stranded-escrows',
            'POST /api/local/admin/stranded-escrows/:escrowId/write-off', 'GET /api/local/admin/sync-audit-log', 'POST /api/local/admin/sync-copy',
            'DELETE /api/local/admin/sync-copy/:copyId', 'GET /api/local/admin/sync-copy/:copyId/:n', 'GET /api/local/admin/sync-delta',
            'GET /api/local/admin/sync-object/:sha256',
            'GET /api/local/admin/sync-snapshot', 'GET /api/local/admin/takeover-envelope', 'POST /api/local/admin/takeover/cancel',
            'POST /api/local/admin/takeover/confirm', 'POST /api/local/admin/takeover/open', 'POST /api/local/admin/takeover/phone/start',
            'POST /api/local/admin/takeover/phone/wait', 'POST /api/local/admin/takeover/progress', 'POST /api/local/admin/takeover/recovery-code',
            'POST /api/local/admin/takeover/recovery-code/check', 'POST /api/local/admin/takeover/status', 'POST /api/local/admin/takeover/words-checks',
            'GET /api/local/admin/tls/status',
            'GET /api/local/admin/treasury', 'POST /api/local/admin/treasury', 'POST /api/local/admin/treasury/:treasury/ceiling', 'DELETE /api/local/admin/treasury/:treasury/location',
            'POST /api/local/admin/treasury/:treasury/location', 'POST /api/local/admin/treasury/:treasury/need',
            'POST /api/local/admin/treasury/:treasury/offer', 'GET /api/local/admin/treasury/:treasury/operators',
            'POST /api/local/admin/treasury/:treasury/operators', 'DELETE /api/local/admin/treasury/:treasury/operators/:pubkey',
            'GET /api/local/admin/unlock/:sessionId', 'POST /api/local/admin/unlock/:sessionId', 'POST /api/local/admin/unlock/cancel',
            'POST /api/local/admin/users/:pubkey/freeze', 'POST /api/local/admin/users/:pubkey/operator',
            'POST /api/local/admin/users/:pubkey/prune', 'GET /api/local/admin/users/:pubkey/retire', 'POST /api/local/admin/users/:pubkey/retire',
            'POST /api/local/admin/users/:pubkey/status', 'POST /api/local/admin/users/:pubkey/suspend',
            'GET /api/local/admin/free-tags', 'POST /api/local/admin/free-tags/:key/:action',
            'POST /api/local/admin/users/:pubkey/tier', 'POST /api/local/admin/users/:pubkey/unretire', 'GET /api/local/admin/web-visits',
            'POST /api/local/admin/ws-connections', 'POST /api/local/admin/ws-ticket',
            'GET /api/local/community-info', 'GET /api/local/connectors', 'POST /api/local/connectors',
            'POST /api/local/connectors/connect', 'POST /api/local/connectors/credit-cap', 'POST /api/local/connectors/disconnect',
            'POST /api/local/connectors/remove', 'GET /api/local/dashboard', 'POST /api/local/federation/links/ceiling',
            'GET /api/local/status', 'POST /api/local/update-identity',
            'GET /api/map/enterprises',
            'POST /api/marketplace/polls/close', 'GET /api/marketplace/polls/next-start', 'POST /api/marketplace/polls/vote', 'GET /api/marketplace/posts', 'POST /api/marketplace/posts',
            // A post shared outside (front doors S6, routes/peek.ts): the read opens only with a ticket (test-peek-ticket).
            'GET /api/marketplace/posts/:id',
            'GET /api/marketplace/posts/:id/chat', 'POST /api/marketplace/posts/:id/chat/message', 'POST /api/marketplace/posts/:id/chat/remove',
            'POST /api/marketplace/posts/:id/close', 'GET /api/marketplace/posts/:id/other-answers', 'POST /api/marketplace/posts/:id/other-answers/:answerId/report', 'POST /api/marketplace/posts/:id/other-answers/:answerId/remove', 'GET /api/marketplace/posts/:id/photos/:orderNum', 'POST /api/marketplace/posts/:id/rsvp',
            'POST /api/marketplace/posts/:id/let-in',
            'POST /api/marketplace/posts/:id/pin', 'POST /api/marketplace/posts/:id/unpin',
            'POST /api/marketplace/posts/:id/vote', 'POST /api/marketplace/posts/accept', 'POST /api/marketplace/posts/pay-now', 'POST /api/marketplace/posts/copies/confirm', 'POST /api/marketplace/posts/pause',
            'POST /api/marketplace/posts/remove', 'POST /api/marketplace/posts/request', 'POST /api/marketplace/posts/resume', 'POST /api/marketplace/posts/takes-questions',
            'POST /api/marketplace/posts/update', 'GET /api/marketplace/transactions', 'POST /api/marketplace/transactions/approve',
            'POST /api/marketplace/transactions/cancel', 'POST /api/marketplace/transactions/cancel-request',
            'POST /api/marketplace/transactions/complete', 'POST /api/marketplace/transactions/reject',
            'POST /api/marketplace/standing/:id/stop', 'POST /api/marketplace/standing/:id/extend',
            'POST /api/marketplace/standing/:id/lower', 'POST /api/marketplace/standing/:id/lower/:changeId/answer',
            'POST /api/marketplace/standing/:id/lower/:changeId/withdraw',
            'POST /api/member/channels', 'POST /api/member/channels/:id', 'POST /api/member/channels/:id/delete',
            'POST /api/member/channels/:id/disconnect-oauth', 'POST /api/member/channels/:id/verify-oauth',
            'POST /api/member/pulse/channels/:id/dismiss-nudge', 'POST /api/member/pulse/items/:id/delete', 'POST /api/member/pulse/items/:id/mute',
            'POST /api/member/pulse/nudges', 'POST /api/member/pulse/oauth-exchange', 'POST /api/member/pulse/oauth-ingest',
            'POST /api/member/pulse/preview', 'POST /api/member/pulse/submit', 'POST /api/member/purge', 'POST /api/member/re-enroll', 'GET /api/member/re-enroll/status',
            'GET /api/members', 'GET /api/members/:publicKey/channels', 'GET /api/members/callsign-available/:callsign', 'POST /api/members/holiday',
            'GET /api/members/preferences', 'POST /api/members/preferences',
            'GET /api/messages/:conversationId', 'GET /api/messages/:id/attachment', 'POST /api/messages/conversation',
            'GET /api/messages/conversations/:publicKey', 'POST /api/messages/delete', 'POST /api/messages/edit', 'POST /api/messages/mark-read',
            'POST /api/messages/mute', 'POST /api/messages/react', 'POST /api/messages/report', 'POST /api/messages/request', 'POST /api/messages/request/ignore-all',
            'POST /api/messages/send',
            // A member's locked contacts list (routes/contacts.ts): the signer's own copy only.
            'GET /api/contacts/copy', 'PUT /api/contacts/copy', 'DELETE /api/contacts/copy',
            // A re-keyed member's old contacts list (routes/contacts.ts, contacts C6): the signer's own only.
            'GET /api/contacts/former', 'DELETE /api/contacts/former',
            'GET /api/names/copy', 'PUT /api/names/copy', 'POST /api/names/confirmations', 'POST /api/names/confirmations/:id/revoke', 'POST /api/names/confirmations/:id/second',
            'GET /api/names/entries', 'POST /api/names/entries', 'DELETE /api/names/entries/:id', 'PUT /api/names/entries/:id',
            'POST /api/names/entries/:id/invite', 'DELETE /api/names/entries/:id/invite', 'GET /api/names/invites',
            'POST /api/names/generations', 'GET /api/names/log', 'POST /api/names/settings', 'POST /api/names/shares', 'GET /api/names/state',
            'GET /api/names/debts', 'POST /api/names/debts/:id/settle', 'POST /api/names/debts/:id/work-off',
            'GET /api/names/health', 'GET /api/names/health/exceptions', 'GET /api/names/health/log', 'POST /api/names/health/settings',
            'POST /api/names/step-back',
            'GET /api/names/vouchers', 'POST /api/names/vouchers', 'POST /api/names/vouchers/settings', 'GET /api/names/vouchers/:member',
            'DELETE /api/names/vouchers/:member', 'POST /api/names/vouchers/:member/budget', 'POST /api/names/committee',
            'POST /api/vouch', 'GET /api/vouchers/me', 'GET /api/credit/gift', 'POST /api/credit/gift',
            'GET /api/credit/people', 'GET /api/credit/people/:member', 'GET /api/credit/looks', 'GET /api/credit/me', 'POST /api/credit/known-floor',
            'POST /api/vouchers/ask',
            'POST /api/node-admin/break-glass', 'GET /api/node-admin/me', 'GET /api/node-admin/queue',
            'POST /api/node/check', 'GET /api/node/config', 'GET /api/node/identity-epoch', 'GET /api/node/info', 'GET /api/node/key',
            // The community's signed address list and an address's proof (several addresses S2, routes/address-list.ts): public, nobody named.
            'GET /api/node/addresses', 'GET /api/node/proof',
            // The mailbox between communities (routes/relay.ts): another server's signed request, and a member's own mail.
            'POST /api/relay/mail', 'POST /api/mail/send', 'GET /api/mail', 'GET /api/mail/blob/:itemId', 'POST /api/mail/confirm',
            'POST /api/mail/device/forget', 'POST /api/mail/report', 'POST /api/relay/complaint',
            // The across mute (slice S4): a member's own "no push for this key".
            'POST /api/mail/quiet',
            // Group guests at the guest's own community (engine/group-guest-home.ts, G1b): the host's signed notice, a member's own.
            'POST /api/relay/group', 'GET /api/mail/group', 'POST /api/mail/group/confirm',
            // Finding someone in another community by name (routes/find-by-name.ts, N1): a member's own, and another server's signed look-up.
            'GET /api/find/me', 'POST /api/find/me', 'POST /api/find/name', 'POST /api/relay/find',
            'POST /api/node/owner/lock-open-check',
            'GET /api/node/owner/words-check', 'POST /api/node/owner/words-check', 'GET /api/node/takeover-envelope/header',
            'POST /api/node/owner/lights-out', 'GET /api/local/admin/lights-out', 'POST /api/local/admin/lights-out',
            'GET /api/me/unread', 'GET /api/notices', 'GET /api/notices/push', 'GET /api/notices/push/:id', 'POST /api/notices/push/seen', 'POST /api/notices/seen',
            'POST /api/pair/cancel', 'POST /api/pair/collect', 'POST /api/pair/confirm', 'POST /api/pair/init', 'POST /api/pair/offer', 'GET /api/pair/poll',
            'POST /api/pair/saved', 'POST /api/pair/send', 'POST /api/pair/transfer',
            'POST /api/peek', 'GET /api/peek/mine', 'POST /api/peek/stop',
            'GET /api/pricing-guide', 'POST /api/pricing-guide/admin/aggregate', 'POST /api/pricing-guide/admin/config',
            'POST /api/pricing-guide/admin/item', 'DELETE /api/pricing-guide/admin/item/:id', 'POST /api/pricing-guide/admin/pin',
            'POST /api/pricing-guide/admin/reset', 'POST /api/pricing-guide/report', 'GET /api/pricing-guide/reports',
            'POST /api/pricing-guide/reports/:id/status',
            'GET /api/profile/:publicKey', 'POST /api/profile/update', 'GET /api/profile/privacy', 'PUT /api/profile/privacy',
            'GET /api/pulse/feed', 'GET /api/pulse/items/:id/thumbnail', 'GET /api/pulse/oauth/config',
            'DELETE /api/push-tokens', 'POST /api/push-tokens', 'POST /api/push-tokens/leave/:publicKey',
            'POST /api/ratings', 'GET /api/ratings/:publicKey',
            'POST /api/recovery/collect', 'POST /api/recovery/collect/cancel', 'POST /api/recovery/collect/fragments',
            'POST /api/recovery/collect/hub',
            'POST /api/recovery/community-copy', 'POST /api/recovery/community-copy/half', 'POST /api/recovery/community-copy/status', 'DELETE /api/recovery/community-copy',
            'POST /api/recovery/collect/mine',
            'POST /api/recovery/collect/status', 'DELETE /api/recovery/shares',
            'POST /api/recovery/shares/hub-fragment', 'POST /api/recovery/shares/sso', 'DELETE /api/recovery/shares/sso/:provider',
            'POST /api/recovery/shares/status', 'POST /api/recovery/sso-nonce',
            // A restore that finds the account from the sign-in alone (routes/recovery-collect.ts, design S0).
            'POST /api/recovery/find-nonce', 'POST /api/recovery/find',
            'POST /api/reports',
            // Bills (routes/bills.ts): the signer's own, sent or to pay; send, pay, decline, withdraw.
            'GET /api/bills', 'POST /api/bills', 'POST /api/bills/:id/pay', 'POST /api/bills/:id/decline', 'POST /api/bills/:id/withdraw',
            // A tool's private copy of its owner's document (routes/tools.ts): the signer's own, or a keeper's for the enterprise.
            'GET /api/tools/:tool', 'PUT /api/tools/:tool', 'DELETE /api/tools/:tool',
            // Shops (routes/shops.ts): near a place, one, its banner, the signer's own and its changes, and an enterprise's by a keeper.
            'GET /api/shops', 'GET /api/shops/:id', 'GET /api/shops/:id/photo', 'GET /api/shops/mine', 'PUT /api/shops/mine', 'POST /api/shops/mine/close', 'POST /api/shops/mine/offers',
            'GET /api/treasury/:treasury/shop', 'PUT /api/treasury/:treasury/shop', 'POST /api/treasury/:treasury/shop/close', 'POST /api/treasury/:treasury/shop/offers',
            // One of a shop's Offers on its shelf (routes/shops.ts), and an enterprise's face by a keeper (routes/treasury.ts, E2).
            'PUT /api/marketplace/posts/:id/feature', 'PUT /api/treasury/:treasury/profile', 'PUT /api/enterprise/:treasury/profile',
            'GET /api/treasuries', 'GET /api/treasuries/map', 'GET /api/treasuries/statuses',
            'POST /api/treasury', 'GET /api/treasury/:treasury', 'POST /api/treasury/:treasury/approve', 'DELETE /api/treasury/:treasury/backing',
            'GET /api/treasury/:treasury/backing', 'POST /api/treasury/:treasury/backing', 'POST /api/treasury/:treasury/backing/release',
            'POST /api/treasury/:treasury/complete', 'POST /api/treasury/:treasury/take-up', 'POST /api/treasury/:treasury/event', 'POST /api/treasury/:treasury/keepers/:pubkey/remove',
            'POST /api/treasury/:treasury/keepers/changes/:changeId/object', 'POST /api/treasury/:treasury/keepers/request',
            'GET /api/treasury/:treasury/keepers/requests', 'POST /api/treasury/:treasury/keepers/requests/:requestId/approve',
            'POST /api/treasury/:treasury/keepers/requests/:requestId/decline', 'POST /api/treasury/:treasury/keepers/step-down',
            'GET /api/treasury/:treasury/ledger', 'DELETE /api/treasury/:treasury/location', 'POST /api/treasury/:treasury/location',
            'POST /api/treasury/:treasury/need', 'POST /api/treasury/:treasury/offer', 'POST /api/treasury/:treasury/pause',
            'DELETE /api/treasury/:treasury/pledge', 'POST /api/treasury/:treasury/pledge', 'POST /api/treasury/:treasury/pledge/release',
            'GET /api/treasury/:treasury/pledges', 'POST /api/treasury/:treasury/reject', 'POST /api/treasury/:treasury/release',
            'POST /api/treasury/:treasury/resume', 'GET /api/treasury/:treasury/succession', 'POST /api/treasury/:treasury/succession/:proposalId/vote',
            'POST /api/treasury/:treasury/succession/propose', 'POST /api/treasury/:treasury/sweep', 'GET /api/treasury/:treasury/thread',
            'POST /api/treasury/:treasury/thread/message', 'DELETE /api/treasury/:treasury/thread/message/:messageId',
            'POST /api/treasury/:treasury/thread/remove', 'GET /api/treasury/:treasury/tools/:tool', 'PUT /api/treasury/:treasury/tools/:tool',
            'DELETE /api/treasury/:treasury/tools/:tool', 'POST /api/treasury/:treasury/wind-up/cancel', 'POST /api/treasury/:treasury/wind-up/finalise',
            'POST /api/treasury/:treasury/wind-up/initiate',
            'POST /api/trust/profile',
            'GET /api/version',
            'GET /api/your-groups',
            // Only where an operator runs the Apple probe (APPLE_PROBE=1, routes/apple-probe.ts).
            'GET /apple-probe', 'POST /apple-probe',
            // The AI assistant endpoint (agent/mcp-route.ts): an agent token is the only way in (every guest refused, below),
            // and the owner switch that turns it off.
            'POST /mcp', 'GET /mcp', 'DELETE /mcp', 'GET /api/local/admin/agent/switch', 'POST /api/local/admin/agent/switch',
            // An owner's assistant's photo upload beside it (agent/photo-upload-route.ts): the same bearer, an owner's grant ticked
            // "May post for me" only.
            'POST /mcp/photos', 'GET /mcp/photos',
            // And a photo link under it (agent/owner-photos.ts): a live token and nothing else, upload only.
            'POST /mcp/photos/u/:token', 'PUT /mcp/photos/u/:token', 'GET /mcp/photos/u/:token',
            // Settings' Connected assistants (agent/grants-route.ts): a person's own session only, never a token or a guest.
            'GET /api/local/admin/agent/grants', 'POST /api/local/admin/agent/grants', 'POST /api/local/admin/agent/grants/:id/revoke',
            'POST /api/local/admin/agent/grants/:id/remove-made',
            // "Assistant posts a day" (#2629): an owner's fresh proof only, never a token or a guest.
            'POST /api/local/admin/agent/posts-per-day',
            'POST /api/local/admin/agent/preview',
            // An assistant's suggestions (agent/suggestions-route.ts): a person's own session only; approve is the existing route.
            'GET /api/local/admin/agent/suggestions', 'POST /api/local/admin/agent/suggestions/:id/decline',
            // What an owner's assistant took down (agent/takedowns-route.ts): a person's own session only.
            'GET /api/local/admin/agent/takedowns', 'POST /api/local/admin/agent/takedowns/put-back', 'POST /api/local/admin/agent/takedowns/:id/remove-now',
            // The OAuth door (agent/oauth-route.ts): metadata, registration, the consent page and its three calls, token, revoke.
            'GET /.well-known/oauth-protected-resource', 'GET /.well-known/oauth-protected-resource/mcp', 'GET /.well-known/oauth-authorization-server',
            'POST /oauth/register', 'GET /oauth/authorize', 'POST /oauth/authorize/:id/wait', 'POST /oauth/authorize/:id/confirm',
            'POST /oauth/authorize/:id/asks', 'POST /oauth/token', 'POST /oauth/revoke',
        ]);
        const ID_BY_PREFIX: Array<[RegExp, string]> = [
            [/^\/api\/shops\//, aliceShop],
            [/^\/api\/groups\//, prunedClub.id], [/^\/api\/marketplace\/posts\/:id\/chat/, clubEvent.id], [/^\/api\/marketplace\/posts\//, offer.id], [/^\/api\/commons\/decisions\//, 'dec-sentinel'],
            [/^\/api\/crowdfund\/projects\//, crowdfund], [/^\/api\/messages\//, 'msg-sentinel'], [/^\/api\/pulse\/items\//, 'item_sentinel'],
            [/^\/api\/member\/pulse\/items\//, 'item_sentinel'], [/^\/api\/member\/(pulse\/)?channels\//, 'chan-sentinel'],
            [/^\/api\/local\/admin\/posts\//, offer.id], [/^\/api\/local\/admin\/decisions\//, 'dec-sentinel'],
        ];
        const materialise = (routePath: string) => routePath
            .replace('(.*)', 'sentinel')
            .replace(/:([A-Za-z]+)/g, (_, name: string) => {
                if (name === 'id') return ID_BY_PREFIX.find(([re]) => re.test(routePath))?.[1] ?? 'sentinel';
                return ({
                    treasury: enterprise, pubkey: alice.pk, publicKey: alice.pk, postId: routePath.startsWith('/api/events/') ? event.id : groupPost.id,
                    conversationId: 'conv-sentinel', messageId: 'msg-sentinel', callsign: 'SentinelAlice', orderNum: '0',
                } as Record<string, string>)[name] ?? 'sentinel';
            });

        const app = https.getKoaApp();
        const served = [...new Set<string>(app.middleware.filter((m: any) => m.router).flatMap((m: any) => m.router.stack)
            .flatMap((l: any) => (l.methods as string[]).filter(m => m !== 'HEAD').map(m => `${m} ${l.path}`)))].sort();
        const unlisted = served.filter(r => !EVERY_ROUTE.has(r));
        assert(served.length > 400 && unlisted.length === 0, `every one of the ${served.length} routes the node serves is listed in this sweep, `
            + `with a body for each write (a new route must be listed here)${unlisted.length ? ` — not listed: ${unlisted.slice(0, 10).join(', ')}` : ''}`);

        const guestsHere: Array<[string, () => Id | null]> = [['unsigned', () => null], ['a non-member signer', () => newId()], ['a pruned account', () => pruned]];
        const tally: Record<string, number> = {};
        const serverErrors = new Set<string>();
        for (const [who, idFor] of guestsHere) {
            const failures: string[] = [];
            const unexamined: string[] = [];
            const headMismatch: string[] = [];
            for (const route of served) {
                const [method, routePath] = route.split(' ') as [Method, string];
                let url = materialise(routePath);
                const body = method === 'GET' ? undefined : BODIES[route] ?? BAIT;
                if (method === 'GET') url = `${url}?${BAIT_QUERY}`;
                const id = idFor();
                const r = await call(method, id, url, body);
                tally[`${r.status}`] = (tally[`${r.status}`] ?? 0) + 1;
                if (r.status === 429) unexamined.push(route);
                if (r.status >= 500) serverErrors.add(`${route} ${r.status}`);
                // What the request itself sent may come back (a key or a name it asked about), and so may the caller's own.
                const sent = [...url.split('?')[0].split('/'), ...(url.match(/[0-9a-f]{64}/g) ?? []),
                    ...Object.values(body ?? {}).filter((v): v is string => typeof v === 'string')];
                const own = id ? [id.pk, ...memberRows.filter(m => m.public_key === id.pk).map(m => m.callsign)] : [];
                const found = leaks(r.text, [...sent, ...own]);
                if (found.length) failures.push(`${route} → ${r.status}: ${found.slice(0, 3).map(f => f.slice(0, 16)).join(', ')}`);
                if (r.text.includes('/api/avatar/')) failures.push(`${route} → ${r.status}: an /api/avatar/ URL`);
                if (KEYED_FACE.test(r.text)) failures.push(`${route} → ${r.status}: a face's member-only key`);
                if (r.text.includes(FACE.split(',')[1])) failures.push(`${route} → ${r.status}: a member's photo`);
                if (typeof r.body === 'object' && r.body) {
                    const allowed = allowPerson(url.split('?')[0]);
                    const persons = personValues(r.body, (p, v) => own.includes(v) || sent.includes(v) || allowed(p));
                    if (persons.length) failures.push(`${route} → ${r.status}: ${persons.slice(0, 2).join(', ')}`);
                }
                if (method === 'GET') {
                    const h = await call('HEAD', idFor(), url);
                    if (h.status !== r.status) headMismatch.push(`${route} GET ${r.status} HEAD ${h.status}`);
                }
            }
            if (failures.length) console.error(`  ${MODE} ${who}, every answer that gave a person:\n    ${failures.join('\n    ')}`);
            assert(failures.length === 0, `${who}: none of the ${served.length} routes (every method, a body naming a member for each write) gives a person, `
                + `a face URL, its member-only key or a member's photo${failures.length ? ` — ${failures.length}: ${failures.slice(0, 8).join(' | ')}` : ''}`);
            assert(unexamined.length === 0, `${who}: every route answered, none held back by a rate limit (so each was examined)${unexamined.length ? ` — 429: ${unexamined.slice(0, 6).join(', ')}` : ''}`);
            assert(headMismatch.length === 0, `${who}: a HEAD to every read answers as its GET does${headMismatch.length ? ` — ${headMismatch.slice(0, 6).join(' | ')}` : ''}`);
        }
        console.log(`  (answers by status: ${Object.entries(tally).map(([k, v]) => `${k}×${v}`).join(', ')}; a server error, which names nobody either: ${[...serverErrors].join(', ') || 'none'})`);
        const gets = served.filter(r => r.startsWith('GET ')).length;
        console.log(`  (cases ${MODE}: ${served.length} routes, every method, × ${guestsHere.length} callers = ${served.length * guestsHere.length}, `
            + `and a HEAD for each of the ${gets} GETs × ${guestsHere.length} = ${gets * guestsHere.length}; the admin tarpit answered at once ${tarpitsAnsweredAtOnce} times)`);
        const stillPruned = (db.prepare('SELECT status FROM members WHERE public_key = ?').get(pruned.pk) as { status: string }).status;
        assert(stillPruned === 'pruned', `the pruned account is still pruned after the sweep (${stillPruned})`);
        // The AI assistant endpoint: an agent token is the only way in. No guest gets an MCP answer by what it has (no signature,
        // a non-member's, a pruned account's), even sending the Accept header the transport needs; the switch is still on.
        {
            const { aiAssistantsAllowed } = await import('./agent/mcp-route.js');
            const accept = { Accept: 'application/json, text/event-stream' };
            const seen: string[] = [];
            const wrong: string[] = [];
            for (const [who, idFor] of guestsHere) {
                const id = idFor();
                const post = await call('POST', id, '/mcp', BODIES['POST /mcp'], accept);
                const get = await call('GET', id, '/mcp', undefined, accept);
                const del = await call('DELETE', id, '/mcp', undefined, accept);
                const line = `${who}: POST ${post.status} ${post.text.slice(0, 120)}, GET ${get.status}, DELETE ${del.status}`;
                seen.push(line);
                // A closed account's signature is refused by the middleware before /mcp; anyone else's reaches it and has no token.
                const refused = id === pruned
                    ? [post, get, del].every(r => r.status === 403 && r.body?.code === 'account_closed')
                    : post.status === 401 && get.status === 405 && del.status === 405;
                if (!refused || [post, get, del].some(r => r.text.includes('"result"'))) wrong.push(line);
            }
            assert(wrong.length === 0 && aiAssistantsAllowed(),
                `every guest is refused /mcp with no MCP answer (unsigned and a non-member: POST 401, GET and DELETE 405; a pruned account: `
                + `403 account_closed), and AI assistants are still allowed — ${(wrong.length ? wrong : seen).join(' | ')}`);
        }
        // 11e. What the sweep sent it could not change: Alice's lines, its trades, the event it convenes, and no invite of its own.
        {
            for (const [label, ev, line] of [['its own event', prunedEvent, aliceLines[0]], ['the group event it convenes', clubEvent, aliceLines[1]]] as const) {
                const read = await call('GET', pruned, `/api/marketplace/posts/${ev.id}/chat`);
                const remove = await call('POST', pruned, `/api/marketplace/posts/${ev.id}/chat/remove`, { messageId: line });
                const kept = (db.prepare('SELECT type FROM messages WHERE id = ?').get(line) as { type: string }).type;
                assert(read.status === 403 && remove.status === 403 && noPerson(read, [pruned.pk]) && noPerson(remove, [pruned.pk]) && kept === 'text',
                    `the pruned account neither reads nor removes Alice's line in ${label}, and it is kept (${read.status} ${remove.status} ${kept})`);
            }
            assert(tradeStatuses() === tradesBefore, `its trades are as they were (${tradeStatuses()})`);
            assert(clubEventNow() === clubEventBefore, `the group event it convenes has not moved (${clubEventNow()})`);
            assert(!db.prepare('SELECT 1 FROM invite_codes WHERE created_by = ?').get(pruned.pk), 'and it made no invite');
        }
        } finally {
            beforeCall = earlier;
            globalThis.setTimeout = realSetTimeout;
        }
    }

    /**
     * The deciding review's attack on the landing card (4108073735), automated, with unsigned reads of /api/global/home
     * only: from `from`, 8 rays out; on each, the point where the count of listings within 50 km drops from 1 to 0,
     * bisected to about a decimetre; then the point 50 km from every drop.
     */
    async function bisectHome(from: Place): Promise<{ ok: boolean; drops: Place[]; centre: Place; requests: number }> {
        let requests = 0;
        const count = async (p: Place) => {
            requests++;
            const r = await call('GET', null, `/api/global/home?lat=${p.lat}&lng=${p.lng}`);
            return r.status === 200 ? r.body?.nearbyPosts?.count as number : -r.status;
        };
        let ok = await count(from) === 1;
        const drops: Place[] = [];
        for (let bearing = 0; bearing < 360; bearing += 45) {
            let lo = 0, hi = 120;
            ok = ok && await count(destination(from, hi, bearing)) === 0;
            for (let k = 0; k < 20; k++) {
                const mid = (lo + hi) / 2;
                if (await count(destination(from, mid, bearing)) === 1) lo = mid; else hi = mid;
            }
            drops.push(destination(from, (lo + hi) / 2, bearing));
        }
        return { ok, drops, centre: fitCentre(drops, NEARBY_KM), requests };
    }

    async function pointChecks(): Promise<void> {
        console.log('\n── 7b. /api/global/home: the nearby count is the areas\', from 200 points, at 40 edges, and against the review\'s bisection ──');
        const HOME = '/api/global/home';
        const hrand = prng(4108073735);
        const cellKm = (q: Place, p: Place) => km(q, cellOf(p));
        /** The listings a reader's count is of: the listing's own read for that reader (swept above), each at its place. */
        const visibleTo = async (id: Id | null) => {
            const r = await call('GET', id, `${POSTS}?${ALL_TYPES}`);
            return ((Array.isArray(r.body) ? r.body : []) as any[]).map(p => truth.get(p.id))
                .filter((t): t is { id: string; lat: number; lng: number } => !!t && t.lat !== null && t.lng !== null);
        };
        const readers: Array<[string, Id | null]> = [...guests, ['a member', bob]];
        const seen = new Map<Id | null, Array<{ id: string; lat: number; lng: number }>>();
        for (const [, id] of readers) seen.set(id, await visibleTo(id));
        assert(guests.every(([, id]) => seen.get(id)!.length === seen.get(null)!.length) && seen.get(null)!.length > 50
            && seen.get(bob)!.length > seen.get(null)!.length && seen.get(null)!.some(p => p.id === lone.id),
            `the listings each count is of: ${seen.get(null)!.length} for each guest, ${seen.get(bob)!.length} for a member, the lone one among them`);
        /** How many of `set` are within 50 km of q by `dist`, cut at 99 as the card does; unsure within a micrometre. */
        const reference = (set: Place[], q: Place, dist: (q: Place, p: Place) => number) => {
            let n = 0, unsure = false;
            for (const p of set) {
                const d = dist(q, p);
                if (Math.abs(d - NEARBY_KM) <= 1e-9) unsure = true;
                else if (d <= NEARBY_KM) n++;
            }
            return { n: Math.min(n, 99), unsure };
        };
        const countOf = async (id: Id | null, q: Place) => {
            const r = await call('GET', id, `${HOME}?lat=${q.lat}&lng=${q.lng}`);
            return r.status === 200 ? r.body?.nearbyPosts?.count as number : -r.status;
        };
        const wrong: string[] = [];
        const teeth = { points: 0, edges: 0, sameBothSides: 0 };
        /** A guest's count is the areas', a member's the places'. */
        const checkAt = async (label: string, q: Place, g: [string, Id | null]) => {
            const [who, id] = g;
            const byArea = reference(seen.get(id)!, q, cellKm);
            const got = await countOf(id, q);
            if (!byArea.unsure && got !== byArea.n) wrong.push(`${label} ${who}: ${got}, by area ${byArea.n}, by place ${reference(seen.get(id)!, q, km).n}`);
            const byPlace = reference(seen.get(bob)!, q, km);
            const member = await countOf(bob, q);
            if (!byPlace.unsure && member !== byPlace.n) wrong.push(`${label} a member: ${member}, by place ${byPlace.n}`);
            return { got, byArea, byPlace: reference(seen.get(id)!, q, km) };
        };

        const points: Place[] = [];
        for (let i = 0; i < 20; i++) points.push({ lat: -70 + 140 * hrand(), lng: hrand() < 0.5 ? 179.9 + 0.1 * hrand() : -180 + 0.1 * hrand() });
        for (let i = 0; i < 10; i++) points.push({ lat: 89.9 + 0.1 * hrand(), lng: -180 + 360 * hrand() });
        for (let i = 0; i < 10; i++) points.push({ lat: -90 + 0.1 * hrand(), lng: -180 + 360 * hrand() });
        points.push({ lat: 90, lng: 0 }, { lat: -90, lng: 0 }, { lat: 0, lng: 180 }, { lat: 0, lng: -180 }, { lat: 51.48, lng: -0.12 });
        // About a circle's width from a listing, where the 50 km edge falls among them.
        const guestSeen = seen.get(null)!;
        for (let i = 0; i < 80; i++) points.push(destination(guestSeen[Math.floor(hrand() * guestSeen.length)], 40 + 20 * hrand(), 360 * hrand()));
        while (points.length < 200) points.push({ lat: Math.asin(2 * hrand() - 1) * 180 / Math.PI, lng: -180 + 360 * hrand() });
        for (let i = 0; i < points.length; i++) {
            const r = await checkAt(`#${i}`, points[i], guests[i % guests.length]);
            if (!r.byArea.unsure && r.byPlace.n !== r.byArea.n) teeth.points++;
        }
        // Either side of a listing's own 50 km edge: 20 m apart, the place's count changes; the area's only where the
        // area's edge falls between them too.
        for (let i = 0; i < 40; i++) {
            const p = guestSeen[Math.floor(hrand() * guestSeen.length)];
            const bearing = 360 * hrand();
            const g = guests[i % guests.length];
            const inner = await checkAt(`edge ${i} inside`, destination(p, NEARBY_KM - 0.01, bearing), g);
            const outer = await checkAt(`edge ${i} outside`, destination(p, NEARBY_KM + 0.01, bearing), g);
            if (inner.byPlace.n !== outer.byPlace.n) teeth.edges++;
            if (inner.byArea.n === outer.byArea.n && inner.got === outer.got) teeth.sameBothSides++;
        }
        assert(wrong.length === 0, `200 points and 40 listings' edges, as each guest and as a member: a guest's count is of the listings whose area is `
            + `within 50 km, a member's of those whose place is${wrong.length ? ` — ${wrong.length} wrong: ${wrong.slice(0, 5).join(' | ')}` : ''}`);
        console.log(`  (the place itself would have given a guest another count at ${teeth.points} of 200 points and across ${teeth.edges} of 40 edges;`
            + ` a guest's count was the same on both sides of ${teeth.sameBothSides} of them)`);
        assert(teeth.points > 0 && teeth.edges >= 30 && teeth.sameBothSides >= 30,
            "the checks have teeth: counting from the place would have failed at points and across edges, where a guest's count doesn't move");

        // The review's attack. The lone listing has nothing else within 170 km, so each drop is its.
        const cell = cellOf(LONE_AT);
        const crowd = placed.filter(p => p.id !== lone.id && km(p, LONE_AT) < 170);
        assert(crowd.length === 0 && Math.abs(km(LONE_AT, cell) - 5.07) < 0.01,
            `the lone listing is alone within 170 km, ${km(LONE_AT, cell).toFixed(3)} km from its area's centre (${cell.lat}, ${cell.lng})`);
        const attack = await bisectHome(cell);
        const fromCell = attack.drops.map(d => km(d, cell));
        const fromPlace = attack.drops.map(d => km(d, LONE_AT));
        assert(attack.ok && fromCell.every(d => Math.abs(d - NEARBY_KM) < 0.005),
            `unsigned, bisecting where the count drops on 8 rays (${attack.requests} reads): every drop is 50 km from the area's centre `
            + `(${span(fromCell)}), not from the listing (${span(fromPlace)})`);
        assert(km(attack.centre, cell) < 0.005 && km(attack.centre, LONE_AT) > 5,
            `the fit converges on the area's centre (${(km(attack.centre, cell) * 1000).toFixed(1)} m from it), never the listing `
            + `(${km(attack.centre, LONE_AT).toFixed(3)} km from it)`);

        console.log('\n── 7c. the communities: distances and order from the places they show ──');
        // Since the listing promise (mothership A2, design §1.2) the communities come nearest first in 25 km bands, shuffled
        // within a band on every read (none of these makes the promise): one in a nearer band than the one before it is out
        // of order. Measured as the server measures (the engine's haversine, the place it shows). Before A2 every community
        // came after any nearer one, and Dateline and Far Side, 13 km apart, always in the same order.
        const { DISTANCE_BAND_KM } = await import('./engine/directory-cache.js');
        const bandOf = (q: Place, c: any): number | null =>
            c.lat === null || c.lng === null ? null : Math.floor(haversineKm(q.lat, q.lng, c.lat, c.lng) / DISTANCE_BAND_KM);
        const off: string[] = [];
        let listed = 0;
        for (let i = 0; i < points.length; i += 4) {
            const q = points[i];
            const [, id] = guests[i % guests.length];
            const at = `lat=${q.lat}&lng=${q.lng}`;
            for (const [route, r] of [['communities', await call('GET', id, `/api/global/communities?${at}&limit=50`)], ['home', await call('GET', id, `${HOME}?${at}`)]] as const) {
                let prevBand = -1;
                for (const c of (r.body?.communities ?? []) as any[]) {
                    listed++;
                    const seeded = COMMUNITIES.find(s => s.key === c.key);
                    if (!seeded || c.lat !== seeded.lat || c.lng !== seeded.lng) off.push(`${route} #${i}: ${c.key} at ${c.lat},${c.lng}`);
                    const d = c.lat === null || c.lng === null ? null : km(q, c);
                    if (d === null ? c.distanceKm !== null : typeof c.distanceKm !== 'number' || Math.abs(c.distanceKm - d) > 0.05 + 1e-9) {
                        off.push(`${route} #${i}: ${c.key} distanceKm ${c.distanceKm}, from the place it shows ${d?.toFixed(3)}`);
                    }
                    const band = bandOf(q, c);
                    if (band !== null && band < prevBand) off.push(`${route} #${i}: ${c.key} (band ${band}) after one in band ${prevBand}`);
                    if (band !== null) prevBand = band;
                }
            }
        }
        assert(off.length === 0 && listed > 100, `50 points × 2 reads, ${listed} communities: each at the place it publishes, each distance from that `
            + `place and in its order${off.length ? ` — ${off.slice(0, 5).join(' | ')}` : ''}`);

        console.log('\n── 7d. /api/home, the visitors\' Home: the landing card\'s own body, and each distance the listing\'s own visitors\' read ──');
        const homeOff: string[] = [];
        let homeItems = 0;
        /**
         * Two reads of the landing card, the same up to the shuffle within a band (each read shuffles its own, 7c): every
         * other field equal, the same bands in the same order, and each community both hold the same in both.
         */
        const sameUpToShuffle = (a: any, b: any, q: Place): boolean => {
            const { communities: ca, ...ra } = a ?? {};
            const { communities: cb, ...rb } = b ?? {};
            if (JSON.stringify(ra) !== JSON.stringify(rb) || !Array.isArray(ca) || !Array.isArray(cb) || ca.length !== cb.length) return false;
            const inB = new Map(cb.map((c: any) => [c.key, JSON.stringify(c)]));
            return ca.every((c: any, n: number) => bandOf(q, c) === bandOf(q, cb[n]) && (!inB.has(c.key) || inB.get(c.key) === JSON.stringify(c)));
        };
        for (let i = 0; i < points.length; i += 4) {
            const q = points[i];
            const [, id] = guests[i % guests.length];
            const at = `lat=${q.lat}&lng=${q.lng}`;
            const r = await call('GET', id, `/api/home?${at}&cards=find,market,events,community,joined,pulse`);
            const cards = r.body?.cards ?? {};
            if (r.status !== 200 || r.body?.welcome !== true || cards.joined || cards.pulse) homeOff.push(`#${i}: ${r.status} ${Object.keys(cards).join(',')}`);
            // The landing card, which 7b measures: the same body, for the same reader at the same point (up to the shuffle).
            const landing = await call('GET', id, `${HOME}?${at}`);
            if (cards.find && !sameUpToShuffle(cards.find, landing.body, q)) homeOff.push(`#${i}: the find card is not the landing card's body`);
            // Each listing and event: no place of its own, and the distance the listing's visitors' read gives (section 7).
            for (const item of [...(cards.market?.items ?? []), ...(cards.events?.items ?? [])] as any[]) {
                homeItems++;
                if ('lat' in item || 'lng' in item) homeOff.push(`#${i}: ${item.id} carries a place`);
                if (item.distanceKm === undefined) continue;
                const own = await call('GET', id, `${POSTS}?id=${item.id}&${ALL_TYPES}&${at}`);
                const theirs = ((Array.isArray(own.body) ? own.body : []) as any[]).find(p => p.id === item.id)?.distanceKm;
                if (theirs !== item.distanceKm) homeOff.push(`#${i}: ${item.id} distanceKm ${item.distanceKm}, the listing's read ${theirs}`);
            }
        }
        assert(homeOff.length === 0 && homeItems > 0, `50 points, ${homeItems} listings and events: the visitors' cards only, the find card the landing card's, `
            + `each distance the listing's visitors' read${homeOff.length ? ` — ${homeOff.slice(0, 5).join(' | ')}` : ''}`);

        console.log('\n── 7e. /api/shops, the shops near a place: the shops of the listings\' own visitors\' read, in its order, at its distances ──');
        const shopsOff: string[] = [];
        let shopsListed = 0;
        for (let i = 0; i < points.length; i += 4) {
            const q = points[i];
            const [, id] = guests[i % guests.length];
            for (const km of [50, 15_000]) {
                const at = `lat=${q.lat}&lng=${q.lng}&radiusKm=${km}`;
                const r = await call('GET', id, `/api/shops?${at}`);
                const shops: any[] = Array.isArray(r.body?.shops) ? r.body.shops : [];
                // The listings' visitors' read at the same point and radius, nearest first (section 7 measures it): each shop
                // once, where its first listing is, at that listing's distance.
                const own = await call('GET', id, `${POSTS}?type=offer&${at}&sort=distance&limit=200`);
                const expected: Array<[string, number]> = [];
                for (const p of (Array.isArray(own.body) ? own.body : []) as any[]) {
                    if (p.shopId && !expected.some(([s]) => s === p.shopId)) expected.push([p.shopId, p.distanceKm]);
                }
                shopsListed += shops.length;
                if (r.status !== 200) shopsOff.push(`#${i} ${km} km: ${r.status}`);
                if (JSON.stringify(shops.map(s => [s.id, s.distanceKm])) !== JSON.stringify(expected)) {
                    shopsOff.push(`#${i} ${km} km: ${JSON.stringify(shops.map(s => [s.id.slice(0, 6), s.distanceKm]))}, the listings' read ${JSON.stringify(expected.map(([s, d]) => [s.slice(0, 6), d]))}`);
                }
                for (const s of shops) {
                    if (JSON.stringify(Object.keys(s).sort()) !== '["category","counts","distanceKm","id"]') shopsOff.push(`#${i}: ${s.id} carries ${Object.keys(s).join(',')}`);
                }
            }
        }
        assert(shopsOff.length === 0 && shopsListed > 0, `50 points × 2 radii, ${shopsListed} shops: each the listings' visitors' read's, in its order, `
            + `at its distance, and each its id, category, counts and distance alone${shopsOff.length ? ` — ${shopsOff.slice(0, 5).join(' | ')}` : ''}`);
    }

    async function localChecks(): Promise<void> {
        // A local community is its members' (Marty, 2026-09-28: "nothing on a private node should be public now that we
        // have a global node"): with no visitors' view, a guest is refused its listings (2026-09-28) and its other people
        // reads (2026-10-01: the Commons decisions, the Pulse feed, the Beans constructs), in words that send them to the
        // global community. The community's totals stay public. A face opens only from the URL a member was handed, with its
        // key (public-routes audit SEC-PUB-02, 16 Oct): asked by a key alone it is refused as a face that isn't there.
        console.log("── a local node: a guest is refused the listings and every other read that names people ──");
        const GLOBAL_COMMUNITY = 'https://global.beanpool.org';
        for (const [who, id] of [['unsigned', null], ['a non-member signer', outsider]] as const) {
            for (const p of [...postReads, `${POSTS}?author=${alice.pk}`]) {
                const r = await call('GET', id, p);
                assert(r.status === (id ? 403 : 401) && r.body?.code === 'members_only' && r.body?.global === GLOBAL_COMMUNITY
                    && r.headers.get('x-beanpool-view') === null && !r.text.includes(alice.pk) && !r.text.includes('Sentinel'),
                    `${who} ${p.replace(POSTS, '')}: refused members_only, naming the global community, with nothing of a listing (got ${r.status})`);
            }
            // Answered only to the key it asks about (multi-community review F3), here as on global.
            const probe = await call('GET', id, `/api/community/membership/${alice.pk}`);
            assert(probe.status === (id ? 403 : 401) && !('isMember' in (probe.body ?? {})) && !probe.text.includes('SentinelAlice'),
                `${who}: the membership probe is refused, and says nothing of the key (${probe.status} ${JSON.stringify(probe.body)})`);
            for (const p of ['/api/commons/decisions', '/api/commons/decisions/dec-sentinel', '/api/pulse/feed', '/api/enterprises', `/api/enterprise/${enterprise}`,
                `/api/treasury/${enterprise}`, '/api/crowdfund/projects', `/api/crowdfund/projects/${crowdfund}`, '/api/commons/projects']) {
                const r = await call('GET', id, p);
                assert(r.status === (id ? 403 : 401) && r.body?.code === 'members_only' && r.body?.global === GLOBAL_COMMUNITY && leaks(r.text).length === 0,
                    `${who}: ${p} is for members, refused members_only naming the global community (${r.status} ${r.text.slice(0, 80)})`);
            }
            const pot = await call('GET', id, '/api/commons/balance');
            assert(pot.status === 200 && Number.isSafeInteger(pot.body?.balance_c), `${who}: the Commons pot, a total, stays public (${pot.status})`);
            const face = await call('GET', id, `/api/avatar/${alice.pk}?size=thumb`);
            assert(face.status === 404 && face.headers.get('content-type') !== 'image/png', `${who}: a face asked by a member's key alone is refused, 404 (${face.status})`);
            for (const typed of ['sentinel', 'sentinelalice']) {
                const lookup = await call('GET', id, `/api/recovery/lookup/${typed}`);
                assert(lookup.status === 404 && lookup.body?.code === 'no_restore_by_name' && leaks(lookup.text).length === 0,
                    `${who}: the deleted recovery lookup for "${typed}" answers 404 and names nobody (${lookup.status} ${lookup.text.slice(0, 80)})`);
            }
        }
        for (const p of ['/api/commons/decisions', '/api/pulse/feed', `/api/enterprise/${enterprise}`]) {
            const r = await call('GET', bob, p);
            assert(r.status === 200 && r.text.includes(alice.pk), `a member reads ${p}, naming its people (${r.status})`);
        }
        const members = await call('GET', bob, '/api/members');
        const posts = await call('GET', bob, `${POSTS}?${ALL_TYPES}`);
        // A local community's listings are its members', so their photos are keyed here (engine/photo-keys.ts), and so are
        // faces (SEC-PUB-02): the URL a member is handed carries its key, and opens unsigned, as an <img> asks it.
        const aliceFace = ((members.body as any[]) ?? []).find(m => m.publicKey === alice.pk)?.avatarUrl as string | undefined;
        const unkeyedFace = /\/api\/avatar\/[0-9a-f]{64}\?size=thumb&v=[0-9a-f]{8}"/;
        assert(!!aliceFace && aliceFace.startsWith(`/api/avatar/${alice.pk}?size=thumb&v=`) && /&k=[A-Za-z0-9_-]{22}$/.test(aliceFace)
            && !unkeyedFace.test(members.text) && !unkeyedFace.test(posts.text) && (await call('GET', null, aliceFace)).status === 200,
            `avatar URLs carry their key here, and Alice's opens unsigned (${aliceFace})`);
        const offerPhoto = ((posts.body as any[]) ?? []).find(p => p.id === offer.id)?.photos?.[0] as string | undefined;
        assert(!!offerPhoto && /&k=[A-Za-z0-9_-]{22}$/.test(offerPhoto) && (await call('GET', null, offerPhoto)).status === 200
            && (await call('GET', null, `/api/marketplace/posts/${offer.id}/photos/0`)).status === 404,
            `and a listing's photo URL carries its key, which opens it unsigned, and nothing else does (${offerPhoto})`);

        // Round 3's rules are every node's now (2026-10-01): here too a signer who is no member reads no trust profile (the
        // exact lookup's key would walk the invite tree from one name). A redeem must be signed by the key it names
        // (2026-10-01), so a code's holder who names someone else's key is refused and gets no card; only that member's own
        // signed redeem gets it. A pruned account is refused every read it signs, here as on every node (#1177 settles
        // #1156's call: it passed the gated reads here until then). A HEAD to a gated read is refused as its GET is on every node.
        db.prepare('UPDATE members SET invited_by = ? WHERE public_key = ?').run(bob.pk, alice.pk);
        const tp = await call('POST', outsider, '/api/trust/profile', { targetPubkey: alice.pk });
        assert(tp.status === 403 && tp.body?.code === 'members_only' && leaks(tp.text).length === 0,
            `a non-member signer is refused Alice's trust profile, naming nobody (${tp.status} ${tp.text.slice(0, 80)})`);
        const memberTp = await call('POST', bob, '/api/trust/profile', { targetPubkey: alice.pk });
        assert(memberTp.status === 200 && memberTp.body?.callsign === 'SentinelAlice', `a member reads it (${memberTp.status})`);
        const code = se.generateInvite(bob.pk)!.code;
        const card = await call('POST', null, '/api/invite/redeem', { code, publicKey: alice.pk, callsign: 'Sentinel joiner' });
        assert(card.status === 401 && card.body?.code === 'redeem_unsigned' && card.body?.member === undefined && leaks(card.text).length === 0,
            `an unsigned redeem naming Alice's key is refused and gets no card of hers (${card.status} ${card.text.slice(0, 80)})`);
        const ownCard = await call('POST', alice, '/api/invite/redeem', { code, publicKey: alice.pk, callsign: 'Sentinel joiner' });
        assert(ownCard.status === 200 && ownCard.body?.alreadyMember === true && ownCard.body?.member?.callsign === 'SentinelAlice',
            `Alice, signing her own redeem, gets her own card (${ownCard.status})`);
        for (const p of ['/api/members', `${POSTS}?${ALL_TYPES}`]) {
            const prunedRead = await call('GET', pruned, p);
            assert(prunedRead.status === 403 && prunedRead.body?.code === 'account_closed' && !prunedRead.text.includes(alice.pk),
                `a pruned account is refused ${p} here too, 403 account_closed, naming nobody (${prunedRead.status})`);
        }
        for (const [who, id, want] of [['unsigned', null, 401], ['a non-member signer', outsider, 403]] as const) {
            const got = await Promise.all([`/api/groups?member=${alice.pk}`, '/api/members'].map(async p => [(await call('GET', id, p)).status, (await call('HEAD', id, p)).status]));
            assert(got.every(([g, h]) => g === want && h === want), `${who}: a HEAD to a gated read is ${want}, as its GET (GET/HEAD ${got.map(x => x.join('/')).join(', ')})`);
        }
        // Private now its faces carry keys, as on global: a shared cache must not hand one member's keyed URLs to another.
        assert(members.headers.get('cache-control') === 'private, max-age=0, must-revalidate', `/api/members is private to its reader (${members.headers.get('cache-control')})`);

        // The landing card (G5), where an operator keeps the directory on a local node. Its listings are its members'
        // (2026-09-28), and this public count was the one way left to find them (#1286's deciding review, 4125322427): a
        // member's count is from each listing's place, as their Market shows it; anyone else's from its area, as on global.
        db.prepare('INSERT OR REPLACE INTO node_config (key, value) VALUES (?, ?)').run('nodeProfile.directoryMirror', 'true');
        const cell = cellOf(LONE_AT);
        const countsAround = async (id: Id | null, from: Place) => {
            const counts: unknown[] = [];
            for (const d of [NEARBY_KM - 0.01, NEARBY_KM + 0.01]) {
                const q = destination(from, d, 0);
                counts.push((await call('GET', id, `/api/global/home?lat=${q.lat}&lng=${q.lng}`)).body?.nearbyPosts?.count);
            }
            return counts;
        };
        for (const [who, id] of [['unsigned', null], ['a non-member signer', outsider]] as const) {
            const byArea = await countsAround(id, cell);
            assert(byArea[0] === 1 && byArea[1] === 0, `${who}: the card counts the lone listing 10 m inside its area's 50 km, not 10 m outside (${byArea.join(', ')})`);
        }
        const byPlace = await countsAround(bob, LONE_AT);
        assert(byPlace[0] === 1 && byPlace[1] === 0, `a member: the card counts it 10 m inside its own 50 km, not 10 m outside (${byPlace.join(', ')})`);
        const attack = await bisectHome(cell);
        const fromCell = attack.drops.map(d => km(d, cell));
        const fromPlace = attack.drops.map(d => km(d, LONE_AT));
        assert(attack.ok && fromCell.every(d => Math.abs(d - NEARBY_KM) < 0.005) && km(attack.centre, cell) < 0.005 && km(attack.centre, LONE_AT) > 5,
            `so the unsigned bisection finds the area's centre (drops ${span(fromCell)} from it, the fit ${(km(attack.centre, cell) * 1000).toFixed(1)} m away), `
            + `never the listing (${span(fromPlace)} from it)`);
        db.prepare('DELETE FROM node_config WHERE key = ?').run('nodeProfile.directoryMirror');
    }
}

main()
    .then(() => {
        console.log(`\n(requests sent ${MODE}: ${Object.values(requestsSent).reduce((a, b) => a + b, 0)} — `
            + `${Object.entries(requestsSent).sort().map(([m, n]) => `${m} ${n}`).join(', ')})`);
        console.log(`${passed}/${run} passed ${MODE}`);
        process.exit(passed === run ? 0 : 1);
    })
    .catch(e => { console.error('❌ Test failed:', e); process.exit(1); });
