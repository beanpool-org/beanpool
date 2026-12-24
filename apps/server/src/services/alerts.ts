/**
 * This server's own alerts to its owners (design scratch/global-node/DESIGN-alerts-fable.md §3, slice S3): the vault's
 * alert book (apps/vault/src/api/alerts.ts) on a community server.
 *
 * ## What it watches
 *
 * Every minute the server looks at its own state: the disk (80, 90 and 95 % full, three minutes running, cleared three
 * points below), backups going off the box (failing twice, none for two intervals, or none sent at all: destinations set
 * with no recovery code, or none of them usable), backups not leaving at all (no destination and no recovery code: the
 * owners only, once a week), scheduled snapshots failing twice in a row, a crash
 * loop (three starts after unclean stops in 15 minutes, told at the third start so it gets out before the next crash), an unclean stop (a
 * failed integrity check is urgent), the host watchdog restarting a frozen server or going quiet, the standby needing its
 * owners (services/standby-health.ts), and the certificates this server holds for its own addresses (services/acme,
 * design scratch/global-node/DESIGN-https-anywhere-fable.md §2): a renewal a day past due, a certificate with less than
 * a day left (urgent), and one that expired before it was renewed, leaving its address with the self-signed one.
 *
 * And who gains power on it (slice S4, services/security-signal.ts): an owner, admin or moderator role granted or taken
 * away, and how (by an owner, by the password, break-glass, with the claim code); the community claimed; a break-glass
 * code made or retired; wrong sign-in codes or claim proofs arriving
 * (ended by an hour without another); the community's address naming another community; and this server replaced by
 * another with the same keys, told urgent and daily until an owner acknowledges it. A one-shot security event counts in
 * the banner for a day, or until an owner acknowledges it. Each says what happened and how, never who.
 *
 * And signed requests turned away because the store of their single-use numbers has no room (engine/member-signature.ts
 * NonceStore, engine/nonce-pressure.ts), by class: the strangers' share full, or one newer account's app at its share
 * (priority 3); the newer accounts' share full, one member's app at its share, or everyone's share full (4). Counts only,
 * never an address or a key; over 15 minutes after the last request turned away (the usual hold after a quiet tick).
 *
 * And reports coming in (the launch-readiness review's B9): the first report is told at once, and those that follow
 * inside the fold window (an hour, or ALERTS_REPORT_FOLD_MINUTES in .env) are counted and told as one line when it is
 * over: "N more reports came in", by kind (the reason the member picked: spam or scam, offensive, misleading, child
 * safety, other). A child-safety report is told at once, urgent: each member's first in their hour; their others that
 * hour as one urgent line when it ends (#1807's model); up to 10 lines an hour on the server told so. Past those 10, it
 * is counted into one urgent line told within about 10 minutes. None is dropped. Owners and
 * admins are pushed (admins act on reports; they are pushed the report lines alone); the line says how many and what
 * kind, never who reported whom or what they wrote. Report lines are members' doing: urgent to deliver, but never kept
 * over another line, so no flood of them pushes a security line out of the history or the channel's queue, or past it in
 * a held message.
 *
 * A condition that starts is told once (raised), again every 24 hours while it lasts (still), and once when it has been
 * over for 15 minutes (resolved). Back within those 15 minutes, nothing is told: the condition just goes on. One that
 * starts again within 6 hours of a told end is told as `still`, not as new. So a condition that swings back within 15
 * minutes sends nothing more; one that stays off longer than that is told each time it ends (under the hourly cap). While
 * an end is being held, the condition no longer counts in the banner or shows as active: the owner already fixed it.
 *
 * ## Who is told, and how
 *
 * 1. The owners, in the app: one `owner.alert` push per minute at most, for whatever started (each condition at most
 *    once a day, the disk's levels as one: the highest; the words are fixed, packages/beanpool-core push-notice.ts), and the admin queue's `server_alert` banner (engine/admin-queue.ts) while anything is active. Admins
 *    and moderators are not told: the Alerts panel is the owners' (routes/alerts.ts).
 * 2. Optionally, one channel the operator chooses: an ntfy topic, or any URL that takes a JSON POST. Nothing goes through
 *    BeanPool's servers: with none set, the push and the banner still work and nothing leaves the server. A channel
 *    that fails keeps what it missed (up to 50 events) and is tried again every 5 minutes, with all of it in one message
 *    whose text is at most 4096 bytes (ntfy's limit; a JSON channel's POST body carries that text with the subject, a
 *    2000-character copy and each shown line's details, so it is larger): the high and urgent lines first, report lines
 *    last, the rest as a count.
 *    At most 20 messages an hour; high and urgent ones are never held by that, only by a hard ceiling of 60. A redirect
 *    is a failed send, never followed: the address the owner gave is the only one the alerts go to.
 *
 * ## The channel's secret
 *
 * The URL (an ntfy topic's name is its secret) and an optional token are kept in .env (ALERTS_WEBHOOK_URL,
 * ALERTS_WEBHOOK_FORMAT, ALERTS_WEBHOOK_TOKEN), or in data/alerts.json (mode 600) when set in Settings, as off-box backup
 * keys are: never in the database, so never in a snapshot, a backup or a standby's copy; never logged; never shown back
 * (the scheme and registrable domain are shown, never a subdomain, the path or the token). A standby that takes over has no channel until its owner sets one.
 *
 * ## What an alert says
 *
 * The community's name, the condition in plain words, since when, and counts. Never a member's name or key, an address,
 * anything a member wrote, a destination's key or the channel's URL. The one exception is the certificate rows: they name
 * this server's own address the certificate is for (an IP or a name it publishes in /api/community/info), because an
 * owner with two must know which one to fix. Never a visitor's or a member's.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
// The words layer in English, named apart from the `t` every function here uses for the time. A node never writes in the
// device language (core words.test N11): it names the language it writes in.
import { wordsFor } from '@beanpool/core';
const { t: tr } = wordsFor('en');
import { db } from '../db/db.js';
import { writeFileAtomic } from '../write-file-atomic.js';
import { logger, onSecurityLogLine, type LogCategory } from '../logger.js';
import { errorMessage } from '../error-message.js';
import { getNodeRole } from '../config/node-role.js';
import { getLocalConfig } from '../config/local-config.js';
import { cleanLabel } from '../config/clean-label.js';
import { NODE_ROLE_ACTS, nodeRoleOf } from '../engine/node-roles.js';
import { getDiskHealth } from '../engine/storage-health.js';
import { getShutdownStatus } from '../engine/shutdown-recovery.js';
import { actionableKnocksWaitingDays } from '../engine/knocks.js';
import { dispatchPushNotification, readWatchdogStatus, resolvePublicNodeUrl } from '../state-engine.js';
import { getOffboxStatus } from './offbox-backups.js';
import { backupLockState } from './sealed-backup.js';
import { standbyIncidentOpen } from './standby-health.js';
import { readStandbyMain } from './standby-main.js';
import { readCopyRecord } from './standby-copy-record.js';
import { timeInWords } from './standby-report.js';
import { snapshotFailuresInARow } from './snapshot-scheduler.js';
import { heldCertificates, type HeldCertificate } from './acme/schedule.js';
import { selfSignedHosts } from './tls.js';
import { getReplacedInfo } from './identity-epoch.js';
import { keysAtShareSince, requestNoncePressure } from '../engine/nonce-pressure.js';
import { reportKind, type ReportKind } from './report-kind.js';
import { setSecurityAlertHandler, SECURITY_PUSHES_PER_HOUR, NAME_ALERT_WORDS, OWNER_ALERT_WORDS, type SecurityNote } from './security-signal.js';
import { liveRegistrarName, registrarNames } from '../engine/registrar-names.js';
import { listAutomationTokens } from '../automation-tokens.js';
import { agentCallsTodayAll } from '../agent/limits.js';
import { takedownsToday } from '../engine/agent-takedowns.js';
import { listOAuthGrants } from '../agent/oauth.js';
import { suggestionCountsToday } from '../agent/suggestions.js';

function dataDir(): string {
    return process.env.BEANPOOL_DATA_DIR || path.join(process.cwd(), 'data');
}

/** The channel set in Settings: its URL and token, so mode 600 and never in a backup. */
export const ALERTS_SETTINGS_FILE = 'alerts.json';
/** What the alert book holds between starts: conditions, waiting events, history. Our own words only, never a secret. */
export const ALERTS_STATE_FILE = 'alerts-state.json';
/** The last starts of this server that followed an unclean stop, for the crash-loop row. */
export const BOOTS_FILE = 'boots.json';

export const ALERT_TICK_MS = 60_000;
export const ALERT_REMIND_MS = 24 * 60 * 60_000;
export const ALERT_RETRY_MS = 5 * 60_000;
/** A condition back this soon after it ended is told as `still`, not as new. */
export const ALERT_FLAP_MS = 6 * 60 * 60_000;
/**
 * An end is told only once it has lasted this long; back before that, nothing is told at all (the condition just goes
 * on). A disk swinging 81 % ↔ 76 % every 5 minutes is one condition, not 288 messages a day.
 */
export const ALERT_CLEAR_HOLD_MS = 15 * 60_000;
export const ALERT_HOURLY_CAP = 20;
/** Even urgent ones stop here: a loop that raises and clears must not flood the operator's phone. */
export const ALERT_HOURLY_CEILING = 60;
const MAX_WAITING = 50;
const MAX_HISTORY = 50;
const MAX_RECENT = 50;
const WEBHOOK_TIMEOUT_MS = 15_000;
const DISK_TICKS = 3;
const DISK_HYSTERESIS = 3;
const CRASH_LOOP_STARTS = 3;
const CRASH_LOOP_WINDOW_MS = 15 * 60_000;
const CRASH_LOOP_CLEAR_MS = 60 * 60_000;
const WATCHDOG_QUIET_MS = 10 * 60_000;
const MAX_BOOTS = 20;

/** ntfy's priorities: 1 min, 2 low, 3 default, 4 high, 5 urgent. */
export type AlertPriority = 1 | 2 | 3 | 4 | 5;

export type AlertKey =
    | 'disk.80' | 'disk.90' | 'disk.95'
    | 'backups.offbox' | 'backups.none'
    | 'snapshots.failed'
    | 'boot.crashloop' | 'boot.unclean'
    | 'freeze.recovered' | 'freeze.nowatchdog'
    | 'standby.incident'
    | 'standby.unpaired' | 'standby.source-not-main'
    | 'tls.fallback' | 'tls.renewal-late' | 'tls.expiring'
    | 'sec.role' | 'sec.password-burst' | 'sec.claim' | 'sec.claim-guess' | 'sec.keys' | 'sec.replaced' | 'sec.name' | 'sec.more' | 'sec.seen'
    | 'sec.agent'
    | 'sec.restore' | 'sec.backups' | 'sec.members' | 'sec.settings' | 'sec.address'
    | 'sec.log'
    | 'reg.notice'
    | 'reports.new' | 'reports.child' | 'reports.child-more'
    | 'door.busy'
    | 'knock.busy'
    | 'knock.waiting'
    | 'requests.flood'
    | 'reset.vouching';

interface Row {
    title: string;
    priority: AlertPriority;
    /** Sent to the operator's channel. `backups.none` is a nudge to the owners only. */
    webhook: boolean;
    /** How often at most the owners are pushed for it; 0 = never (standby-health pushes its own); EACH = every time. */
    pushEveryMs: number;
    /** Counted in the admin queue's `server_alert` banner (the standby and an unclean stop have banners of their own). */
    banner: boolean;
}

/** Words for the wrong sign-in codes alert (`sec.password-burst`), kept in one place for tests and docs. */
export const PASSWORD_BURST_ALERT_WORDS = {
    title: 'wrong sign-in codes',
    cleared: 'No wrong sign-in code for an hour.',
} as const;

const DAY = 24 * 60 * 60_000;
/** Pushed every time it is told, under the per-actor bound of raiseSecurity (SECURITY_PUSHES_PER_HOUR). */
const EACH = -1;
const ROWS: Record<AlertKey, Row> = {
    'disk.80': { title: 'disk 80% full', priority: 3, webhook: true, pushEveryMs: DAY, banner: true },
    'disk.90': { title: 'disk 90% full', priority: 4, webhook: true, pushEveryMs: DAY, banner: true },
    'disk.95': { title: 'disk 95% full', priority: 5, webhook: true, pushEveryMs: DAY, banner: true },
    'backups.offbox': { title: 'off-box backups not leaving', priority: 4, webhook: true, pushEveryMs: DAY, banner: true },
    'backups.none': { title: 'backups stay on this server', priority: 2, webhook: false, pushEveryMs: 7 * DAY, banner: true },
    'snapshots.failed': { title: 'snapshots failing', priority: 3, webhook: true, pushEveryMs: DAY, banner: true },
    'boot.crashloop': { title: 'restarting again and again', priority: 5, webhook: true, pushEveryMs: DAY, banner: true },
    'boot.unclean': { title: 'restarted after an unclean stop', priority: 3, webhook: true, pushEveryMs: DAY, banner: false },
    'freeze.recovered': { title: 'restarted by its watchdog', priority: 4, webhook: true, pushEveryMs: DAY, banner: true },
    'freeze.nowatchdog': { title: 'watchdog quiet', priority: 2, webhook: true, pushEveryMs: 0, banner: true },
    'standby.incident': { title: 'standby needs attention', priority: 3, webhook: true, pushEveryMs: 0, banner: false },
    /** On a standby (design case 19 D3, D4): it is paired with no main server, or its copy source signs with another key. */
    'standby.unpaired': { title: 'standby not paired', priority: 3, webhook: true, pushEveryMs: DAY, banner: true },
    'standby.source-not-main': { title: 'standby copies from the wrong server', priority: 3, webhook: true, pushEveryMs: DAY, banner: true },
    'tls.fallback': { title: 'certificate fell back to self-signed', priority: 4, webhook: true, pushEveryMs: DAY, banner: true },
    /** A renewal TLS_RENEWAL_LATE_MS past due and not done (an attempt should have succeeded by now). */
    'tls.renewal-late': { title: 'certificate renewal late', priority: 3, webhook: true, pushEveryMs: DAY, banner: true },
    /** Less than TLS_EXPIRING_MS left on a certificate this server serves: after it, apps and browsers refuse the address. */
    'tls.expiring': { title: 'certificate expires within a day', priority: 5, webhook: true, pushEveryMs: EACH, banner: true },
    'sec.role': { title: 'a role changed', priority: 4, webhook: true, pushEveryMs: EACH, banner: true },
    'sec.password-burst': { title: PASSWORD_BURST_ALERT_WORDS.title, priority: 3, webhook: true, pushEveryMs: DAY, banner: true },
    'sec.claim': { title: 'claimed with its claim code', priority: 4, webhook: true, pushEveryMs: EACH, banner: true },
    'sec.claim-guess': { title: 'wrong claim proofs', priority: 3, webhook: true, pushEveryMs: DAY, banner: true },
    'sec.keys': { title: 'a sign-in key or code changed', priority: 3, webhook: true, pushEveryMs: EACH, banner: true },
    'sec.replaced': { title: 'replaced by another server', priority: 5, webhook: true, pushEveryMs: DAY, banner: true },
    'sec.name': { title: 'its address is not its own', priority: 4, webhook: true, pushEveryMs: DAY, banner: true },
    /** An AI assistant connected to /mcp or disconnected (admin MCP design §8), told as a role change is; or it took posts down. */
    'sec.agent': { title: 'an AI assistant connected, disconnected or took posts down', priority: 4, webhook: true, pushEveryMs: EACH, banner: true },
    /** Owner-delete S5 (design case 18 §7): a restore or roll-back, and refused uploads of another community's backup. */
    'sec.restore': { title: 'restored from a backup', priority: 4, webhook: true, pushEveryMs: EACH, banner: true },
    /** A change to where backups go or who copies this server: one line each, folded hourly past the actor's bound. */
    'sec.backups': { title: 'a backup setting changed', priority: 3, webhook: true, pushEveryMs: EACH, banner: true },
    /** Members removed by an admin, branches pruned by an owner, accounts moved to a new phone by a re-key: a day's count. */
    'sec.members': { title: 'members removed, moved or paused', priority: 3, webhook: true, pushEveryMs: EACH, banner: true },
    /** The community's name, callsign or contacts changed by an admin; how this community works changed, by an owner. */
    'sec.settings': { title: "the community's details changed", priority: 2, webhook: true, pushEveryMs: EACH, banner: true },
    /**
     * An owner's own act on the address (taken offline, a new name over the live one, a spare name released, a new tunnel
     * key): its own row, never sec.name's, so it neither reads as a hijack nor stamps sec.name's day (#2033 B1).
     */
    'sec.address': { title: 'its address changed', priority: 4, webhook: true, pushEveryMs: EACH, banner: true },
    'sec.more': { title: 'more security changes', priority: 4, webhook: true, pushEveryMs: EACH, banner: true },
    /** The record of an acknowledgement, kept in the history only: who saw them, as a role, and when. */
    'sec.seen': { title: 'security alerts marked as seen', priority: 2, webhook: false, pushEveryMs: 0, banner: false },
    /** A logger.security() line was written (design §3.2): kept in the history only, one line per category, counted. */
    'sec.log': { title: 'security log lines', priority: 1, webhook: false, pushEveryMs: 0, banner: false },
    /**
     * A notice from the address service (services/registrar-notices.ts, registrar slice S2): once per notice, in the server's
     * own words by its level (security-signal.ts REGISTRAR_NOTICE_WORDS); what it says is shown in Settings only.
     */
    'reg.notice': { title: 'a message from the address service', priority: 3, webhook: true, pushEveryMs: EACH, banner: true },
    /** Reports in the Manager's queue (noteNewReport): the first at once, the rest of the fold window as one line. */
    'reports.new': { title: 'new reports waiting', priority: 3, webhook: true, pushEveryMs: EACH, banner: false },
    /** A report in the child-safety category, told at once, urgent: a member's first in their hour, up to 10 an hour. */
    'reports.child': { title: 'a child-safety report waiting', priority: 5, webhook: true, pushEveryMs: EACH, banner: false },
    /** The child-safety reports past those bounds, counted: one urgent line, told within about 10 minutes. */
    'reports.child-more': { title: 'more child-safety reports waiting', priority: 5, webhook: true, pushEveryMs: EACH, banner: false },
    /** More new members in a day than DOOR_BUSY_NEW_MEMBERS_PER_DAY (engine/door-signal.ts doorBusy): told when it rises. */
    'door.busy': { title: 'sign-ups busier than usual', priority: 3, webhook: true, pushEveryMs: DAY, banner: false },
    /** The node-wide knock ceiling reached (engine/knocks.ts KNOCK_RULES): told at most once per UTC day when an applicant is turned away as busy. */
    'knock.busy': { title: 'requests to join ceiling reached', priority: 3, webhook: true, pushEveryMs: DAY, banner: false },
    /** A request to join has waited 7 days without an answer (front doors S1). */
    'knock.waiting': { title: 'a request to join is waiting', priority: 3, webhook: true, pushEveryMs: DAY, banner: false },
    /** Signed requests turned away for room in the nonce store (nonceConditions): 4 when a member is, or the newer accounts' share is full. */
    'requests.flood': { title: 'signed requests turned away', priority: 3, webhook: true, pushEveryMs: DAY, banner: true },
    /** The vouching reset at this release's first boot (db/vouch-reset.ts, R0): its counts, told once. */
    'reset.vouching': { title: 'old vouching turned off', priority: 2, webhook: true, pushEveryMs: EACH, banner: false },
};

/** Told because members reported: urgent ones too are never kept over another line (keepIn), and the same line is counted. */
const REPORT_KEYS: ReadonlySet<AlertKey> = new Set<AlertKey>(['reports.new', 'reports.child', 'reports.child-more']);

/** Told once each, counted in the banner for a day or until an owner acknowledges them. */
const SECURITY_ONE_SHOTS: ReadonlySet<AlertKey> = new Set<AlertKey>([
    'sec.role', 'sec.claim', 'sec.keys', 'sec.more', 'sec.agent', 'sec.restore', 'sec.backups', 'sec.members', 'sec.settings',
    'sec.address', 'reg.notice',
]);
/** Going on while it is seen; over after an hour without another (then the usual 15-minute hold). */
const SECURITY_SEEN: ReadonlySet<AlertKey> = new Set<AlertKey>(['sec.password-burst', 'sec.claim-guess']);
const SECURITY_QUIET_MS = 60 * 60_000;
const SECURITY_BANNER_MS = DAY;

export const ALERT_KEYS = Object.keys(ROWS) as AlertKey[];

export interface Condition {
    key: AlertKey;
    active: boolean;
    /** The condition in the server's own words, with counts: nothing per member. */
    detail: string;
    since?: number;
    /** Overrides the row's priority (an unclean stop whose integrity check failed is urgent). */
    priority?: AlertPriority;
    /** Told once and not kept active (the watchdog restarted us). */
    oneShot?: boolean;
    /** Never dropped from the channel's queue, the history or the Alerts card to make room (an owner made, break-glass). */
    high?: boolean;
    /** false: told on the channel and in the card, not pushed (past its actor's bound). */
    push?: boolean;
    /** Members pushed with the owners for it (an owner or admin who lost the role): never kept. */
    alsoPush?: string[];
    /** A count's line (SecurityNote.perDay): it replaces the same count's earlier line of the last day. */
    dayLine?: string;
    /** Not active because another row took over and tells what happened instead (a certificate that expired un-renewed
     *  is tls.fallback's): its end leaves the book after ALERT_CLEAR_HOLD_MS like any other, but is never told. */
    endUntold?: boolean;
}

export interface AlertEvent {
    key: AlertKey;
    kind: 'raised' | 'still' | 'cleared';
    at: number;
    since: number;
    priority: AlertPriority;
    detail: string;
    /** Never dropped to make room (Condition.high; urgent ones too, but never a report's: REPORT_KEYS). */
    high?: boolean;
    /** The same line told this many times while it waited (or, for a security event, in the card). */
    count?: number;
    /**
     * In the card only: told while this server was a standby, about its own sign-in (the review's N7 b). A take-over
     * replaces the roles, password and codes it was about, so once this is the main server it leaves the card and the
     * banner; the history keeps it.
     */
    standby?: true;
    /** A count's line (Condition.dayLine): one per count and day in each list, the newest words in place of the older. */
    dayLine?: string;
}

/** One actor's hour (raiseSecurity): what went out at once, and what folds into the hour's one line. */
interface ActorHour {
    from: number;
    pushed: number;
    highPushed: number;
    folded: number;
    foldedHigh: number;
    role: string;
    /**
     * Quiet notes told this hour (SecurityNote.quiet), unpushed: their own allowance, so they never use the pushes of the
     * act's own pushed line (#2033 C1-B1: two role holders removed folded the admin's next role grant). Left out: none yet.
     */
    quietTold?: number;
    /** The fold line's own words (SecurityNote.foldAs), `{n}` the count. */
    foldAs?: { one: string; many: string };
}

interface Raised {
    since: number;
    detail: string;
    toldAt: number;
    priority: AlertPriority;
    /** When it was first seen over, while that end waits ALERT_CLEAR_HOLD_MS to be told. */
    endedAt?: number;
}

interface ChannelState {
    lastOkAt: number | null;
    lastTriedAt: number | null;
    failedInARow: number;
    error: string | null;
    nextTryAt: number;
}

interface BookState {
    raised: Partial<Record<AlertKey, Raised>>;
    clearedAt: Partial<Record<AlertKey, number>>;
    waiting: AlertEvent[];
    history: AlertEvent[];
    pushedAt: Partial<Record<AlertKey, number>>;
    sentAt: number[];
    channel: ChannelState;
    dropped: number;
    diskTicks: Record<'80' | '90' | '95', number>;
    watchdogRecoveries: number | null;
    /** When a 'seen' security row was last seen (wrong passwords): it ends after an hour without another. */
    seenAt: Partial<Record<AlertKey, number>>;
    /** What an owner acknowledged: the replaced record (by when it was found), and one-shot security events up to when. */
    acked: { replaced?: string; oneShotsAt?: number };
    /** The one-shot security events of the last day for the card and the banner, apart from the history and the queue. */
    recent: AlertEvent[];
    /** Each actor's hour of security events, by a hash of who acted (never the key itself). */
    actors: Record<string, ActorHour>;
    /** The open fold window of new reports (noteNewReport): when its first was told, and what came in after it, by kind. */
    reports: ReportWindow | null;
    /** Child-safety reports (noteNewReport): those told at once in the last hour, each reporter's hour, the open summary. */
    child: ChildReports;
    /** The counts of SecurityNote.perDay lines, by key and words: the open window's first event and how many since. */
    dayCounts: Record<string, DayCount>;
    /** When this book was begun again because the one on disk couldn't be read (readState): what it held is gone. */
    lostAt?: number;
}

/**
 * A count's window (SecurityNote.perDay): it opens at its first event and runs a day (#2033 C1-N1), so its line counts
 * everything since then and a later window's line never takes its place.
 */
interface DayCount {
    from: number;
    n: number;
}

interface ChildReports {
    /** When each line was told on its own (a member's first, a member's hour folded), the last hour's: at most REPORT_CHILD_AT_ONCE_PER_HOUR. */
    told: number[];
    /** Each reporter's hour, by a hash of who reported (never the key itself): when it began, and their reports after the first. */
    reporters: Record<string, { from: number; folded: number }>;
    /** Those past the server's hourly bound: counted from `from`, told as one line REPORT_CHILD_SUMMARY_MS later; who by hash, for a count. */
    summary: { from: number; count: number; reporters: string[] } | null;
}

interface ReportWindow {
    from: number;
    folded: number;
    kinds: Partial<Record<ReportKind, number>>;
}

const emptyChannel = (): ChannelState => ({ lastOkAt: null, lastTriedAt: null, failedInARow: 0, error: null, nextTryAt: 0 });
const emptyState = (): BookState => ({
    raised: {}, clearedAt: {}, waiting: [], history: [], pushedAt: {}, sentAt: [], channel: emptyChannel(), dropped: 0,
    diskTicks: { '80': 0, '90': 0, '95': 0 }, watchdogRecoveries: null, seenAt: {}, acked: {}, recent: [], actors: {}, reports: null,
    child: { told: [], reporters: {}, summary: null }, dayCounts: {},
});

let clockOffsetMs = 0;
const now = () => Date.now() + clockOffsetMs;

/** A suite moves the alert clock forward (a day of reminders, an hour of the cap) in a second. */
export function setAlertsClockForTests(offsetMs: number): void {
    clockOffsetMs = offsetMs;
}

let state: BookState | null = null;

function stateFile(): string {
    return path.join(dataDir(), ALERTS_STATE_FILE);
}

function readState(): BookState {
    if (state) return state;
    try {
        const parsed = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
        state = { ...emptyState(), ...parsed, channel: { ...emptyChannel(), ...(parsed?.channel ?? {}) }, dayCounts: dayCountsOf(parsed?.dayCounts) };
    } catch (e) {
        // No book yet is a first start. One that is there but can't be read is lost, and the new one says so
        // (alertBookLostLately), so Settings never takes its empty list for "all clear" (review r4309393945).
        const missing = (e as NodeJS.ErrnoException)?.code === 'ENOENT';
        // A parse error's message quotes the file, so never logged.
        const why = e instanceof SyntaxError ? 'it is not JSON' : errorMessage(e);
        if (!missing) logger.warn('SYS', `[Alerts] Could not read the alert book, so began a new one: ${why}`);
        state = missing ? emptyState() : { ...emptyState(), lostAt: now() };
    }
    return state!;
}

/**
 * The count windows a book on disk holds, read at boot: an entry of another shape (the hour buckets kept before
 * #2033 C1-N1, `{ "<hour>": n }`) is dropped, so its count starts again with its next event.
 */
function dayCountsOf(raw: unknown): Record<string, DayCount> {
    const out: Record<string, DayCount> = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [id, c] of Object.entries(raw as Record<string, unknown>)) {
        const { from, n } = (c && typeof c === 'object' ? c : {}) as Partial<Record<keyof DayCount, unknown>>;
        if (typeof from === 'number' && Number.isFinite(from) && typeof n === 'number' && Number.isFinite(n) && n > 0) out[id] = { from, n };
    }
    return out;
}

function writeState(): void {
    if (!state) return;
    try {
        writeFileAtomic(stateFile(), JSON.stringify(state), { mode: 0o600 });
    } catch (e) {
        logger.warn('SYS', `[Alerts] Could not keep the alert book: ${errorMessage(e)}`);
    }
}

/** Read the book from disk again at the next event, as a restart does (a suite checking what a boot keeps). */
export function rereadAlertsForTests(): void {
    state = null;
}

/** Forget everything (a suite starting a step from nothing). */
export function resetAlertsForTests(): void {
    state = emptyState();
    writeState();
}

// ── The channel ─────────────────────────────────────────────────────────────────────────────

export type AlertFormat = 'ntfy' | 'json';

export interface AlertChannel {
    source: 'env' | 'settings';
    url: string;
    format: AlertFormat;
    token: string | null;
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/** Why a URL can't be the channel, in words that never repeat it; null when it can. */
export function checkChannelUrl(raw: unknown): string | null {
    if (typeof raw !== 'string' || !raw.trim()) return 'The address is empty';
    if (raw.length > 2048) return 'The address is longer than 2048 characters';
    let u: URL;
    try { u = new URL(raw.trim()); } catch { return 'The address is not a URL'; }
    if (u.username || u.password) return 'Put no name or password in the address: use the token field';
    if (u.protocol === 'http:' && !LOOPBACK.has(u.hostname)) return 'The address must start with https:// (http:// only on this machine)';
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'The address must start with https://';
    return null;
}

function checkToken(raw: unknown): string | null {
    if (raw === undefined || raw === null || raw === '') return null;
    if (typeof raw !== 'string' || raw.length > 512 || !/^[\x21-\x7e]+$/.test(raw)) return 'The token must be up to 512 visible characters, no spaces';
    return null;
}

function settingsFile(): string {
    return path.join(dataDir(), ALERTS_SETTINGS_FILE);
}

/** The channel: .env's when its URL is set there, else the one set in Settings, else none. */
export function readAlertChannel(env: NodeJS.ProcessEnv = process.env): AlertChannel | null {
    const envUrl = env.ALERTS_WEBHOOK_URL?.trim();
    if (envUrl) {
        if (checkChannelUrl(envUrl) || checkToken(env.ALERTS_WEBHOOK_TOKEN?.trim())) return null;
        return { source: 'env', url: envUrl, format: env.ALERTS_WEBHOOK_FORMAT?.trim() === 'json' ? 'json' : 'ntfy', token: env.ALERTS_WEBHOOK_TOKEN?.trim() || null };
    }
    try {
        const s = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
        if (typeof s?.url !== 'string' || checkChannelUrl(s.url)) return null;
        return { source: 'settings', url: s.url, format: s.format === 'json' ? 'json' : 'ntfy', token: typeof s.token === 'string' && s.token ? s.token : null };
    } catch {
        return null;
    }
}

/** A .env channel that can't be used, by setting name, never its value; else a Settings one that can't be. */
function envChannelProblem(env: NodeJS.ProcessEnv = process.env): string | null {
    const envUrl = env.ALERTS_WEBHOOK_URL?.trim();
    if (!envUrl) return settingsChannelProblem();
    const bad = checkChannelUrl(envUrl);
    if (bad) return `ALERTS_WEBHOOK_URL in .env can't be used: ${bad.toLowerCase()}.`;
    const badToken = checkToken(env.ALERTS_WEBHOOK_TOKEN?.trim());
    if (badToken) return `ALERTS_WEBHOOK_TOKEN in .env can't be used: ${badToken.toLowerCase()}.`;
    return null;
}

/** A channel file that is there but can't be used (unreadable, not JSON, a bad address), never repeating what it holds. */
function settingsChannelProblem(): string | null {
    const lead = "The alert channel kept in Settings (data/alerts.json)";
    let raw: string;
    try {
        raw = fs.readFileSync(settingsFile(), 'utf8');
    } catch (e) {
        return (e as NodeJS.ErrnoException)?.code === 'ENOENT' ? null : `${lead} can't be read: set it again.`;
    }
    let s: any;
    try { s = JSON.parse(raw); } catch { return `${lead} is not readable: set it again.`; }
    const bad = checkChannelUrl(s?.url);
    return bad ? `${lead} can't be used: ${bad.toLowerCase()}. Set it again.` : null;
}

/** Set (or with `remove`, take away) the channel kept in Settings. A token left out keeps the stored one for the same URL. */
export function updateAlertChannel(input: { url?: unknown; format?: unknown; token?: unknown; remove?: unknown }):
    { ok: true } | { ok: false; error: string } {
    if (process.env.ALERTS_WEBHOOK_URL?.trim()) return { ok: false, error: 'The alert channel is set in .env (ALERTS_WEBHOOK_URL): change it there' };
    const file = settingsFile();
    const old = readAlertChannel();
    if (input.remove === true) {
        try {
            fs.unlinkSync(file);
        } catch (e) {
            if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') {
                return { ok: false, error: "The channel kept in Settings (data/alerts.json) could not be removed: remove that file by hand" };
            }
        }
        if (old) tellOldChannel(old, 'removed');
        return { ok: true };
    }
    const bad = checkChannelUrl(input.url);
    if (bad) return { ok: false, error: bad };
    if (input.format !== undefined && input.format !== 'ntfy' && input.format !== 'json') return { ok: false, error: "The format is 'ntfy' or 'json'" };
    const badToken = checkToken(input.token);
    if (badToken) return { ok: false, error: badToken };
    const url = (input.url as string).trim();
    const before = readAlertChannel();
    const token = typeof input.token === 'string' && input.token ? input.token
        : input.token === undefined && before?.source === 'settings' && before.url === url ? before.token : null;
    writeFileAtomic(file, JSON.stringify({ url, format: input.format === 'json' ? 'json' : 'ntfy', token }, null, 2), { mode: 0o600 });
    try { fs.chmodSync(file, 0o600); } catch { /* the rename kept the temp file's mode */ }
    // A new or cleared token for the same channel can cut it off as surely as a new address (a protected ntfy topic), so
    // the old token's holder is told, in words that say what changed and nothing else (#2033 N3, C1-N2).
    if (old && old.url !== url) tellOldChannel(old, 'changed');
    else if (old && old.token !== token) tellOldChannel(old, 'token');
    const s = readState();
    s.channel = emptyChannel();
    writeState();
    return { ok: true };
}

/**
 * The last message to a channel an owner changed or took away (design case 18 §7, C11): sent to the OLD channel, so
 * whoever watched it learns it no longer hears from this server. For a token changed on the same channel ('token'), one
 * line saying so, with the old token. Straight to it, outside the book and its queue, under the hard ceiling; never retried.
 */
function tellOldChannel(old: AlertChannel, how: 'changed' | 'removed' | 'token'): void {
    const s = readState();
    const t = now();
    if (sentThisHour(s, t) >= ALERT_HOURLY_CEILING) return;
    s.sentAt.push(t);
    const community = communityName();
    const text = how === 'removed' ? OWNER_ALERT_WORDS.channelRemoved(community)
        : how === 'token' ? OWNER_ALERT_WORDS.channelTokenChanged : OWNER_ALERT_WORDS.channelChanged(community);
    const subject = how === 'token' ? `${community}: the alert channel's token was changed` : `${community}: the alert channel was ${how}`;
    void sendToChannel(old, { subject, priority: 4, click: settingsLink(), events: [], text })
        .catch(() => undefined);
}

/** Two letters of a country under which names are registered a level down (example.co.uk, example.com.au). */
const SECOND_LEVEL = /^(com|co|net|org|gov|edu|ac|or|ne|go|gob|nic|ltd|plc|sch|mil|nom|id)$/;

/**
 * The part of a host a screen may show: its registrable domain (ntfy.sh, example.co.uk), with `…` for any subdomain
 * left out, since webhook services key a channel by its subdomain. An IP address is shown as it is; never a port.
 */
export function shownHost(hostname: string): string {
    if (LOOPBACK.has(hostname) || hostname.startsWith('[') || /^\d+\.\d+\.\d+\.\d+$/.test(hostname)) return hostname;
    const labels = hostname.replace(/\.$/, '').split('.');
    const n = labels.length >= 3 && labels[labels.length - 1].length === 2 && SECOND_LEVEL.test(labels[labels.length - 2]) ? 3 : 2;
    return labels.length > n ? `….${labels.slice(-n).join('.')}` : labels.join('.');
}

/** The channel as a screen may show it: the scheme and registrable domain, never a subdomain, the path (an ntfy topic's name is its secret) or the token. */
export function describeChannel(c: AlertChannel): { source: AlertChannel['source']; format: AlertFormat; where: string; tokenSet: boolean } {
    let where = 'set';
    try {
        const u = new URL(c.url);
        where = `${u.protocol}//${shownHost(u.hostname)}/…`;
    } catch { /* checked when set */ }
    return { source: c.source, format: c.format, where, tokenSet: !!c.token };
}

// ── Words ──────────────────────────────────────────────────────────────────────────────────

function when(ms: number): string {
    return `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function communityName(): string {
    try {
        const lc = getLocalConfig() as any;
        // The callsign fallback is cleaned as the name is (#2033 N6): no control or bidi character reaches a title.
        return cleanLabel(String(lc.communityName || lc.callsign || ''), 60) ?? 'Your BeanPool server';
    } catch {
        return 'Your BeanPool server';
    }
}

function settingsLink(): string | null {
    try {
        const base = resolvePublicNodeUrl();
        return base ? `${base}/settings#section=home` : null;
    } catch {
        return null;
    }
}

export interface AlertMessage {
    subject: string;
    text: string;
    priority: AlertPriority;
    click: string | null;
    events: AlertEvent[];
}

/**
 * ntfy's limit for one message's words (a longer one becomes an attachment, or is refused): no message's text is longer.
 * It bounds the text, an ntfy POST's whole body; a JSON channel's body adds the subject, a 2000-character copy for
 * Discord-style hooks and each shown line's details (sendToChannel), so it is larger.
 */
export const ALERT_MESSAGE_MAX_BYTES = 4096;

const shownPriority = (e: AlertEvent) => (e.kind === 'cleared' ? 2 : e.priority);

/**
 * One message for `events`: the community's name, each condition, since when, what to do. Nothing about any member. At
 * most ALERT_MESSAGE_MAX_BYTES of text: a held queue too long for that (a channel down for hours) says the high lines
 * first, then the other lines before report lines (members' doing), most urgent first, as many as fit, and the rest as a
 * count; `events` is what it shows.
 */
export function composeAlert(community: string, events: AlertEvent[], click: string | null = settingsLink()): AlertMessage {
    const first = events[0];
    const head = first.kind === 'cleared' ? `${ROWS[first.key].title}: resolved` : ROWS[first.key].title;
    const subject = `${community}: ${head}${events.length > 1 ? ` (+${events.length - 1} more)` : ''}`;
    const line = (e: AlertEvent) => {
        const title = ROWS[e.key].title;
        const times = (e.count ?? 1) > 1 ? ` (×${e.count})` : '';
        if (e.kind === 'cleared') return `- RESOLVED (${title}, since ${when(e.since)}): ${e.detail}${times}`;
        return `- ${e.kind === 'still' ? 'STILL ' : ''}${title.toUpperCase()} since ${when(e.since)}: ${e.detail}${times}`;
    };
    const compose = (shown: AlertEvent[]) => [
        `${community}, its BeanPool server:`,
        '',
        ...shown.map(line),
        ...(shown.length < events.length ? [`- And ${events.length - shown.length} more, too many for one message: Settings → Alerts lists them.`] : []),
        '',
        click ? `Open Settings: ${click}` : 'Open Settings on this server to see more.',
        'This message names no member.',
    ].join('\n');
    let shown = events;
    if (Buffer.byteLength(compose(events)) > ALERT_MESSAGE_MAX_BYTES) {
        const ranked = events.map((e, i) => ({ e, i }))
            .sort((a, b) => Number(isHigh(b.e)) - Number(isHigh(a.e)) || Number(REPORT_KEYS.has(a.e.key)) - Number(REPORT_KEYS.has(b.e.key))
                || shownPriority(b.e) - shownPriority(a.e) || a.i - b.i);
        const keep = new Set<AlertEvent>();
        for (const { e } of ranked) {
            if (Buffer.byteLength(compose(events.filter((x) => keep.has(x) || x === e))) <= ALERT_MESSAGE_MAX_BYTES) keep.add(e);
        }
        shown = events.filter((x) => keep.has(x));
    }
    const priority = Math.max(...events.map(shownPriority)) as AlertPriority;
    return { subject, text: compose(shown), priority, click, events: shown };
}

// ── Sending ────────────────────────────────────────────────────────────────────────────────

/** A header value as ntfy reads it: plain ASCII as it is, anything else as an RFC 2047 encoded word. */
function headerText(s: string): string {
    const flat = s.replace(/[\r\n]+/g, ' ');
    return /^[\x20-\x7e]*$/.test(flat) ? flat : `=?UTF-8?B?${Buffer.from(flat, 'utf8').toString('base64')}?=`;
}

const NTFY_TAGS: Record<AlertPriority, string> = { 1: 'bar_chart', 2: 'white_check_mark', 3: 'warning', 4: 'warning', 5: 'rotating_light' };

/**
 * One POST to the channel. A 2xx is delivered; anything else, a redirect included (never followed: `redirect: 'manual'`),
 * is a failure in a few words that never repeat the address or the token.
 *
 * Each POST goes on a connection of its own (`Connection: close`), never on one fetch kept open from the last send. The
 * channel closes an idle connection on its own clock, and fetch only notices when it next reads that socket: a send
 * written onto it first is reset ("other side closed"), and fetch never tries a POST again, so the alert failed as
 * "unreachable" and waited 5 minutes for its retry while Settings showed the channel as failing. It takes the channel's
 * close to land after fetch last read its sockets and before the send is written: a tick's sync work stretches that gap,
 * and fetch's own idle timer, which would otherwise close the connection first, waits on the same busy thread. Measured on
 * Node 22's fetch (HTTP/1.1), the node image's: test-alerts step 11 told its end 5 minutes late (merge-queue run
 * 43647481293). A fetch that speaks HTTP/2 to the channel drops the header, harmlessly. Messages are a few an hour at
 * most (ALERT_HOURLY_CAP), so a new connection each costs nothing.
 */
export async function sendToChannel(c: AlertChannel, m: AlertMessage): Promise<{ ok: true; status: number } | { ok: false; error: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);
    try {
        const headers: Record<string, string> = { Connection: 'close' };
        let body: string;
        if (c.format === 'ntfy') {
            body = m.text;
            headers['Content-Type'] = 'text/plain; charset=utf-8';
            headers.Title = headerText(m.subject);
            headers.Priority = String(m.priority);
            headers.Tags = m.events.every((e) => e.kind === 'cleared') ? 'white_check_mark' : NTFY_TAGS[m.priority];
            if (m.click) headers.Click = m.click;
        } else {
            headers['Content-Type'] = 'application/json';
            body = JSON.stringify({
                subject: m.subject, text: `${m.subject}\n\n${m.text}`, content: `${m.subject}\n\n${m.text}`.slice(0, 2000),
                priority: m.priority, click: m.click,
                events: m.events.map((e) => ({ condition: e.key, state: e.kind, priority: e.priority, since: new Date(e.since).toISOString(), detail: e.detail, count: e.count ?? 1 })),
            });
        }
        if (c.token) headers.Authorization = `Bearer ${c.token}`;
        const res = await fetch(c.url, { method: 'POST', body, headers, signal: controller.signal, redirect: 'manual' });
        // Only the status counts: the answer itself is never read, so a huge one (the channel is the owner's choice, and
        // may misbehave) costs the node nothing.
        await res.body?.cancel().catch(() => undefined);
        if (res.status >= 300 && res.status < 400) return { ok: false, error: `redirected (HTTP ${res.status}); a redirect is not followed` };
        if (res.status < 200 || res.status >= 300) return { ok: false, error: `HTTP ${res.status}` };
        return { ok: true, status: res.status };
    } catch {
        return { ok: false, error: controller.signal.aborted ? 'timed out' : 'unreachable' };
    } finally {
        clearTimeout(timer);
    }
}

function sentThisHour(s: BookState, t: number): number {
    s.sentAt = s.sentAt.filter((x) => t - x < 60 * 60_000);
    return s.sentAt.length;
}

let sending: Promise<void> | null = null;
/** The events being sent: a line told meanwhile is queued apart, never folded into one already on its way. */
let inFlight: readonly AlertEvent[] = [];

/** Sends what waits, when a channel is set and a try is due, inside the hourly cap. One send at a time. */
export function flushAlerts(): Promise<void> {
    if (sending) return sending;
    const s = readState();
    const c = readAlertChannel();
    const t = now();
    if (!c || s.waiting.length === 0 || t < s.channel.nextTryAt) return Promise.resolve();
    const events = s.waiting.slice();
    inFlight = events;
    const top = Math.max(...events.map((e) => (e.kind === 'cleared' ? 2 : e.priority)));
    const count = sentThisHour(s, t);
    // Held, not dropped: they go together once the hour's oldest message is an hour old, or with the next high one. Worked
    // out at every flush, never kept as a retry time, so a high alert is never waiting behind a hold.
    if (count >= ALERT_HOURLY_CEILING || (count >= ALERT_HOURLY_CAP && top < 4)) { inFlight = []; return Promise.resolve(); }
    let more = false;
    sending = (async () => {
        const result = await sendToChannel(c, composeAlert(communityName(), events));
        const after = now();
        s.channel.lastTriedAt = after;
        if (result.ok) {
            s.waiting = s.waiting.filter((e) => !events.includes(e));
            s.channel = { ...s.channel, lastOkAt: after, failedInARow: 0, error: null, nextTryAt: 0 };
            s.sentAt.push(after);
            // What was told while this one was on its way goes now, not with the next tick.
            more = s.waiting.length > 0;
        } else {
            s.channel.failedInARow++;
            s.channel.error = result.error;
            s.channel.nextTryAt = after + ALERT_RETRY_MS;
            logger.warn('SYS', `[Alerts] The alert channel did not take ${events.length} event(s): ${result.error}. Next try in 5 minutes.`);
        }
        writeState();
    })().finally(() => {
        sending = null;
        inFlight = [];
        if (more) void flushAlerts();
    });
    return sending;
}

/** The owners' "Send a test": straight to the channel, outside the book, under the hard ceiling. */
export async function sendTestAlert(): Promise<{ ok: true; status: number } | { ok: false; error: string }> {
    const c = readAlertChannel();
    if (!c) return { ok: false, error: envChannelProblem() ?? 'No alert channel is set' };
    const s = readState();
    if (sentThisHour(s, now()) >= ALERT_HOURLY_CEILING) return { ok: false, error: `${ALERT_HOURLY_CEILING} messages went in the last hour: try again later` };
    const community = communityName();
    const t = now();
    const result = await sendToChannel(c, {
        subject: `Test from ${community}`, priority: 3, click: settingsLink(), events: [],
        text: `Test from ${community}, its BeanPool server: alerts reach this channel. Sent ${when(t)}.`,
    });
    if (result.ok) s.sentAt.push(now());
    s.channel.lastTriedAt = now();
    if (result.ok) s.channel = { ...s.channel, lastOkAt: now(), failedInARow: 0, error: null };
    else s.channel.error = result.error;
    writeState();
    return result;
}

// ── The book ───────────────────────────────────────────────────────────────────────────────

function owners(): string[] {
    return (db.prepare(
        `SELECT nr.member_pubkey AS pk FROM node_roles nr JOIN members m ON nr.member_pubkey = m.public_key
         WHERE nr.role = 'owner' AND ${NODE_ROLE_ACTS}`,
    ).all() as { pk: string }[]).map((r) => r.pk);
}

const DISK_LEVEL: Partial<Record<AlertKey, number>> = { 'disk.80': 80, 'disk.90': 90, 'disk.95': 95 };

/**
 * One push to the owners for everything this tick told that may push: each condition at most once per its interval, and
 * the disk as one condition (a level under a higher one that is active is counted as told, never named).
 */
function pushOwners(s: BookState, events: readonly AlertEvent[], t: number,
    quiet: ReadonlySet<AlertEvent> = new Set(), also: ReadonlyMap<AlertEvent, string[]> = new Map()): void {
    if (getNodeRole() !== 'primary') return;
    const due = events.filter((e) => {
        if (quiet.has(e)) return false;
        const every = ROWS[e.key].pushEveryMs;
        const last = s.pushedAt[e.key];
        return every !== 0 && e.kind !== 'cleared' && (every === EACH || last === undefined || t - last >= every);
    });
    if (!due.length) return;
    for (const e of due) s.pushedAt[e.key] = t;
    const topDisk = Math.max(0, ...(Object.keys(s.raised) as AlertKey[]).map((k) => DISK_LEVEL[k] ?? 0));
    const shown = due.filter((e) => (DISK_LEVEL[e.key] ?? topDisk) >= topDisk).sort((a, b) => b.priority - a.priority);
    if (!shown.length) return;
    try {
        // The owners are pushed everything shown; a member pushed with them (an admin, of reports; one who lost a role) is
        // pushed only what named them, never the owners' other lines (the deciding review of #1850, finding 3). Members
        // shown the same lines share one push.
        const groups = new Map<string, { lines: AlertEvent[]; to: string[] }>();
        const add = (pk: string, lines: AlertEvent[]) => {
            const k = lines.map((e) => shown.indexOf(e)).join(',');
            const g = groups.get(k) ?? groups.set(k, { lines, to: [] }).get(k)!;
            if (!g.to.includes(pk)) g.to.push(pk);
        };
        const ownerKeys = owners();
        for (const pk of ownerKeys) add(pk, shown);
        const others = new Map<string, AlertEvent[]>();
        for (const e of shown) {
            for (const pk of also.get(e) ?? []) if (!ownerKeys.includes(pk)) (others.get(pk) ?? others.set(pk, []).get(pk)!).push(e);
        }
        for (const [pk, lines] of others) add(pk, lines);
        for (const { lines, to } of groups.values()) {
            const first = lines[0];
            dispatchPushNotification(to, 'SYSTEM', `${communityName()}: ${ROWS[first.key].title}${lines.length > 1 ? ` (+${lines.length - 1} more)` : ''}`,
                first.detail, { kind: 'server_alert', alert: first.key, section: 'home' }, 'marketplace', 'owner.alert');
        }
    } catch (err) {
        logger.warn('SYS', `[Alerts] The owners' push failed: ${errorMessage(err)}`);
    }
}

/**
 * Applies the conditions: raises what started, reminds of what lasted a day, clears what ended, and sends what waits.
 * Conditions not in `conditions` are left as they are.
 */
export async function updateAlerts(conditions: readonly Condition[]): Promise<AlertEvent[]> {
    const s = readState();
    const t = now();
    const told: AlertEvent[] = [];
    const quiet = new Set<AlertEvent>();
    const also = new Map<AlertEvent, string[]>();
    const tell = (e: AlertEvent) => {
        told.push(e);
        const security = SECURITY_ONE_SHOTS.has(e.key);
        keepIn(s.history, e, MAX_HISTORY, security || REPORT_KEYS.has(e.key));
        if (security) {
            const standby = getNodeRole() === 'backup';
            s.recent = s.recent.filter((x) => t - x.at < SECURITY_BANNER_MS && x.at > (s.acked.oneShotsAt ?? 0) && (standby || !x.standby));
            keepIn(s.recent, standby ? { ...e, standby: true } : { ...e }, MAX_RECENT, true);
        }
        if (ROWS[e.key].webhook) s.dropped += keepIn(s.waiting, { ...e }, MAX_WAITING, true);
    };
    for (const c of conditions) {
        const r = s.raised[c.key];
        const priority = c.priority ?? ROWS[c.key].priority;
        if (c.active && c.oneShot) {
            const e: AlertEvent = {
                key: c.key, kind: 'raised', at: t, since: c.since ?? t, priority, detail: c.detail, ...(c.high ? { high: true } : {}),
                ...(c.dayLine ? { dayLine: c.dayLine } : {}),
            };
            tell(e);
            if (c.push === false) quiet.add(e);
            if (c.alsoPush?.length) also.set(e, c.alsoPush);
        } else if (c.active && !r) {
            const since = c.since ?? t;
            s.raised[c.key] = { since, detail: c.detail, toldAt: t, priority };
            const cleared = s.clearedAt[c.key];
            tell({ key: c.key, kind: cleared !== undefined && t - cleared < ALERT_FLAP_MS ? 'still' : 'raised', at: t, since, priority, detail: c.detail });
        } else if (c.active && r) {
            // Back before its end was told: nothing to tell, it just goes on.
            delete r.endedAt;
            r.detail = c.detail;
            if (priority > r.priority) {
                // Worse than when it was told (an unclean stop whose check then failed): told again now, and pushed again
                // even inside its push interval (wrong passwords from one address, then from many).
                r.priority = priority;
                r.toldAt = t;
                delete s.pushedAt[c.key];
                tell({ key: c.key, kind: 'raised', at: t, since: r.since, priority, detail: c.detail });
            } else if (t - r.toldAt >= ALERT_REMIND_MS) {
                r.toldAt = t;
                tell({ key: c.key, kind: 'still', at: t, since: r.since, priority: r.priority, detail: c.detail });
            }
        } else if (!c.active && r) {
            if (r.endedAt === undefined) {
                r.endedAt = t;
            } else if (t - r.endedAt >= ALERT_CLEAR_HOLD_MS) {
                delete s.raised[c.key];
                s.clearedAt[c.key] = t;
                if (!c.endUntold) tell({ key: c.key, kind: 'cleared', at: t, since: r.since, priority: r.priority, detail: c.detail });
            }
        }
    }
    pushOwners(s, told, t, quiet, also);
    writeState();
    await flushAlerts();
    return told;
}

/**
 * A report line, however urgent, is not: members can file 10 an hour each, and their lines must never push a security
 * line out of the history or the channel's queue (the deciding reviews of #1850, finding 1): keepIn drops report lines
 * first, and composeAlert shows them after every other line.
 */
const isHigh = (e: AlertEvent) => !REPORT_KEYS.has(e.key) && (!!e.high || e.priority >= 5);

/**
 * Adds `e` to a bounded list: the same line already there (same row, kind and words, and not on its way to the channel)
 * is counted (×n) and moved last instead, when `coalesce`. Past `max`, the oldest report line makes room first, then the
 * oldest line that is not high; a high one never does (four times `max` is the last stop for a list of nothing but high
 * lines, which the coalescing keeps to a handful). A new report line with no older one to drop makes room with the oldest
 * disk, backup or other condition line that is not high, never a security line, and only then drops itself: so a
 * history full of daily reminders still shows the reports (the deciding review of #1850, confirmation 2, finding 1).
 * A count's line (dayLine) takes the place of the same count's earlier line of its day that is not on its way: a day's
 * removals are one line, the newest count, however many there were (#2033 B2). The id carries when the day opened, so a
 * later day's line is a line of its own (#2033 C1-N1).
 * Returns how many lines were dropped.
 */
function keepIn(list: AlertEvent[], e: AlertEvent, max: number, coalesce: boolean): number {
    const older = e.dayLine ? list.findIndex((x) => x.dayLine === e.dayLine && e.at - x.at < DAY && !inFlight.includes(x)) : -1;
    if (older >= 0) {
        const [x] = list.splice(older, 1);
        list.push({ ...e, priority: Math.max(x.priority, e.priority) as AlertPriority });
        return 0;
    }
    const same = coalesce ? list.findIndex((x) => x.key === e.key && x.kind === e.kind && x.detail === e.detail && !inFlight.includes(x)) : -1;
    if (same >= 0) {
        const [x] = list.splice(same, 1);
        list.push({ ...x, at: e.at, priority: Math.max(x.priority, e.priority) as AlertPriority, count: (x.count ?? 1) + (e.count ?? 1) });
        return 0;
    }
    list.push(e);
    let dropped = 0;
    while (list.length > max) {
        let i = list.findIndex((x) => REPORT_KEYS.has(x.key) && x !== e && !inFlight.includes(x));
        if (i < 0 && REPORT_KEYS.has(e.key)) i = list.findIndex((x) => !isHigh(x) && !REPORT_KEYS.has(x.key) && !x.key.startsWith('sec.') && !inFlight.includes(x));
        if (i < 0 && REPORT_KEYS.has(e.key)) i = list.indexOf(e);
        if (i < 0) i = list.findIndex((x) => !isHigh(x) && !inFlight.includes(x));
        if (i < 0 && list.length <= 4 * max) break;
        list.splice(Math.max(i, 0), 1);
        dropped++;
    }
    return dropped;
}

// ── Security events (S4) ───────────────────────────────────────────────────────────────────

/** One event told once (a role changed, the community claimed): pushed to the owners, one line on the channel. */
export function raiseOnce(key: AlertKey, detail: string, priority?: AlertPriority): Promise<AlertEvent[]> {
    return updateAlerts([{ key, active: true, oneShot: true, detail, priority }]);
}

function happened(note: SecurityNote): boolean {
    if (!note.stillTrue) return true;
    try { return note.stillTrue(); } catch { return false; }
}

/**
 * A note from a security source (services/security-signal.ts). Inside a database transaction it waits until the
 * transaction is over, and is told only if it happened: a grant inside a claim that rolled back is no grant.
 */
export function raiseSecurity(note: SecurityNote): Promise<AlertEvent[]> {
    if (db.inTransaction) {
        return new Promise((resolve) => setImmediate(() => { resolve(raiseSecurity(note)); }));
    }
    if (!happened(note)) return Promise.resolve([]);
    let lineId: string | undefined;
    if (note.perDay) { const c = dayCountWords(note.key, note.perDay, note.perDayAdds ?? 1); lineId = c.lineId; note = { ...note, detail: c.words }; }
    if (note.state === undefined) return raiseBounded(note, lineId);
    if (note.state === 'seen') {
        readState().seenAt[note.key] = now();
    }
    return updateAlerts([{ key: note.key, active: note.state !== false, detail: note.detail, priority: note.priority }]);
}

const HOUR_MS = 60 * 60_000;

/** The line a count is told on (SecurityNote.perDay): its key and words. */
const dayLineOf = (key: AlertKey, words: { one: string }) => `${key}:${words.one}`;

/**
 * `adds` more of a counted line, in its words for its day (#2033 N8: not the UTC day, which restarted mid-morning in
 * Australia): `one` while the count is 1, else `many` with the count. The day opens at the count's first event and
 * runs 24 hours (#2033 C1-N1); the line's id carries when it opened, so a line only ever takes the place of its own
 * day's earlier line, never one whose events it does not count.
 */
function dayCountWords(key: AlertKey, words: { one: string; many: string }, adds: number): { words: string; lineId: string } {
    const s = readState();
    const t = now();
    const counts = s.dayCounts;
    for (const [id, c] of Object.entries(counts)) if (t - c.from >= DAY) delete counts[id];
    const id = dayLineOf(key, words);
    const c = (counts[id] ??= { from: t, n: 0 });
    c.n += Math.max(1, Math.floor(adds));
    return { words: c.n === 1 ? words.one : words.many.replace('{n}', String(c.n)), lineId: `${id}@${c.from}` };
}

function actorId(actor: string): string {
    return crypto.createHash('sha256').update(`beanpool-alerts-actor:${actor}`).digest('hex').slice(0, 24);
}

/**
 * A one-shot security event under its actor's bound: in each actor's hour, the first SECURITY_PUSHES_PER_HOUR are told
 * and pushed at once, and as many high ones (an owner made or removed, break-glass) besides. Past that, a high one is
 * still told on the channel and in the card, unpushed; any other is only counted. When the hour is over, what was
 * counted is told as one line, pushed: "N more changes by the same admin". One admin flipping a moderator 200 times
 * an hour sends each owner 4 pushes, not 200, and never pushes a real owner grant out of the channel. A quiet note (its act
 * pushed another line) has as many tellings of its own, unpushed, and past them is counted for the hour's line.
 */
function raiseBounded(note: SecurityNote, lineId?: string): Promise<AlertEvent[]> {
    const s = readState();
    const t = now();
    const id = actorId(note.actor ?? 'server');
    const before = foldedConditions(s, t, id);
    const w = s.actors[id] ??= {
        from: t, pushed: 0, highPushed: 0, folded: 0, foldedHigh: 0, role: note.actorRole ?? 'server', ...(note.foldAs ? { foldAs: note.foldAs } : {}),
    };
    // A quiet note is bounded in its actor's hour too (#2033 B2): one admin removing 55 role holders tells the first few,
    // unpushed, and folds the rest into the hour's line, so their lines never push an earlier one out. Its own allowance
    // (#2033 C1-B1): it never uses a push, so the act's pushed line (sec.role) and the admin's next grant still push.
    let push = true;
    if (note.quiet) {
        if ((w.quietTold ?? 0) < SECURITY_PUSHES_PER_HOUR) w.quietTold = (w.quietTold ?? 0) + 1;
        else { push = false; w.folded++; }
    } else if (note.high && w.highPushed < SECURITY_PUSHES_PER_HOUR) w.highPushed++;
    else if (!note.high && w.pushed < SECURITY_PUSHES_PER_HOUR) w.pushed++;
    else {
        push = false;
        w.folded++;
        if (note.high) w.foldedHigh++;
    }
    const tellIt = push || !!note.high;
    if (note.quiet) push = false;
    // A count past the bound is not told again, but its line in the history and the card says the count (#2033 C1-N3):
    // the same line's words, in place. Not sent, not pushed: the hour's line tells the channel and the owners.
    if (!tellIt && lineId) for (const x of [...s.history, ...s.recent]) if (x.dayLine === lineId) x.detail = note.detail;
    const conditions = [...before];
    if (tellIt) {
        conditions.push({
            key: note.key, active: true, oneShot: true, detail: note.detail, priority: note.priority, high: note.high, push,
            alsoPush: push ? note.alsoPush : undefined, ...(lineId ? { dayLine: lineId } : {}),
        });
    }
    if (!conditions.length) {
        writeState();
        return Promise.resolve([]);
    }
    return updateAlerts(conditions);
}

/** Each actor's hour that is over: what it counted past its pushes, told as one line (pushed), and the hour closed. */
function foldedConditions(s: BookState, t: number, only?: string): Condition[] {
    const out: Condition[] = [];
    for (const [id, w] of Object.entries(s.actors)) {
        if ((only !== undefined && id !== only) || t - w.from < HOUR_MS) continue;
        delete s.actors[id];
        if (w.folded === 0) continue;
        out.push({
            key: 'sec.more', active: true, oneShot: true, high: w.foldedHigh > 0,
            detail: w.foldAs
                ? (w.folded === 1 ? w.foldAs.one : w.foldAs.many.replace('{n}', String(w.folded)))
                : `${w.folded} more change${w.folded === 1 ? '' : 's'} by the same ${w.role} in the hour after its first ones were pushed`
                    + `${w.foldedHigh ? ` (${w.foldedHigh} of them listed on their own)` : ''}. Open Settings to see who.`,
        });
    }
    return out;
}

/** The security log's lines by category, in words: what Settings → Logs holds them under, never what a line says. */
const LOG_KINDS: Record<LogCategory, string> = {
    AUTH: 'sign-in, keys and codes', ADMIN: 'admin actions', P2P: 'backups, the standby and other servers', SYS: 'the server itself',
    TLS: 'certificates', LEDGER: 'the ledger', DB: 'the database', AGENT: 'AI assistants',
};

/**
 * Every logger.security() line is in the history (design §3.2), so an owner sees there that one was written, even one
 * never pushed: one line per category, counted, in the server's own words. Never the line itself, which may name a
 * member; Diagnostics & Logs shows it to whoever may read the logs. Not sent, not pushed, not in the banner.
 *
 * Counted in memory only: the book is not written here. A request with no credentials at all writes such a line, and a
 * synchronous, fsync'd rewrite of the book for each one let a flood of them hold the event loop (the deciding review of
 * #1807, finding 1: 10.6 ms a line). The tick writes the book every minute and every other event writes it too, so a
 * crash loses at most a minute of these counts; the lines themselves are in the log.
 */
onSecurityLogLine((category) => {
    const s = readState();
    const t = now();
    keepIn(s.history, {
        key: 'sec.log', kind: 'raised', at: t, since: t, priority: 1,
        detail: `A line was written to the server's security log (${LOG_KINDS[category] ?? 'the server itself'}). Open Appliance & Data → Diagnostics & Logs to read it.`,
    }, MAX_HISTORY, true);
});

setSecurityAlertHandler((note) => {
    raiseSecurity(note).catch((e) => logger.warn('SYS', `[Alerts] A security alert could not be told: ${errorMessage(e)}`));
});

/** Wrong sign-in codes or claim proofs: over once an hour went by without another (then held 15 minutes, as every end is). */
function securityQuietConditions(s: BookState, t: number): Condition[] {
    const out: Condition[] = [];
    for (const key of SECURITY_SEEN) {
        if (!s.raised[key] || t - (s.seenAt[key] ?? 0) < SECURITY_QUIET_MS) continue;
        out.push({ key, active: false, detail: key === 'sec.claim-guess' ? 'No wrong claim proof for an hour.' : PASSWORD_BURST_ALERT_WORDS.cleared });
    }
    return out;
}

/** A refusal for room this recent keeps requests.flood on: the last two ticks. */
const FLOOD_RECENT_MS = 2 * ALERT_TICK_MS;

/**
 * Signed requests turned away for room in the nonce store (requests.flood, DESIGN-nonce-store-3-fable.md §7): on while a
 * class's ceiling refused within the last two ticks (the strangers' region, the newer accounts' line, the rows' region),
 * or a key was refused for its own share. An address held to its own share raises nothing: one noisy source is routine,
 * and harms nobody else. Priority 4 when an established member is affected or the newer accounts' share is full (a wave
 * of accounts, which the moderators' burst tool is for); 3 when only strangers, or one newer account's app, are. The
 * counts are the region's at its last refusal, formatted as the security line formats them; never an address or a key.
 */
function nonceConditions(t: number): Condition[] {
    const p = requestNoncePressure;
    const recent = (at: number | null) => at !== null && t - at <= FLOOD_RECENT_MS;
    const n = (x: number) => x.toLocaleString('en');
    const strangers = recent(p.stranger.regionAt);
    const newcomers = recent(p.newcomer.regionAt);
    const everyone = recent(p.member.regionAt);
    const memberKeys = keysAtShareSince(p, t - FLOOD_RECENT_MS, 'member');
    const newKeys = keysAtShareSince(p, t - FLOOD_RECENT_MS, 'newcomer');
    if (!strangers && !newcomers && !everyone && memberKeys === 0 && newKeys === 0) {
        return [{ key: 'requests.flood', active: false, detail: tr('No signed request has been turned away for room for a few minutes: requests are answered as usual.') }];
    }
    const lines: string[] = [];
    if (newcomers) {
        lines.push(tr("Signed requests from newer accounts (accounts in their first days, 12-words accounts without a sign-in, and people a member wrote to) have filled their share of this server's store of single-use request numbers: {n} in flight from {apps} apps. Their new requests are answered busy (503) until older numbers expire, within 10 minutes; established members are not affected; public reads are still answered.",
            { n: n(p.newcomer.live), apps: n(p.newcomer.owners) }));
    } else if (newKeys > 0 && !everyone) {
        lines.push(newKeys === 1
            ? tr("1 newer account's app is at its share of request numbers ({share} in flight) and is answered busy until they expire, within 10 minutes. Nobody else is affected.", { share: n(p.newcomer.share) })
            : tr("{n} newer accounts' apps are at their share of request numbers ({share} in flight each) and are answered busy until they expire, within 10 minutes. Nobody else is affected.", { n: n(newKeys), share: n(p.newcomer.share) }));
    }
    if (everyone) {
        lines.push(tr("Signed requests from members' apps have filled this server's store of single-use request numbers: {n} in flight from {apps} apps. Every request from an account is answered busy (503) until older numbers expire, within 10 minutes; public reads are still answered.",
            { n: n(p.member.live), apps: n(p.member.owners) }));
    } else if (memberKeys > 0) {
        lines.push(memberKeys === 1
            ? tr("1 member's app is at its share of request numbers ({share} in flight) and is answered busy until they expire, within 10 minutes. Other members are not affected.", { share: n(p.member.share) })
            : tr("{n} members' apps are at their share of request numbers ({share} in flight each) and are answered busy until they expire, within 10 minutes. Other members are not affected.", { n: n(memberKeys), share: n(p.member.share) }));
    }
    const accounts = newcomers || everyone || memberKeys > 0 || newKeys > 0;
    if (strangers) {
        lines.push(tr("Signed requests from people with no account here (someone joining, a guest) have filled their share of this server's store of single-use request numbers: {n} in flight from {addresses} addresses. Their new requests are answered busy (503) until older numbers expire, within 10 minutes; public reads are still answered.",
            { n: n(p.stranger.live), addresses: n(p.stranger.owners) }));
        if (!accounts) lines.push(tr('Accounts are not affected.'));
    }
    return [{ key: 'requests.flood', active: true, detail: lines.join(' '), priority: newcomers || everyone || memberKeys > 0 ? 4 : 3 }];
}

/**
 * This community's address not its own (sec.name): on while any recorded name is marked lost, read from the record at
 * every tick, so the book never disagrees with it. A database restored from a backup made before a loss ends it, and one
 * made during a loss raises it, though no round tells a change (the deciding review of #1807, finding 2). The name watch
 * still tells a change at once; this sees it through. The main server only: a standby runs no rounds.
 */
function nameConditions(): Condition[] {
    if (getNodeRole() === 'backup') return [];
    let lost: Array<{ why: string }>;
    try { lost = registrarNames().flatMap((e) => (e.lost ? [e.lost] : [])); } catch { return []; }
    if (!lost.length) return [{ key: 'sec.name', active: false, detail: NAME_ALERT_WORDS.back }];
    return [{ key: 'sec.name', active: true, detail: NAME_ALERT_WORDS[lost.some((l) => l.why === 'another-key') ? 'another-key' : 'released'] }];
}

/** This server replaced by another with the same keys: urgent, told daily, until an owner acknowledges it. */
function replacedCondition(s: BookState): Condition[] {
    let info: ReturnType<typeof getReplacedInfo>;
    try { info = getReplacedInfo(); } catch { return []; }
    if (info && s.acked.replaced !== info.detectedAt) {
        return [{
            key: 'sec.replaced', active: true, priority: 5,
            detail: `${info.message} Members' writes are refused here. Open Settings → Home, and acknowledge this in Settings → Alerts.`,
        }];
    }
    return [{ key: 'sec.replaced', active: false, detail: info ? 'An owner acknowledged that this server was replaced.' : 'This server is no longer marked as replaced.' }];
}

/**
 * An owner's "Seen": the security events told so far leave the banner, and a replaced server's alert ends (told as
 * resolved after the usual hold). A newer replacement, or a new event, is told again. Nothing is deleted: the history
 * keeps every event, and a line saying who marked them seen (by role) and when, which a flood never pushes out.
 * The node has no admin password (11 Nov 2026): its one route (routes/alerts.ts) takes an owner signed in with their
 * key (`owner`) and refuses an automation token and a break-glass code, so `password`, a sign-in that is not a key
 * (security-signal.ts actingAs names it a sign-in code), reaches it from nowhere today.
 */
export async function acknowledgeSecurityAlerts(by: 'owner' | 'password' = 'owner'): Promise<{ replacedAcknowledged: boolean }> {
    const s = readState();
    const t = now();
    let info: ReturnType<typeof getReplacedInfo> = null;
    try { info = getReplacedInfo(); } catch { /* nothing to acknowledge there */ }
    const seen = recentSecurityEvents(s, t).reduce((n, e) => n + (e.count ?? 1), 0);
    const replaced = !!info && s.acked.replaced !== info.detectedAt;
    if (info) s.acked.replaced = info.detectedAt;
    s.acked.oneShotsAt = t;
    if (seen || replaced) {
        const what = [seen ? `${seen} security event${seen === 1 ? '' : 's'} of the last day` : '', replaced ? 'this server replaced by another' : ''].filter(Boolean).join(', and ');
        keepIn(s.history, {
            key: 'sec.seen', kind: 'raised', at: t, since: t, priority: 2, high: true,
            detail: `Marked as seen ${by === 'password' ? 'with a sign-in code' : 'by an owner'}: ${what}. They stay in this history.`,
        }, MAX_HISTORY, false);
    }
    await updateAlerts(replacedCondition(s));
    return { replacedAcknowledged: !!info };
}

// ── Reports coming in (B9) ─────────────────────────────────────────────────────────────────

export type { ReportKind } from './report-kind.js';
export { CHILD_SAFETY_REASON, pickedChildSafety, reportKind } from './report-kind.js';

/** The fold window when .env sets none: the first report told at once, the rest of the hour as one line. */
export const REPORT_FOLD_DEFAULT_MINUTES = 60;
const REPORT_FOLD_MIN_MINUTES = 1;
const REPORT_FOLD_MAX_MINUTES = 24 * 60;

function foldMinutes(raw: string | undefined): number | null {
    const v = raw?.trim();
    const n = v && /^\d+$/.test(v) ? Number(v) : NaN;
    return n >= REPORT_FOLD_MIN_MINUTES && n <= REPORT_FOLD_MAX_MINUTES ? n : null;
}

/** ALERTS_REPORT_FOLD_MINUTES in .env (1 to 1440, whole minutes), else an hour; a value out of range is the default. */
export function reportFoldMs(env: NodeJS.ProcessEnv = process.env): number {
    return (foldMinutes(env.ALERTS_REPORT_FOLD_MINUTES) ?? REPORT_FOLD_DEFAULT_MINUTES) * 60_000;
}

/**
 * The log's one line at start for an ALERTS_REPORT_FOLD_MINUTES that is set but not used (the confirmation review of
 * #1850, finding 4: it fell back to the hour without a word): the variable, at most 40 characters of what it says
 * (quoted, so it can't break the line), and the hour used instead. Null when it is empty or good.
 */
export function reportFoldWarning(env: NodeJS.ProcessEnv = process.env): string | null {
    const raw = env.ALERTS_REPORT_FOLD_MINUTES?.trim();
    if (!raw || foldMinutes(raw) !== null) return null;
    return `[Alerts] ALERTS_REPORT_FOLD_MINUTES=${JSON.stringify(raw.slice(0, 40))}${raw.length > 40 ? '…' : ''} is not a whole number of minutes `
        + `from ${REPORT_FOLD_MIN_MINUTES} to ${REPORT_FOLD_MAX_MINUTES}: reports are folded over the hour (${REPORT_FOLD_DEFAULT_MINUTES} minutes) instead.`;
}

// What kind a report is (CHILD_SAFETY_REASON, pickedChildSafety, reportKind) lives in report-kind.ts, which imports
// nothing, so the state engine can sort the Reports queue by it (re-exported here for the callers that read it from here).

function pendingReports(): number {
    try {
        return (db.prepare("SELECT COUNT(*) AS c FROM abuse_reports WHERE status = 'pending'").get() as { c: number }).c;
    } catch {
        return 0;
    }
}

/** The admins who act: pushed with the owners for a report (they work the queue). */
function admins(): string[] {
    return (db.prepare(
        `SELECT nr.member_pubkey AS pk FROM node_roles nr JOIN members m ON nr.member_pubkey = m.public_key
         WHERE nr.role = 'admin' AND ${NODE_ROLE_ACTS}`,
    ).all() as { pk: string }[]).map((r) => r.pk);
}

function waitingWords(n: number): string {
    return `${n} report${n === 1 ? '' : 's'} ${n === 1 ? 'waits' : 'wait'} in the Manager's Reports queue.`;
}

function minutesWords(ms: number): string {
    const m = Math.round(ms / 60_000);
    return m === 60 ? 'the hour' : m % 60 === 0 ? `the ${m / 60} hours` : `the ${m} minute${m === 1 ? '' : 's'}`;
}

/** The fold window that is over: what it counted after its first, told as one line (pushed), and the window closed. */
function foldedReportConditions(s: BookState, t: number, foldMs: number = reportFoldMs()): Condition[] {
    const w = s.reports;
    if (!w || t - w.from < foldMs) return [];
    s.reports = null;
    if (w.folded === 0) return [];
    const kinds = (Object.entries(w.kinds) as Array<[ReportKind, number]>).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
    let also: string[] = [];
    try { also = admins(); } catch { /* the owners still are */ }
    return [{
        key: 'reports.new', active: true, oneShot: true, alsoPush: also,
        detail: `${w.folded} more report${w.folded === 1 ? '' : 's'} came in in ${minutesWords(foldMs)} after the first was told (${kinds}). `
            + waitingWords(pendingReports()),
    }];
}

/**
 * Child-safety lines told on their own on this server in any hour (a member's first, a member's hour folded), whoever
 * filed them (the director's call on the deciding review of #1850: global's open door makes accounts cheap). Past it
 * they go in the summary, never dropped.
 */
export const REPORT_CHILD_AT_ONCE_PER_HOUR = 10;
/** The summary of child-safety reports past the server's bound: told, urgent and pushed, this long after the first it counts. */
export const REPORT_CHILD_SUMMARY_MS = 10 * 60_000;

/** The same words every time, so the history and the channel's queue count them (×n) rather than keep each. */
const CHILD_AT_ONCE_WORDS = "A report in the child-safety category came in: look at it first, in the Manager's Reports queue.";

/** One of the server's hourly slots for a child-safety line told on its own, taken if there is one left. */
function childSlot(c: ChildReports, t: number): boolean {
    c.told = c.told.filter((x) => t - x < HOUR_MS);
    if (c.told.length >= REPORT_CHILD_AT_ONCE_PER_HOUR) return false;
    c.told.push(t);
    return true;
}

/** Reports past the server's hourly bound, counted into the summary (opened now if none is). */
function childToSummary(c: ChildReports, t: number, id: string, count: number): void {
    const w = c.summary ??= { from: t, count: 0, reporters: [] };
    w.count += count;
    if (!w.reporters.includes(id)) w.reporters.push(id);
}

/**
 * Whether this child-safety report is told at once, #1807's model (the director's call on the confirmation review of
 * #1850, finding 2): a member's first in their hour is, while the server's hour has a slot (REPORT_CHILD_AT_ONCE_PER_HOUR,
 * whoever filed them); their others that hour are counted and told as one line when it ends (childFoldConditions). A
 * first with no slot left is counted into the summary, told within about 10 minutes. So one member filing their 10 an
 * hour, together or one every 6 minutes, sends each owner and admin 2 pushes; any number of new accounts, at most 10 lines
 * an hour told on their own and a summary every 10 minutes. Call childFoldConditions first: it closes the hours that are over.
 */
function childAtOnce(s: BookState, t: number, reporter: string): boolean {
    const c = s.child;
    const id = actorId(`report:${reporter}`);
    const mine = c.reporters[id];
    if (mine) {
        mine.folded++;
        return false;
    }
    c.reporters[id] = { from: t, folded: 0 };
    if (childSlot(c, t)) return true;
    childToSummary(c, t, id, 1);
    return false;
}

/**
 * Each member's hour that is over: their child-safety reports after their first, told as one urgent line (pushed), and
 * the hour closed. Hours that end on the same tick are one line. It takes one of the server's hourly slots; with none
 * left, the reports are counted into the summary instead.
 */
function childFoldConditions(s: BookState, t: number): Condition[] {
    const c = s.child;
    const due: Array<[string, number]> = [];
    for (const [id, w] of Object.entries(c.reporters)) {
        if (t - w.from < HOUR_MS) continue;
        delete c.reporters[id];
        if (w.folded > 0) due.push([id, w.folded]);
    }
    if (!due.length) return [];
    if (!childSlot(c, t)) {
        for (const [id, n] of due) childToSummary(c, t, id, n);
        return [];
    }
    const count = due.reduce((sum, [, n]) => sum + n, 0);
    let also: string[] = [];
    try { also = admins(); } catch { /* the owners still are */ }
    const by = due.length === 1 ? 'the same member in the hour after their first was told' : `${due.length} members, each in the hour after their first was told`;
    return [{
        key: 'reports.child-more', active: true, oneShot: true, priority: 5, alsoPush: also,
        detail: `${count} more child-safety report${count === 1 ? '' : 's'} came in from ${by}: look at them first. ${waitingWords(pendingReports())}`,
    }];
}

/** The child-safety summary that is due: what it counted, told as one urgent line (pushed), and closed. */
function childSummaryConditions(s: BookState, t: number): Condition[] {
    const w = s.child.summary;
    if (!w || t - w.from < REPORT_CHILD_SUMMARY_MS) return [];
    s.child.summary = null;
    let also: string[] = [];
    try { also = admins(); } catch { /* the owners still are */ }
    const by = w.reporters.length === 1 ? 'one member' : `${w.reporters.length} members`;
    return [{
        key: 'reports.child-more', active: true, oneShot: true, priority: 5, alsoPush: also,
        detail: `${w.count} more child-safety report${w.count === 1 ? '' : 's'} came in, from ${by}, past the ${REPORT_CHILD_AT_ONCE_PER_HOUR} lines `
            + `an hour this server tells on their own: look at them first. ${waitingWords(pendingReports())}`,
    }];
}

/**
 * A new report in the queue (routes/community.ts POST /api/reports, once a new row is written, with who filed it): told to
 * the owners and admins, by kind and count only. The first of a fold window goes at once; the rest are counted in memory
 * (the tick writes the book every minute, so a crash loses at most a minute of counts, and the reports themselves are in
 * the queue) and told as one line when the window is over. A child-safety one is told at once, urgent and pushed, or
 * counted (the book written) into its member's hour or the summary: childAtOnce.
 */
export function noteNewReport(reason: unknown, reporter: string): Promise<AlertEvent[]> {
    const s = readState();
    const t = now();
    const kind = reportKind(reason);
    const conditions = [...foldedReportConditions(s, t), ...childFoldConditions(s, t), ...childSummaryConditions(s, t)];
    let also: string[] = [];
    try { also = admins(); } catch { /* the owners still are */ }
    if (kind === 'child safety') {
        if (childAtOnce(s, t, reporter)) {
            conditions.push({ key: 'reports.child', active: true, oneShot: true, priority: 5, alsoPush: also, detail: CHILD_AT_ONCE_WORDS });
        } else if (!conditions.length) {
            writeState();
        }
    } else if (!s.reports) {
        s.reports = { from: t, folded: 0, kinds: {} };
        conditions.push({
            key: 'reports.new', active: true, oneShot: true, alsoPush: also,
            detail: `A new report came in (${kind}). ${waitingWords(pendingReports())} More in ${minutesWords(reportFoldMs())} are told as one line.`,
        });
    } else {
        s.reports.folded++;
        s.reports.kinds[kind] = (s.reports.kinds[kind] ?? 0) + 1;
    }
    if (!conditions.length) return Promise.resolve([]);
    return updateAlerts(conditions);
}

// ── The conditions ─────────────────────────────────────────────────────────────────────────

function bootsFile(): string {
    return path.join(dataDir(), BOOTS_FILE);
}

function readBoots(): number[] {
    try {
        const b = JSON.parse(fs.readFileSync(bootsFile(), 'utf8'));
        return Array.isArray(b) ? b.filter((x) => Number.isFinite(x)) : [];
    } catch {
        return [];
    }
}

/**
 * This start, kept with the last 19 when it followed an unclean stop (a crash, a kill, power: index.ts calls it once, at
 * the start, with engine/shutdown-recovery.ts's answer). A clean restart (docker compose up -d) is no crash.
 */
export function recordBoot(unclean: boolean, at = now()): void {
    if (!unclean) return;
    const boots = [...readBoots(), at].slice(-MAX_BOOTS);
    try { writeFileAtomic(bootsFile(), JSON.stringify(boots)); } catch (e) { logger.warn('SYS', `[Alerts] Could not note this start: ${errorMessage(e)}`); }
}

const startedAt = Date.now();

function diskConditions(s: BookState): Condition[] {
    let used: number;
    try { used = getDiskHealth().usedPercent; } catch { return []; }
    const out: Condition[] = [];
    for (const level of [80, 90, 95] as const) {
        const key = `disk.${level}` as AlertKey;
        const k = String(level) as '80' | '90' | '95';
        s.diskTicks[k] = used >= level ? s.diskTicks[k] + 1 : 0;
        const active = !!s.raised[key];
        const detail = `The disk is ${used}% full. Open Settings → Diagnostics to see what uses it.`;
        if (!active && s.diskTicks[k] >= DISK_TICKS) out.push({ key, active: true, detail });
        else if (active && used < level - DISK_HYSTERESIS) out.push({ key, active: false, detail: `The disk is ${used}% full.` });
        else if (active) out.push({ key, active: true, detail });
    }
    return out;
}

function backupConditions(): Condition[] {
    let status: ReturnType<typeof getOffboxStatus>;
    try { status = getOffboxStatus(now()); } catch { return []; }
    if (status.state === 'standby' || status.state === 'replaced') {
        return [{ key: 'backups.offbox', active: false, detail: 'This server no longer sends backups off the box.' }, { key: 'backups.none', active: false, detail: '' }];
    }
    const failing = status.destinations.filter((d) => d.health === 'failing' && d.failures >= 2).length;
    const stale = status.destinations.filter((d) => d.health === 'stale').length;
    const usable = status.destinations.filter((d) => d.health !== 'broken').length;
    const bad = status.state === 'sending' ? failing + stale : 0;
    // The owner set destinations and none is sent to: as bad as failing, and told the same way.
    const offbox: Condition = status.state === 'not-locked'
        ? {
            key: 'backups.offbox', active: true,
            detail: 'Off-box destinations are set, but nothing goes to them: this server has no recovery code, and only a locked '
                + 'backup may leave it. Make a recovery code (Settings → Who can unlock this community).',
        }
        : status.destinations.length > 0 && usable === 0
        ? {
            key: 'backups.offbox', active: true,
            detail: `${status.destinations.length === 1 ? 'The off-box destination' : `All ${status.destinations.length} off-box destinations`} `
                + `can't be used (a setting is missing or wrong), so no backup leaves this server. Open Settings → Backups.`,
        }
        : bad > 0
        ? {
            key: 'backups.offbox', active: true,
            detail: `${bad} of ${usable} off-box destination${usable === 1 ? '' : 's'} ${bad === 1 ? 'is' : 'are'} `
                + `${failing && stale ? 'failing or behind' : failing ? 'failing' : 'behind'}. Open Settings → Backups.`,
        }
        : { key: 'backups.offbox', active: false, detail: 'Off-box backups are arriving again.' };
    let locked = true;
    try { locked = backupLockState().locked; } catch { /* unknown: no nudge */ }
    // Whether a .beanpool.org name is live decides the words; the name itself never goes into an alert (the Backups card names it).
    const hasLiveName = liveRegistrarName() !== null;
    const none: Condition = status.destinations.length === 0 && !locked
        ? {
            key: 'backups.none',
            active: true,
            detail: hasLiveName
                ? "No backup leaves this server, and backups are not locked to a recovery code. This community's address belongs to this server's own key. Without a locked backup a lost server loses the key, and only the BeanPool project can give the name back, by hand. Make a recovery code in Settings → Backups: then every backup carries the key."
                : 'No backup leaves this server, and backups are not locked to a recovery code. Open Settings → Backups.',
        }
        : { key: 'backups.none', active: false, detail: 'Backups are set up.' };
    return [offbox, none];
}

function snapshotCondition(): Condition {
    const n = snapshotFailuresInARow();
    return n >= 2
        ? { key: 'snapshots.failed', active: true, detail: `The last ${n} scheduled snapshots failed. Open Settings → Backups.` }
        : { key: 'snapshots.failed', active: false, detail: 'Scheduled snapshots work again.' };
}

function bootConditions(t: number): Condition[] {
    const boots = readBoots().filter((b) => b <= t);
    const recent = boots.filter((b) => t - b < CRASH_LOOP_WINDOW_MS);
    const lastBoot = boots.length ? boots[boots.length - 1] : startedAt;
    const loop: Condition = recent.length >= CRASH_LOOP_STARTS
        ? { key: 'boot.crashloop', active: true, since: recent[0], detail: `This server stopped without shutting down and started again ${recent.length} times in 15 minutes. Its logs say why.` }
        : { key: 'boot.crashloop', active: !!readState().raised['boot.crashloop'] && t - lastBoot < CRASH_LOOP_CLEAR_MS, detail: 'Up for an hour without a restart.' };
    const sd = getShutdownStatus();
    const unclean: Condition = sd?.uncleanShutdown && !sd.acknowledged
        ? {
            key: 'boot.unclean', active: true,
            priority: sd.ok === false ? 5 : 3,
            detail: sd.ok === false
                ? 'It stopped without shutting down, and the database check after it FAILED. Open Settings → Home now.'
                : 'It stopped without shutting down (power, a kill or a crash); the database check after it passed.',
        }
        : { key: 'boot.unclean', active: false, detail: 'The unclean stop was acknowledged.' };
    return [loop, unclean];
}

function watchdogConditions(s: BookState, t: number): Condition[] {
    let w: ReturnType<typeof readWatchdogStatus>;
    try { w = readWatchdogStatus(); } catch { return []; }
    const out: Condition[] = [];
    const before = s.watchdogRecoveries;
    s.watchdogRecoveries = w.recoveries;
    if (before !== null && w.recoveries > before) {
        out.push({
            key: 'freeze.recovered', active: true, oneShot: true,
            detail: `The host watchdog restarted this server after it froze (${w.recoveries} time${w.recoveries === 1 ? '' : 's'} in all). `
                + 'Its report is in the data folder (report.*.json).',
        });
    }
    const seen = w.lastSeenAt ? Date.parse(w.lastSeenAt) : NaN;
    const quiet = w.present && Number.isFinite(seen) && t - seen > WATCHDOG_QUIET_MS;
    out.push(quiet
        ? { key: 'freeze.nowatchdog', active: true, detail: 'The host watchdog has been quiet for over 10 minutes: a freeze would not be restarted.' }
        : { key: 'freeze.nowatchdog', active: false, detail: 'The host watchdog is back.' });
    return out;
}

function standbyCondition(): Condition {
    return standbyIncidentOpen()
        ? { key: 'standby.incident', active: true, detail: 'The standby server needs attention. Open Settings → Home.' }
        : { key: 'standby.incident', active: false, detail: 'The standby is healthy again.' };
}

/** A standby's own two (design case 19): paired with no main server, or its copy source answers with another key. */
export function standbyPinConditions(): Condition[] {
    const off = (key: AlertKey, detail: string): Condition => ({ key, active: false, detail });
    const paired = off('standby.unpaired', 'This standby is paired with its main server.');
    const fromMain = off('standby.source-not-main', 'This standby copies from its main server again.');
    if (getNodeRole() !== 'backup') return [paired, fromMain];
    if (!readStandbyMain()) {
        return [{
            key: 'standby.unpaired', active: true,
            detail: 'This standby is not paired with a main server, so it copies nothing. On the main server make a pairing code under '
                + 'Replication Access, then on this server: `docker compose exec beanpool-node beanpool pair`.',
        }, fromMain];
    }
    const r = readCopyRecord();
    if (r.lastOutcome === 'refused' && r.lastWhy === 'signer-not-pinned') {
        return [paired, {
            key: 'standby.source-not-main', active: true,
            detail: "The server this standby copies from answers with a key that is not its main server's. "
                + (r.lastOkAt ? `Nothing has been copied since ${timeInWords(r.lastOkAt)}. ` : 'Nothing has been copied yet. ')
                + 'If the main server was set up again with a new key, pair this standby again from its shell.',
        }];
    }
    return [paired, fromMain];
}

/** A renewal this long past due (a third of the certificate's life left) and not done is told: one should have worked. */
export const TLS_RENEWAL_LATE_MS = DAY;
/** A certificate with less than this left is told, urgent. */
export const TLS_EXPIRING_MS = DAY;

/**
 * The certificates this server holds for its own addresses (services/acme/schedule.ts heldCertificates, tls.ts
 * selfSignedHosts; design scratch/global-node/DESIGN-https-anywhere-fable.md §2): only identifiers a renewal tick has
 * looked at since this start, so nothing on a standby (it orders none) and nothing before the scheduler has had its go.
 *   - tls.renewal-late: one held whose renewal fell due TLS_RENEWAL_LATE_MS ago or more, not renewed since;
 *   - tls.expiring: one held with less than TLS_EXPIRING_MS left, beside the late renewal (a renewal ends both);
 *   - tls.fallback: one whose certificate expired before it was renewed, so apps and browsers see the self-signed pair
 *     there; and, as before, the fleet's Cloudflare name with none. Was that name only; now any address this server
 *     certifies. Not an address never issued one: a proxy in front may hold its certificate.
 * An expiry is not a renewal: while an address is left with the self-signed pair after its certificate expired,
 * tls.fallback tells it, and the other two end untold (Condition.endUntold), never as resolved.
 * Each names the address (the soonest to expire first); the late and expiring rows say when it expires, tls.fallback
 * that it expired or there is none yet (no date). Several are one line. The retries they promise are the
 * scheduler's: never more than a day apart, and at most a third of what is left (so within 8 hours under the last day).
 */
function tlsConditions(at: number): Condition[] {
    let held: HeldCertificate[];
    let fallen: ReturnType<typeof selfSignedHosts>;
    try {
        held = heldCertificates(at);
        fallen = selfSignedHosts(at);
    } catch {
        return [];
    }
    const bySoonest = (a: HeldCertificate, b: HeldCertificate) => a.notAfter - b.notAfter;
    const late = held.filter((c) => at - c.renewDueAt >= TLS_RENEWAL_LATE_MS).sort(bySoonest);
    const expiring = held.filter((c) => c.notAfter - at < TLS_EXPIRING_MS).sort(bySoonest);
    const hosts = (list: { host: string }[]) => list.map((c) => c.host).join(', ');
    const lateDue = late.length ? when(Math.min(...late.map((c) => c.renewDueAt))) : '';
    const endUntold = fallen.some((f) => f.expired) ? { endUntold: true } : {};
    return [
        fallen.length === 0
            ? { key: 'tls.fallback', active: false, detail: tr('No address of this server is left with the self-signed certificate now.') }
            : {
                key: 'tls.fallback', active: true,
                detail: fallen.length > 1
                    ? tr('The certificates for {hosts} expired or were never issued: browsers now see a self-signed one. They are tried again within a day.', { hosts: hosts(fallen) })
                    : fallen[0].expired
                    ? tr("The certificate for {host} expired before it could be renewed: browsers now see a self-signed one. It is tried again within a day.", { host: fallen[0].host })
                    : tr('There is no certificate for {host} yet: browsers now see a self-signed one. It is tried again within a day.', { host: fallen[0].host }),
            },
        late.length === 0
            ? { key: 'tls.renewal-late', active: false, detail: tr('No certificate this server serves is late for renewal now.'), ...endUntold }
            : {
                key: 'tls.renewal-late', active: true,
                detail: late.length > 1
                    ? tr('The certificates for {hosts} could not be renewed since {due}; the first expires {expires}. They are tried again within a day, and more often as that nears.',
                        { hosts: hosts(late), due: lateDue, expires: when(late[0].notAfter) })
                    : tr('The certificate for {host} could not be renewed since {due}; it expires {expires}. It is tried again within a day, and more often as that nears.',
                        { host: late[0].host, due: lateDue, expires: when(late[0].notAfter) }),
            },
        expiring.length === 0
            ? { key: 'tls.expiring', active: false, detail: tr('No certificate this server serves expires within a day now.'), ...endUntold }
            : {
                key: 'tls.expiring', active: true,
                detail: expiring.length > 1
                    ? tr('The certificates for {hosts} expire in less than a day, the first {expires}, and have not been renewed. After that, apps and browsers refuse this server at those addresses until new ones come. They are tried again within a few hours.',
                        { hosts: hosts(expiring), expires: when(expiring[0].notAfter) })
                    : tr('The certificate for {host} expires {expires}, in less than a day, and has not been renewed. After that, apps and browsers refuse this server at that address until a new one comes. It is tried again within a few hours.',
                        { host: expiring[0].host, expires: when(expiring[0].notAfter) }),
            },
    ];
}

function knockConditions(t: number): Condition[] {
    const hasWaiting = actionableKnocksWaitingDays(7, t) > 0;
    return hasWaiting
        ? [{ key: 'knock.waiting', active: true, detail: 'A request to join has waited 7 days.' }]
        : [{ key: 'knock.waiting', active: false, detail: 'No requests to join have waited 7 days.' }];
}

/** One tick: every row looked at, the book updated, what waits sent. */
export async function checkServerAlerts(): Promise<AlertEvent[]> {
    try {
        const s = readState();
        const t = now();
        const conditions: Condition[] = [
            ...diskConditions(s),
            ...backupConditions(),
            snapshotCondition(),
            ...bootConditions(t),
            ...watchdogConditions(s, t),
            standbyCondition(),
            ...standbyPinConditions(),
            ...tlsConditions(t),
            ...replacedCondition(s),
            ...securityQuietConditions(s, t),
            ...nameConditions(),
            ...foldedConditions(s, t),
            ...foldedReportConditions(s, t),
            ...childFoldConditions(s, t),
            ...childSummaryConditions(s, t),
            ...nonceConditions(t),
            ...knockConditions(t),
        ];
        return await updateAlerts(conditions);
    } catch (e) {
        logger.warn('SYS', `[Alerts] Check failed: ${errorMessage(e)}`);
        return [];
    }
}

let timer: ReturnType<typeof setInterval> | null = null;

/** Every minute on every server, from the start: a crash loop's third start is told before it can crash again. */
export function startServerAlerts(): void {
    if (timer) return;
    const foldWarning = reportFoldWarning();
    if (foldWarning) logger.warn('SYS', foldWarning);
    void checkServerAlerts();
    timer = setInterval(() => { void checkServerAlerts(); }, ALERT_TICK_MS);
    timer.unref?.();
}

export function stopServerAlerts(): void {
    if (timer) clearInterval(timer);
    timer = null;
}

// ── What Settings and the admin queue read ─────────────────────────────────────────────────

/** One alert the `server_alert` banner counts, in the node's own words: Settings' Home lists each. */
export interface BannerAlert {
    key: AlertKey;
    title: string;
    priority: AlertPriority;
    /** When the condition started, or when the security event was told. */
    since: number;
    detail: string;
}

/**
 * The alerts the `server_alert` banner counts, newest security event first after the conditions: the active rows with a
 * banner, and each kind of security event of the last day no owner has acknowledged (a role granted, the community
 * claimed, a key changed), once. The phone's count and Settings' Home list are both this, so they can't disagree. A book
 * on disk that couldn't be read is begun again empty (readState), which lists none: alertBookLostLately says when.
 */
export function serverAlertsBanner(): { count: number; items: BannerAlert[] } {
    const s = readState();
    const items: BannerAlert[] = (Object.entries(s.raised) as Array<[AlertKey, Raised]>)
        .filter(([k, r]) => ROWS[k]?.banner && r.endedAt === undefined)
        .map(([key, r]) => ({ key, title: ROWS[key].title, priority: r.priority, since: r.since, detail: r.detail }));
    const told = new Set<AlertKey>();
    for (const e of recentSecurityEvents(s, now())) {
        if (told.has(e.key)) continue;
        told.add(e.key);
        items.push({ key: e.key, title: ROWS[e.key].title, priority: e.priority, since: e.at, detail: e.detail });
    }
    return { count: items.length, items };
}

/**
 * The book was begun again in the last day because the one on disk couldn't be read: its list may be missing what the old
 * book held, so Settings' Home says it couldn't read the alerts rather than "all clear". A day is the longest a security
 * event stays on the banner (SECURITY_BANNER_MS); the conditions are checked again every minute. It holds over a restart.
 */
export function alertBookLostLately(): boolean {
    const lostAt = readState().lostAt;
    return typeof lostAt === 'number' && Number.isFinite(lostAt) && now() - lostAt < SECURITY_BANNER_MS;
}

/** How many conditions the `server_alert` banner counts (the standby and an unclean stop have banners of their own). */
export function serverAlertCount(): number {
    try {
        return serverAlertsBanner().count;
    } catch {
        return 0;
    }
}

/** The one-shot security events of the last day that no owner has acknowledged yet, newest first; a standby's own only on it. */
function recentSecurityEvents(s: BookState, t: number): AlertEvent[] {
    const standby = getNodeRole() === 'backup';
    return s.recent.filter((e) => t - e.at < SECURITY_BANNER_MS && e.at > (s.acked.oneShotsAt ?? 0) && (standby || !e.standby)).reverse();
}

export interface AlertsStatus {
    channel: ReturnType<typeof describeChannel> | null;
    channelProblem: string | null;
    lastOkAt: number | null;
    lastTriedAt: number | null;
    failedInARow: number;
    error: string | null;
    nextTryAt: number | null;
    waiting: number;
    dropped: number;
    sentLastHour: number;
    hourlyCap: number;
    active: Array<{ key: AlertKey; title: string; priority: AlertPriority; since: number; detail: string }>;
    history: Array<AlertEvent & { title: string }>;
    /** Security events of the last day not yet acknowledged (a role granted, the community claimed, a key changed). */
    recent: Array<AlertEvent & { title: string }>;
    /** Whether an owner has something to acknowledge: those, or this server replaced. */
    acknowledge: boolean;
    /**
     * AI assistants today (admin MCP design §8), counts only: calls let in since midnight UTC, how many are connected, and
     * the suggestions they filed and the ones approved (agent/suggestions.ts), and the posts they took down (engine/agent-takedowns.ts).
     */
    assistants: { calls: number; connected: number; suggestions: number; approved: number; takedowns: number };
}

/**
 * Assistants that can call /mcp now: agent tokens not expired and OAuth grants not idle 30 days (S2), their member still an
 * owner or admin (as /mcp reads them).
 */
function connectedAssistants(t: number): number {
    const live = (member: unknown) => {
        const role = typeof member === 'string' ? nodeRoleOf(member) : null;
        return role === 'owner' || role === 'admin';
    };
    return listAutomationTokens().filter((k) => k.scope === 'agent' && (k.expiresAt === null || k.expiresAt > t) && live(k.createdBy)).length
        + listOAuthGrants(t).filter((g) => live(g.member)).length;
}

export function getAlertsStatus(): AlertsStatus {
    const s = readState();
    const c = readAlertChannel();
    const t = now();
    return {
        channel: c ? describeChannel(c) : null,
        channelProblem: envChannelProblem(),
        lastOkAt: s.channel.lastOkAt, lastTriedAt: s.channel.lastTriedAt, failedInARow: s.channel.failedInARow, error: s.channel.error,
        nextTryAt: s.waiting.length && s.channel.nextTryAt > t ? s.channel.nextTryAt : null,
        waiting: c ? s.waiting.length : 0, dropped: s.dropped,
        sentLastHour: sentThisHour(s, t), hourlyCap: ALERT_HOURLY_CAP,
        active: (Object.entries(s.raised) as Array<[AlertKey, Raised]>).filter(([, r]) => r.endedAt === undefined).map(([key, r]) => ({ key, title: ROWS[key].title, priority: r.priority, since: r.since, detail: r.detail })),
        history: s.history.slice().reverse().map((e) => ({ ...e, title: ROWS[e.key].title })),
        recent: recentSecurityEvents(s, t).map((e) => ({ ...e, title: ROWS[e.key].title })),
        acknowledge: recentSecurityEvents(s, t).length > 0 || (!!s.raised['sec.replaced'] && s.raised['sec.replaced'].endedAt === undefined),
        assistants: { calls: agentCallsTodayAll(t), connected: connectedAssistants(t), ...suggestionCountsToday(t), takedowns: takedownsToday(t) },
    };
}
