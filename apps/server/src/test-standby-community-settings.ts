/**
 * Test Suite: a standby keeps the community's own settings without applying them, and a take-over installs them (G5 of
 * scratch/global-node/DESIGN-standby-takeover-gaps-opus.md; config/community-settings.ts).
 *
 * Every node is its own process with its own data dir (takeover-test-harness.ts) serving its real HTTPS server; the admin
 * acts through it with an owner's key session. The standby pulls through its real puller (services/backup-puller.ts `pullNow`) from
 * the main server's real backup routes, through a door here that can serve the next copy it asks for from a payload the
 * main server signed; it takes over through the real routes and restarts itself. Nothing leaves this machine: the
 * directory the promoted server publishes to is a door here too.
 *
 *  1. The main server M sets its community up: a name, place and contacts, a currency display, thresholds, directory
 *     choices with its contact email ON, its phone and member count OFF and a service area, a pricing source and
 *     seasonality, a snapshot schedule, only its admins inviting (the door, config/door.ts), the known floor's
 *     confirmations switched off (on by default, so an 'off' row: config/known-floor.ts), and an accepted non-zero
 *     audit baseline (the test node's -9.82 kind).
 *  2. A standby S with settings of its own (its phone published, its email not) takes its first copy: it keeps M's
 *     record, and its own name, contacts, directory choices, thresholds, gateway and baseline stay its own.
 *  3. M changes its phone and stops publishing its health (a save of that one switch, which leaves the others as they
 *     were: before, it published the member count M had turned off), and sets its gateway (other origins
 *     for its web app, a switch, the request limit, and an admin IP allowlist of its own): the next delta brings the new
 *     record, applied to nothing. Neither the route nor a kept record takes a directory push interval the publisher's
 *     timer can't hold, or a snapshot interval the scheduler's can't (either would fire every millisecond), and a
 *     snapshot schedule row already held arms a timer that can.
 *  4. A standby S2 promoted by hand (its role changed in .env, no take-over) installs M's settings at its first boot as
 *     a main server, and its ledger audit holds the ledger to M's baseline; installed once: a later change on S2 stays.
 *     Before that, an install whose write of local-config.json fails (a full disk) stops with nothing of it applied or
 *     marked installed, so that first boot installs it.
 *  5. A record signed by M that names settings of one server (an old admin password's hash and two-factor secret, the
 *     replication token and main server, the role, the identity epoch, the web address, the importer's format, an avatar key, a profile switch, an
 *     admin IP allowlist) and a value the standby can't take: kept without any of them, and S's own settings unchanged.
 *  6. M is killed; S takes over with the recovery code. The preview no longer says the settings will be missing. After
 *     the restart every community setting is M's (the one with a value it couldn't take is S's own), and no setting of
 *     one server came from the record: no admin password came from it or the keys (the node has none); the replication token,
 *     pull interval, avatar key and importer format are S's; the main server and its token are gone; the identity epoch
 *     is the bundle's plus one; the admin IP allowlist is S's own.
 *  7. The promotion audit ran on M's baseline: "the ledger adds up" (before, S's own baseline: "does NOT add up").
 *  8. The directory publisher on the promoted server sends the community's name, area and contact email, and not its
 *     phone, member count or health, which the community had not published (S's own choice to publish its phone does
 *     not carry over to the community's phone); nothing of S's own name or contacts.
 *  9. A standby S3 with its own snapshots off, booted as index.ts boots (the snapshot scheduler armed once the take-over
 *     has resumed; a standby arms none), copies M, which takes one every 6 hours. Its take-over is cut off by a crash just before the
 *     community-settings step and finished at the next start (resumeTakeoverAtBoot), with no restart after: the promoted
 *     server's snapshot timer runs on M's schedule, not S3's (before, it kept S3's until it next restarted, while the
 *     Backup tab showed M's).
 *
 * Run:
 *   ENABLE_PEER_CONNECTORS=true BEANPOOL_DATA_DIR=$(mktemp -d) pnpm exec tsx src/test-standby-community-settings.ts
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { spawnNode, post, runNodeChild, serveCommands, inspectNode, holdDeadAddress, type NodeProc } from './takeover-test-harness.js';
import { pinMainServerForTests } from './standby-pin-test-helper.js';
import { signRequest, SIGNED_FOR_HEADER, signedForHost } from './signed-request-test-helper.js';

delete process.env.CF_RECORD_NAME;
delete process.env.NODE_PROFILE;
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // the nodes' own self-signed certificates

const SCRIPT = fileURLToPath(import.meta.url);

// ── The node processes' commands ───────────────────────────────────────────────────────────

/** No node reaches anything but this machine: a push to Expo is answered here, anything else refused and counted. */
function guardFetch(): { blocked: string[] } {
    const seen = { blocked: [] as string[] };
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: any, init?: any) => {
        const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
        if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return real(input, init);
        if (url.hostname === 'exp.host') return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        // The update check, 30 s after any node's start (routes/settings.ts), as the other standby suites answer it.
        if (url.hostname === 'api.github.com' && url.pathname.startsWith('/repos/beanpool-org/beanpool/')) return new Response('{}', { status: 404 });
        seen.blocked.push(url.hostname);
        throw new Error(`this suite reaches nothing off this machine (${url.hostname})`);
    }) as typeof fetch;
    return seen;
}

/** The settings as this server uses them, the record it keeps, and what it would tell the directory. */
async function readSettings() {
    const { db } = await import('./db/db.js');
    const { getLocalConfig } = await import('./config/local-config.js');
    const { getNodeConfig, getDirectoryInfo } = await import('./state-engine.js');
    // A server from before the record has no module for it: it keeps nothing.
    const settings: any = await import('./config/community-settings.js').catch(() => ({}));
    const rows = db.prepare('SELECT key, value FROM node_config ORDER BY key').all() as { key: string; value: string }[];
    return {
        localConfig: getLocalConfig(),
        rows: Object.fromEntries(rows.map((r) => [r.key, r.value])),
        blob: getNodeConfig(),
        kept: typeof settings.keptCommunitySettings === 'function' ? settings.keptCommunitySettings() : null,
        directory: getDirectoryInfo(),
    };
}

async function child(): Promise<void> {
    const fetches = guardFetch();
    await runNodeChild({
        ...serveCommands,
        'setup-primary': async (a: { replicationToken: string; genesis: string }) => {
            const { seedGenesisMember } = await import('./engine/members.js');
            const { setReplicationToken } = await import('./config/local-config.js');
            const { makeRecoveryCode, flushTakeoverChecks } = await import('./services/takeover-envelope.js');
            seedGenesisMember(a.genesis, 'Gwen');
            setReplicationToken(a.replicationToken);
            const made = await makeRecoveryCode();
            await flushTakeoverChecks();
            return { code: made.code };
        },
        'setup-standby': async (a: { primaryUrl: string; replicationToken: string; primaryPeerId: string }) => {
            const { addConnector } = await import('./connector-manager.js');
            const { updateLocalConfig } = await import('./config/local-config.js');
            pinMainServerForTests(`/ip4/127.0.0.1/tcp/4998/p2p/${a.primaryPeerId}`);
            updateLocalConfig({ backupPrimaryUrl: a.primaryUrl, backupReplicationToken: a.replicationToken });
            return true;
        },
        /**
         * A standby's settings of its own, as its operator set them: its name, place, contacts, gateway (its own admin IP
         * allowlist), thresholds, pull interval, a replication token for standbys of its own, and its directory choices.
         */
        'set-own': async (a: { name: string; callsign: string; email: string; allowlist: string[]; ownToken: string }) => {
            const { updateLocalConfig, setReplicationToken, DEFAULT_THRESHOLDS, DEFAULT_GATEWAY_CONFIG } = await import('./config/local-config.js');
            const { updateNodeConfig } = await import('./state-engine.js');
            updateLocalConfig({
                callsign: a.callsign, communityName: a.name, location: { lat: 51.5, lng: -0.12 }, contactEmail: a.email, contactPhone: '+44 20 7946 0000',
                gateway: { ...DEFAULT_GATEWAY_CONFIG, corsAllowedOrigins: ['https://standby.example'], adminIpAllowlist: a.allowlist },
                thresholds: { ...DEFAULT_THRESHOLDS, inactiveMemberDays: 20 }, backupPullSeconds: 30,
            });
            setReplicationToken(a.ownToken);
            updateNodeConfig({ serviceRadius: { lat: 51.5, lng: -0.12, radiusKm: 50 }, directoryPushIntervalHours: 24, publishContactPhone: true });
            return true;
        },
        /** A local-config.json field no route sets (the currency display), or a change after a promotion. */
        'set-local': async (a: { patch: Record<string, unknown> }) => {
            const { updateLocalConfig } = await import('./config/local-config.js');
            updateLocalConfig(a.patch as any);
            return true;
        },
        /** One pull of the kind the loop makes next, and the take-over envelope. */
        pull: async () => {
            const { pullNow, pullTakeoverEnvelopeNow } = await import('./services/backup-puller.js');
            const result = await pullNow();
            const envelope = await pullTakeoverEnvelopeNow();
            return { ...result, envelope };
        },
        settings: readSettings,
        /**
         * The install, with every write of local-config.json failing as on a full disk (saveLocalConfig logs it and
         * carries on): what it threw, and the settings after.
         */
        'install-with-a-failed-write': async () => {
            const { installCommunitySettings } = await import('./config/community-settings.js');
            const realWrite = fs.writeFileSync;
            (fs as any).writeFileSync = (file: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
                // local-config.json, or the temp file it is written to before the rename (write-file-atomic.ts).
                if (/local-config\.json(\.tmp-\d+-[0-9a-f]+)?$/.test(String(file))) throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
                return (realWrite as (...args: unknown[]) => void)(file, ...rest);
            };
            let threw: string | null = null;
            try {
                installCommunitySettings();
            } catch (e: any) {
                threw = e?.message || String(e);
            } finally {
                (fs as any).writeFileSync = realWrite;
            }
            return { threw, ...(await readSettings()) };
        },
        /** Which directory push intervals a kept record takes (config/community-settings.ts parseCommunitySettings). */
        'record-takes-interval': async (a: { values: unknown[] }) => {
            const { parseCommunitySettings } = await import('./config/community-settings.js');
            return a.values.map((v) => {
                const parsed = parseCommunitySettings({ localConfig: {}, nodeConfig: {}, directory: { directoryPushIntervalHours: v } });
                return !!parsed && 'directoryPushIntervalHours' in parsed.record.directory;
            });
        },
        /** Which snapshot intervals a kept record takes (config/community-settings.ts parseCommunitySettings). */
        'record-takes-snapshot-interval': async (a: { values: unknown[] }) => {
            const { parseCommunitySettings } = await import('./config/community-settings.js');
            return a.values.map((v) => {
                const row = JSON.stringify({ enabled: true, intervalHours: v, keep: 7 });
                const parsed = parseCommunitySettings({ localConfig: {}, nodeConfig: { autosnapshot_config: row }, directory: {} });
                return !!parsed && 'autosnapshot_config' in parsed.record.nodeConfig;
            });
        },
        /**
         * The delay the snapshot scheduler arms its timer with, from each schedule row given as the one this server holds
         * (a row written before the bound, or brought back by a restore). The server's own row is put back after.
         */
        'snapshot-timer-from-rows': async (a: { rows: string[] }) => {
            const { db } = await import('./db/db.js');
            const { restartScheduler } = await import('./services/snapshot-scheduler.js');
            const own = db.prepare("SELECT value FROM node_config WHERE key = 'autosnapshot_config'").get() as { value: string } | undefined;
            const put = (value: string) => db.prepare("INSERT INTO node_config (key, value) VALUES ('autosnapshot_config', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(value);
            const realSetInterval = globalThis.setInterval;
            const delays: number[] = [];
            try {
                // Recorded, never run: a timer Node can't hold would take a snapshot every millisecond.
                (globalThis as any).setInterval = (_fn: () => void, ms: number) => { delays.push(ms); return realSetInterval(() => {}, 60_000); };
                for (const row of a.rows) { put(row); restartScheduler(); }
            } finally {
                globalThis.setInterval = realSetInterval;
                if (own) put(own.value);
                else db.prepare("DELETE FROM node_config WHERE key = 'autosnapshot_config'").run();
                restartScheduler();
            }
            return delays;
        },
        /** How often this server's snapshot timer takes a snapshot now, in hours; null when none runs. */
        /** Who may invite as this server acts on it (config/door.ts), and whether `pubkey` may. Nothing on a server without it. */
        'door-now': async (a: { pubkey: string }) => {
            const door: any = await import('./config/door.js').catch(() => null);
            return door ? { door: door.getDoor(), may: door.mayInviteHere(a.pubkey) } : { door: null, may: null };
        },
        'snapshot-timer': async () => {
            const { armedSnapshotInterval } = await import('./services/snapshot-scheduler.js');
            return armedSnapshotInterval();
        },
        /** An old bug's drift, as a raw write, for the admin to accept as the audit baseline. `amount`: whole hundredths. */
        drift: async (a: { publicKey: string; amount: number }) => {
            const { db } = await import('./db/db.js');
            const { reconcileLedgerFromDb } = await import('./state-engine.js');
            db.prepare('UPDATE accounts SET balance_c = balance_c + ? WHERE public_key = ?').run(a.amount, a.publicKey);
            reconcileLedgerFromDb();
            return true;
        },
        /**
         * M's real copy, with its settings record carrying settings of one server at every level, a key named `__proto__`,
         * and a value no standby can take. Signed with M's own key: only the standby's check stands between it and them.
         */
        'forge-settings': async () => {
            const { exportSyncState, signSyncPayload } = await import('./state-engine.js');
            const { getPrivateKey } = await import('./p2p.js');
            const { peerIdFromPrivateKey } = await import('@libp2p/peer-id');
            const payload: any = await exportSyncState(peerIdFromPrivateKey(getPrivateKey()).toString());
            delete payload.signature;
            delete payload.publicKey;
            const rec = payload.communitySettings ?? { localConfig: {}, nodeConfig: {}, directory: {} };
            Object.assign(rec.localConfig, {
                adminHash: 'f'.repeat(128), salt: 'e'.repeat(64), isLocked: false, totpEnabled: true, totpSecret: 'EVILSECRET',
                backupPrimaryUrl: 'https://evil.example', backupReplicationToken: 'evil-token', backupPullSeconds: 5,
                replicationTokenHash: 'd'.repeat(128), replicationTokenSalt: 'c'.repeat(64), replicationTokenOnly: false,
                nodeRole: 'backup', identityEpoch: 99, identityReplaced: null, recoveryCode: null,
            });
            rec.localConfig.gateway = { ...(rec.localConfig.gateway ?? {}), adminIpAllowlist: ['0.0.0.0', '*'] };
            rec.localConfig.thresholds = { ...(rec.localConfig.thresholds ?? {}), notAThreshold: 7 };
            Object.defineProperty(rec.localConfig, '__proto__', { value: { isLocked: false, nodeRole: 'backup' }, enumerable: true });
            Object.assign(rec.nodeConfig, {
                publicAddress: JSON.stringify({ hostname: 'evil.example' }), replica_format: '0', 'nodeProfile.beans': 'false',
                avatarKeySecret: 'ab'.repeat(32), node_config: '{}', recovery_seal_cleared: 'evil',
                pricing_show_seasonality: 'maybe', // a value no standby can take
            });
            Object.assign(rec.directory, {
                publicAddress: { hostname: 'evil.example', tunnelToken: 'evil' }, ownerAddresses: ['evil.example'], registrarNames: [],
                lastDirectoryPush: '2000-01-01T00:00:00.000Z',
            });
            payload.communitySettings = rec;
            payload.generatedAt = new Date().toISOString();
            // As the main server serves a copy now: one page of one copy (routes/backup.ts sync-copy), signed with its key.
            return signSyncPayload((await import('./copy-test-support.js')).asOnePageCopy(payload) as any);
        },
        /** The ledger conservation audit (promotionSanityCheck), run now. */
        'ledger-audit': async () => {
            const { promotionSanityCheck } = await import('./state-engine.js');
            return promotionSanityCheck();
        },
        /** One push to the directory registry, as the publisher's timer makes it. */
        'directory-push': async () => {
            const { pushDirectoryNow } = await import('./services/directory-publisher.js');
            return pushDirectoryNow();
        },
        inspect: async () => inspectNode({}),
        checkpoint: async () => {
            const { db } = await import('./db/db.js');
            db.pragma('wal_checkpoint(TRUNCATE)');
            return true;
        },
        fetches: async () => fetches,
    });
}

// ── The orchestrator ───────────────────────────────────────────────────────────────────────

let testsRun = 0;
let testsPassed = 0;
function assert(cond: unknown, msg: string): void {
    testsRun++;
    if (cond) {
        testsPassed++;
        console.log(`✓ ${msg}`);
    } else {
        console.error(`✗ ${msg}`);
    }
}
function require_(cond: unknown, msg: string): void {
    assert(cond, msg);
    if (!cond) throw new Error(`cannot go on: ${msg}`);
}

interface Id { pk: string; priv: crypto.KeyObject; name: string }
function newId(name: string): Id {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return { pk: (publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex'), priv: privateKey, name };
}

interface Answer { status: number; body: any }

/**
 * A call to a node's real HTTPS server, signed by `as`, with an owner's admin credential headers in `admin`, or neither.
 * The node has no admin password: `admin` is an owner's key session the node makes.
 */
async function api(base: string, method: 'GET' | 'POST', route: string, opts: { as?: Id; admin?: Record<string, string>; body?: unknown } = {}): Promise<Answer> {
    const raw = method === 'GET' ? '' : JSON.stringify(opts.body ?? {});
    const headers: Record<string, string> = {};
    if (opts.as) {
        const ts = Date.now();
        const nonce = crypto.randomBytes(16).toString('hex');
        headers['X-Public-Key'] = opts.as.pk;
        headers['X-Signature'] = signRequest(opts.as.priv, { method, path: route.split('?')[0], timestamp: ts, nonce, body: raw });
        headers[SIGNED_FOR_HEADER] = signedForHost();
        headers['X-Timestamp'] = String(ts);
        headers['X-Nonce'] = nonce;
    }
    if (opts.admin) Object.assign(headers, opts.admin);
    if (method !== 'GET') headers['Content-Type'] = 'application/json';
    const res = await fetch(`${base}${route}`, { method, headers, body: method === 'GET' ? undefined : raw });
    const text = await res.text();
    let body: any = text;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body };
}

const brief = (a: Answer) => `${a.status} ${JSON.stringify(a.body)?.slice(0, 160)}`;
function built(what: string, a: Answer): any {
    require_(a.status >= 200 && a.status < 300, `M: ${what} (${brief(a)})`);
    return a.body;
}
const j = (v: unknown) => JSON.stringify(v ?? null);

/**
 * The main server as its standbys reach it: every request passed to its real backup routes, except that a step can have
 * the next copy a standby asks for answered with a payload M signed. The standby's own puller fetches, checks, imports it.
 */
interface MainServerDoor { url: string; next: (body: unknown) => void; waiting: () => number; close: () => Promise<void> }
async function mainServerDoor(target: string): Promise<MainServerDoor> {
    const queued: unknown[] = [];
    const server = http.createServer((req, res) => {
        void (async () => {
            try {
                if (req.url?.startsWith('/api/local/admin/sync-') && queued.length > 0) {
                    res.writeHead(200, { 'Content-Type': 'application/json', 'X-Node-Role': 'primary' });
                    res.end(JSON.stringify(queued.shift()));
                    return;
                }
                const chunks: Buffer[] = [];
                for await (const c of req) chunks.push(c as Buffer);
                const headers: Record<string, string> = {};
                for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string' && (k.startsWith('x-') || k === 'content-type')) headers[k] = v;
                const r = await fetch(target + req.url, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
                const out: Record<string, string> = { 'Content-Type': r.headers.get('content-type') ?? 'application/json' };
                const role = r.headers.get('x-node-role');
                if (role) out['X-Node-Role'] = role;
                res.writeHead(r.status, out);
                res.end(Buffer.from(await r.arrayBuffer()));
            } catch (e: any) {
                res.writeHead(502);
                res.end(String(e?.message || e));
            }
        })();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    return {
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        next: (body) => { queued.push(body); },
        waiting: () => queued.length,
        close: () => new Promise<void>((r) => server.close(() => r())),
    };
}

/** The public directory registry, on this machine: every body the promoted server sends it. */
async function directoryRegistry(): Promise<{ url: string; bodies: any[]; close: () => Promise<void> }> {
    const bodies: any[] = [];
    const server = http.createServer((req, res) => {
        void (async () => {
            const chunks: Buffer[] = [];
            for await (const c of req) chunks.push(c as Buffer);
            try { bodies.push(JSON.parse(Buffer.concat(chunks).toString('utf-8'))); } catch { bodies.push(null); }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end('{"ok":true}');
        })();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    return {
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/directory-register`,
        bodies,
        close: () => new Promise<void>((r) => server.close(() => r())),
    };
}

type Settings = { localConfig: any; rows: Record<string, string>; blob: any; kept: any; directory: any };

const LOCAL = ['callsign', 'communityName', 'location', 'contactEmail', 'contactPhone', 'currencyType', 'currencyValue', 'thresholds'] as const;
// The community's node_config rows, as config/community-settings.ts COMMUNITY_NODE_CONFIG_KEYS lists them: voucher_budget and
// member_gift are the vouchers' two (engine/vouchers.ts; amend2 §3: "both in COMMUNITY_NODE_CONFIG_KEYS so every copy carries them").
const ROWS = ['ledger_audit_baseline', 'ledger_audit_rebaseline_note', 'pricing_data_source', 'pricing_show_seasonality', 'autosnapshot_config', 'door', 'names_two_admins', 'confirmation', 'known_floor', 'credit_cap', 'voucher_budget', 'member_gift', 'health_debt_line_pct', 'health_quiet_days', 'startCommunityUrl', 'directory_promise', 'recovery_copies', 'balance_rule_from', 'removal_decider', 'core_settings_lock', 'contact_copies', 'community_welcome', 'gift_reminder', 'block_notices'] as const;
const BLOB = ['serviceRadius', 'publishLocation', 'publishMembers', 'publishContactEmail', 'publishContactPhone', 'publishHealth', 'publishListingsFromHere', 'directoryPushIntervalHours', 'areaName'] as const;
/** The gateway without its admin IP allowlist: the community's part of it. */
const communityGateway = (g: any) => (g ? Object.fromEntries(Object.entries(g).filter(([k]) => k !== 'adminIpAllowlist')) : null);

/** Every community setting, as a server uses it, keyed by where it lives. */
function communitySettings(s: Settings): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const f of LOCAL) out[`local-config.${f}`] = s.localConfig[f] ?? null;
    out['local-config.gateway'] = communityGateway(s.localConfig.gateway);
    for (const k of ROWS) out[`node_config.${k}`] = s.rows[k] ?? null;
    for (const f of BLOB) out[`node_config.node_config.${f}`] = s.blob[f] ?? null;
    return out;
}

/** The settings where two servers differ (`only`: just these), as "where: a, b". */
function differing(a: Record<string, unknown>, b: Record<string, unknown>, only?: string[]): string[] {
    return Object.keys(a).filter((k) => (!only || only.includes(k)) && j(a[k]) !== j(b[k])).map((k) => `${k}: ${j(a[k])} vs ${j(b[k])}`);
}
const first = (xs: string[]) => (xs.length === 0 ? 'none' : `${xs.length}: ${xs.slice(0, 5).join(' | ')}`);

async function main(): Promise<void> {
    const root = process.env.BEANPOOL_DATA_DIR;
    if (!root) throw new Error('Set BEANPOOL_DATA_DIR to a throwaway directory');
    const dir = (n: string) => path.join(root, n);
    const nodes: NodeProc[] = [];
    const closers: (() => Promise<void>)[] = [];
    const started = Date.now();
    const replicationToken = crypto.randomBytes(32).toString('hex');
    const env = (role: string, extra: Record<string, string> = {}) => ({
        NODE_ROLE: role, NODE_ENV: 'test', BACKUP_RECONCILE_EVERY_MS: '86400000', ...extra,
    });
    const gwen = newId('Gwen');
    const [ann, bo] = ['Ann', 'Bo'].map(newId);
    const refused: string[] = [];

    try {
        // ── 1. M sets its community up ──
        console.log('\n— 1. the main server sets its community up —');
        // Every main server's first directory push, 30 s after its start (services/directory-publisher.ts), goes to a registry
        // on this machine: a standby's copies take a restart each now, so the suite runs past it. A standby keeps the real
        // address, so one that pushed would still be counted below.
        const quiet = await directoryRegistry();
        closers.push(quiet.close);
        const asMain = { DIRECTORY_REGISTRY_URL: quiet.url };
        const main = await spawnNode(SCRIPT, dir('main'), env('primary', asMain));
        nodes.push(main);
        const setup = await main.send('setup-primary', { replicationToken, genesis: gwen.pk });
        const m = `https://localhost:${await main.send('serve')}`;
        // M's Settings calls go under an owner's key session M makes (takeover-test-harness.ts owner-session), as an owner
        // signs in.
        const mOwner: Record<string, string> = await main.send('owner-session');
        const A = (route: string, body: unknown) => api(m, 'POST', route, { admin: mOwner, body });
        for (const who of [ann, bo]) {
            const inv = built(`Gwen makes an invite for ${who.name}`, await api(m, 'POST', '/api/invite/generate', { as: gwen, body: { publicKey: gwen.pk } }));
            built(`${who.name} joins with it`, await api(m, 'POST', '/api/invite/redeem', { as: who, body: { code: inv.invite?.code ?? inv.code, publicKey: who.pk, callsign: who.name } }));
        }
        built('the community names itself, its place and its contacts', await A('/api/local/update-identity', {
            callsign: 'riverbend', communityName: 'Riverbend Commons', lat: -33.71, lng: 151.1, contactEmail: 'hello@riverbend.example', contactPhone: '+61 2 5550 0101',
        }));
        built('it publishes its contact email, keeps its phone and member count out of the directory, and draws its service area and names it', await A('/api/local/admin/node/config', {
            publishContactEmail: true, publishMembers: false, serviceRadius: { lat: -33.71, lng: 151.1, radiusKm: 9 }, directoryPushIntervalHours: 6,
            areaName: 'Riverbend and around',
        }));
        built('it sets its own thresholds', await A('/api/admin/thresholds', { inactiveMemberDays: 45, washTradingMinTxns: 6 }));
        built('its pricing guide reads every linked community, without seasons', await A('/api/pricing-guide/admin/config', { dataSource: 'federation', showSeasonality: false }));
        // Keeping fewer than the default 7 asks the owner's fresh proof (#1984 confirmation N-2): Manage on the phone, just now.
        built('its snapshot schedule: one every 6 hours', await api(m, 'POST', '/api/local/admin/snapshots/config', { admin: await main.send('owner-phone-session'), body: { enabled: true, intervalHours: 6, keep: 3 } }));
        built('only its admins invite (the owner, under How this community works)', await A('/api/local/admin/community-shape', { changes: { join: 'admins' } }));
        built("its owner switches the known floor's confirmations off", await A('/api/local/admin/community-shape', { changes: { knownFloor: { on: false } } }));
        // The vouchers' two settings, in whole hundredths: a budget of 1,500 Beans for each new voucher, and a member's
        // credit-line gift of up to 20 Beans (the deciding review of #3033: a standby's checks still wanted whole Beans,
        // so a take-over installed the defaults, 1,000 and 100, the most generous gift).
        built("its owner sets each new voucher's budget to 1,500 Beans and a member's gift to up to 20", await A('/api/local/admin/community-shape', {
            changes: { voucherBudget: 150000, memberGift: 2000 } }));
        // Core settings (config/core-settings.ts, slice C1): confirmed and locked, which its place, set above, allows.
        built('its owner confirms and locks the core settings', await A('/api/local/admin/community-shape', { lock: true }));
        // The listing promise's two ticks and a closing day (mothership A2, engine/directory-promise.ts): the community's word.
        built('its owners make the listing promise and say when it closes', await A('/api/local/admin/directory/promise', {
            reports: true, notice: true, closingOn: new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10) }));
        // The welcome for new members (config/community-welcome.ts, onboarding S6): the owners' words, members only.
        built('its owner writes a welcome for new members', await A('/api/local/admin/community-welcome', { welcome: 'Welcome to Riverbend.\nMarket day is Saturday.' }));
        await main.send('set-local', { patch: { currencyType: 'text', currencyValue: 'Seeds' } });
        // 0.1 Beans is 10 hundredths: the ledger and its baseline are whole hundredths now.
        built('an old bug left 0.1 Beans of drift', { status: (await main.send('drift', { publicKey: gwen.pk, amount: 10 })) ? 200 : 500, body: {} });
        built('the admin accepts it as the audit baseline', await A('/api/local/admin/ledger-rebaseline', { reason: 'Drift from an old bug, checked by hand' }));
        let mSettings: Settings = await main.send('settings');
        require_(mSettings.rows.door === 'admins', `M: only its admins invite (door ${j(mSettings.rows.door)})`);
        require_(mSettings.rows.confirmation === 'off', `M: the dial is switched off, an 'off' row (${j(mSettings.rows.confirmation)})`);
        require_(typeof mSettings.rows.core_settings_lock === 'string' && JSON.parse(mSettings.rows.core_settings_lock).at,
            `M: its core settings are confirmed and locked (${j(mSettings.rows.core_settings_lock)})`);
        require_(mSettings.rows.ledger_audit_baseline === '10',
            `M: its accepted baseline is 0.1 Beans, the integer text 10 (${mSettings.rows.ledger_audit_baseline})`);
        require_(mSettings.rows.voucher_budget === '150000' && mSettings.rows.member_gift === '2000',
            `M: the voucher budget and the member gift are stored as hundredths (${j({ budget: mSettings.rows.voucher_budget, gift: mSettings.rows.member_gift })})`);

        // ── 2. S, with settings of its own, and its first copy ──
        console.log('\n— 2. a standby with settings of its own takes its first copy —');
        fs.mkdirSync(dir('standby'), { recursive: true });
        fs.copyFileSync(path.join(dir('main'), 'genesis.json'), path.join(dir('standby'), 'genesis.json'));
        let standby = await spawnNode(SCRIPT, dir('standby'), env('backup'));
        nodes.push(standby);
        const door = await mainServerDoor(main.base);
        closers.push(door.close);
        await standby.send('setup-standby', { primaryUrl: door.url, replicationToken, primaryPeerId: main.ready.peerId });
        await standby.send('set-own', {
            name: 'Standby Seven', callsign: 'standby-7', email: 'ops@standby.example', allowlist: ['198.51.100.9'], ownToken: crypto.randomBytes(32).toString('hex'),
        });
        const sOwn: Settings = await standby.send('settings');
        const sOwnCommunity = communitySettings(sOwn);
        const mCommunity1 = communitySettings(mSettings);
        assert(differing(mCommunity1, sOwnCommunity).length >= 15,
            `S's own settings differ from M's in nearly every field, so each one below means something (${first(differing(mCommunity1, sOwnCommunity))})`);
        const firstPull = await standby.send('pull');
        require_(firstPull.ok === true, `S's first copy lands (${firstPull.ok ? 'imported' : firstPull.error})`);
        let sNow: Settings = await standby.send('settings');
        assert(differing(sOwnCommunity, communitySettings(sNow)).length === 0,
            `while a standby, S keeps its own name, place, contacts, currency, thresholds, gateway, directory choices, baseline, pricing and snapshots (changed: ${first(differing(sOwnCommunity, communitySettings(sNow)))})`);
        assert(sNow.directory?.contactPhone === '+44 20 7946 0000' && sNow.directory?.contactEmail === null && sNow.directory?.name === 'Standby Seven',
            `what S would tell the directory is still its own: its name and phone, not its email (${j({ name: sNow.directory?.name, phone: sNow.directory?.contactPhone, email: sNow.directory?.contactEmail })})`);
        const kept1 = sNow.kept;
        assert(kept1 && kept1.installedAt === null && kept1.record?.localConfig?.communityName === 'Riverbend Commons'
            && kept1.record?.directory?.publishContactEmail === true && kept1.record?.directory?.publishContactPhone === false
            && kept1.record?.nodeConfig?.ledger_audit_baseline === mSettings.rows.ledger_audit_baseline,
            `S keeps M's record, not installed: its name, its choice to publish its email and not its phone, its baseline (${j(kept1 && { installedAt: kept1.installedAt, name: kept1.record?.localConfig?.communityName, email: kept1.record?.directory?.publishContactEmail, phone: kept1.record?.directory?.publishContactPhone, baseline: kept1.record?.nodeConfig?.ledger_audit_baseline })})`);
        assert(kept1?.record?.nodeConfig?.community_welcome === 'Welcome to Riverbend.\nMarket day is Saturday.' && sNow.rows.community_welcome === undefined,
            `the record S keeps has M's welcome for new members, and S has none of its own until it is promoted (${j({ kept: kept1?.record?.nodeConfig?.community_welcome ?? null, own: sNow.rows.community_welcome ?? null })})`);
        assert(kept1?.record?.nodeConfig?.door === 'admins' && sNow.rows.door === undefined,
            `the record S keeps says only admins invite, and S's own door is its own until it is promoted (${j({ kept: kept1?.record?.nodeConfig?.door, own: sNow.rows.door ?? null })})`);
        assert(kept1?.record?.nodeConfig?.confirmation === 'off' && sNow.rows.confirmation === undefined,
            `the record S keeps has M's 'off' row for the dial, and S's own dial is its own until it is promoted (${j({ kept: kept1?.record?.nodeConfig?.confirmation, own: sNow.rows.confirmation ?? null })})`);
        assert(kept1?.record?.nodeConfig?.voucher_budget === '150000' && kept1?.record?.nodeConfig?.member_gift === '2000'
            && sNow.rows.voucher_budget === undefined && sNow.rows.member_gift === undefined,
            `the record S keeps has M's voucher budget and member gift, in hundredths, and S's own are its own until it is promoted (${j({ kept: { budget: kept1?.record?.nodeConfig?.voucher_budget ?? null, gift: kept1?.record?.nodeConfig?.member_gift ?? null }, own: { budget: sNow.rows.voucher_budget ?? null, gift: sNow.rows.member_gift ?? null } })})`);

        // ── 3. M changes its settings; a delta brings them ──
        console.log('\n— 3. the main server changes its settings; a delta brings them —');
        built('M changes its phone number', await A('/api/local/update-identity', { contactPhone: '+61 2 5550 0199' }));
        built('and stops publishing its health', await A('/api/local/admin/node/config', { publishHealth: false }));
        // The publisher's timer can't wait longer than 2^31 - 1 ms (596 hours). Longer, below zero, or a fraction of an hour
        // that rounds to nothing, and Node fires it every millisecond: a flood on the directory registry every community
        // shares. The schedule is whole hours from 1: its 0, Never, is Listed off under How this community works (S3).
        for (const every of [0, -1, 0.0001, 597, 24 * 366, '12']) {
            const bad = await A('/api/local/admin/node/config', { directoryPushIntervalHours: every });
            assert(bad.status === 400, `the route refuses a directory push interval of ${j(every)} hours (${brief(bad)})`);
        }
        // The snapshot scheduler's timer is the same kind: past 596 hours, or an interval that rounds to nothing, a
        // VACUUM INTO every millisecond until the disk is full. The Backup tab sends 6 to 48.
        for (const every of [0, -1, 0.5, 597, 24 * 30, 24 * 366, '12']) {
            const bad = await A('/api/local/admin/snapshots/config', { intervalHours: every });
            assert(bad.status === 400, `the route refuses a snapshot interval of ${j(every)} hours (${brief(bad)})`);
        }
        const mSchedule = (await main.send('settings')).rows.autosnapshot_config;
        assert(JSON.parse(mSchedule ?? '{}').intervalHours === 6, `M's snapshot schedule is still every 6 hours (${mSchedule})`);
        // The last admin call on M's HTTPS server: its admin IP allowlist names an address this machine is not, and this
        // machine's own (a list that would shut out the caller is refused: amendment 1 to design case 18). The gateway is
        // an owner's with the fresh proof: Manage on the phone, pressed just now.
        built('it sets its gateway: another origin for its web app, its web app served, a request limit, an admin IP allowlist', await api(m, 'POST', '/api/local/admin/gateway', {
            admin: await main.send('owner-phone-session'),
            body: {
                corsAllowedOrigins: ['https://app.riverbend.example'], features: { servePwa: true }, rateLimiting: { enabled: true, maxRequestsPerMinute: 300 },
                adminIpAllowlist: ['203.0.113.7', '127.0.0.1'],
            },
        }));
        mSettings = await main.send('settings');
        const mCommunity = communitySettings(mSettings);
        require_(mSettings.localConfig.gateway?.adminIpAllowlist?.[0] === '203.0.113.7' && mSettings.blob.publishHealth === false,
            `M: its gateway and its health choice are set (${j({ gateway: mSettings.localConfig.gateway, publishHealth: mSettings.blob.publishHealth })})`);
        // Before, the route passed the fields a request left out on as undefined, the stored object dropped them, and each
        // switch read unset as "publish": this save published M's member count and dropped its service area.
        assert(mSettings.blob.publishContactEmail === true && mSettings.blob.publishContactPhone === false && mSettings.blob.publishMembers === false
            && mSettings.blob.serviceRadius?.radiusKm === 9 && mSettings.blob.directoryPushIntervalHours === 6,
            `a save that changes one directory switch leaves the others as the community set them (${j({ email: mSettings.blob.publishContactEmail, phone: mSettings.blob.publishContactPhone, members: mSettings.blob.publishMembers, radius: mSettings.blob.serviceRadius, every: mSettings.blob.directoryPushIntervalHours })})`);
        const delta = await standby.send('pull');
        require_(delta.ok === true, `the delta lands (${delta.ok ? 'imported' : delta.error})`);
        sNow = await standby.send('settings');
        assert(differing(sOwnCommunity, communitySettings(sNow)).length === 0 && j(sNow.localConfig.gateway?.adminIpAllowlist) === j(['198.51.100.9']),
            `still S's own after the delta (changed: ${first(differing(sOwnCommunity, communitySettings(sNow)))}; its allowlist ${j(sNow.localConfig.gateway?.adminIpAllowlist)})`);
        assert(sNow.kept?.record?.localConfig?.contactPhone === '+61 2 5550 0199' && sNow.kept?.record?.directory?.publishHealth === false
            && sNow.kept?.record?.localConfig?.gateway?.corsAllowedOrigins?.[0] === 'https://app.riverbend.example'
            && !('adminIpAllowlist' in (sNow.kept?.record?.localConfig?.gateway ?? {})),
            `the kept record is M's new one, its gateway without M's admin IP allowlist (${j(sNow.kept?.record?.localConfig?.gateway)})`);
        const takes = await standby.send('record-takes-interval', { values: [0, 1, 24, 596, -1, 0.0001, 597, 24 * 366, '12'] });
        assert(j(takes) === j([true, true, true, true, false, false, false, false, false]),
            `a kept record takes the push intervals the route does, the old Never too (a main server from before S3 sends it, and the install carries it over: test-shape-upgrade.ts), and none the publisher's timer can't hold (${j(takes)})`);
        const takesSchedule = await standby.send('record-takes-snapshot-interval', { values: [1, 24, 596, 0, -1, 0.5, 597, 24 * 30, 24 * 366, '12'] });
        assert(j(takesSchedule) === j([true, true, true, false, false, false, false, false, false, false]),
            `a kept record takes the snapshot intervals the route does, and none the scheduler's timer can't hold (${j(takesSchedule)})`);
        // On M: a standby arms no snapshot timer at all (services/snapshot-scheduler.ts, data-at-rest report F3).
        const armed = await main.send('snapshot-timer-from-rows', {
            rows: [{ enabled: true, intervalHours: 24 * 30, keep: 7 }, { enabled: true, intervalHours: 0.3, keep: 7 }].map((r) => JSON.stringify(r)),
        });
        assert(armed.length === 2 && armed.every((ms: number) => ms >= 3_600_000 && ms <= 2 ** 31 - 1),
            `a schedule row already held (from before the bound, or a restore) arms a timer Node can hold, 1 to 596 hours (${j(armed)} ms)`);

        // ── 4. A standby promoted by hand ──
        console.log('\n— 4. a standby promoted by hand installs the settings at its first boot as a main server —');
        fs.mkdirSync(dir('standby2'), { recursive: true });
        fs.copyFileSync(path.join(dir('main'), 'genesis.json'), path.join(dir('standby2'), 'genesis.json'));
        let standby2 = await spawnNode(SCRIPT, dir('standby2'), env('backup'));
        nodes.push(standby2);
        await standby2.send('setup-standby', { primaryUrl: main.base, replicationToken, primaryPeerId: main.ready.peerId });
        await standby2.send('set-own', {
            name: 'Standby Two', callsign: 'standby-2', email: 'ops2@standby.example', allowlist: ['192.0.2.44'], ownToken: crypto.randomBytes(32).toString('hex'),
        });
        const s2Own = communitySettings(await standby2.send('settings'));
        const s2Pull = await standby2.send('pull');
        require_(s2Pull.ok === true, `S2's first copy lands (${s2Pull.ok ? 'imported' : s2Pull.error})`);
        assert(differing(s2Own, communitySettings(await standby2.send('settings'))).length === 0, 'S2 keeps its own settings while a standby');
        // saveLocalConfig logs a failed write and carries on. An install that went on would mark the record installed over
        // a file that doesn't hold it: never installed again, and a take-over's step would say it was.
        const failed = await standby2.send('install-with-a-failed-write');
        assert(failed.threw && failed.kept?.installedAt === null && differing(s2Own, communitySettings(failed)).length === 0,
            `an install whose write of local-config.json fails (a full disk) stops: not marked installed, nothing of it applied (${j({ threw: failed.threw, installedAt: failed.kept?.installedAt, applied: first(differing(s2Own, communitySettings(failed))) })})`);
        await standby2.send('checkpoint');
        await standby2.kill('SIGTERM');
        standby2 = await spawnNode(SCRIPT, dir('standby2'), env('primary', asMain));
        nodes.push(standby2);
        require_(standby2.ready.role === 'primary', `S2 starts as a main server, with no take-over (${standby2.ready.role})`);
        let s2: Settings = await standby2.send('settings');
        assert(differing(mCommunity, communitySettings(s2)).length === 0,
            `every community setting is M's (differing: ${first(differing(mCommunity, communitySettings(s2)))})`);
        const s2Door = await standby2.send('door-now', { pubkey: ann.pk });
        assert(s2.rows.door === 'admins' && s2Door.door === 'admins' && s2Door.may === false,
            `promoted by hand, S2 keeps the community's door: only admins invite, so Ann, a member, may not (${j({ row: s2.rows.door, now: s2Door })})`);
        assert(s2.rows.core_settings_lock === mSettings.rows.core_settings_lock,
            `promoted by hand, S2 is locked as M was: its core settings ask an owner's proof from its first boot (${j(s2.rows.core_settings_lock)})`);
        assert(j(s2.localConfig.gateway?.adminIpAllowlist) === j(['192.0.2.44']) && s2.kept?.installedAt,
            `S2 keeps its own admin IP allowlist, and the record says when it was installed (${j({ allowlist: s2.localConfig.gateway?.adminIpAllowlist, installedAt: s2.kept?.installedAt })})`);
        const s2Audit = await standby2.send('ledger-audit');
        assert(s2Audit.ok === true && s2Audit.baseline === 10 && s2Audit.drift === 0,
            `its ledger audit holds the ledger to M's accepted baseline: it adds up (${j(s2Audit)})`);
        await standby2.send('set-local', { patch: { communityName: 'Renamed After Promotion' } });
        await standby2.send('checkpoint');
        await standby2.kill('SIGTERM');
        standby2 = await spawnNode(SCRIPT, dir('standby2'), env('primary', asMain));
        nodes.push(standby2);
        s2 = await standby2.send('settings');
        assert(s2.localConfig.communityName === 'Renamed After Promotion',
            `installed once: a change made after the promotion stays across the next start (${j(s2.localConfig.communityName)})`);
        refused.push(...(await standby2.send('fetches')).blocked);
        await standby2.kill('SIGTERM');

        // ── 5. A record naming settings of one server ──
        console.log('\n— 5. a record signed by the main server that names settings of one server —');
        const sBefore: Settings = await standby.send('settings');
        door.next(await main.send('forge-settings'));
        const forged = await standby.send('pull');
        require_(forged.ok === true && door.waiting() === 0, `the forged copy is served and lands (${forged.ok ? 'imported' : forged.error})`);
        sNow = await standby.send('settings');
        const rec = sNow.kept?.record ?? {};
        const sections: [string, string[]][] = [
            ['localConfig', [...LOCAL, 'gateway']], ['nodeConfig', [...ROWS]], ['directory', [...BLOB]],
        ];
        const foreign = sections.flatMap(([name, allowed]) => Object.keys(rec[name] ?? {}).filter((k) => !allowed.includes(k)).map((k) => `${name}.${k}`));
        assert(sNow.kept && foreign.length === 0 && !('adminIpAllowlist' in (rec.localConfig?.gateway ?? {})) && !('notAThreshold' in (rec.localConfig?.thresholds ?? {})),
            `S keeps the record without one setting of one server in it, at any level (foreign: ${foreign.join(', ') || 'none'}; gateway ${j(rec.localConfig?.gateway)})`);
        assert(sNow.kept && !('pricing_show_seasonality' in (rec.nodeConfig ?? {})) && rec.localConfig?.communityName === 'Riverbend Commons',
            `a value it can't take is left out, and the rest is kept (${j(rec.nodeConfig)})`);
        const perServer = (s: Settings) => ({
            adminHash: s.localConfig.adminHash, salt: s.localConfig.salt, isLocked: s.localConfig.isLocked, totpEnabled: s.localConfig.totpEnabled ?? null,
            backupPrimaryUrl: s.localConfig.backupPrimaryUrl, backupReplicationToken: s.localConfig.backupReplicationToken, backupPullSeconds: s.localConfig.backupPullSeconds,
            replicationTokenHash: s.localConfig.replicationTokenHash, nodeRole: s.localConfig.nodeRole ?? null, identityEpoch: s.localConfig.identityEpoch ?? null,
            publicAddress: s.blob.publicAddress ?? null, ownerAddresses: s.blob.ownerAddresses ?? null, replica_format: s.rows.replica_format ?? null,
            avatarKeySecret: s.rows.avatarKeySecret ?? null, profileBeans: s.rows['nodeProfile.beans'] ?? null, sealCleared: s.rows.recovery_seal_cleared ?? null,
            allowlist: s.localConfig.gateway?.adminIpAllowlist ?? null,
        });
        assert(j(perServer(sBefore)) === j(perServer(sNow)) && differing(sOwnCommunity, communitySettings(sNow)).length === 0,
            `and S's own settings, of one server and of the community, are as they were (${j(perServer(sNow)).slice(0, 200)})`);

        // ── 9, before M is killed: a standby with its own snapshots off copies it ──
        console.log('\n— 9 (while the main server is up): a standby with its own snapshots off copies it —');
        fs.mkdirSync(dir('standby3'), { recursive: true });
        fs.copyFileSync(path.join(dir('main'), 'genesis.json'), path.join(dir('standby3'), 'genesis.json'));
        // Booted as index.ts boots: the take-over resumed, then the snapshot scheduler armed for the role. Its
        // take-over is killed the moment the step before community-settings is recorded, as a power cut would.
        const s3Env = env('backup', { BEANPOOL_TEST_SNAPSHOT_SCHEDULER: '1', BEANPOOL_TEST_TAKEOVER_CRASH_AFTER: 'open-door' });
        let standby3 = await spawnNode(SCRIPT, dir('standby3'), s3Env);
        nodes.push(standby3);
        await standby3.send('setup-standby', { primaryUrl: main.base, replicationToken, primaryPeerId: main.ready.peerId });
        // Step 7c: S3's admin calls go under an owner's key session S3 makes (in memory, so it holds until S3 restarts).
        const s3Owner: Record<string, string> = await standby3.send('owner-session');
        // Turning them off asks the owner's fresh proof (#1984 confirmation N-2): Manage on the phone, just now.
        const s3Off = await post(standby3.base, '/api/local/admin/snapshots/config', { enabled: false, intervalHours: 12 }, await standby3.send('owner-phone-session'));
        require_(s3Off.status === 200 && s3Off.body?.config?.enabled === false, `S3 turns its own snapshots off (${s3Off.status} ${j(s3Off.body)})`);
        const s3Pull = await standby3.send('pull');
        require_(s3Pull.ok === true && s3Pull.envelope === 'stored', `S3's copy lands, with the locked keys (${s3Pull.ok ? `imported; keys ${s3Pull.envelope}` : s3Pull.error})`);
        const s3Kept = JSON.parse((await standby3.send('settings')).kept?.record?.nodeConfig?.autosnapshot_config ?? '{}');
        const s3Timer = await standby3.send('snapshot-timer');
        assert(s3Timer === null && s3Kept.enabled === true && s3Kept.intervalHours === 6,
            `while a standby, S3 takes no snapshots (none does, and its own are off), and keeps M's schedule, one every 6 hours (${j({ timer: s3Timer, kept: s3Kept })})`);
        refused.push(...(await standby3.send('fetches')).blocked);

        // ── 6. The take-over ──
        console.log('\n— 6. the main server is killed; the standby takes over with the recovery code —');
        refused.push(...(await main.send('fetches')).blocked);
        await main.kill('SIGKILL');
        // Its address stays dead to the end: S, promoted here, must not be given its port, or S3, which still copies the main
        // server, would find a take-over there and refuse in 9 (takeover-test-harness.ts holdDeadAddress).
        await holdDeadAddress(main);
        const registry = await directoryRegistry();
        closers.push(registry.close);
        // Step 7c: the take-over goes under an owner's key session the standby makes (takeover-test-harness.ts owner-session).
        const standbyOwner: Record<string, string> = await standby.send('owner-session');
        const opened = await post(standby.base, '/api/local/admin/takeover/open', { code: setup.code }, standbyOwner);
        require_(opened.status === 200 && opened.body.success, `the code opens the keys (${opened.status} ${JSON.stringify(opened.body).slice(0, 160)})`);
        const missing: string[] = opened.body.preview.missing ?? [];
        assert(!missing.some((line) => /settings/i.test(line) && !/notification settings/.test(line)),
            `the preview no longer says the community's settings will be missing (${j(missing)})`);
        refused.push(...(await standby.send('fetches')).blocked);
        const confirmed = await post(standby.base, '/api/local/admin/takeover/confirm', { sessionId: opened.body.preview.sessionId, confirm: true }, standbyOwner);
        require_(confirmed.status === 200, `confirm (${confirmed.status})`);
        require_(await standby.exited === 0, 'the standby restarts itself');
        standby = await spawnNode(SCRIPT, dir('standby'), env('backup', { DIRECTORY_REGISTRY_URL: registry.url }));
        nodes.push(standby);
        require_(standby.ready.role === 'primary' && standby.ready.peerId === main.ready.peerId && standby.ready.auditRan === true,
            `promoted: the main server's PeerId, and its audit ran (${j({ role: standby.ready.role, audit: standby.ready.auditRan })})`);
        const sAfter: Settings = await standby.send('settings');
        const expected = { ...mCommunity, 'node_config.pricing_show_seasonality': sOwnCommunity['node_config.pricing_show_seasonality'] };
        assert(differing(expected, communitySettings(sAfter)).length === 0,
            `every community setting is M's; the one the record carried a value S couldn't take is S's own (differing: ${first(differing(expected, communitySettings(sAfter)))})`);
        assert(sAfter.rows.voucher_budget === '150000' && sAfter.rows.member_gift === '2000',
            `taken over, S keeps the community's voucher budget (1,500 Beans) and member gift (up to 20), not the defaults (${j({ budget: sAfter.rows.voucher_budget ?? null, gift: sAfter.rows.member_gift ?? null })})`);
        const sDoor = await standby.send('door-now', { pubkey: ann.pk });
        assert(sAfter.rows.door === 'admins' && sDoor.door === 'admins' && sDoor.may === false,
            `taken over, S keeps the community's door: only admins invite, so Ann, a member, may not (${j({ row: sAfter.rows.door, now: sDoor })})`);
        assert(sAfter.blob.publishContactPhone === false && sAfter.blob.publishMembers === false && sAfter.blob.publishHealth === false,
            `a community that didn't publish its phone, member count or health still doesn't, though S had its own phone published (${j({ phone: sAfter.blob.publishContactPhone, members: sAfter.blob.publishMembers, health: sAfter.blob.publishHealth })})`);
        assert(sAfter.blob.publishContactEmail === true, `and the email it chose to publish still is (${j({ email: sAfter.blob.publishContactEmail })})`);
        const after = perServer(sAfter);
        const own = perServer(sBefore);
        const oneServer = [
            ['no admin password came from the record or the keys: the node has none', !after.adminHash && !after.salt],
            ['the replication token for standbys of its own is S\'s', after.replicationTokenHash === own.replicationTokenHash],
            ['its pull interval is S\'s', after.backupPullSeconds === own.backupPullSeconds],
            ['it copies from nobody: the main server and its token are gone', after.backupPrimaryUrl === null && after.backupReplicationToken === null],
            ['its role is the main server\'s', after.nodeRole === 'primary'],
            ['its identity epoch is the bundle\'s plus one', after.identityEpoch === 1],
            ['the web address is not the record\'s', !/evil/.test(j(after.publicAddress)) && !/evil/.test(j(after.ownerAddresses))],
            ['the importer\'s format and the avatar key are S\'s', after.replica_format === own.replica_format && after.avatarKeySecret === own.avatarKeySecret],
            ['the seal record is not the record\'s', after.sealCleared !== 'evil'],
            ['no profile switch came from the record', after.profileBeans === null],
            ['the admin IP allowlist is S\'s own', j(after.allowlist) === j(['198.51.100.9'])],
            ['no two-factor setting came from the record', !after.totpEnabled],
        ] as const;
        const wrong = oneServer.filter(([, ok]) => !ok).map(([what]) => what);
        assert(wrong.length === 0, `no setting of one server came from the record (wrong: ${wrong.join('; ') || 'none'}; ${j(after).slice(0, 240)})`);
        const inspected = await standby.send('inspect');
        const step = inspected.progress.steps.find((st: any) => st.step === 'community-settings');
        assert(step?.done === true && /Riverbend Commons/.test(step.detail ?? '') && sAfter.kept?.installedAt,
            `the take-over's community-settings step installed them, and says so (${j(step ?? null)})`);

        // ── 7. The promotion audit ──
        console.log('\n— 7. the promotion audit —');
        const audit = inspected.lastPromotionAudit;
        const auditStep = inspected.progress.steps.find((st: any) => st.step === 'audit');
        assert(audit?.ok === true && audit.drift === 0 && /adds up/.test(auditStep?.detail ?? '') && !/NOT/.test(auditStep?.detail ?? ''),
            `the audit after the restart holds the ledger to M's baseline: it adds up (${j({ audit, step: auditStep?.detail })})`);

        // ── 8. The directory ──
        console.log('\n— 8. the directory publisher on the promoted server —');
        const pushed = await standby.send('directory-push');
        const body = registry.bodies.at(-1);
        assert(pushed.success === true && registry.bodies.length === 1, `one push reaches the directory (${j(pushed)}; ${registry.bodies.length} received)`);
        assert(body?.callsign === 'Riverbend Commons' && body?.name === 'Riverbend Commons' && body?.communityName === 'Riverbend Commons'
            && j(body?.serviceRadius) === j(mSettings.blob.serviceRadius),
            `it sends the community's name and service area (${j({ callsign: body?.callsign, name: body?.name, communityName: body?.communityName, serviceRadius: body?.serviceRadius })})`);
        assert(body?.contactEmail === 'hello@riverbend.example', `and the contact email the community chose to publish (${j(body?.contactEmail)})`);
        assert(body && body.contactPhone === null && !/5550 0199|5550 0101/.test(j(body)) && body.memberCount === null && body.version === null && body.status === null,
            `and not its phone, member count or health, which the community didn't publish (${j(body && { contactPhone: body.contactPhone, memberCount: body.memberCount, version: body.version })})`);
        assert(!/Standby Seven|standby-7|ops@standby\.example|\+44 20 7946/.test(j(body)), 'nothing of the standby\'s own name or contacts');
        refused.push(...(await standby.send('fetches')).blocked);

        // ── 9. A take-over finished at the next start ──
        console.log('\n— 9. a take-over cut off before its community-settings step, finished at the next start —');
        // Step 7c: under an owner's key session S3 makes now, after its copy brought the community's members.
        const s3Takeover: Record<string, string> = await standby3.send('owner-session');
        const opened3 = await post(standby3.base, '/api/local/admin/takeover/open', { code: setup.code }, s3Takeover);
        require_(opened3.status === 200 && opened3.body.success, `the code opens the keys on S3 (${opened3.status} ${j(opened3.body).slice(0, 160)})`);
        // The process dies inside this request, the moment `open-door` is recorded: there may be no answer.
        await post(standby3.base, '/api/local/admin/takeover/confirm', { sessionId: opened3.body.preview.sessionId, confirm: true }, s3Takeover);
        await standby3.exited;
        standby3 = await spawnNode(SCRIPT, dir('standby3'), { ...s3Env, ...asMain });
        nodes.push(standby3);
        require_(standby3.ready.role === 'primary' && standby3.ready.resumed === true,
            `S3's next start finishes the take-over, with no restart after it (${j({ role: standby3.ready.role, resumed: standby3.ready.resumed })})`);
        const inspected3 = await standby3.send('inspect');
        const step3 = inspected3.progress.steps.find((st: any) => st.step === 'community-settings');
        const s3After: Settings = await standby3.send('settings');
        assert(step3?.done === true && s3After.rows.autosnapshot_config === mSettings.rows.autosnapshot_config,
            `the community-settings step ran at that start and installed M's snapshot schedule (${j({ step: step3 ?? null, row: s3After.rows.autosnapshot_config })})`);
        const s3Armed = await standby3.send('snapshot-timer');
        assert(s3Armed === 6,
            `the promoted server's snapshot timer runs on M's schedule, one every 6 hours, not S3's own (off) until its next restart (${j(s3Armed)})`);
        refused.push(...(await standby3.send('fetches')).blocked);

        assert(refused.length === 0, `nothing reached off this machine (refused: ${refused.join(', ') || 'none'})`);
    } finally {
        for (const n of nodes) await n.kill();
        for (const c of closers) await c();
    }

    console.log(`\n${testsPassed}/${testsRun} checks passed in ${Math.round((Date.now() - started) / 1000)} s.`);
    if (testsPassed !== testsRun) throw new Error(`${testsRun - testsPassed} check(s) failed`);
    console.log('⭐️ A standby keeps the community\'s settings, and a take-over installs them and nothing of one server.');
}

if (process.argv.includes('--child')) {
    child().catch((e) => {
        console.error('child failed:', e);
        process.exit(1);
    });
} else {
    main().then(() => process.exit(0)).catch((e) => {
        console.error('❌ Test failed:', e?.message || e);
        process.exit(1);
    });
}
