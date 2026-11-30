/**
 * BeanPool Node — Entry Point
 *
 * Boots the independent local gateway:
 * 1. Genesis check (first-run community_id + genesis block)
 * 2. Admin password init (an existing node keeps its own; a new install has none and is claimed with its claim code)
 * 3. TLS certificates (Let's Encrypt or self-signed)
 * 4. DNS shim for beanpool.local resolution
 * 5. Trust Bootstrap (HTTP :80 — redirect or CA cert)
 * 6. PWA + Settings host (HTTPS :443)
 * 7. libp2p P2P transport (TCP :4001, WS :4002)
 * 8. Connector manager (dial trusted peers)
 * 9. Cert renewal scheduler (ACME orders run here, never before the listeners)
 */
// FIRST IMPORT, AND IT MUST STAY FIRST. ES modules evaluate every import below before the first statement
// of this file runs, and those imports are the whole application — db/db.ts opens SQLite at import. A crash
// while that graph loads (state.db unopenable, a native binding missing) is written to a Node diagnostic
// report before any statement here can tell Node to leave the environment out of it, and a node in that
// state crash-loops, so no boot ever reaches the scrub either. See report-privacy.ts; it imports nothing,
// deliberately.
import './report-privacy.js';
// SECOND: data/.node-running.lock, held for this process's life. While a `beanpool restore` or another node on this data
// folder holds it, this import blocks, before anything below renames or opens state.db (boot-lock.ts).
import './boot-lock.js';
// THIRD, and before anything that imports db/db.ts, which opens state.db as it is imported: a standby's whole copy built
// in data/staging and made ready is swapped in here, by rename, before the database opens (db/swap-at-boot.ts).
import './db/swap-at-boot.js';

import fs from 'node:fs';
import path from 'node:path';
import { installProcessHandlers, scrubReportEnvironment } from './process-handlers.js';

// Step 0: the process-level error net, before anything else in this file runs. A stray rejected promise
// is recorded and the node keeps serving; a true uncaught exception still crashes and Docker still
// restarts. Both leave a record in the data dir. See process-handlers.ts for why the two differ.
installProcessHandlers();

// Force load root .env (bypass Turborepo filters)
const envPath = path.join(process.cwd(), '../../.env');
if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf8');
    for (const line of envContent.split('\n')) {
        const match = line.match(/^([^=]+)=(.*)$/);
        if (match && match[1]) {
            const key = match[1].trim();
            if (!process.env[key]) {
                process.env[key] = match[2].trim();
            }
        }
    }
}

// Now that the .env above has been read, the data dir is certain. On a self-hoster who sets
// BEANPOOL_DATA_DIR there rather than in the real environment, the scrub inside installProcessHandlers()
// looked in the wrong directory — this is the one that finds their old reports. Idempotent and, on a node
// with nothing to scrub, one readdir.
scrubReportEnvironment();

import { ensureGenesis } from './genesis.js';
import { localConfigRestoredNotice } from './config/local-config.js';
import { burnClaimFromShell, initClaimCode } from './claim-code.js';
import { initTls } from './services/tls.js';
import { startAcmeScheduler } from './services/acme/schedule.js';
import { startDnsShim } from './dns-shim.js';
import { startHttpServer } from './http-server.js';
import { startHttpsServer } from './https-server.js';
import { trustInWords } from './client-ip.js';
import { startP2P } from './p2p.js';
import { initConnectorManager, connectAll } from './connector-manager.js';
import { registerHandshakeHandler } from './handshake.js';
import { registerFederationHandler, federatedReceiptStatus } from './federation-protocol.js';
import { startListingPull } from './federation-listings.js';
import { reconcileFederationLinks } from './federation-link.js';
import { recoverSettlements } from './federation-settlement-exchange.js';
import { initStateEngine, getNodeRole, createTreasury, adminBroadcastAnnouncement, startWashTradingRefreshAtBoot } from './state-engine.js';
import { refuseUnopenableDatabase } from './db/db.js';
import { startRecoverNoticeWatch, RECOVER_ACTOR } from './recover-command.js';
import { startRestoreNoticeWatch } from './services/restore-points.js';
import { heldLinesAfterSwap } from './engine/group-guest-home.js';
import { logger } from './logger.js';
import { bumpMembersVersion } from './engine/versions.js';
import { noteTakeoverInputsChanged } from './services/takeover-signal.js';
import { initDirectoryPublisher, withdrawIfUnlistedAtBoot } from './services/directory-publisher.js';
import { initDirectoryMirror } from './services/directory-mirror.js';
import { initPublicAddress } from './services/public-address-agent.js';
import { initTunnelConnector } from './services/tunnel-connector.js';
import { initBackupPuller, registerSwapRestart } from './services/backup-puller.js';
import { startStandbyHealthWatch } from './services/standby-health.js';
import { recordBoot, startServerAlerts } from './services/alerts.js';
import { migrateStandbyMainAtBoot, startPairRequestWatch } from './services/standby-main.js';
import { noteRestoredCopy, startLightsOutRequestWatch } from './services/lights-out.js';
import { initSnapshotScheduler } from './services/snapshot-scheduler.js';
import { initOffboxBackups } from './services/offbox-backups.js';
import { startTakeoverEnvelopeService } from './services/takeover-envelope.js';
import { resumeTakeoverAtBoot, finishTakeoverAfterBoot, settleTakeoverBeforeDatabaseBoot } from './services/takeover.js';
import { installRecoverySealAtBoot } from './services/recovery-seal-key.js';
import { noteUnfindableSignInCopiesAtBoot } from './engine/recovery-find.js';
import { installPushTokenSealAtBoot } from './services/push-token-seal.js';
import { installOpenJoinKeyAtBoot } from './services/open-join-key.js';
import { announceVaultTicketKeysAtBoot } from './services/vault-ticket-keys.js';
import { removeGithubSignInsAtBoot } from './engine/github-sign-in-removal.js';
import { startIdentityEpochWatch } from './services/identity-epoch.js';
import { renumberAddressListAfterSwap, startAddressListWatch } from './services/address-list.js';
import { startRegistrarNameWatch } from './services/registrar-name-watch.js';
import { startAddressCheck } from './services/address-check.js';
import { removeDailyPulse } from './engine/daily-pulse-cleanup.js';
import { initHarvester } from './services/harvester.js';
import { startImageEvacuation } from './services/image-evacuation.js';
import { startVoiceExpiry } from './engine/voice-lines.js';
import { checkImageStoreAtBoot } from './storage/image-store.js';
import { startOrphanObjectSweep } from './engine/storage-health.js';
import { initAppStoreVersionChecks } from './app-store-versions.js';
import { startApkMirror } from './services/apk-mirror.js';
import { initShutdownRecovery, startFollowedUncleanStop } from './engine/shutdown-recovery.js';
import { secureDataDirAtBoot } from './boot-file-safety.js';
import { vouchingAfterRoleChange } from './engine/vouchers.js';

const PORT_HTTP = Number(process.env.PORT_HTTP ?? 8080);
const PORT_HTTPS = Number(process.env.PORT_HTTPS ?? 8443);
const PORT_P2P = Number(process.env.PORT_P2P ?? 4001);
const PORT_P2P_WS = process.env.PORT_P2P_WS?.trim()
    ? Number(process.env.PORT_P2P_WS)
    : (PORT_P2P === 0 ? 0 : PORT_P2P + 1);

async function main() {
    console.log('\n🫘  BeanPool Node starting...\n');

    // Step 0.4: the database's gate (db/schema-gate.ts), before any step below can write to it (the logger writes its lines
    // to system_logs): a file this release may not open is refused in one line, as it was.
    refuseUnopenableDatabase();

    // Step 0.5: the data dir's files before anything reads them: a crash's temp files removed, key files made 0600,
    // local-config.json's last good copy written when it has none (boot-file-safety.ts).
    secureDataDirAtBoot(process.env.BEANPOOL_DATA_DIR || path.join(process.cwd(), 'data'));

    // Step 1: Ensure genesis state exists
    const genesis = await ensureGenesis();
    console.log(`✅ Community: ${genesis.communityId}`);
    console.log(`   Genesis hash: ${genesis.genesisHash}\n`);

    // Step 2.1: Unclean shutdown detection & SQLite PRAGMA integrity_check
    const shutdownRecovery = initShutdownRecovery();
    // This start, for the alerts' crash-loop row (services/alerts.ts): three after unclean stops in 15 minutes is told at
    // the third. A clean restart is not counted.
    recordBoot(startFollowedUncleanStop());
    if (shutdownRecovery.uncleanShutdown) {
        if (shutdownRecovery.ok) {
            console.log(`🛡️  ${shutdownRecovery.message}`);
        } else {
            console.error(`🚨 FATAL: ${shutdownRecovery.message}`);
            process.exit(1);
        }
    }

    // Step 2.4: a take-over stopped after it made this server the main server, before its restart, is resumed or rolled
    // back here, before the database's boot reads the role: the database boots as the main server only once the take-over
    // has gone on, never first and then rolled back (services/takeover.ts settleTakeoverBeforeDatabaseBoot). Never blocks the
    // boot.
    settleTakeoverBeforeDatabaseBoot();

    // Step 2.5: Initialize state engine (ledger, members, marketplace)
    initStateEngine();
    // local-config.json was broken and this start took its last good copy (config/local-config.ts): into the security log
    // the owner reads in Settings, not only the container log.
    const restored = localConfigRestoredNotice();
    if (restored) {
        logger.security('SYS', `local-config.json was unreadable (${restored.why}): this server started from its last good copy, local-config.json.bak. Check the address and settings.` + (restored.brokenCopy ? ` The broken file is kept as ${restored.brokenCopy}.` : ''));
    }
    // Step 2.505: which server a standby copies (services/standby-main.ts): a standby from before the pin takes its main
    // server's key from its own record, once, before connectors.json loses its `mirror` links (connector-manager.ts) and
    // before a take-over step reads it. Unpaired otherwise, and loud (standby.unpaired). And `beanpool pair`'s pickup.
    await migrateStandbyMainAtBoot();
    startPairRequestWatch();
    // `beanpool lights-out on|off|status` on the laptop's shell (services/lights-out.ts): the same 2 s look, every role.
    startLightsOutRequestWatch();

    // Step 2.51: `beanpool recover`, run in this container, leaves a notice in the data dir for each owner it adds: the
    // community is told and the log keeps it, at boot and within 5 s while running (recover-command.ts). Never blocks the boot.
    startRecoverNoticeWatch({
        announce: adminBroadcastAnnouncement,
        log: message => logger.security('AUTH', message),
        changed: () => { bumpMembersVersion(); noteTakeoverInputsChanged('beanpool recover added an owner'); },
        burnClaim: burnClaimFromShell,
        roleChanged: (pubkey) => vouchingAfterRoleChange(pubkey, RECOVER_ACTOR),
    });
    // Step 2.52: a restore or a roll-back replaced the database before this start, and left a notice: everyone is told,
    // on the database now in place, and the log keeps it (services/restore-points.ts). Never blocks the boot.
    startRestoreNoticeWatch({
        announce: adminBroadcastAnnouncement,
        log: message => logger.security('ADMIN', message),
        // Lights-out reads it later: this record came from a backup, made then (services/lights-out.ts, §2.1 item 3, §3.5).
        remember: noteRestoredCopy,
        // The signed address list's number goes past every one signed before the swap, an address changed or not
        // (services/address-list.ts, #3232 round 2). Before anything is signed: the list's watch starts at step 7.35.
        renumber: renumberAddressListAfterSwap,
        // The lines held for members' devices from groups at other communities came back from the backup's day: they go, as
        // the hosts' takedowns since then went to the database it replaced (engine/group-guest-home.ts heldLinesAfterSwap, G2).
        swapped: heldLinesAfterSwap,
    });
    // Step 2.55: a node with no owner gets a one-time claim code in data/claim-code.txt (claim-code.ts). After the database
    // (it asks whether there is an owner). Never throws: without a code, `beanpool recover` on the server still adds an owner.
    initClaimCode();

    // Step 2.6: Take-over (sealed-keys.md §5.4). BEFORE the node key is loaded (step 7) and before anything else
    // reads the role: finish any take-over step a crash interrupted, take the role from local-config.json (over
    // NODE_ROLE in .env), and run the ledger conservation audit once if a take-over left it pending. Never blocks
    // the boot; a failure is in data/takeover-journal.json and Settings.
    resumeTakeoverAtBoot();

    // Step 2.61: Auto-snapshot scheduler — periodic local DB snapshots into data/snapshots/ (Backup tab), on the main
    // server only. Defaults to daily, keeping the last 7, none older than 14 days. After the take-over step (2.6), so it
    // arms for the role as it now stands; a role change after re-arms it (services/snapshot-scheduler.ts). On every
    // role it removes, each hour, the snapshots past their count or age.
    initSnapshotScheduler();
    // Step 2.62: off-box backups (services/offbox-backups.ts): the main server's LOCKED backups to the S3-compatible
    // stores its operator set, if any — none is built in or required. Each check reads the role, so a standby sends
    // nothing; a server with no recovery code sends nothing and says why. The first check is a couple of minutes in.
    initOffboxBackups();

    // Step 2.65: the recovery seal for the role as it now stands. initStateEngine installed it for the role it read; a
    // take-over finished at this boot (2.6) makes this the main server, which needs its key before anything serves.
    // Does nothing when the role did not change; never throws (services/recovery-seal-key.ts).
    installRecoverySealAtBoot({ standby: getNodeRole() === 'backup' });
    // And the count of sign-in copies not yet findable by sign-in, for a server that became the main one at this boot
    // (engine/recovery-find.ts). Does nothing when the role did not change.
    noteUnfindableSignInCopiesAtBoot({ standby: getNodeRole() === 'backup' });
    // And members' push tokens, locked with a key from the same file (services/push-token-seal.ts): the server that took
    // over opens the rows it copied with the key the take-over brought, and removes, with one line, any it can't open.
    // Does nothing when the role did not change.
    installPushTokenSealAtBoot({ standby: getNodeRole() === 'backup' });
    // And the open door's key for that role (services/open-join-key.ts). Does nothing when the role did not change.
    installOpenJoinKeyAtBoot({ standby: getNodeRole() === 'backup' });
    // And which key vault tickets the door takes, from .env (services/vault-ticket-keys.ts): one line, or none.
    announceVaultTicketKeysAtBoot();
    // And GitHub's rows for that role (engine/github-sign-in-removal.ts): a standby that became the main server at this
    // boot removes the GitHub copies it inherited before anything serves. Does nothing when the role did not change.
    removeGithubSignInsAtBoot({ standby: getNodeRole() === 'backup' });
    // CONVERSION CODE CC-daily-pulse-cleanup (expires: remove in the first node release after 1.4.3). The Daily Pulse is gone;
    // what it left (its Pulse items, its channel, its live 0-Bean offer) goes here, before anything serves, so no one sees or
    // asks for that offer at this start. On the main server only, once the role is settled: a standby takes it by the normal
    // path (engine/daily-pulse-cleanup.ts). A start that finds nothing writes nothing.
    if (getNodeRole() === 'primary') removeDailyPulse();

    // Step 2.7: The image store (storage design §7). IMAGE_STORE=s3 with a setting missing, a bucket these
    // credentials cannot reach or cannot write to (proved with a test object, written, read back and deleted),
    // photos still on this node's disk, or a standby role: the node does NOT start, and says which. Never a
    // silent fall back to disk. After the role is settled (2.6), before anything serves.
    console.log(`🖼️  Image store: ${await checkImageStoreAtBoot({ role: getNodeRole() })}`);

    // Step 3: TLS certificates, from disk only (each identifier's ACME certificate, else self-signed). Never waits on the
    // network: http-01 needs the plain listener up, so the first orders run at step 9 (services/acme/schedule.ts).
    await initTls();

    // Step 4: DNS shim for .local resolution
    startDnsShim();

    // Step 5: HTTP server (Trust Bootstrap or redirect)
    const httpPort = await startHttpServer(PORT_HTTP);

    // Step 6: HTTPS server (PWA + Settings API)
    await startHttpsServer(PORT_HTTPS);
    // Who this server believes about a visitor's address, and the https rule (client-ip.ts trustInWords): once, at start,
    // so an owner behind a tunnel or web server of their own can read it before any visitor comes.
    console.log(`🔎 ${trustInWords()}`);
    // Step 6.1: the wash analysis's first refresh, in the background, now the server listens (state-engine.ts
    // startWashTradingRefreshAtBoot): the first floor read finds it landed. Not awaited.
    void startWashTradingRefreshAtBoot();
    // Step 6.2: the Android APK served on the local network (lights-out H3): which one is held, and the daily check for a
    // newer one, 10 to 40 minutes from now (DISABLE_APK_UPDATE_CHECK=true leaves it out). Never blocks the start.
    void startApkMirror();

    // Step 7: libp2p (persistent identity, no auto-discovery)
    const p2pNode = await startP2P(PORT_P2P, PORT_P2P_WS);

    // Step 7.1: the take-over envelope (sealed-keys.md §4) — the node's keys sealed to its owners and recovery
    // code. After libp2p, which creates data/libp2p_key on first boot. Never blocks boot: a failure is logged and
    // shown in the status. A standby seals nothing of its own.
    startTakeoverEnvelopeService({ standby: getNodeRole() === 'backup' })
        .catch((e) => console.warn('[Takeover] Envelope check at boot failed:', e?.message || e))
        // Step 7.2: after a take-over: tell the community, lock the keys again here, bring the tunnel back.
        .then(() => finishTakeoverAfterBoot())
        .catch((e) => console.warn('[Takeover] Finishing the take-over failed:', e?.message || e));

    // Step 7.3: the split-brain guard (sealed-keys.md §5.4). A main server asks its own public address, now and
    // hourly, whether another server has taken over its identity; if so it refuses members' writes. Not awaited:
    // the boot never waits on the network, and an unreachable address changes nothing.
    void startIdentityEpochWatch();

    // Step 7.35: the signed address list's number (services/address-list.ts, several addresses S2): a change of the community's
    // addresses gets its number now and every 10 minutes, even with no phone asking. After libp2p, which makes the node key.
    startAddressListWatch();

    // Step 7.4: the registrar name watch (services/registrar-name-watch.ts, lost-name L3). A registrar name another
    // community holds and answers at stops counting here; this server's own key answering there brings it back. Set
    // on every node: each tick reads the role, so only the main server asks, and only about names it has held. Its own
    // /api/attest over loopback is the plain-HTTP listener's, which serves /api as the tunnel reaches it.
    startRegistrarNameWatch({ loopbackOrigin: `http://127.0.0.1:${httpPort}` });

    // Step 7.5: the address check round (services/address-check.ts): every 15 minutes the main server looks up each of its
    // addresses and asks what answers there, for its owners to read. Only timers here: the boot never waits on the network.
    startAddressCheck();

    // Step 8: Connector manager + Handshake + Federation protocols
    initConnectorManager(p2pNode);
    registerHandshakeHandler(p2pNode);
    registerFederationHandler(p2pNode);
    connectAll().catch((e) => console.warn('[Connectors] Initial connect failed:', e));

    // Step 8.05: link enterprises for capped peers (#143 step 3) — HERE, not in initStateEngine.
    //
    // It was in initStateEngine, which runs LONG BEFORE this line: the boot log showed bridge exemptions
    // registered at line 9 and `[Connectors] Loaded 1 connector(s) from disk` at line 20. So the reconcile
    // iterated an EMPTY connector list, created nothing, and logged nothing — and on an already-configured
    // node, where no cap is being set, that was the only path that would ever have created a link. Deployed
    // to two live nodes with correct caps and zero links appeared.
    //
    // The step-3 suite passed because it adds connectors over HTTP *after* initStateEngine and the cap route
    // reconciles them; the ordering that matters in production was the one nothing exercised. Sixth time this
    // shape has bitten this feature, and the first where my own test setup was what hid it — so
    // test-federation-link now boots from a connectors.json on disk, which is what a real node does.
    try {
        const n = reconcileFederationLinks(createTreasury);
        if (n > 0) console.log(`🔗 Created ${n} federation link enterprise(s) for capped peers`);
    } catch (e: any) {
        console.warn('[Federation] Failed to reconcile federation links:', e?.message || e);
    }

    // Step 8.1: Resolve settlements that were in flight when this node last stopped (#104 §2.5).
    //
    // Deliberately NOT gated on FEDERATION_SETTLEMENT_ENABLED: turning settlement off is a decision about
    // accepting NEW cross-node trades, and must not strand beans already in escrow or a seller already owed.
    //
    // Two passes, because the two halves have different prerequisites (review finding):
    //   1. Immediately, with no peer resolver — releases lapsed reservations, replays payments we already
    //      owe, and refunds holds interrupted before the ask. All local; none of it needs the network.
    //   2. After a delay, with the resolver — `connectAll()` above is fired detached, so dialling a peer
    //      right now fails for every row and leaves each one unresolved on every single boot. The pass is
    //      idempotent by design, so running it twice costs nothing.
    //
    // A delay rather than a connection-ready event because libp2p exposes none for "the peers I configured
    // are reachable", and waiting is always the safe side here — an unresolved row is retried next boot.
    // ...and then PERIODICALLY, not only at boot (review finding). A peer that was unreachable during the
    // startup window, a receipt lost in flight, or a held receipt blocked by a cap an operator has since
    // raised, would otherwise wait for the next process restart — which on a stable node could be months.
    // The escalation threshold is also crossed during uptime, so nothing would ever report it.
    const RECOVERY_PEER_DELAY_MS = 15_000;
    const RECOVERY_INTERVAL_MS = 15 * 60_000;
    const logRecoveryFailure = (e: any) => console.warn('[Federation] Settlement recovery failed:', e?.message || e);

    // Imported once, not per row: recovery now runs on a timer over every unfinalised settlement, so a
    // dynamic import inside the callback would repeat for each one on every cycle.
    const { peerIdFromString } = await import('@libp2p/peer-id');
    const askPeerForStatus = async (peerId: string, key: string) =>
        federatedReceiptStatus(p2pNode, peerIdFromString(peerId), key);

    recoverSettlements().catch(logRecoveryFailure);

    // Non-overlapping: each run schedules the next only once it has finished, so a slow sweep against an
    // unresponsive peer can never pile up concurrent passes over the same rows.
    let recoveryRunning = false;
    const scheduleRecovery = (delay: number) => setTimeout(async () => {
        if (!recoveryRunning) {
            recoveryRunning = true;
            try { await recoverSettlements(askPeerForStatus); }
            catch (e) { logRecoveryFailure(e); }
            finally { recoveryRunning = false; }
        }
        scheduleRecovery(RECOVERY_INTERVAL_MS);
    }, delay).unref();

    scheduleRecovery(RECOVERY_PEER_DELAY_MS);

    // Step 8.2: The listing pull (#143 step 4). Ask each capped peer for the listings its members agreed to
    // share, and cache them with `origin_node` set. Pull rather than push because off-grid and solar nodes
    // sleep and a board that empties when a peer naps is not a board (§7).
    //
    // Started after the recovery wiring on purpose: recovering beans already in flight matters more than a
    // fresh board, and the pull's own first tick is delayed well past the connector auto-connect window.
    // A no-op when ENABLE_PEER_CONNECTORS is off, which is every node that has not opted in.
    startListingPull(p2pNode);

    // Step 8.5: Backup puller (one-directional live backup). On a node with
    // NODE_ROLE=backup, periodically pull the primary's signed snapshot over
    // HTTPS and import it. No-op on a primary (which imports from nobody). The
    // trust anchor the import signature gate checks is the pin in data/standby-main.json
    // (services/standby-main.ts), set from the standby's shell. A whole copy made ready restarts the server,
    // and the swap at the next start puts it in place (db/swap-at-boot.ts): only a process that registers it does.
    registerSwapRestart();
    initBackupPuller();

    // Step 8.6: Automated Fleet Harvester (drift-triggered backups + 30-day archiving)
    initHarvester();

    // Step 8.65: Move the images this node already holds out of state.db and into the image store
    // (storage design §7). Idempotent, batched, safe to interrupt, and a no-op once it has finished —
    // which on a node installed at this version or later is its first and only check.
    startImageEvacuation();

    // Step 8.66: Reclaim image-store objects no row points at, daily. Until now this only ever ran when an
    // admin pressed Clean, so on a node nobody administers a member's deleted photo stayed on the disk
    // indefinitely. Same pair of calls the button makes, same one-hour grace period, snapshots out of reach.
    startOrphanObjectSweep();

    // Step 8.67: Delete voice messages' sealed parts past 30 days on the main server (engine/voice-lines.ts): the line stays,
    // and a standby follows the tombstones. Every six hours, the first ten minutes after boot.
    startVoiceExpiry();

    // Step 8.8: App-store version lookup. The node checks the stores twice a day and
    // serves the answer in /api/community/health, so phones stop downloading the Play
    // Store listing page over their own metered connections to find out.
    initAppStoreVersionChecks();

    // Step 9: the certificate scheduler (services/acme/schedule.ts): its first tick now that both listeners are up, then
    // hourly. On the main server only (each tick reads the role); not awaited, so the boot never waits on an order.
    startAcmeScheduler();

    // Step 10: Start directory publisher (primary only — a backup replica has no
    // public listing of its own; it mirrors the primary, it isn't a joinable node).
    // Step 10.1: The communities directory mirror (G5): hourly on a main server whose `directoryMirror` switch is on
    // (the global profile's default), for "communities near you" and place watches. Set on every node, because each
    // tick reads the role and the switch: a no-op elsewhere, and a standby a take-over promotes starts on its own.
    initDirectoryMirror();
    // Step 10.2: The watch on this server's standbys (design G8): when one stops copying or copies wrongly, the community's
    // owners are told. Set on every node like the mirror: each tick reads the role.
    startStandbyHealthWatch();
    // Step 10.3: this server's own alerts to its owners (services/alerts.ts): the disk, backups, restarts, the standby,
    // its certificate. The owners' push and the admin queue always; the operator's own channel only when one is set.
    startServerAlerts();
    // Step 10.4: the tunnel for <name>.beanpool.org runs inside this server (services/tunnel-connector.ts), on the token in
    // node_config, on the main server only, and after a take-over's own tunnel step. On every server: it also deletes a
    // leftover data/tunnel-token and warns when docker-compose.yml still mounts Docker's control socket. Never throws;
    // not awaited, so the boot never waits on it.
    void initTunnelConnector();
    if (getNodeRole() === 'primary') {
        initDirectoryPublisher();
        // DIRECTORY_UNLISTED set, or Listed off, on a server that pushed before (front doors S13): its row leaves the
        // directory now, once (a Listed-off withdraw that failed is sent again here). Nothing is sent by a server that never
        // pushed. Not awaited.
        void withdrawIfUnlistedAtBoot();
        // Step 10.5: the public-address agent. Every 5 min it refreshes a tunnel address this server holds (the tunnel
        // above runs the answer), and with PUBLIC_ADDRESS_* set it also claims <name>.beanpool.org from the registrar.
        initPublicAddress();
    }

    const hostname = process.env.CF_RECORD_NAME ?? 'beanpool.local';
    const isLE = !!process.env.CF_RECORD_NAME;
    console.log(`\n🟢 BeanPool Node is live  [role: ${getNodeRole()}${getNodeRole() === 'primary' ? ' — imports no inbound state' : ' — pulls snapshots from primary'}]\n`);
    console.log(`   PWA:      https://${hostname}${isLE ? '' : ':' + PORT_HTTPS}`);
    console.log(`   Settings: https://${hostname}${isLE ? '' : ':' + PORT_HTTPS}/settings`);
    console.log(`   P2P:      TCP :${PORT_P2P} / WS :${PORT_P2P_WS}`);
    console.log('');
}

main().catch((err) => {
    console.error('❌ BeanPool Node failed to start:', err);
    process.exit(1);
});
