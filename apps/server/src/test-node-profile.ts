/**
 * The node profile (config/node-profile.ts): NODE_PROFILE decides, node_config only mirrors it, overrides tune the
 * switches, and /api/community/info reports what this build really does.
 *
 *   1. parsing: unset, empty or spaces → local; `global` in any case, with spaces → global; anything else → local
 *      with ONE log line however often it is read
 *   2. the per-profile defaults (design §4.2)
 *   3. boot over a database restored from a global node, with NODE_PROFILE unset: the boot REFUSES (G1: run as local,
 *      a global node would switch Beans on for strangers) and the record stays global; started once with
 *      NODE_PROFILE_ALLOW_CHANGE_FROM=global it runs local, the record is rewritten, the boot log says so; a record
 *      changed at runtime changes nothing either
 *   4. GET /api/community/info through the real HTTPS stack, unsigned and signed, on both profiles: `profile`, the
 *      twelve `features` exactly (open join on the global profile only, since G2; probation, auto-hide and auto-mute
 *      since G3; distance search on both since G4; knocks on a local community only since G6; the visitors' view of
 *      the listings on global only since G9a; formal Decisions on a local community only; the example cards on a
 *      nearly empty Market, global only), and every field it had before
 *   5. node_config overrides change the configured switch (and the boot log reports them), an override of a built
 *      switch (openJoin, distanceSortDefault, directoryMirror, publishToDirectory, knocks) reaches the code, bad ones
 *      are ignored with a log line, and a switch this build doesn't have yet (none since the 12-words door; was ssoRequiredForJoin=false, a door without
 *      a sign-in) stays pinned, so the API never advertises it
 *   6. the two operator escape hatches that would undo the visitors' view: with `guestListingsOnly` on, a main server
 *      refuses to start with ENFORCE_READ_AUTH=false or ENFORCE_WS_AUTH=false (each alone, and both), says which and
 *      why, and writes nothing; it starts with them unset, empty or true, and with them false where the view is off; a
 *      standby starts and says so
 *
 * Run: BEANPOOL_DATA_DIR=$(mktemp -d) pnpm exec tsx src/test-node-profile.ts
 */
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
delete process.env.CF_RECORD_NAME;
// Whatever the shell running the suite has set, the suite starts from a node with no profile configured.
delete process.env.NODE_PROFILE;

import crypto from 'node:crypto';
import { INTEREST_IDS } from '@beanpool/core';
import { signRequest, SIGNED_FOR_HEADER, signedForHost } from './signed-request-test-helper.js';

let PORT = 0; // the port startHttpsServer(0) bound
let BASE = '';
let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else console.error(`✗ ${msg}`);
}

/** Runs fn and returns what it wrote to console.log / console.warn, still printing it. */
function capture(fn: () => void): { logs: string[]; warns: string[] } {
    const logs: string[] = [], warns: string[] = [];
    const log = console.log, warn = console.warn;
    console.log = (...a: unknown[]) => { logs.push(a.join(' ')); log(...a); };
    console.warn = (...a: unknown[]) => { warns.push(a.join(' ')); warn(...a); };
    try { fn(); } finally { console.log = log; console.warn = warn; }
    return { logs, warns };
}

type Id = { pubKeyHex: string; privateKey: crypto.KeyObject };

async function getInfo(id?: Id): Promise<{ status: number; body: any }> {
    const path = '/api/community/info';
    const headers: Record<string, string> = {};
    if (id) {
        const ts = Date.now();
        const nonce = crypto.randomBytes(16).toString('hex');
        headers['X-Public-Key'] = id.pubKeyHex;
        headers['X-Signature'] = signRequest(id.privateKey, { method: 'GET', path, timestamp: ts, nonce });
        headers[SIGNED_FOR_HEADER] = signedForHost();
        headers['X-Timestamp'] = String(ts);
        headers['X-Nonce'] = nonce;
    }
    const res = await fetch(`${BASE}${path}`, { headers });
    return { status: res.status, body: await res.json() };
}

/** A signed GET of any path, as getInfo signs one. */
async function getSigned(path: string, id: Id): Promise<{ status: number; body: any }> {
    const ts = Date.now();
    const nonce = crypto.randomBytes(16).toString('hex');
    const headers: Record<string, string> = {
        'X-Public-Key': id.pubKeyHex,
        'X-Signature': signRequest(id.privateKey, { method: 'GET', path, timestamp: ts, nonce }),
        [SIGNED_FOR_HEADER]: signedForHost(),
        'X-Timestamp': String(ts),
        'X-Nonce': nonce,
    };
    const res = await fetch(`${BASE}${path}`, { headers });
    return { status: res.status, body: await res.json().catch(() => null) };
}

// What this build does on each profile. G2 built open join: on for the global profile, off for local. G1 built Beans
// off: on global, Beans, escrow and enterprises are off (this database's ledger has never moved; test-global-no-beans
// covers one that has). G3 built probation, auto-hide and auto-mute: on for global only (test-global-moderation).
// G4 built distance search: every profile answers it (test-distance-search). Online events: every profile carries them (test-online-events-nearby). G6 built knocks: on for a local
// community (D4), off on the lobby (test-knock). G9a built the visitors' view of the listings: global only
// (test-guest-view). Formal Decisions: on for a local community, off on the lobby (test-decisions-off). The example
// cards on a nearly empty Market: global only (drawn by the apps, nothing stored). Invites: on for a local community,
// off on the lobby, whose door is the only way in (test-invites-off). The 12-words door: open beside the sign-in on the
// lobby only (test-door-work). A member's set of nearby listings: global only, 250 km and 500 (test-sync-nearby). Members on demand (the phone holds the cards it needs): global only (test-members-on-demand). The
// showcase (DESIGN-global-showcase-fable.md W1): reported on the lobby only, so a local node's features are unchanged. Message
// requests (DESIGN-message-a-friend-fable.md §4): on the lobby only, reported only while on (test-dm-requests). Sharing a post
// outside (front doors S6): on for a local community, off on the lobby, whose listings a visitor reads already; reported only
// while on (test-peek-ticket). The push when a neighbour asks for something a member starred (cold start N3): a local
// community with Beans on, reported only there (test-asked-push). Bills (DESIGN-getting-paid-fable §4): on where Beans are
// on, reported only while on (test-bills). The PR that builds one of these changes its line here,
// with the test that proves it. Members' locked contact lists (DESIGN-private-contacts-fable.md C1): kept on every profile
// while the owners' switch is on, as it is by default (test-contact-copies). A price for each one (DESIGN-per-item-price-fable.md
// §6): a capability of the build, on every profile from 1.4.1 (config/node-profile.ts PER_ITEM_BUILT; test-per-item-listings).
// An enterprise's take-up of a member's Offer priced for each one (DESIGN-stall-consignment-fable.md §6, slice 1): said only
// where enterprises, treasuries, deals held in trust and Beans are all on, so a local community only (test-enterprise-take-up).
// A member's Pay now (slice 6): said where deals held in trust and Beans are on, so a local community only (test-pay-now).
// Voice lines (DESIGN-cross-chat-voice-fable.md §5.4, V2): a capability of the build, on every profile, said outright so a
// phone offers its microphone only where the node stores a voice line as one (test-voice-line; a live community, 14 Nov).
// The forum (DESIGN-forums-fable.md §4, F1): on for every kind until its owners switch it off, public on the global community
// only (test-forum). Its notices (F5): a capability of the build, said wherever the forum is on (test-forum-notices).
// Messages from other communities (DESIGN-cross-chat-voice-fable.md §3.5, X2): the owners' switch, on by default on every
// kind, said while on (test-relay-mail). Per year and per kilo price units (config/node-profile.ts PRICE_UNITS_KG_YEAR_BUILT;
// test-price-units): held off until both stores carry the mobile build and DEFAULT_MIN_APP_VERSION is raised. The ids a
// member can star (#3408, slice I2): core's one list, a capability of the build on every profile, said outright as pins are
// (test-interests-table holds it to core's list for a member and a visitor).
const BUILT_TODAY = {
    local: { beans: true, escrow: true, enterprises: true, openJoin: false, knocks: true, distanceSearch: true, onlineEvents: true, pins: true, interestIds: INTEREST_IDS, inviteAsks: true, probation: false, autoHideReports: false, autoMute: false, guestListingsOnly: false, exampleListings: false, decisions: true, invites: true, wordsDoor: false, outsideMessages: true, groupGuests: true, shareOutside: true, askedPush: true, newEventPush: true, knowledge: true, bills: true, perItem: true, enterpriseTakeUp: true, payNow: true, voiceLines: true, forum: true, forumNotices: true, contacts: true, door: 'members' },
    global: { beans: false, escrow: false, enterprises: false, openJoin: true, knocks: false, distanceSearch: true, onlineEvents: true, pins: true, interestIds: INTEREST_IDS, inviteAsks: false, probation: true, autoHideReports: true, autoMute: true, guestListingsOnly: true, exampleListings: true, decisions: false, invites: false, wordsDoor: true, nearbyListings: { radiusKm: 250, max: 500 }, membersOnDemand: true, showcase: true, openMembership: true, dmRequests: true, outsideMessages: true, groupGuests: true, perItem: true, voiceLines: true, forum: true, forumPublic: true, forumNotices: true, contacts: true, door: 'open' },
};

async function main() {
    const profile = await import('./config/node-profile.js');
    const { parseNodeProfile, getNodeProfile, profileDefaults, getConfiguredSwitches, getProfileSwitches, getNodeFeatures, mirrorNodeProfileAtBoot, NODE_PROFILE_KEY } = profile;

    console.log('── 1. NODE_PROFILE parsing ──');
    const cases: Array<[string | undefined, 'local' | 'global', boolean]> = [
        [undefined, 'local', false],
        ['', 'local', false],
        ['   ', 'local', false],
        ['local', 'local', false],
        ['Local ', 'local', false],
        ['global', 'global', false],
        ['GLOBAL', 'global', false],
        ['  Global\t', 'global', false],
        ['junk', 'local', true],
        ['glob', 'local', true],
        ['global-node', 'local', true],
        ['glo bal', 'local', true],
    ];
    for (const [raw, want, bad] of cases) {
        const r = parseNodeProfile(raw);
        assert(r.profile === want && (r.unrecognised !== null) === bad,
            `NODE_PROFILE=${JSON.stringify(raw)} → ${want}${bad ? ', flagged unrecognised' : ''} (got ${r.profile}, unrecognised ${JSON.stringify(r.unrecognised)})`);
    }
    process.env.NODE_PROFILE = 'glob';
    const junk = capture(() => { for (let i = 0; i < 5; i++) getNodeProfile(); });
    const junkLines = junk.warns.filter(w => w.includes('NODE_PROFILE="glob"'));
    assert(junkLines.length === 1 && /runs as local/.test(junkLines[0]),
        `an unrecognised NODE_PROFILE read 5 times logs exactly one line saying the node runs as local (got ${junkLines.length})`);
    assert(getNodeProfile() === 'local', 'an unrecognised NODE_PROFILE is local');
    delete process.env.NODE_PROFILE;
    const quiet = capture(() => { getNodeProfile(); });
    assert(quiet.warns.length === 0, 'an unset NODE_PROFILE logs nothing');

    console.log('\n── 2. per-profile defaults (design §4.2) ──');
    const local = profileDefaults('local');
    const global = profileDefaults('global');
    assert(!local.openJoin && global.openJoin, 'openJoin: off on local, on on global');
    assert(local.beans && local.escrow && local.enterprises && local.treasuries && local.crowdfund, 'local: Beans, escrow, enterprises, treasuries, crowdfund on');
    assert(!global.beans && !global.escrow && !global.enterprises && !global.treasuries && !global.crowdfund, 'global: Beans, escrow, enterprises, treasuries, crowdfund off');
    assert(local.knocks && !global.knocks, 'knocks: on for a local community (D4), off on the lobby');
    assert(!local.distanceSortDefault && global.distanceSortDefault, 'nearest-first by default: global only');
    assert(!local.directoryMirror && global.directoryMirror, 'directory mirror: global only');
    assert(local.publishToDirectory && !global.publishToDirectory, 'listed in the directory: local as the operator decides; the lobby never');
    assert(!local.probation && !local.autoHideReports && !local.autoMute, 'local: no probation, auto-hide or auto-mute');
    assert(global.probation && global.autoHideReports && global.autoMute, 'global: probation, auto-hide and auto-mute on');
    assert(local.ssoRequiredForJoin && !global.ssoRequiredForJoin,
        'a sign-in is optional at the lobby\'s door, with the 12-words door beside it (the two-doors design, 2026-10-01); required wherever else a door is opened');
    assert(!local.guestListingsOnly && global.guestListingsOnly, 'a visitor sees the listings, not the people: global only (G9a)');
    assert(local.exampleListings === false && global.exampleListings === true,
        'example cards on a nearly empty Market: global only (Marty, 2026-09-27)');
    assert(local.decisions && !global.decisions, 'formal Decisions: on for a local community, off on the lobby (anyone may join it)');
    assert(local.showcase === false && global.showcase === true,
        'showcase: the lobby previews what lives in a local community; a local node hides what its operator turned off (Marty, 2026-10-13)');
    assert(local.invites === true && global.invites === false,
        'invites: on for a local community, off on the lobby, whose open door is the only way in (Marty, 2026-10-01)');
    assert(local.announceJoins === true && global.announceJoins === false,
        'member_joined to every member socket: a local community, as before; on the lobby only to the joiner (test-global-server-limits)');
    assert(local.retention === false && global.retention === true,
        'retention: a listing unchanged for 90 days is archived on the lobby only; a local community keeps it (test-global-cost-limits)');
    assert(local.dmRequests === false && global.dmRequests === true,
        'message requests: a stranger\'s first message waits to be accepted on the lobby only; a local community\'s arrive as before (test-dm-requests)');
    assert(local.shareOutside === true && global.shareOutside === false,
        'sharing a post outside: on for a local community, off on the lobby, whose listings a visitor reads already (test-peek-ticket)');
    assert(local.knowledge === true && global.knowledge === false,
        'Local knowledge (Learn): on for a local community, off on the lobby, which is not a place (test-knowledge-publish, test-knowledge-reads)');
    assert(local.bills === true && global.bills === false,
        'bills: on for a local community, off on the lobby, where Beans are off (DESIGN-getting-paid-fable §4.1; test-bills)');
    profileDefaults('local').openJoin = true;
    assert(profileDefaults('local').openJoin === false, 'profileDefaults hands out a copy: a caller cannot change the table');

    console.log('\n── 3. boot over a database restored from a global node, NODE_PROFILE unset ──');
    const { db, initSchema } = await import('./db/db.js');
    initSchema();
    db.prepare('INSERT INTO node_config (key, value) VALUES (?, ?)').run(NODE_PROFILE_KEY, 'global');
    const { initStateEngine } = await import('./state-engine.js');
    const { NodeProfileMismatchError, ALLOW_CHANGE_ENV } = profile;
    const mirror = () => (db.prepare('SELECT value FROM node_config WHERE key = ?').get(NODE_PROFILE_KEY) as { value: string }).value;
    let refused: unknown = null;
    try { initStateEngine(); } catch (e) { refused = e; }
    assert(refused instanceof NodeProfileMismatchError, `the boot refuses: a global node run as local would switch Beans on for strangers (got ${String(refused)})`);
    const why = String((refused as Error | null)?.message ?? '');
    assert(why.includes('NODE_PROFILE=global') && why.includes(`${ALLOW_CHANGE_ENV}=global`),
        `the refusal says what to set, and how to convert on purpose (${why.slice(0, 120)}…)`);
    assert(mirror() === 'global', 'a refused boot leaves the record as it was');
    process.env[ALLOW_CHANGE_ENV] = 'global';
    const boot = capture(() => initStateEngine());
    delete process.env[ALLOW_CHANGE_ENV];
    assert(boot.warns.some(l => l.includes(`${ALLOW_CHANGE_ENV}=global`) && l.includes('on purpose')),
        `started once with ${ALLOW_CHANGE_ENV}=global, the boot says it converts on purpose`);
    assert(getNodeProfile() === 'local', 'the node runs as local: the restored mirror is not the profile');
    assert(mirror() === 'local', `boot rewrote node_config.${NODE_PROFILE_KEY} to local (got ${mirror()})`);
    assert(boot.logs.some(l => l.includes('Node profile: local')), 'the boot log names the profile');
    assert(boot.logs.some(l => l.includes('last ran as "global"') && l.includes('now runs as local')),
        'the boot log says the database last ran as global and NODE_PROFILE decided');

    console.log('\n── 4. GET /api/community/info through the HTTPS stack ──');
    const { initTls } = await import('./services/tls.js');
    const { startHttpsServer } = await import('./https-server.js');
    await initTls();
    PORT = await startHttpsServer(0);
    BASE = `https://localhost:${PORT}`;
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const alice: Id = { pubKeyHex: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex'), privateKey };
    db.prepare(`INSERT INTO members (public_key, callsign, status, joined_at, invited_by, invite_code)
                VALUES (?, 'alice', 'active', strftime('%Y-%m-%dT%H:%M:%fZ','now'), 'seed', 'seed')`).run(alice.pubKeyHex);
    db.prepare('INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, 0)').run(alice.pubKeyHex);

    const checkInfo = async (want: 'local' | 'global', label: string) => {
        for (const [who, id] of [['unsigned', undefined], ['signed member', alice]] as const) {
            const r = await getInfo(id);
            assert(r.status === 200, `${label}, ${who}: 200 (got ${r.status})`);
            assert(r.body.profile === want, `${label}, ${who}: profile is ${want} (got ${JSON.stringify(r.body.profile)})`);
            assert(JSON.stringify(r.body.features) === JSON.stringify(BUILT_TODAY[want]),
                `${label}, ${who}: features are exactly what this build does on ${want} (got ${JSON.stringify(r.body.features)})`);
            const b = r.body;
            assert(typeof b.memberCount === 'number' && typeof b.postCount === 'number' && typeof b.transactionCount === 'number'
                && Number.isInteger(b.commonsBalance_c) && typeof b.currency?.type === 'string' && typeof b.currency?.value === 'string',
                `${label}, ${who}: every field from before is still there, same types (the Commons pot as commonsBalance_c, whole hundredths)`);
        }
    };
    await checkInfo('local', 'NODE_PROFILE unset');
    process.env.NODE_PROFILE = 'global';
    await checkInfo('global', 'NODE_PROFILE=global');
    process.env.NODE_PROFILE = 'GLOBAL ';
    await checkInfo('global', 'NODE_PROFILE="GLOBAL "');
    process.env.NODE_PROFILE = 'lobby';
    await checkInfo('local', 'NODE_PROFILE=lobby (unrecognised)');
    delete process.env.NODE_PROFILE;

    // One effective set per reader (W1, config/features-for.ts): /api/community/me and /api/home say the reader's own
    // features: the node's, exactly, on both profiles, plus `knownFloor` and the rule's two lines (numbers) for a member who
    // reads as one where Beans and the confirmation dial are on (community shape S5). No other key may differ.
    const beyondNode = (f: Record<string, unknown> | undefined) => {
        const { knownFloor, debtLinePct, quietDays, ...rest } = f ?? {};
        // The rule's two lines come with the known floor, as numbers, and never without it.
        const floorOk = knownFloor === undefined
            ? debtLinePct === undefined && quietDays === undefined
            : typeof knownFloor === 'number' && typeof debtLinePct === 'number' && typeof quietDays === 'number';
        return { rest, floorOk };
    };
    for (const want of ['local', 'global'] as const) {
        if (want === 'global') process.env.NODE_PROFILE = 'global'; else delete process.env.NODE_PROFILE;
        const info = (await getInfo(alice)).body.features;
        const me = await getSigned('/api/community/me', alice);
        const home = await getSigned('/api/home', alice);
        const meB = beyondNode(me.body?.features), homeB = beyondNode(home.body?.features);
        assert(me.status === 200 && JSON.stringify(meB.rest) === JSON.stringify(info) && meB.floorOk,
            `${want}: /api/community/me's features are the node's, exactly, beside a member's knownFloor (${me.status} ${JSON.stringify(me.body?.features)})`);
        assert(home.status === 200 && JSON.stringify(homeB.rest) === JSON.stringify(info) && homeB.floorOk,
            `${want}: /api/home's features are the node's, exactly, beside a member's knownFloor (${home.status} ${JSON.stringify(home.body?.features)})`);
        assert(want === 'global' ? info.showcase === true : !('showcase' in info),
            `${want}: showcase ${want === 'global' ? 'reported on' : 'absent, so a local node answers exactly as before'}`);
    }
    delete process.env.NODE_PROFILE;

    // Where Start a community leads (config/start-community.ts): beanpool.org's page unless an owner names their own.
    const start = await import('./config/start-community.js');
    assert((await getInfo()).body.startCommunityUrl === 'https://beanpool.org/start', 'Start a community leads to beanpool.org/start by default');
    assert(start.setStartCommunityUrl('https://start.example.org/how').ok && (await getInfo()).body.startCommunityUrl === 'https://start.example.org/how',
        'a self-hoster names their own page, and /api/community/info says it');
    for (const bad of ['javascript:alert(1)', 'ftp://start.example.org', 'http://start.example.org/how', 'https://user:pw@start.example.org', 'not a url', 'https://start.example.org/a b', `https://start.example.org/${'a'.repeat(300)}`, 42, {}]) {
        assert(!start.setStartCommunityUrl(bad).ok && (await getInfo()).body.startCommunityUrl === 'https://start.example.org/how',
            `${JSON.stringify(bad).slice(0, 40)} is refused, and the page named stays`);
    }
    db.prepare("UPDATE node_config SET value = 'javascript:alert(1)' WHERE key = 'startCommunityUrl'").run();
    assert((await getInfo()).body.startCommunityUrl === 'https://beanpool.org/start', 'a stored row that is not a web address is ignored for the default');
    assert(start.setStartCommunityUrl(null).ok && !db.prepare("SELECT 1 FROM node_config WHERE key = 'startCommunityUrl'").get()
        && (await getInfo()).body.startCommunityUrl === 'https://beanpool.org/start', 'null goes back to the default, and leaves no row');

    // The global community the web app's Settings links (config/global-community.ts): BeanPool's own unless the
    // operator names another, none when switched off or named badly. Read at every request.
    const savedGlobal = process.env.GLOBAL_COMMUNITY_URL;
    delete process.env.GLOBAL_COMMUNITY_URL;
    assert((await getInfo()).body.globalCommunityUrl === 'https://global.beanpool.org', 'unset: the global community is BeanPool\'s own');
    process.env.GLOBAL_COMMUNITY_URL = '  ';
    assert((await getInfo()).body.globalCommunityUrl === 'https://global.beanpool.org', 'empty: the same');
    process.env.GLOBAL_COMMUNITY_URL = 'https://global.example.org';
    assert((await getInfo()).body.globalCommunityUrl === 'https://global.example.org', 'a self-hoster names their own global community, and /api/community/info says it');
    for (const off of ['off', 'OFF', 'none', '0', 'false', 'no']) {
        process.env.GLOBAL_COMMUNITY_URL = off;
        const body = (await getInfo()).body;
        assert(!('globalCommunityUrl' in body), `${off}: none, and the field is absent`);
    }
    for (const bad of ['javascript:alert(1)', 'http://global.example.org', 'https://user:pw@global.example.org', 'global.example.org', 'https://global.example.org/a b']) {
        process.env.GLOBAL_COMMUNITY_URL = bad;
        assert(!('globalCommunityUrl' in (await getInfo()).body), `${bad}: not an https address, so none (never BeanPool's in its place)`);
    }
    if (savedGlobal === undefined) delete process.env.GLOBAL_COMMUNITY_URL; else process.env.GLOBAL_COMMUNITY_URL = savedGlobal;

    // A backup restored at runtime replaces state.db, mirror included, and restarts. Before that restart, or if the
    // mirror is edited by hand, nothing reads it as the profile.
    db.prepare('UPDATE node_config SET value = ? WHERE key = ?').run('global', NODE_PROFILE_KEY);
    assert(getNodeProfile() === 'local', 'a mirror changed to global at runtime: getNodeProfile() is still local');
    assert((await getInfo()).body.profile === 'local', 'a mirror changed to global at runtime: /api/community/info still says local');

    console.log('\n── 5. node_config overrides ──');
    const setOverride = (name: string, value: string) =>
        db.prepare('INSERT INTO node_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
            .run(`${NODE_PROFILE_KEY}.${name}`, value);
    const clearOverrides = () => db.prepare('DELETE FROM node_config WHERE substr(key, 1, 12) = ?').run(`${NODE_PROFILE_KEY}.`);

    setOverride('openJoin', 'true');
    assert(getConfiguredSwitches().openJoin === true, 'local + nodeProfile.openJoin=true: the configured switch is on');
    assert(profileDefaults('local').openJoin === false, 'the override does not change the profile table itself');
    assert(getProfileSwitches().openJoin === true, 'open join is built (G2), so the switch the code reads follows the override');
    assert(getNodeFeatures().openJoin === true && (await getInfo()).body.features.openJoin === true,
        '/api/community/info advertises open join on a local node whose operator opened the door');

    setOverride('knocks', 'false');
    assert(getConfiguredSwitches().knocks === false, 'local + nodeProfile.knocks=false (the operator\'s opt-out): the configured switch is off');
    assert(getProfileSwitches().knocks === false, 'knocks are built (G6), so the switch the code reads follows the override');
    assert(getNodeFeatures().knocks === false && (await getInfo()).body.features.knocks === false,
        '/api/community/info says a community that opted out takes no knocks');
    db.prepare('DELETE FROM node_config WHERE key = ?').run(`${NODE_PROFILE_KEY}.knocks`);
    assert(getProfileSwitches().knocks === true && (await getInfo()).body.features.knocks === true, 'and without it, a local community takes knocks (D4)');
    setOverride('invites', 'false');
    const noInvites = (await getInfo()).body.features;
    assert(getConfiguredSwitches().invites === false && getProfileSwitches().invites === false && noInvites.invites === false,
        'local + nodeProfile.invites=false: invites are built, so the switch the code reads and /api/community/info follow the override');
    assert(getConfiguredSwitches().knocks === true && getProfileSwitches().knocks === false && noInvites.knocks === false,
        'and a knock is answered with an invite, so the node takes no knocks either, though their own switch is on');
    db.prepare('DELETE FROM node_config WHERE key = ?').run(`${NODE_PROFILE_KEY}.invites`);
    assert(getProfileSwitches().invites === true && getProfileSwitches().knocks === true && (await getInfo()).body.features.invites === true,
        'and without it, a local community takes invites and knocks again');
    assert(getProfileSwitches().distanceSortDefault === false, 'local: a post listing with a point keeps today\'s order by default');
    setOverride('distanceSortDefault', 'true');
    assert(getProfileSwitches().distanceSortDefault === true,
        'distance sort is built (G4), so local + nodeProfile.distanceSortDefault=true reaches the code: nearest first by default');
    db.prepare('DELETE FROM node_config WHERE key = ?').run(`${NODE_PROFILE_KEY}.distanceSortDefault`);
    setOverride('guestListingsOnly', 'true');
    assert(getProfileSwitches().guestListingsOnly === true && (await getInfo()).body.features.guestListingsOnly === true,
        'the visitors\' view is built (G9a), so local + nodeProfile.guestListingsOnly=true reaches the code and the API says so');
    db.prepare('DELETE FROM node_config WHERE key = ?').run(`${NODE_PROFILE_KEY}.guestListingsOnly`);
    setOverride('exampleListings', 'true');
    assert(getProfileSwitches().exampleListings === true && (await getInfo()).body.features.exampleListings === true,
        'the example cards are built, so local + nodeProfile.exampleListings=true reaches the API');
    db.prepare('DELETE FROM node_config WHERE key = ?').run(`${NODE_PROFILE_KEY}.exampleListings`);
    assert((await getInfo()).body.features.exampleListings === false, 'and without it, a local community shows none');
    assert(getProfileSwitches().directoryMirror === false && getProfileSwitches().publishToDirectory === true,
        'local: no directory mirror, and listed as the operator\'s directory settings say (G5)');
    setOverride('directoryMirror', 'true');
    setOverride('publishToDirectory', 'false');
    assert(getProfileSwitches().directoryMirror === true && getProfileSwitches().publishToDirectory === false,
        'both are built (G5), so local + overrides reach the code: a mirror, and never listed');
    db.prepare('DELETE FROM node_config WHERE key = ?').run(`${NODE_PROFILE_KEY}.directoryMirror`);
    db.prepare('DELETE FROM node_config WHERE key = ?').run(`${NODE_PROFILE_KEY}.publishToDirectory`);
    setOverride('ssoRequiredForJoin', 'false');
    assert(getProfileSwitches().ssoRequiredForJoin === false,
        'the door without a sign-in is built (the 12-words door), so nodeProfile.ssoRequiredForJoin=false reaches the code');
    assert(getProfileSwitches().openJoin === true && (await getInfo()).body.features.wordsDoor === true,
        'with the door opened here (nodeProfile.openJoin=true above), /api/community/info offers the 12-words door');
    db.prepare('DELETE FROM node_config WHERE key = ?').run(`${NODE_PROFILE_KEY}.ssoRequiredForJoin`);
    assert((await getInfo()).body.features.wordsDoor === false,
        'and without the override, a local community\'s open door needs a sign-in, so it offers none');

    setOverride('showcase', 'true');
    assert(getProfileSwitches().showcase === true && (await getInfo()).body.features.showcase === true,
        'local + nodeProfile.showcase=true: an operator may preview what they switched off, and /api/community/info says so');
    db.prepare('DELETE FROM node_config WHERE key = ?').run(`${NODE_PROFILE_KEY}.showcase`);
    assert(!('showcase' in (await getInfo()).body.features), 'and without it, a local community reports no showcase');
    process.env.NODE_PROFILE = 'global';
    setOverride('showcase', 'false');
    assert(getProfileSwitches().showcase === false && !('showcase' in (await getInfo()).body.features),
        'global + nodeProfile.showcase=false: hidden as before, and /api/community/info reports no showcase');
    db.prepare('DELETE FROM node_config WHERE key = ?').run(`${NODE_PROFILE_KEY}.showcase`);
    assert((await getInfo()).body.features.showcase === true, 'and without it, the lobby previews');
    delete process.env.NODE_PROFILE;

    process.env.NODE_PROFILE = 'global';
    setOverride('probation', 'false');
    setOverride('knocks', ' TRUE ');
    setOverride('ssoRequiredForJoin', 'false');
    const tuned = getConfiguredSwitches();
    assert(tuned.probation === false, 'global + nodeProfile.probation=false: the configured default (on) is turned off');
    assert(tuned.knocks === true, 'global + nodeProfile.knocks=" TRUE ": read as true');
    assert(tuned.openJoin === true && tuned.beans === false, 'switches with no override keep the global defaults');
    const reported = capture(() => { mirrorNodeProfileAtBoot(); });
    const overridesLine = reported.logs.find(l => l.includes('Node profile: global')) ?? '';
    assert(/overrides: .*openJoin=true/.test(overridesLine) && /probation=false/.test(overridesLine) && /knocks=true/.test(overridesLine),
        `the boot log reports every override in effect (got ${JSON.stringify(overridesLine)})`);
    const notBuilt = reported.logs.find(l => l.includes('Not built yet')) ?? '';
    assert(notBuilt === '',
        `every switch is built now, so the boot log names none as not built, ssoRequiredForJoin=false included (${notBuilt})`);
    db.prepare('DELETE FROM node_config WHERE key = ?').run(`${NODE_PROFILE_KEY}.ssoRequiredForJoin`);
    assert(mirror() === 'global', 'the mirror follows NODE_PROFILE=global at boot');
    // A knock is answered with an invite, so on global, whose invites are off, the operator's knocks=true alone leaves knocks
    // off (a member answering one would mint an invite nothing here takes). With invites turned on as well, it reaches the API.
    assert(JSON.stringify((await getInfo()).body.features) === JSON.stringify({ ...BUILT_TODAY.global, probation: false, knocks: false }),
        'global + knocks=true while invites are off: /api/community/info still says knocks false (and probation off)');
    setOverride('invites', 'true');
    // Probation (G3) and knocks (G6) are built, so the operator's nodeProfile.probation=false and knocks=true reach the API.
    // With invites on, the door (config/door.ts) is who makes them, `members` by default, not the sign-in door alone.
    assert(JSON.stringify((await getInfo()).body.features) === JSON.stringify({ ...BUILT_TODAY.global, probation: false, knocks: true, invites: true, inviteAsks: true, door: 'members' }),
        'global with overrides: /api/community/info reports what this build does, the built overrides (probation off, knocks on, invites on) included');
    db.prepare('DELETE FROM node_config WHERE key = ?').run(`${NODE_PROFILE_KEY}.invites`);
    assert(getProfileSwitches().probation === false && getProfileSwitches().autoHideReports === true,
        'probation is built (G3), so nodeProfile.probation=false turns it off; auto-hide keeps the global default');
    assert(getProfileSwitches().distanceSortDefault === true, 'global: nearest first by default, no longer pinned off (G4)');
    assert(getProfileSwitches().directoryMirror === true && getProfileSwitches().publishToDirectory === false,
        'global: the directory mirror on and never listed by default, no longer pinned (G5)');
    setOverride('distanceSortDefault', 'false');
    assert(getProfileSwitches().distanceSortDefault === false, 'and the operator\'s nodeProfile.distanceSortDefault=false turns it off');
    db.prepare('DELETE FROM node_config WHERE key = ?').run(`${NODE_PROFILE_KEY}.distanceSortDefault`);

    setOverride('beans', 'maybe');
    setOverride('openjoin', 'true');
    const bad = capture(() => { for (let i = 0; i < 3; i++) getConfiguredSwitches(); });
    assert(getConfiguredSwitches().beans === false, 'nodeProfile.beans=maybe is ignored: the global default (off) stands');
    assert(bad.warns.filter(w => w.includes('nodeProfile.beans') && w.includes('not true or false')).length === 1,
        'a bad override value logs one line, however often it is read');
    assert(bad.warns.filter(w => w.includes('nodeProfile.openjoin') && w.includes('not a profile switch')).length === 1,
        'a misspelt switch (openjoin) is ignored with one log line');

    clearOverrides();
    delete process.env.NODE_PROFILE;
    let refusedAgain = false;
    try { mirrorNodeProfileAtBoot(); } catch (e) { refusedAgain = e instanceof NodeProfileMismatchError; }
    assert(refusedAgain && mirror() === 'global', 'after running as global, a boot with NODE_PROFILE unset refuses again');
    process.env[ALLOW_CHANGE_ENV] = 'global';
    mirrorNodeProfileAtBoot();
    delete process.env[ALLOW_CHANGE_ENV];
    assert(JSON.stringify(getConfiguredSwitches()) === JSON.stringify(profileDefaults('local')), 'with no overrides and no NODE_PROFILE, the node is set to the local defaults');
    assert(mirror() === 'local', 'and the mirror is back to local');

    console.log('\n── 6. ENFORCE_READ_AUTH=false / ENFORCE_WS_AUTH=false with the visitors\' view on ──');
    const { GuestViewAuthOffError } = profile;
    const FLAGS = ['ENFORCE_READ_AUTH', 'ENFORCE_WS_AUTH'] as const;
    const setFlags = (read?: string, ws?: string) => {
        for (const [flag, value] of [[FLAGS[0], read], [FLAGS[1], ws]] as const) {
            if (value === undefined) delete process.env[flag]; else process.env[flag] = value;
        }
    };
    /** Boots and says what happened: the refusal, if any, and every line it wrote. */
    const bootWith = (role: 'primary' | 'backup' = 'primary') => {
        const errors: string[] = [];
        const error = console.error;
        console.error = (...a: unknown[]) => { errors.push(a.join(' ')); error(...a); };
        let refused: unknown = null;
        try {
            const out = capture(() => { try { mirrorNodeProfileAtBoot(role); } catch (e) { refused = e; } });
            return { refused: refused as any, errors, ...out };
        } finally { console.error = error; }
    };
    process.env.NODE_PROFILE = 'global';
    for (const [read, ws, off] of [['false', undefined, ['ENFORCE_READ_AUTH']], [undefined, 'false', ['ENFORCE_WS_AUTH']],
        ['false', 'false', ['ENFORCE_READ_AUTH', 'ENFORCE_WS_AUTH']]] as const) {
        setFlags(read, ws);
        const b = bootWith();
        const named = off.map(f => `${f}=false`);
        assert(b.refused instanceof GuestViewAuthOffError && JSON.stringify(b.refused.flags) === JSON.stringify(off)
            && named.every(n => b.refused.message.includes(n)) && FLAGS.filter(f => !off.includes(f as never)).every(f => !b.refused.message.includes(f)),
            `global, ${named.join(' and ')}: the boot refuses and names exactly that (got ${String(b.refused)})`);
        assert(b.errors.some(l => named.every(n => l.includes(n)) && l.includes('guestListingsOnly')),
            'and says so in the log, with which flag and why');
        assert(mirror() === 'local', 'and writes nothing: the record is still local');
    }
    setOverride('guestListingsOnly', 'false');
    setFlags('false', 'false');
    assert(bootWith().refused === null && mirror() === 'global', 'global with the view turned off by its operator: both flags false, it starts');
    clearOverrides();
    for (const [read, ws] of [[undefined, undefined], ['', ''], ['true', 'true']] as const) {
        setFlags(read, ws);
        assert(bootWith().refused === null, `global, the view on, the flags ${JSON.stringify([read, ws])} (docker-compose passes them through empty): it starts`);
    }
    setFlags('false', 'false');
    const standby = bootWith('backup');
    assert(standby.refused === null && standby.warns.some(l => l.includes('ENFORCE_READ_AUTH=false') && l.includes('A standby starts anyway')),
        `a standby with the view on and both flags false starts, and says so (got ${String(standby.refused)})`);
    delete process.env.NODE_PROFILE;
    process.env[ALLOW_CHANGE_ENV] = 'global';
    assert(bootWith().refused === null && mirror() === 'local', 'local (the view off), both flags false: it starts, as before');
    delete process.env[ALLOW_CHANGE_ENV];
    setOverride('guestListingsOnly', 'true');
    setFlags(undefined, 'false');
    const localGuest = bootWith();
    assert(localGuest.refused instanceof GuestViewAuthOffError && localGuest.refused.message.includes('ENFORCE_WS_AUTH=false'),
        `local with the view overridden on, ENFORCE_WS_AUTH=false: refuses as the global node does (got ${String(localGuest.refused)})`);
    clearOverrides();
    setFlags(undefined, undefined);

    console.log(`\n${passed}/${run} checks passed.`);
    if (passed !== run) throw new Error(`${run - passed} check(s) failed`);
    console.log('⭐️ The node profile comes from NODE_PROFILE, and the node reports only what it does.');
}

main().then(() => process.exit(0)).catch(e => { console.error('❌ Test failed:', e); process.exit(1); });
