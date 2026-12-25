/**
 * The names list's flows, shared by every device an admin opens it on (DESIGN-names-list-web-fable.md S1: moved out of the
 * phone's apps/native/utils/names-list.ts, unchanged; the server is apps/server/src/routes/names-list.ts and
 * engine/names-list.ts; the crypto and the trust model are names-list-crypto.ts and names-list-trust.ts; the design is
 * scratch/global-node/DESIGN-names-list-trust-fable.md).
 *
 * The community's admins keep a list of who its members are, by real name, and confirm a member against an entry. The
 * names are sealed on the device before anything is sent: the node keeps scrambled text, a signed history of the list's
 * keys, and boxes of keys sealed from one admin to another. Only an admin's device opens them. Everything here is signed
 * with the member's own key.
 *
 * What a device supplies ({@link NamesPlatform}, to {@link createNamesFlows}): where its pin is kept (a
 * {@link NamesPinStore}), a request to its community signed with the member's own key (`call`), the community's address
 * as the device knows it (`address`), and the word for itself (`device`). Nothing here imports a device's own modules
 * (react-native, expo-*, the web app's): names-list-flows-universal.test.ts holds that.
 *
 * What this module decides, so a screen only draws it:
 *   - the open ({@link NamesFlows.openNamesList}): the node's state; this device's pin (whom it trusts, the history it took
 *     and the keys it holds, sealed at rest under a key in the device's secret store: `readNamesPinFrom`); the sync (core
 *     syncNames: rule 1 takes a statement only off this device's head from a maker it trusts; a key only from a box a
 *     trusted admin signed, for a statement it took); then what the plan says, without asking where it only removes
 *     trust (the first key, a new key without an admin who left), and the keys sent to every admin this device trusts
 *     that lacks one (logged on the node); and only when the plan is ready, the list;
 *   - a generation is written ahead: the pin keeps it and its key before the request (`pending`), so a device that dies
 *     after the node took it still has the key, and one whose request never landed sends it again;
 *   - the asked actions: "Check an admin's code" (`checkEachOther`), "Remove @X's old key" (`removeOldKeyAndOpen`), "Put
 *     the key history back" (`putHistoryBack`), "Start again" / a new key nobody can hand over (`makeKeyOnThisPhone`),
 *     "Follow the server's history" (`followServerHistory`), "Send the keys to @X again" (`sendKeysAgain`);
 *   - the entries: opened with the key of each one's generation from this device's ring, or said to be locked with the
 *     key's number, its maker and who holds it ({@link openEntries}); written only under the head's key (`saveNamesEntry`);
 *   - confirming, the access log's lines, the PDF's page, and every sentence the screen says ({@link NAMES_COPY}).
 *
 * The words are still the phone's, word for word: S1 changes no sentence. `device` is taken now so the web app (S2) can
 * say "this computer" where §5.7 of the design says so; nothing reads it yet.
 *
 * A confirmation is a fact about a member, never a tier, and in this version it gates nothing.
 */
import { bytesToHex } from '@noble/hashes/utils.js';
import {
    newNamesListKey, sealNamesEntry, openNamesEntry, newNamesEntryId, normaliseNamesEntryText, sealNamesPinBlob, openNamesPinBlob,
    type NamesEntryText,
} from './names-list-crypto.js';
import {
    namesKeyCheckMatches, readNamesKeyCheck, namesKeyQr, namesKeyCode, syncNames, readNamesPin, emptyNamesPin, checkNamesKeyInPerson, removeNamesKey,
    makeNamesGenerationFor, namesSharesToSend, namesReplay, namesRingKeys, namesKeyLabel, readNamesGeneration, namesStatementId,
    followNamesServer, namesListKeyCode, readNamesShare, namesSeenAfterRead, namesSelfClaim, namesPinForNextCopy, makeNamesCopy,
    restoreNamesCopy, checkNamesCopyAgainst, mergeNamesPins,
    type NamesCopy, type NamesPin, type NamesPlan, type NamesNotice, type NamesServerState, type NamesGeneration, type NamesShare,
    type NamesSigner,
} from './names-list-trust.js';
import type { HealthExceptionsBody, HealthLogLine } from './names-list-health.js';
import { namesInviteBody, type BoundInvite, type NamesInviteBody } from './names-list-invite.js';
import { own } from './own-key.js';
import type { WaitingVoucherRow } from './vouchers-block.js';

// ── What a device supplies ───────────────────────────────────────────────────────────────────

/** The methods the names routes take. */
export type NamesMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

/** What a device's request gives back: a fetch Response has these. */
export interface NamesResponse {
    ok: boolean;
    status: number;
    json(): Promise<unknown>;
}

/**
 * One device's side of the flows. `call` sends one request to the member's own community at `anchor` (`path` starts
 * with /api/names), signed with `identity`'s key as the node's middleware requires, with `body` as JSON on a POST or PUT
 * and none on a GET or DELETE, and stops when `signal` aborts. It may throw: a throw is no connection. `address` is the
 * community's address as this device keeps it (never the server's word), or null; the pin and its labels are kept under
 * it. `store` is the default {@link NamesPinStore}. `device` is the device's word for itself ("this phone").
 */
export interface NamesPlatform<I extends NamesSigner = NamesSigner> {
    call(anchor: string, identity: I, method: NamesMethod, path: string, body: unknown, signal: AbortSignal): Promise<NamesResponse>;
    address(anchor: string): string | null;
    store: NamesPinStore;
    device: string;
}


// ── What the node sends ──────────────────────────────────────────────────────────────────────

export interface NamesAdminRow {
    pubkey: string;
    callsign: string;
    role: 'owner' | 'admin';
    /** The key ids the node says this admin holds: a hint, never trust. */
    keyIds: string[];
    holdsCurrent: boolean;
}

export interface NamesState extends NamesServerState {
    communityId: string;
    admins: NamesAdminRow[];
    holdersOfCurrent: string[];
    droppedHolders: string[];
    nobodyHoldsKey: boolean;
    newKeyNeeded: boolean;
    /** The name each key the history names goes by, for words only. */
    callsigns: Record<string, string>;
    /** `knownFloor`: the limit a confirmation gives here, null with the dial off; absent from a node from before it said. */
    settings: { twoAdminsToConfirm: boolean; namesShownToMembers: boolean; knownFloor?: number | null };
    counts: { entries: number; confirmed: number; awaitingSecond: number; byKey: Record<string, number>; locked: number };
    me: { pubkey: string; role: 'owner' | 'admin' | null; owner: boolean };
    /** The node's word on this admin's own locked copy (design §3), null when it holds none. */
    myCopy?: NamesMyCopy | null;
}

export interface NamesMyCopy { seq: number; headN: number; headId: string | null; savedAt: string; digest: string }

export interface SealedEntryRow {
    id: string;
    ciphertext: string;
    keyId: string;
    createdBy: string;
    createdAt: string;
    updatedBy: string | null;
    updatedAt: string;
}

export type ConfirmationStatus = 'confirmed' | 'awaiting_second' | 'revoked';

export interface ConfirmationRow {
    id: string;
    memberPubkey: string;
    callsign: string | null;
    entryId: string;
    confirmedBy: string;
    confirmedAt: string;
    needsSecond: boolean;
    secondedBy: string | null;
    secondedAt: string | null;
    revokedBy: string | null;
    revokedAt: string | null;
    revokeReason: 'admin' | 'removed' | 'account_deleted' | null;
    status: ConfirmationStatus;
}

export interface NamesListBody {
    current: string | null;
    entries: SealedEntryRow[];
    confirmations: ConfirmationRow[];
    /** The ids an admin deleted (the access log's `delete` lines, newest 10,000; design Addendum 4). */
    deleted?: string[];
}

export type NamesAction = 'read' | 'export' | 'add' | 'edit' | 'delete' | 'confirm' | 'second' | 'revoke'
    | 'key_made' | 'key_changed' | 'key_shared' | 'holder_dropped' | 'settings';

export interface NamesLogLine {
    id: string;
    actor: string;
    actorCallsign: string | null;
    action: NamesAction;
    entryId: string | null;
    subject: string | null;
    subjectCallsign: string | null;
    at: string;
}

/** An answer: the node's body, or its refusal in its own words (and its code, which the screen acts on). */
export type NamesResult<T> =
    | { ok: true; value: T }
    | { ok: false; status: number; code: string | null; message: string; seq?: number };

// ── Vouchers (engine/vouchers.ts; DESIGN-invites-and-names-list-amend2-fable.md §2 to §5, Marty's §10 and §11) ──────────

export interface VoucherSummaryRow {
    memberPubkey: string;
    callsign: string;
    source: 'role' | 'entry' | null;
    entryId: string | null;
    madeBy: string | null;
    madeByCallsign: string | null;
    madeAt: string | null;
    stoppedAt: string | null;
    stopReason: string | null;
    /** An owner vouches with no budget limit (Marty, 9 Nov): show "No limit" and no set-to, never left or level. */
    noLimit?: boolean;
    left: number;
    held: number;
    heldInvites: number;
    vouched: number;
    peopleVouched: number;
    level: number;
    belowZero: number;
    writtenOff: number;
    /** What their vouches that landed in the last 30 days add up to: the card's headline (invites-vouching I4). */
    vouchedLast30Days?: number;
    /** Room rooted at this voucher that moved on past the people they vouched for (§5 tracking (a)): how much, held by how
     *  many people, and how much of it is held by someone below zero now (engine/vouchers.ts passedOnOf), in whole hundredths. */
    passedOn: { amount_c: number; people: number; belowZero: number };
    invitesWithVouch: number;
    trading: { withOthers: number; insideOnly: number };
}

export interface VoucherSettings {
    voucherBudget: number;
    memberGift: number;
    presets: number[];
    vouchMax: number;
    vouchesPerPerson: number;
    budgetMax: number;
}

export interface VoucherHistoryLine {
    kind: string;
    /** Whole hundredths of a Bean, signed as the allocation ledger keeps them (engine/vouchers.ts historyOf). */
    amount_c: number;
    actor: string;
    actorCallsign: string | null;
    at: string;
    for?: 'invite' | 'profile';
    inviteMadeAt?: string | null;
    outcome?: 'held' | 'vouched' | 'back';
    why?: 'expired' | 'stopped' | 'not_landed' | 'revoked';
    person?: { memberPubkey: string; callsign: string } | null;
}

export interface VoucherPersonRow {
    memberPubkey: string;
    callsign: string;
    joinedAt: string | null;
    /** What this voucher vouched for them, in whole hundredths (engine/vouchers.ts peopleOf). */
    amount_c: number;
    raised: boolean;
    byInvite: boolean;
    belowZero: boolean;
    left: boolean;
    writtenOff: number;
    vouchesForMe: boolean;
    trading: 'others' | 'inside' | 'none';
}

export interface VoucherCardData extends VoucherSummaryRow {
    history: VoucherHistoryLine[];
    people: VoucherPersonRow[];
    canChange: boolean;
    /** Whether this viewer may stop this budget now: never an owner's; an admin's by an owner only (slice I5). */
    canStop?: boolean;
}

/**
 * Whom "+ Make someone a voucher" offers the viewer (slice I5): `admins` (an owner's to make, no names-list entry needed;
 * empty for a committee admin) and `confirmed` (confirmed on the names list, by entry id: the phone opens the name).
 * `adminsOffered`: the node offers this viewer admins at all (an owner). When it is false the empty `admins` says nothing
 * about the admins' budgets, only that an owner makes them.
 */
export interface VoucherCandidates { admins: VoucherCandidate[]; confirmed: VoucherCandidate[]; adminsOffered: boolean }
export interface VoucherCandidate { memberPubkey: string; callsign: string; entryId?: string }

/** The vouchers block (GET /api/names/vouchers): the node answers it only for owners and credit-committee admins. */
export interface VouchersBlockBody { vouchers: VoucherSummaryRow[]; waiting?: WaitingVoucherRow[]; candidates?: VoucherCandidates; settings: VoucherSettings }

// ── The pin, sealed at rest ──────────────────────────────────────────────────────────────────

/**
 * Where a pin is kept: a small store for the sealed blob (on the phone AsyncStorage: Android caps a SecureStore value at
 * 2 KB), and the device's secret store for the key that seals it (on the phone the secure store).
 */
export interface NamesPinStore {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    getSecret(name: string): Promise<string | null>;
    setSecret(name: string, value: string): Promise<void>;
}

/**
 * A names pin whose copy the node didn't confirm at Sign Out; `onlyKey`: the list's key N when no other admin may hold it.
 * `maybe`: the node's holder list wasn't read and this phone's pin still names other admins, who may since have been
 * removed or re-keyed, so this phone may be the only holder (design §5; the words say "may").
 */
export interface NamesCopyUnconfirmed { anchor: string; onlyKey: number | null; maybe?: boolean }

export type EachOtherCheck =
    /** `pinned`: the key this phone now trusts. `mismatch`: it isn't the key the server lists for the admin picked. */
    | { ok: true; pinned: string; mismatch: boolean }
    /** `not_kept`: this phone's pin couldn't be read or saved; nothing changed (round 15). */
    | { ok: false; reason: 'unreadable' | 'mismatch' | 'self' | 'no_match' | 'not_kept' };

// ── Opening the list, in order ───────────────────────────────────────────────────────────────

export interface NamesOpened {
    state: NamesState;
    plan: NamesPlan;
    pin: NamesPin;
    /** This phone's keys, by generation id. */
    ring: Record<string, Uint8Array>;
    /** The statements the node sent that check out, by id. */
    generations: Map<string, NamesGeneration>;
    /** The list, where the plan is ready; null otherwise (nothing was read). */
    list: NamesListBody | null;
    /** Lines to show, in words. */
    notices: string[];
    /** Admins checked in person on this phone whose phones have sent no header since (round 11): they will send. */
    justChecked?: string[];
    /**
     * The keys this phone's own new key was made without, when one landed on this open (round 16: made here, or on an
     * earlier open whose answer never came); null when none landed.
     */
    made: string[] | null;
    /** Whom this open sent the keys to. */
    sentTo: string[];
    /** Admins the node lists whose phones this phone hasn't checked: "Check @X in person" (never a share on a callsign). */
    toCheck: NamesAdminRow[];
    /**
     * Ready: entries this phone saw that are neither on the node nor deleted by an admin (design Addendum 4). Rolled back:
     * the card's estimate, before anything is read.
     */
    lost: number;
}

// ── Entries ──────────────────────────────────────────────────────────────────────────────────

export interface OpenedEntry {
    id: string;
    keyId: string;
    createdAt: string;
    updatedAt: string;
    /** The name and note, or null where this phone can't open it. */
    text: NamesEntryText | null;
    /** Why it can't be opened: no key of its generation on this phone, or the box didn't open (altered, or a wrong key). */
    locked: 'no_key' | 'did_not_open' | null;
    /** The key's number and maker, where this phone took its statement; null for a key it has never seen. */
    key: { n: number; maker: string } | null;
    /** The trusted admins the node says hold its key and whose phones trust this one (they will send it), by callsign. */
    holders: string[];
    /** Trusted admins the node says hold its key whose phones don't trust this one: a check in person comes first. */
    notTrusting: string[];
    /** Holders checked in person here whose phones haven't said yet whether they trust this one (round 12). */
    checkedHere: string[];
    /** The live confirmation against it (confirmed or waiting for a second admin), if any. */
    confirmation: ConfirmationRow | null;
    /** If this entry's member is a voucher now (DESIGN-invites-and-names-list-amend2-fable.md §2, §10). */
    voucher?: VoucherSummaryRow | null;
}

// ── Confirming ───────────────────────────────────────────────────────────────────────────────

export interface CommunityMember {
    publicKey: string;
    callsign: string;
}

export const NAMES_PATH = '/api/names';

/**
 * Whether Settings offers "Names list": to an owner or admin (never a moderator or a member), on a local community (the
 * global node keeps none; one not known yet counts as local, and the node answers for itself). The node refuses
 * everyone else whatever the phone shows.
 */
export function offersNamesList(role: string | null | undefined, profile: 'local' | 'global' | null | undefined): boolean {
    return (role === 'owner' || role === 'admin') && profile !== 'global';
}

export const UNREACHABLE = "Couldn't reach your community. Check your connection and try again.";
/** The code of a request let go at its time limit (status 0, like any lost connection; round 14: the open stops at it). */
export const NAMES_TIMED_OUT = 'timed_out';

/** A signed request to the member's own community. Never throws: a failure is an answer. */
/**
 * How long a names-list request may take before it counts as no connection (round 13; sized per request in round 14).
 * React Native's fetch never gives up by itself (OkHttp's timeouts are 0), and it reports no progress, so each request
 * gets a total limit that fits what it carries. Every pin operation waits for the one before it, so a request that never
 * answered would otherwise stop every names-list action until the app is closed. The node doesn't compress its answers.
 *
 * - Small requests (statements, shares, entries, confirmations, the log): 45 s.
 * - The state: 120 s. It grows with admins times keys (every header names every key id): about 390 kB at 8 admins and 30
 *   keys, which takes about 63 s at 50 kbit/s (GPRS).
 * - The whole list: 45 s plus 0.4 s per entry the state counts. 2,000 entries are 1.2 MB with short names and no
 *   confirmations, up to 4.8 MB at the longest allowed with most confirmed: at 50 kbit/s that is 190–770 s, inside the
 *   845 s this gives. The list is read outside the pin's chain, so this long limit holds no Remove up.
 *
 * A request let go here may still have landed: status 0 is already read that way (a statement written ahead keeps
 * `pending`; an add keeps its id, so a retry is `entry_exists`).
 */
export const NAMES_REQUEST_TIMEOUT_MS = 45_000;
export const NAMES_STATE_TIMEOUT_MS = 120_000;
export const NAMES_LIST_MS_PER_ENTRY = 400;

/** The secure store's name for the key that seals that pin (letters, digits, dots, dashes and underscores only). */
export function namesPinSecretName(label: string): string {
    return `beanpool.names-pin.${namesStatementId(label).slice(0, 40)}`;
}

/**
 * The pin as kept (round 15, :380): `none` (nothing kept), `damaged` (a blob that will never open: no key for it in the
 * secure store, or it doesn't open or read; a fresh pin follows, as for any damage), or `unreadable` (a store failed this
 * time: nothing may be written over the pin, which is likely still there).
 */
type KeptPin = { kind: 'pin'; pin: NamesPin } | { kind: 'none' | 'damaged' | 'unreadable' };

const fromHex = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));

// ── The locked copy on the node (design §3, §5) ──────────────────────────────────────────────

/** What a copy holds of a pin, as a digest: everything but `seen` and the copy's own number. */
const copiedPart = (pin: NamesPin): string => namesStatementId(JSON.stringify({ ...pin, seen: [], copy: { seq: 0 } }));
type Copied = { seq: number; part: string; digest: string };
const COPY_HOUR_MS = 60 * 60 * 1000;

const copyFailure = (code: string, message: string): NamesFailure => ({ ok: false, status: 0, code, message });

/**
 * The codes of a refused copy, on which the screen offers "Start afresh on this phone" (asked first). A copy saved under
 * another of the community's addresses is no refusal (§5.6 (b)): it is taken, so Start afresh is never offered for it.
 */
export const COPY_REFUSED_CODES = ['copy_bad', 'copy_stale'];

/**
 * Sign Out's time limits (design §5, "one request, time-limited"): each request at most {@link NAMES_SIGN_OUT_REQUEST_MS},
 * and the whole save, every community's included, at most {@link NAMES_SIGN_OUT_TOTAL_MS} (a request never runs past it).
 * A copy not confirmed by then is said, and Sign Out goes on: the admin chooses, nothing waits for a slow node.
 */
export const NAMES_SIGN_OUT_REQUEST_MS = 10_000;

/** The head key's number when the pin trusts no other undropped admin (this phone its only holder); null otherwise. */
function onlyKeyOnPin(pin: NamesPin, me: string): number | null {
    const head = pin.chain[pin.chain.length - 1];
    return head && !pin.trusted.some((k) => k !== me && !(k in pin.dropped)) ? head.n : null;
}
export const NAMES_SIGN_OUT_TOTAL_MS = 30_000;

/**
 * The node's holder list unread (no time left, the state failed, or let go at the deadline): the pin can't say who
 * holds the key now (an admin it still trusts may have been removed or re-keyed since this phone's last open), so the
 * head key is treated as possibly this phone's alone: the PDF is offered, and the words say "may" unless the pin itself
 * names no other admin. A sole admin is never told another admin will send the keys.
 */
function unreadHolders(anchor: string, pin: NamesPin, me: string): NamesCopyUnconfirmed {
    const head = pin.chain[pin.chain.length - 1];
    if (!head) return { anchor, onlyKey: null };
    return onlyKeyOnPin(pin, me) !== null ? { anchor, onlyKey: head.n } : { anchor, onlyKey: head.n, maybe: true };
}

/** §5's words for a Sign Out whose names copy wasn't confirmed: the only-holder case offers the PDF. */
export function namesSignOutWords(unconfirmed: readonly NamesCopyUnconfirmed[]): { text: string; pdf: boolean } | null {
    if (!unconfirmed.length) return null;
    const only = unconfirmed.find((u) => u.onlyKey !== null && !u.maybe) ?? unconfirmed.find((u) => u.onlyKey !== null);
    if (!only) return { text: NAMES_COPY.signOutNotConfirmed, pdf: false };
    const n = only.onlyKey ?? 0;
    return { text: only.maybe ? NAMES_COPY.signOutMaybeOnlyCopy(n) : NAMES_COPY.signOutOnlyCopy(n), pdf: true };
}

/** The community addresses where `publicKey` keeps a names pin on this phone, from the pin labels among `keys`. */
export function namesPinAddresses(keys: readonly string[], publicKey: string): string[] {
    const prefix = `beanpool:names-trust:${publicKey.toLowerCase()}:`;
    return keys.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
}

type NamesFailure = Extract<NamesResult<never>, { ok: false }>;
const NOT_KEPT: NamesFailure = { ok: false, status: 0, code: 'not_kept', message: 'This phone couldn’t keep the names list’s keys. Nothing was sent. Try again.' };
/** The pin is there but couldn't be read this time (round 15): nothing is synced from an empty pin or written over it. */
const NOT_READ: NamesFailure = { ok: false, status: 0, code: 'not_read', message: 'This phone couldn’t read the names list’s keys just now. Nothing was changed. Try again.' };

// ── Checking each other in person ────────────────────────────────────────────────────────────

/** What this phone shows another admin to check it in person: its key as a QR code, and the same key as a code. */
export function myKeyCheck(identity: Pick<NamesSigner, 'publicKey'>): { qr: string; code: string } {
    return { qr: namesKeyQr(identity.publicKey), code: namesKeyCode(identity.publicKey) };
}

/** Whether what was scanned or typed is `pubkey`'s key. */
export function inPersonResult(scannedOrTyped: string, pubkey: string): 'match' | 'unreadable' | 'mismatch' {
    if (!readNamesKeyCheck(scannedOrTyped)) return 'unreadable';
    return namesKeyCheckMatches(scannedOrTyped, pubkey) ? 'match' : 'mismatch';
}
const headersFrom = (shares: unknown, key: string): string[] => (Array.isArray(shares) ? shares : [])
    .filter((x) => (x as { from?: unknown })?.from === key).map((x) => String((x as { signature?: unknown }).signature ?? ''));

const callsignIn = (state: Pick<NamesState, 'callsigns' | 'admins'>, key: string): string =>
    state.admins.find((a) => a.pubkey === key)?.callsign ?? state.callsigns?.[key] ?? '';
const at = (callsign: string): string => (callsign ? `@${callsign}` : 'an admin');

/** The notices a sync gave, in words. */
export function noticeWords(notices: NamesNotice[], state: Pick<NamesState, 'callsigns' | 'admins'>): string[] {
    const out: string[] = [];
    for (const n of notices) {
        if (n.kind === 'dropped_me') out.push(NAMES_COPY.droppedMe(callsignIn(state, n.maker)));
        else if (n.kind === 'different_keys') out.push(NAMES_COPY.differentKeys(n.n));
        else if (n.kind === 'other_history') out.push(NAMES_COPY.otherHistory(callsignIn(state, n.who)));
        else if (n.kind === 'dropped') out.push(NAMES_COPY.newKeyBy(callsignIn(state, n.maker), n.keys.map((k) => callsignIn(state, k))));
        else if (n.kind === 'too_many') out.push(NAMES_COPY.tooMany);
        else if (n.kind === 'check_again') out.push(NAMES_COPY.checkAgain(callsignIn(state, n.who), n.n));
    }
    return [...new Set(out)];
}

interface Synced { state: NamesState; pin: NamesPin; plan: NamesPlan; notices: NamesNotice[]; generations: Map<string, NamesGeneration> }

/** A key this phone made, as it lands: the keys it drops, those carried from a history this phone left, and its number. */
interface MadeKey { drops: string[]; carried: string[]; n: number }

/**
 * This phone's own statement, taken onto the chain by a sync (round 16, :690): from `before`, the pin the sync started
 * from (it held the statement as `pending`), to `after`. Its words are said where it lands, whichever open or action that
 * is: the one whose request was answered, or a later one after an answer that never came (the statement sent again, or
 * taken from the node). Never where its request failed: it may never land.
 */
function landedKey(before: NamesPin | null, after: NamesPin, generations: Map<string, NamesGeneration>): MadeKey | null {
    const own = before?.pending;
    if (!before || !own || after.pending || !after.chain.some((l) => l.id === own.id)) return null;
    const drops = generations.get(own.id)?.drops ?? [];
    // Drops this phone stands by whose statement it has left (abandoned): rule (a) keeps them, even where the history it
    // took drops the same key in a statement of its own, so the key comes from this phone (round 14, :1078).
    const chainIds = new Set(before.chain.map((x) => x.id));
    return { drops, carried: drops.filter((k) => k in before.dropped && !chainIds.has(before.dropped[k])), n: own.n };
}

/** The words for a key this phone made, once it landed; `sending`: whom it reached, once the open got that far. */
function madeKeyWords(state: NamesState, made: MadeKey, sending: string): string[] {
    if (!made.drops.length) return [];
    // "No longer an admin" only for keys the node no longer lists; a key removed by hand gets the Remove words. "Has
    // sent" only for the admins the key reached; the rest get it on the next open.
    const listed = new Set(state.admins.map((a) => a.pubkey.toLowerCase()));
    const rest = made.drops.filter((k) => !made.carried.includes(k));
    const gone = rest.filter((k) => !listed.has(k)).map((k) => callsignIn(state, k));
    const byHand = rest.filter((k) => listed.has(k)).map((k) => callsignIn(state, k));
    return [
        made.carried.length ? NAMES_COPY.newKeyCarried(made.carried.map((k) => callsignIn(state, k))) : '',
        gone.length ? NAMES_COPY.newKeyMade(gone) : '', byHand.length ? NAMES_COPY.newKeyRemoved(byHand) : '', sending,
        // A carried drop of an admin the server lists: if they are an admin again, check each other again (J3).
        ...made.carried.filter((k) => listed.has(k)).map((k) => NAMES_COPY.checkAgain(callsignIn(state, k), made.n)),
    ].filter((w) => w);
}

/**
 * The node's answers that say it did NOT store a statement: its own refusals, made before anything is written (the
 * shape or signature, who may make the next key, a standby, no names list here). Anything else (a 5xx from a proxy in
 * front of the node, an answer with no code, no answer at all) may come after the node stored it.
 */
function neverLanded(r: { status: number; code: string | null }): boolean {
    if (r.status === 400) return r.code === 'bad_statement' || r.code === 'bad_signature' || r.code === 'bad_key';
    if (r.status === 401) return r.code === 'unsigned';
    if (r.status === 403) return r.code !== null;
    if (r.status === 404) return r.code === 'feature_off';
    if (r.status === 409) return r.code === 'ask_for_share' || r.code === 'standby';
    return false;
}

/** The 409 `ask_for_share` in words: who the node says holds the current key (design Addendum 4). */
function askForShareWords(state: NamesState, me: string): string {
    // The holder the node names; on a stale screen it may name none here, then the current key's maker.
    const maker = (state.generations as { id?: string; maker?: string }[] ?? []).find((g) => g?.id === state.current?.id)?.maker ?? '';
    const holder = (state.holdersOfCurrent ?? []).find((k) => k !== me.toLowerCase()) ?? maker;
    return NAMES_COPY.askForShare(callsignIn(state, holder));
}

type CheckedRecords = { gens: Map<string, NamesGeneration>; newest: Map<string, NamesShare> };
const checkedByState = new WeakMap<object, CheckedRecords>();

/**
 * The node's statements and share headers, each parsed and its signature checked once per state object (round 14): a
 * draw of the list asks for them once per entry, and each strict Ed25519 check costs about a millisecond (several on an
 * old phone). Keyed on the exact object the open received (a WeakMap: identity, never anything a server could make
 * collide), so a new answer is checked afresh, and nothing refused before is taken now: the same checks, run once.
 * `newest`: each admin's share header with the newest head.
 */
function checkedRecords(state: Pick<NamesState, 'communityId' | 'generations' | 'shares'>): CheckedRecords {
    const cached = checkedByState.get(state);
    if (cached) return cached;
    const gens = new Map<string, NamesGeneration>();
    for (const r of Array.isArray(state.generations) ? state.generations : []) {
        const g = readNamesGeneration(r, state.communityId);
        if (g) gens.set(g.id, g);
    }
    const newest = new Map<string, NamesShare>();
    for (const r of Array.isArray(state.shares) ? state.shares : []) {
        const w = readNamesShare(r, state.communityId);
        if (!w) continue;
        const prev = newest.get(w.from);
        if (!prev || (gens.get(w.headId)?.n ?? 0) > (gens.get(prev.headId)?.n ?? 0)) newest.set(w.from, w);
    }
    const out = { gens, newest };
    checkedByState.set(state, out);
    return out;
}

/**
 * Of `holders` (keys), the ones whose phones still trust this one, so will send it the keys on their next open (round 9):
 * the holder's newest share header (each is public) names this phone, and no statement on the server's path after that
 * header's head dropped it. Trust isn't mutual: a holder whose phone dropped this key sends nothing until a check.
 */
export function holdersWhoWillSend(state: Pick<NamesState, 'communityId' | 'generations' | 'shares' | 'current'>, me: string, holders: string[], justChecked: string[] = []): string[] {
    if (!holders.length) return [];
    const { gens, newest } = checkedRecords(state);
    const mine = me.toLowerCase();
    void justChecked; // round 12: a check here doesn't make a holder one that will send: its phone may not trust this one
    return holders.filter((h) => {
        const w = newest.get(h.toLowerCase());
        if (!w || !w.trusts.includes(mine)) return false;
        // Walk back from the server's current to that header's head: a drop of this phone on the way means they dropped it.
        let at: string | null = state.current?.id ?? null;
        for (let i = 0; at && i <= gens.size; i++) {
            if (at === w.headId) return true;
            const g = gens.get(at);
            if (!g) return false;
            if (g.drops.includes(mine)) return false;
            at = g.parentId;
        }
        return false;
    });
}

/**
 * Of `holders`, the ones this phone checked in person whose phones have sent no header since (round 12): the phone can't
 * know whether they checked it back, so the words say both ways.
 */
export function holdersCheckedHere(state: Pick<NamesState, 'communityId' | 'generations' | 'current'>, me: string, holders: string[], justChecked: string[] = []): string[] {
    // Round 13: a re-admitted phone too. A check both ways makes the holder's phone trust it again, and one way the
    // words' "if not, meet them" is the right advice.
    void state; void me;
    return holders.filter((h) => justChecked.includes(h.toLowerCase()));
}

/**
 * Every entry, opened where this phone can; open ones by name, then the locked ones. With the vouchers block (the node's
 * answer for the credit committee), each voucher's entry carries its row and the vouchers sort first (§10).
 */
export function openEntries(
    list: NamesListBody,
    opened: Pick<NamesOpened, 'ring' | 'pin' | 'generations' | 'state'> & Partial<Pick<NamesOpened, 'justChecked'>>,
    vouchers: VoucherSummaryRow[] | null = null,
): OpenedEntry[] {
    const live = new Map<string, ConfirmationRow>();
    for (const c of list.confirmations ?? []) if (c.status !== 'revoked') live.set(c.entryId, c);
    const vouchersByEntry = new Map<string, VoucherSummaryRow>();
    const vouchersByMember = new Map<string, VoucherSummaryRow>();
    for (const v of vouchers ?? []) {
        if (v.entryId) vouchersByEntry.set(v.entryId, v);
        vouchersByMember.set(v.memberPubkey, v);
    }
    const out = (list.entries ?? []).map((e): OpenedEntry => {
        const key = opened.ring[e.keyId];
        let text: NamesEntryText | null = null;
        let locked: OpenedEntry['locked'] = key ? null : 'no_key';
        if (key) {
            try { text = openNamesEntry(key, e.id, e.keyId, e.ciphertext); } catch { locked = 'did_not_open'; }
        }
        const all = text ? [] : opened.state.admins
            .filter((a) => a.pubkey !== opened.pin.me && opened.pin.trusted.includes(a.pubkey) && (a.keyIds ?? []).includes(e.keyId));
        const sending = new Set(holdersWhoWillSend(opened.state, opened.pin.me, all.map((a) => a.pubkey)));
        const checked = new Set(holdersCheckedHere(opened.state, opened.pin.me, all.filter((a) => !sending.has(a.pubkey)).map((a) => a.pubkey), opened.justChecked ?? []));
        const holders = all.filter((a) => sending.has(a.pubkey)).map((a) => a.callsign);
        const checkedHere = all.filter((a) => checked.has(a.pubkey)).map((a) => a.callsign);
        const notTrusting = all.filter((a) => !sending.has(a.pubkey) && !checked.has(a.pubkey)).map((a) => a.callsign);
        const conf = live.get(e.id) ?? null;
        const voucher = vouchersByEntry.get(e.id) ?? (conf ? vouchersByMember.get(conf.memberPubkey) : null) ?? null;
        return {
            id: e.id, keyId: e.keyId, createdAt: e.createdAt, updatedAt: e.updatedAt, text, locked,
            key: text ? null : namesKeyLabel(opened.pin, opened.generations, e.keyId), holders, notTrusting, checkedHere, confirmation: conf,
            voucher,
        };
    });
    return out.sort((a, b) => {
        // Vouchers sort FIRST automatically (§10):
        const aV = !!a.voucher;
        const bV = !!b.voucher;
        if (aV !== bV) return aV ? -1 : 1;
        if (!a.text || !b.text) return a.text ? -1 : b.text ? 1 : a.createdAt.localeCompare(b.createdAt);
        return a.text.name.localeCompare(b.text.name, undefined, { sensitivity: 'base' });
    });
}

/** Entries whose name or note holds `query` (any case); every entry for an empty query. */
export function filterEntries(entries: OpenedEntry[], query: string): OpenedEntry[] {
    const q = query.trim().toLocaleLowerCase();
    if (!q) return entries;
    return entries.filter((e) => !!e.text && `${e.text.name}\n${e.text.note}`.toLocaleLowerCase().includes(q));
}

/** Seals a name and note under the key of `keyId`, as a new entry or an edit of `entryId`. A problem in the text is said. */
export function sealedFor(key: Uint8Array, keyId: string, text: { name: string; note: string }, entryId?: string):
    { ok: true; id: string; ciphertext: string } | { ok: false; error: string } {
    const checked = normaliseNamesEntryText(text);
    if (!checked.ok) return checked;
    const id = entryId ?? newNamesEntryId();
    return { ok: true, id, ciphertext: sealNamesEntry(key, id, keyId, checked.value) };
}


/** A new entry's id, chosen when the Add form opens and kept until the add is confirmed (design §8: add is idempotent by id). */
export const newEntryId = (): string => newNamesEntryId();

/**
 * The removals this phone stands by that no ready key of its own carries yet (round 13): its removals by hand, and every
 * drop whose statement isn't on its chain. While any stands, it writes nothing.
 */
function removalsPending(pin: NamesPin): string[] {
    const chainIds = new Set(pin.chain.map((l) => l.id));
    return [...new Set([...pin.manualDrops, ...Object.entries(pin.dropped).filter(([, id]) => !chainIds.has(id)).map(([k]) => k)])];
}

/**
 * The limit a confirmation gives the member, for the Confirm screen: the community's known floor (the dial is on by
 * default), or null where it gives none (the owner switched the dial off, a known floor of 0) or the node doesn't say.
 */
export function confirmationLimit(state: Pick<NamesState, 'settings'> | null): number | null {
    const n = state?.settings?.knownFloor;
    return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Who can be confirmed now: members with no live confirmation, by name; this admin too only where they are the
 * community's only admin (the node says the same).
 */
export function confirmableMembers(members: CommunityMember[], list: NamesListBody, myPubkey: string, adminCount: number): CommunityMember[] {
    const confirmed = new Set((list.confirmations ?? []).filter((c) => c.status !== 'revoked').map((c) => c.memberPubkey));
    return members
        .filter((m) => /^[0-9a-f]{64}$/.test(m.publicKey) && !confirmed.has(m.publicKey) && (m.publicKey !== myPubkey || adminCount <= 1))
        .sort((a, b) => a.callsign.localeCompare(b.callsign, undefined, { sensitivity: 'base' }));
}

/** A confirmation in words, for the entry it is against. */
export function confirmationLine(c: ConfirmationRow, nameOf: (pubkey: string) => string): string {
    const who = c.callsign ? `@${c.callsign}` : 'a member';
    const by = nameOf(c.confirmedBy);
    const when = shortDate(c.confirmedAt);
    if (c.status === 'awaiting_second') return `${who}: confirmed by ${by} ${when}, waiting for a second admin`;
    if (c.status === 'revoked') return `${who}: confirmation revoked`;
    return c.secondedBy ? `${who}: confirmed by ${by} and ${nameOf(c.secondedBy)}, ${when}` : `${who}: confirmed by ${by}, ${when}`;
}

/** What this admin may do with a live confirmation: second it (someone else's, waiting), and revoke it. */
export function confirmationActions(c: ConfirmationRow, myPubkey: string): { second: boolean; revoke: boolean } {
    const live = c.status !== 'revoked';
    return {
        second: live && c.status === 'awaiting_second' && c.confirmedBy !== myPubkey && c.memberPubkey !== myPubkey,
        revoke: live,
    };
}

// ── The access log ───────────────────────────────────────────────────────────────────────────

const ACTION_WORDS: Record<NamesAction, string> = {
    read: 'opened the list',
    export: 'exported the list',
    add: 'added an entry',
    edit: 'changed an entry',
    delete: 'deleted an entry',
    confirm: 'confirmed',
    second: 'confirmed as second admin',
    revoke: 'revoked the confirmation of',
    key_made: 'made the list’s first key',
    key_changed: 'made a new key',
    key_shared: 'sent the list’s keys to',
    holder_dropped: 'no longer holds the key:',
    settings: 'changed the settings',
};

/** One line of the access log, in words: who, what, and when. */
export function logLineText(line: NamesLogLine, nameOf: (pubkey: string) => string): string {
    const subject = line.subject ? `@${line.subjectCallsign ?? nameOf(line.subject)}` : '';
    if (line.action === 'holder_dropped') return `${subject} no longer holds the key (not an admin now) · ${shortDate(line.at)}`;
    const actor = line.actorCallsign ? `@${line.actorCallsign}` : nameOf(line.actor);
    // The node's word for the action: one this build has no words for shows as sent, never as Object.prototype's ("constructor").
    return `${actor} ${own(ACTION_WORDS, line.action) ?? line.action}${subject ? ` ${subject}` : ''} · ${shortDate(line.at)}`;
}

export function shortDate(iso: string): string {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return '';
    return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// ── The PDF ──────────────────────────────────────────────────────────────────────────────────

export function escapeHtml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * The page the PDF is printed from, on this phone (expo-print): the community, who exported it and when, and every entry
 * this phone could open, with the member confirmed against it. Locked entries are counted, never guessed at. Every value
 * is escaped: a note is the admin's free text.
 */
export function namesListHtml(opts: { communityName: string; exportedBy: string; at: Date; entries: OpenedEntry[] }): string {
    const open = opts.entries.filter((e) => e.text);
    const locked = opts.entries.length - open.length;
    const rows = open.map((e) => {
        const c = e.confirmation;
        const member = c ? `@${escapeHtml(c.callsign ?? '')}${c.status === 'awaiting_second' ? ' (waiting for a second admin)' : ''}` : '';
        return `<tr><td>${escapeHtml(e.text!.name)}</td><td>${escapeHtml(e.text!.note).replace(/\n/g, '<br>')}</td><td>${member}</td></tr>`;
    }).join('\n');
    return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(opts.communityName)}: names list</title>
<style>
body { font-family: -apple-system, Roboto, "Noto Sans", sans-serif; font-size: 11pt; margin: 24px; color: #111; }
h1 { font-size: 16pt; margin: 0 0 4px; }
p { margin: 4px 0; }
table { width: 100%; border-collapse: collapse; margin-top: 12px; }
th, td { border: 1px solid #999; padding: 6px; text-align: left; vertical-align: top; }
th { background: #eee; }
.warn { border: 1px solid #b45309; padding: 8px; margin-top: 8px; }
</style></head><body>
<h1>${escapeHtml(opts.communityName)}: names list</h1>
<p>Exported by ${escapeHtml(opts.exportedBy)} on ${escapeHtml(opts.at.toISOString().slice(0, 10))}. ${open.length} ${open.length === 1 ? 'entry' : 'entries'}${locked ? `, and ${locked} this phone couldn’t open` : ''}.</p>
<p class="warn">Real names of this community’s members. Keep this page as safe as a paper list: whoever holds it can read it. The community’s other admins can see that it was exported, and when.</p>
<table><thead><tr><th>Name</th><th>Note</th><th>Member confirmed</th></tr></thead><tbody>
${rows}
</tbody></table>
</body></html>`;
}

/**
 * The list key this phone adds names under, to compare with another admin's phone in person: its number and 20 digits
 * from its id. Only when the plan is ready (the only time this phone writes); null otherwise. Two phones that open the
 * list one after the other on an honest server show the same; a phone the server keeps from a removal shows an older one.
 */
export function listKeyOf(o: Pick<NamesOpened, 'plan' | 'pin'>): { n: number; code: string } | null {
    const head = o.pin.chain[o.pin.chain.length - 1];
    if (o.plan.kind !== 'ready' || !head) return null;
    return { n: head.n, code: namesListKeyCode(head.id) };
}

// ── Words ────────────────────────────────────────────────────────────────────────────────────

/** "@A", "@A or @B", "@A, @B or @C". */
function either(names: string[]): string {
    const named = names.map(at);
    return named.length <= 1 ? named[0] ?? 'an admin' : `${named.slice(0, -1).join(', ')} or ${named[named.length - 1]}`;
}

function both(names: string[]): string {
    const named = names.map(at);
    return named.length <= 1 ? named[0] ?? 'an admin' : `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`;
}

/**
 * Every sentence the screen says about the list's keys. The ones the design fixes (DESIGN-names-list-trust-fable.md §9)
 * are exactly its words, which are true under its proof (§6) and say its limits; the tests pin each.
 */
/**
 * The first sentence of a paragraph, for a screen that opens with it short (the rest behind More). The words stay the
 * same: `rest` is everything after it, so the two together are the paragraph.
 */
export function firstSentence(text: string): { first: string; rest: string } {
    const m = /^.*?[.!?](?=\s|$)/s.exec(text);
    if (!m) return { first: text, rest: '' };
    return { first: m[0], rest: text.slice(m[0].length).trim() };
}

export const NAMES_COPY = {
    title: 'Names list',
    // The locked copy: the design's §5 table, exact.
    copyUnreachable: 'Couldn’t reach the server for your names-list record. Nothing was changed. Try again.',
    copyBad: 'The copy of your names-list record on the server didn’t check out: it wasn’t saved by this account, or it was changed. Nothing was read.',
    copyStale: (savedAt: string) => `The copy of your names-list record on the server is older than what this account has already done (saved ${shortDate(savedAt)}). Whoever runs the server may have put an old copy back. Nothing was read.`,
    // DESIGN-names-list-web-fable.md §5.7, exact: a copy saved under another of the community's addresses, taken (§5.6 (b)).
    copyOtherAddress: (savedFrom: string, here: string) => `Your names-list record was saved from ${savedFrom}. This device uses ${here} for the same community, so it has taken the record as it is.`,
    copyTooBig: 'Your names-list record is too big to keep a copy on the server. Keep this phone signed in, or save the names as a PDF.',
    copyNotSaved: 'The server didn’t keep a copy of your names-list record just now, so no keys were sent. The next open tries again.',
    // Two devices, one key (DESIGN-names-list-merge-rule-fable.md §4): a newer record from another device was merged.
    secondDevice: 'Your account opened the names list on another device since this one last did. This device has taken what that one saved: its checks, its removals and its keys.',
    checkAgainOtherDevice: (who: string) => `${at(who)}’s key was removed on one of your devices and checked on another, and this device can’t tell which came last, so the removal stands here. If ${at(who)} is an admin, check their code here once.`,
    copyRestored: (savedAt: string, n: number, code: string) => `Restored your names-list record from the server, saved ${shortDate(savedAt)}, key ${n} (${code}).`,
    startAfresh: 'Start afresh on this phone',
    // Sign Out with the copy not confirmed (design §5): nothing is blocked.
    signOutOnlyCopy: (n: number) => `This phone holds the only copy of the names list’s key ${n}, and the server didn’t confirm its copy. If you sign out now, the names written under it can’t be opened again.`,
    signOutMaybeOnlyCopy: (n: number) => `The server didn’t answer, so this phone can’t tell whether another admin still holds the names list’s key ${n}. If none does and you sign out now, the names written under it can’t be opened again.`,
    signOutNotConfirmed: 'The server didn’t confirm a copy of your names-list record. After you sign in again, check codes with another admin on a call and their phone will send the keys.',
    tryAgain: 'Try again',
    savePdf: 'Save the names as a PDF',
    signOutAnyway: 'Sign out anyway',
    // §9, exact.
    who: 'Only this community’s owners and admins can read these names, on their own phones. The server keeps them scrambled: '
        + 'a backup, a copy or a stolen database holds nothing readable. This phone gives the list’s keys only to admins whose phones '
        + 'were checked, on a call or in person, by you or by an admin you trust, and takes a new key only from them. What it can’t protect: '
        + 'a check made with the wrong person, a phone someone else gets into, a lost phone until an admin removes its key, and an '
        + 'admin’s phone that the server keeps from learning of a removal: what that phone writes until it learns, the removed admin’s '
        + 'keys can read. Each admin’s phone learns of a removal when it opens the list, unless the server hides it. '
        // Addendum 2 (§3): the removal check is Remove by hand, not a comparison.
        + 'After an admin is removed, look at this phone’s admins: if it still shows them, tap Remove @X’s old key. Whatever the '
        + 'server says, this phone then makes a key without them or writes nothing.',
    /** The rehearsal (2026-10-05, a): `who` filled more than a screen at 320dp and 1.3× text. Its first sentence shows; More shows the rest. */
    whoMore: 'More about who can read them',
    whoLess: 'Less',
    // The design addendum's (e) (the fifth deciding review's BLOCKING finding): what the new key protects is this phone's writes.
    newKeyMade: (who: string[]) => `The list has a new key because ${both(who)} ${who.length > 1 ? 'are' : 'is'} no longer ${who.length > 1 ? 'admins' : 'an admin'}. `
        + `Nothing this phone writes from now on can be read with the keys ${both(who)} had.`,
    /** A key removed by hand ("Remove @X's old key"): the node still lists the admin, so not "no longer an admin". */
    newKeyRemoved: (who: string[]) => (who.length > 1
        ? `The list has a new key that the old phones of ${both(who)} can’t read. If they get new phones, check their codes and this phone will send the keys.`
        : `The list has a new key that ${at(who[0] ?? '')}’s old phone can’t read. If ${at(who[0] ?? '')} gets a new phone, check its code and this phone will send the keys.`),
    /** Whom the new key reached, and whom it will reach on the next open; nothing when there is nobody to send it to. */
    newKeySent: (sent: string[], unsent: string[]) => {
        if (!unsent.length) return sent.length ? 'This phone has sent the new key to the admins it trusts.' : '';
        const later = `the next time the list opens on it.`;
        return sent.length
            ? `This phone has sent the new key to ${both(sent)}. It will send it to ${both(unsent)} ${later}`
            : `This phone will send the new key to ${both(unsent)} ${later}`;
    },
    /** A key this phone had removed, carried into the history it took (Addendum 2, ruling 2): the forced drop landed. */
    // Round 14 (:1078): the key that removed them on this phone is on a history it left (the followed one may drop them too,
    // in another statement; rule (a) keeps this phone's own, so it makes its own key).
    newKeyCarried: (who: string[]) => `The list has a new key without ${both(who)}: their key had been removed on a key history this device isn’t on.`,
    /** The walk dropped a key this phone trusted that the server still lists (Addendum 2, ruling 5). */
    checkAgain: (who: string, n: number) => `Key ${n} removed ${at(who)}’s key. If ${at(who)} is an admin again, check each other’s phones again: `
        + `a check made before this phone took key ${n} doesn’t count past it.`,
    listKey: (n: number, code: string) => `This phone adds names under list key ${n}, code ${code}.`,
    compareListKey: 'When you check each other, compare this line too. If it differs, open the list again on both phones. '
        + 'If it still differs, the server is showing your phones different things: add no names until it matches, and tell your admins.',
    removeKey: (who: string) => `Remove ${at(who)}’s old key? The list gets a new key that ${at(who)}’s old phone can’t read. `
        + `If ${at(who)} gets a new phone, check its code and this phone will send the keys.`,
    checkIntro: (who: string) => `Check ${at(who)}’s code. Open the names list on both phones, and check each other’s code: read the 20 digits out `
        + `on a call and type them in, or scan the QR code if you’re together. Only do this when you know it’s ${at(who)} you’re talking to: your `
        + 'phone will trust this key, send it the names, and take new keys it makes.',
    mismatch: (who: string) => `The key you scanned isn’t the one the server lists for ${at(who)}. Your phone trusts the key you scanned and `
        + `nothing is sent to the server’s key. Either the server has put ${at(who)}’s name on another key, or this isn’t ${at(who)}’s phone. Tell your other admins.`,
    // The design addendum's (e): rule 1b gives a way forward through any admin whose phone opens the list.
    refusedUntrusted: (n: number, who: string) => `The list’s key number ${n} was made by ${at(who)}, and no admin this phone trusts has `
        + `checked them. Nothing was read or written. Check codes with ${at(who)}, or with an admin whose phone already opens the list, on a call or in person.`,
    refusedRolledBack: (n: number, m: number) => `The server offers an older key history (up to key ${n}) than this phone has (key ${m}). `
        + 'A server put back to an older copy does that. Nothing was read or written. You can put the key history back from this phone; '
        + 'entries written since the copy are gone and must be typed again from your paper copy.',
    // Design Addendum 3, exact.
    refusedDifferent: 'The server shows a key history this phone didn’t take. A standby that took over from an older copy, where an '
        + 'admin’s phone then made a new key, does that; so does whoever runs the server changing the history. Nothing was read or '
        + 'written. Ask your admins what happened. You can follow the server’s history: this phone keeps the keys it holds, and before '
        + 'it writes again it makes a new key without any admin it had removed.',
    /** refusedDifferent when this phone stands by no removal (round 12, J10): no new key follows, so the words don't say one. */
    refusedDifferentNone: 'The server shows a key history this phone didn’t take. A standby that took over from an older copy, where an '
        + 'admin’s phone then made a new key, does that; so does whoever runs the server changing the history. Nothing was read or '
        + 'written. Ask your admins what happened. You can follow the server’s history: this phone keeps the keys it holds.',
    wait: (holders: string[]) => (holders.length
        ? `You don’t hold the list’s keys yet. ${either(holders)} will send them the next time they open the names list.`
        : 'Nobody this phone trusts holds the list’s keys. Check codes with an admin who does, on a call or in person.'),
    lockedEntry: (n: number | null, who: string, holders: string[], notTrusting: string[] = [], checkedHere: string[] = []) => `${n === null ? 'Sealed with a key this phone has never seen.' : `Sealed with key ${n} (made by ${at(who)}).`} `
        + 'This phone doesn’t hold it. '
        + (holders.length
            ? `${either(holders)} ${holders.length > 1 ? 'hold' : 'holds'} it and will send it on their next open.`
            : checkedHere.length
            ? (checkedHere.length > 1
                ? `${either(checkedHere)} hold it. Their phones send it once they trust this one: if you have just checked each other, that is the next time one of them opens the names list; if not, check codes with one of them, on a call or in person.`
                : `${at(checkedHere[0])} holds it. Their phone sends it once it trusts this one: if you have just checked each other, that is the next time it opens the names list; if not, check codes with them, on a call or in person.`)
            : notTrusting.length
            ? (notTrusting.length > 1
                ? `${either(notTrusting)} hold it, but their phones don’t trust this one yet: check codes with one of them, on a call or in person.`
                : `${at(notTrusting[0])} holds it, but their phone doesn’t trust this one yet: check codes with ${at(notTrusting[0])}, on a call or in person.`)
            : 'Nobody who is an admin now holds it: type it again from your paper copy, or delete it.'),
    startAgain: (count: number) => 'Nobody who is an admin now holds the list’s keys. You can start a new key; the '
        + `${count} ${count === 1 ? 'entry' : 'entries'} written before stay locked until an admin who held a key comes back, or they are typed again from your paper copy.`,
    // The design's other words (§4, §7, §10), and the screen's.
    otherCommunity: 'The server says this list belongs to a different community from the one this phone opened before. Nothing was read or written.',
    missingRecord: 'The server is missing part of the list’s key history, so this phone can’t check the newest key. Nothing was read or written. '
        + 'Ask whoever runs the server, or an admin.',
    /** Holders whose phones don't trust this one (round 9): nothing comes until a check in person. */
    /** Holders this phone checked in person whose phones haven't said yet whether they trust it (round 12): both ways. */
    holdersJustChecked: (holders: string[]) => (holders.length > 1
        ? `${either(holders)} hold the list’s keys. Their phones send them once they trust this one: if you have just checked each other, that is the next time one of them opens the names list; if not, check codes with one of them, on a call or in person.`
        : `${at(holders[0] ?? '')} holds the list’s keys. Their phone sends them once it trusts this one: if you have just checked each other, that is the next time it opens the names list; if not, check codes with them, on a call or in person.`),
    /** Holders whose phones don't trust this one (the reviewer's :851, design Addendum 4): a check comes first. */
    holdersNoTrust: (holders: string[]) => (holders.length > 1
        ? `${either(holders)} hold the list’s keys, but their phones don’t trust this one yet: check codes with one of them, on a call or in person.`
        : `${at(holders[0] ?? '')} holds the list’s keys, but their phone doesn’t trust this one yet: check codes with ${at(holders[0] ?? '')}, on a call or in person.`),
    // Design Addendum 4 (§4), exact.
    /** `removedAny`: this phone stands by a removal (round 12, J10: otherwise it makes no new key, and the words don't say so). */
    followFromHere: (n: number, removedAny = true) => `If none of them can be reached, follow the server’s history: this phone takes key ${n} for its place only, `
        + (removedAny ? 'with no new trust and no new key, and before it writes it makes a new key without any admin it had removed.' : 'with no new trust and no new key.'),
    refusedRemoved: (n: number, who: string) => `The list’s key number ${n} was made by ${at(who)}, and this phone had removed ${at(who)}’s key; `
        + `the server’s history hasn’t. Nothing was read or written. Check ${at(who)}’s code only if ${at(who)} is an admin again: `
        + `this phone then trusts them again. Or check an admin whose phone already opens the list: this phone then takes key ${n} for its `
        + `place only and makes a new key without ${at(who)} before it writes. If none of them can be reached, follow the server’s history: `
        + 'the same, without a check.',
    refusedRemovedGone: (n: number, who: string) => `The list’s key number ${n} was made by ${at(who)}, who is no longer an admin, and this `
        + `phone had removed ${at(who)}’s key. Nothing was read or written. Check an admin whose phone already opens the list, or follow `
        + `the server’s history: either way this phone takes key ${n} for its place only and makes a new key without ${at(who)} before it writes.`,
    waitRemovedHolder: (who: string[], n: number) => (who.length > 1
        ? `The server says ${both(who)} hold key ${n}, and this phone had removed their keys. Nobody else can make a new key until an `
            + 'owner removes them or moves their accounts to new keys.'
        : `The server says ${at(who[0] ?? '')} holds key ${n}, and this phone had removed ${at(who[0] ?? '')}’s key. `
            + `Nobody else can make a new key until an owner removes ${at(who[0] ?? '')} or moves their account to a new key.`),
    askForShare: (who: string) => `The server says ${at(who)} holds the current key, so only their phone can make the next one. Ask `
        + `${at(who)} to open the names list; if their phone is lost, have an owner remove them.`,
    lostEntries: (n: number) => (n === 1
        ? '1 entry this phone saw isn’t on the server now, and no admin deleted it. '
        : `${n} entries this phone saw aren’t on the server now, and no admin deleted them. `)
        + 'A server put back to an older copy does that. Whoever runs the server may still have them on the other copy and can put '
        + 'them back; the phones still hold their keys. Otherwise type them again from your paper copy.',
    waitNewKey: (holders: string[]) => (holders.length
        ? `The list needs a new key before anything more is written. ${either(holders)} will make it the next time they open the names list.`
        : 'The list needs a new key before anything more is written, and nobody this phone trusts holds the current one. Check codes with an admin who does, on a call or in person.'),
    /**
     * The wait when the new key is this phone's own drop (a removal by hand, or one on a key history it has left): the
     * holder only sends the current key; this phone then makes the new one (round 7).
     */
    waitOwnKey: (holders: string[], own: string[]) => (holders.length
        ? `The list needs a new key without ${both(own)} before anything more is written. This phone makes it once it holds the list’s `
            + `current key: ${either(holders)} will send that the next time they open the names list.`
        : 'The list needs a new key before anything more is written, and nobody this phone trusts holds the current one. Check codes with an admin who does, on a call or in person.'),
    nobodyHoldsKey: (n: number, count: number, maker: string) => `Nobody who is an admin now holds key ${n}. You can make a new key; the `
        + `${count} ${count === 1 ? 'name sealed under it stays' : 'names sealed under it stay'} locked unless ${at(maker)}’s phone is found.`,
    droppedMe: (who: string) => `${at(who)} made a key without this phone. This phone still trusts them; ask them why, and tell your other admins if you didn’t expect it.`,
    differentKeys: (n: number) => `Two admins sent different keys for key ${n}: tell your admins. This phone kept the first one.`,
    otherHistory: (who: string) => `${at(who)}’s phone is on a different key history: check codes with ${at(who)}, on a call or in person.`,
    newKeyBy: (maker: string, who: string[]) => `${at(maker)} made the list a new key without ${both(who)}.`,
    tooMany: 'The server sent more of the list’s history than this phone reads. Ask whoever runs the server.',
    lostSinceCopy: (count: number) => `${count} ${count === 1 ? 'entry this phone saw is' : 'entries this phone saw are'} gone from the server: restore them from the paper copy.`,
    notReady: 'This phone can’t write to the list right now. Open it again.',
    /** A removal this phone stands by isn't carried by a key of its own yet (round 13): nothing is written. */
    stillRemoving: (who: string[]) => `This phone is still removing ${who.length > 1 ? `the old keys of ${both(who)}` : `${at(who[0] ?? '')}’s old key`}. `
        + 'Connect and open the names list again before adding or changing a name.',
    /** While a reload runs with the list on screen. */
    reloading: 'Opening the list again…',
    openAgainButton: 'Open the list again',
    checkFirst: (who: string) => `Check ${at(who)}’s code first, on a call or in person: the server’s word that a key is ${at(who)}’s isn’t enough.`,
    toCheck: (who: string) => `${at(who)} is an admin, and this phone hasn’t checked their phone. Check codes with them, on a call or in person: then this phone sends them the keys.`,
    notShownToMembers: 'Members don’t see these names. Showing real names to members isn’t available yet.',
    // Buttons and titles.
    checkEachOtherTitle: 'Check each other',
    checkButton: (who: string) => `Check ${at(who)}’s code`,
    checkSomeone: 'Check an admin’s code',
    removeKeyButton: (who: string) => `Remove ${at(who)}’s old key`,
    removeKeyTitle: (who: string) => `Remove ${at(who)}’s old key?`,
    putBackButton: 'Put the key history back',
    putBackTitle: 'Put the key history back?',
    startAgainButton: 'Start again',
    startAgainTitle: 'Start the list again?',
    makeNewButton: 'Make a new key',
    makeNewTitle: 'Make a new key?',
    followButton: 'Follow the server’s history',
    followTitle: 'Follow the server’s history?',
    /** The Follow question when no removal of this phone's will stand after it (round 14, J10): no key of its own follows. */
    followNone: 'This phone follows the key history the server shows, from the last key both share. It keeps the keys it holds, reads with '
        + 'them and passes them on to the admins it trusts, but never writes under them again unless the server’s history comes back to them.',
    follow: 'This phone follows the key history the server shows, from the last key both share. It keeps the keys it holds, reads with '
        + 'them and passes them on to the admins it trusts, but never writes under them again unless the server’s history comes back to '
        + 'them. An admin this phone had removed stays removed: before it writes, it makes a key without them.',
    sendAgainButton: (who: string) => `Send the keys to ${at(who)} again`,
    myKeyTitle: 'Your phone’s key',
    myKey: 'On a call, read these 20 digits out for the other admin to type in. If you’re together, they can scan the QR code instead.',
    myCode: (code: string) => `Your code: ${code}`,
    showMyKey: 'Show my phone’s key',
    hideMyKey: 'Hide my phone’s key',
    scanButton: 'Scan their QR code',
    stopScan: 'Stop scanning',
    cameraNeeded: 'To scan their code, allow the camera. You can type the code instead.',
    codeLabel: 'THEIR CODE (20 DIGITS)',
    compareButton: 'Compare',
    unreadable: 'That isn’t a phone key code. Scan the QR code on their names list, or type the 20 digits shown under it.',
    codeMismatch: (who: string) => `Those digits aren’t ${at(who)}’s key as the server lists it. Nothing was trusted. Scan their QR code instead, on a video call or together, and tell your other admins.`,
    noMatch: 'Those digits aren’t the key of any admin the server lists. Scan their QR code instead, on a video call or together.',
    self: 'That is this phone’s own key.',
    matched: (who: string) => `Checked: this phone now trusts ${at(who)}’s phone.`,
    /** A check whose pin couldn't be read or saved (round 15): nothing was trusted, and nothing kept was changed. */
    checkNotKept: 'This phone couldn’t read or save its names list keys just now, so nothing was checked and nothing was changed. Try again.',
    /** A Remove whose pin couldn't be read or saved (round 16, :186): nothing was removed, and nothing is written until it is. */
    removeNotKept: (who: string[]) => `This phone couldn’t read or save its names list keys just now, so ${who.length > 1 ? `the old keys of ${both(who)} weren’t` : `${at(who[0] ?? '')}’s old key wasn’t`} `
        + `removed and nothing was changed. Tap ${who.length > 1 ? 'each Remove' : `Remove ${at(who[0] ?? '')}’s old key`} again before you add any names: `
        + `until ${who.length > 1 ? 'they are' : 'it is'} removed, names added here could still be read on ${who.length > 1 ? 'those phones' : 'that phone'}.`,
    exportTitle: 'Export the list as a PDF?',
    export: 'The PDF holds every name you can open here. Once it leaves this phone it’s yours to keep safe, like a paper list. '
        + 'The other admins can see that you exported it, and when.',
    deleteConfirmed: 'A member is confirmed against this entry. Revoke the confirmation first.',
    removedConfirmTitle: 'Revoke this confirmation?',
    twoAdminsLabel: 'Two admins confirm each member',
    twoAdminsHelp: 'A confirmation waits until a second admin confirms it too: not the admin who made it, and not the member. '
        + 'Where nobody else could (an admin confirmed in a community of two admins), one admin is enough.',
} as const;

/** The removals that would still stand after following the server's history: removals by hand, and drops off its path. */
function removalsAfterFollow(pin: NamesPin, state: Pick<NamesState, 'communityId' | 'generations' | 'shares' | 'current'>): string[] {
    const parents = new Map<string, string | null>();
    for (const g of checkedRecords(state).gens.values()) parents.set(g.id, g.parentId);
    const onPath = new Set<string>();
    for (let at: string | null = state.current?.id ?? null; at && parents.has(at) && !onPath.has(at);) { onPath.add(at); at = parents.get(at) ?? null; }
    return [...new Set([...(pin.manualDrops ?? []), ...Object.entries(pin.dropped ?? {}).filter(([, id]) => !onPath.has(id)).map(([k]) => k)])];
}

/** Whether following the server's history leads to a key of this phone's own (a removal will still stand): the card and the question agree. */
export function followRemovesAny(o: Pick<NamesOpened, 'pin' | 'state'>): boolean {
    return removalsAfterFollow(o.pin, o.state).length > 0;
}

/** The plan, in words, for the screen's top card: the refusal or the wait. Null when ready. */
export function planWords(o: Pick<NamesOpened, 'plan' | 'state' | 'pin'> & Partial<Pick<NamesOpened, 'justChecked'>>): string | null {
    const { plan, state } = o;
    const name = (k: string) => callsignIn(state, k);
    // Whether a removal this phone stands by will still stand after a follow: only then does a new key of its own follow
    // (J10, round 13). A drop whose statement is on the server's path stays on the chain after a follow.
    const removedAny = removalsAfterFollow(o.pin, state).length > 0;
    if (plan.kind === 'ready' || plan.kind === 'make_first' || plan.kind === 'make_new') return null;
    if (plan.kind === 'wait') {
        if (plan.canMakeNew) {
            const maker = o.pin.chain.length ? readNamesGeneration(o.pin.chain[o.pin.chain.length - 1], undefined, new Set([plan.keyId]))?.maker ?? '' : '';
            return NAMES_COPY.nobodyHoldsKey(plan.n, state.counts?.byKey?.[plan.keyId] ?? 0, name(maker));
        }
        if (!plan.holders.length) {
            // Nobody this phone trusts holds it, and someone the server says holds it is an admin this phone removed: only an
            // owner can unblock it (design Addendum 4).
            const others = (state.admins ?? []).filter((a) => a.pubkey.toLowerCase() !== o.pin.me && (a.keyIds ?? []).includes(plan.keyId));
            if (others.length && others.every((a) => a.pubkey.toLowerCase() in o.pin.dropped || o.pin.manualDrops.includes(a.pubkey.toLowerCase()))) {
                return NAMES_COPY.waitRemovedHolder(others.map((a) => a.callsign), plan.n);
            }
        }
        // "Will send" only for holders whose phones trust this one; one checked here but not yet heard from gets both ways;
        // the rest get the meeting words (round 9, Addendum 4, round 12).
        const sending = holdersWhoWillSend(state, o.pin.me, plan.holders);
        const checked = holdersCheckedHere(state, o.pin.me, plan.holders.filter((k) => !sending.includes(k)), o.justChecked ?? []);
        const noTrust = plan.holders.filter((k) => !sending.includes(k) && !checked.includes(k)).map(name);
        const restWords = [checked.length ? NAMES_COPY.holdersJustChecked(checked.map(name)) : '', noTrust.length ? NAMES_COPY.holdersNoTrust(noTrust) : ''].filter((w) => w).join(' ');
        if (!sending.length && restWords) return restWords;
        const holders = sending.map(name);
        const rest = restWords ? ` ${restWords}` : '';
        if (!plan.newKeyNeeded) return NAMES_COPY.wait(holders) + rest;
        // This phone's own drops (by hand, or standing from a history it left): the holder only sends the key.
        const chainIds = new Set(o.pin.chain.map((l) => l.id));
        const own = plan.drops.filter((k) => o.pin.manualDrops.includes(k) || (k in o.pin.dropped && !chainIds.has(o.pin.dropped[k])));
        return (own.length ? NAMES_COPY.waitOwnKey(holders, own.map(name)) : NAMES_COPY.waitNewKey(holders)) + rest;
    }
    switch (plan.reason) {
        case 'other_community': return NAMES_COPY.otherCommunity;
        case 'missing_record': return NAMES_COPY.missingRecord;
        case 'different_history': return removedAny ? NAMES_COPY.refusedDifferent : NAMES_COPY.refusedDifferentNone;
        case 'rolled_back': return NAMES_COPY.refusedRolledBack(plan.offered?.n ?? 0, plan.newest?.n ?? 0);
        case 'untrusted_maker': {
            const n = plan.n ?? 0;
            const who = name(plan.maker ?? '');
            if (o.pin.chain.length === 0) {
                return plan.canStartAgain ? `${NAMES_COPY.refusedUntrusted(n, who)}\n\n${NAMES_COPY.startAgain(state.counts?.entries ?? 0)}` : NAMES_COPY.refusedUntrusted(n, who);
            }
            // Addendum 4: a maker this phone had removed on a history it left, and Follow from here.
            if (plan.standing) return plan.canCheck ? NAMES_COPY.refusedRemoved(n, who) : NAMES_COPY.refusedRemovedGone(n, who);
            return plan.canFollow ? `${NAMES_COPY.refusedUntrusted(n, who)}\n\n${NAMES_COPY.followFromHere(n, removedAny)}` : NAMES_COPY.refusedUntrusted(n, who);
        }
    }
}

// ── The flows, bound to a device ─────────────────────────────────────────────────────────────

/**
 * The flows for one device: every function that sends a request or keeps a pin. Each device makes one, once (the pin's
 * chain and the copies in flight are per flows object, so two would race).
 */
export function createNamesFlows<I extends NamesSigner>(platform: NamesPlatform<I>) {
    let requestTimeoutMs = NAMES_REQUEST_TIMEOUT_MS;
    let stateTimeoutMs = NAMES_STATE_TIMEOUT_MS;
    let listMsPerEntry = NAMES_LIST_MS_PER_ENTRY;
    /** For tests: shorter limits (`stateMs` and `listPerEntryMs` default to the small limit and 0 when the small one is changed). */
    function setNamesRequestTimeout(ms: number, opts: { stateMs?: number; listPerEntryMs?: number } = {}): void {
        const reset = ms === NAMES_REQUEST_TIMEOUT_MS && opts.stateMs === undefined && opts.listPerEntryMs === undefined;
        requestTimeoutMs = ms;
        stateTimeoutMs = opts.stateMs ?? (reset ? NAMES_STATE_TIMEOUT_MS : ms);
        listMsPerEntry = opts.listPerEntryMs ?? (reset ? NAMES_LIST_MS_PER_ENTRY : 0);
    }
    /** The whole list's limit, from the count of entries the state just gave. */
    const listTimeoutMs = (entries: number): number => requestTimeoutMs + Math.max(0, Math.min(entries, 2000)) * listMsPerEntry;

    async function call<T>(anchorUrl: string, identity: I, method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, limitMs?: number): Promise<NamesResult<T>> {
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timedOut = new Promise<NamesResult<T>>((resolve) => {
            timer = setTimeout(() => { controller.abort(); resolve({ ok: false, status: 0, code: NAMES_TIMED_OUT, message: UNREACHABLE }); }, limitMs ?? requestTimeoutMs);
        });
        try {
            // The whole request, the answer's body included, within the time limit.
            return await Promise.race([send<T>(anchorUrl, identity, method, path, body, controller.signal), timedOut]);
        } finally {
            clearTimeout(timer);
        }
    }

    async function send<T>(anchorUrl: string, identity: I, method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body: unknown, signal: AbortSignal): Promise<NamesResult<T>> {
        try {
            // The device signs and sends (NamesPlatform.call); everything else about the answer is read here, the same on both.
            const res = await platform.call(anchorUrl, identity, method, path, body, signal);
            const parsed = await res.json().catch(() => null) as Record<string, unknown> | null;
            if (!res.ok) {
                return {
                    ok: false, status: res.status,
                    code: typeof parsed?.code === 'string' ? parsed.code : null,
                    message: typeof parsed?.error === 'string' && parsed.error.trim() ? parsed.error : UNREACHABLE,
                    ...(typeof parsed?.seq === 'number' ? { seq: parsed.seq } : {}),
                };
            }
            if (parsed === null) return { ok: false, status: res.status, code: null, message: UNREACHABLE };
            return { ok: true, value: parsed as T };
        } catch {
            return { ok: false, status: 0, code: null, message: UNREACHABLE };
        }
    }

    /** `limitMs`: a shorter limit than the state's own (Sign Out's, {@link NAMES_SIGN_OUT_REQUEST_MS}). */
    const fetchNamesState = (anchor: string, id: I, limitMs?: number) => call<NamesState>(anchor, id, 'GET', `${NAMES_PATH}/state`, undefined, limitMs ?? stateTimeoutMs);
    /** Every entry, sealed, and every confirmation. The node logs it as a read, or, for an export, as an export. */
    const fetchNamesList = (anchor: string, id: I, forExport = false, entries = 2000) =>
        call<NamesListBody>(anchor, id, 'GET', `${NAMES_PATH}/entries${forExport ? '?for=export' : ''}`, undefined, listTimeoutMs(entries));
    const fetchNamesLog = (anchor: string, id: I, limit = 50) =>
        call<{ log: NamesLogLine[]; total: number }>(anchor, id, 'GET', `${NAMES_PATH}/log?limit=${Math.max(1, Math.min(200, Math.floor(limit)))}`);
    /** Community health's exceptions (slice 6): by key and entry id, never a name. Each call is an opening, logged first. */
    const fetchHealthExceptions = (anchor: string, id: I) =>
        call<HealthExceptionsBody>(anchor, id, 'GET', `${NAMES_PATH}/health/exceptions`);
    /** The community's totals and lines (`readHealthTotals` checks them): every admin and the owner, in any community. Not logged. */
    const fetchHealthSummary = (anchor: string, id: I) =>
        call<{ totals?: unknown }>(anchor, id, 'GET', `${NAMES_PATH}/health`);
    /**
     * The access log, readable by every admin and the owner: `log`, the looks at a member's balance; `tradeLog` (#1608), the
     * looks at trades and alerts, absent from an older node.
     */
    const fetchHealthLog = (anchor: string, id: I, limit = 50) =>
        call<{ log: HealthLogLine[]; tradeLog?: HealthLogLine[] }>(anchor, id, 'GET', `${NAMES_PATH}/health/log?limit=${Math.max(1, Math.min(500, Math.floor(limit)))}`);
    const confirmMember = (anchor: string, id: I, memberPubkey: string, entryId: string) =>
        call<{ id: string; status: ConfirmationStatus }>(anchor, id, 'POST', `${NAMES_PATH}/confirmations`, { memberPubkey, entryId });
    const secondConfirmation = (anchor: string, id: I, confirmationId: string) =>
        call<{ id: string; status: ConfirmationStatus }>(anchor, id, 'POST', `${NAMES_PATH}/confirmations/${encodeURIComponent(confirmationId)}/second`, {});
    const revokeConfirmation = (anchor: string, id: I, confirmationId: string) =>
        call<{ id: string; status: ConfirmationStatus }>(anchor, id, 'POST', `${NAMES_PATH}/confirmations/${encodeURIComponent(confirmationId)}/revoke`, {});

    const fetchVouchers = (anchor: string, id: I) =>
        call<VouchersBlockBody>(anchor, id, 'GET', `${NAMES_PATH}/vouchers`);

    const fetchVoucherCard = (anchor: string, id: I, memberPubkey: string) =>
        call<VoucherCardData>(anchor, id, 'GET', `${NAMES_PATH}/vouchers/${encodeURIComponent(memberPubkey)}`);

    /** Make a confirmed name a voucher: `{ entryId, amount_c? }`, the budget in whole hundredths (the node refuses `amount`). */
    const makeNamesVoucher = (anchor: string, id: I, entryId: string, amount_c?: number) =>
        call<VoucherCardData>(anchor, id, 'POST', `${NAMES_PATH}/vouchers`, { entryId, ...(amount_c !== undefined ? { amount_c } : {}) });

    /** An owner makes an admin a voucher with no names-list entry (slice I5): `{ memberPubkey, amount_c? }`. */
    const makeAdminVoucher = (anchor: string, id: I, memberPubkey: string, amount_c?: number) =>
        call<VoucherCardData>(anchor, id, 'POST', `${NAMES_PATH}/vouchers`, { memberPubkey, ...(amount_c !== undefined ? { amount_c } : {}) });

    const stopNamesVoucher = (anchor: string, id: I, memberPubkey: string) =>
        call<VoucherCardData>(anchor, id, 'DELETE', `${NAMES_PATH}/vouchers/${encodeURIComponent(memberPubkey)}`);

    const setVoucherBudget = (anchor: string, id: I, memberPubkey: string, level: number) =>
        call<VoucherCardData & { changed: boolean }>(anchor, id, 'POST', `${NAMES_PATH}/vouchers/${encodeURIComponent(memberPubkey)}/budget`, { level });
    /** Deletes an entry; once the node says it's gone, this phone stops counting it as seen (an honest delete is no loss). */
    async function deleteNamesEntry(anchor: string, id: I, entryId: string, store: NamesPinStore = platform.store): Promise<NamesResult<{ id: string }>> {
        const done = await call<{ id: string }>(anchor, id, 'DELETE', `${NAMES_PATH}/entries/${encodeURIComponent(entryId)}`);
        if (done.ok) {
            await withPin(id.publicKey, anchor, async () => {
                const pin = await readNamesPinFrom(store, id.publicKey, anchor);
                if (pin && pin.seen.includes(entryId)) await writeNamesPinTo(store, id.publicKey, anchor, { ...pin, seen: pin.seen.filter((x) => x !== entryId) });
            });
        }
        return done;
    }
    const setNamesSettings = (anchor: string, id: I, settings: { twoAdminsToConfirm?: boolean }) =>
        call<{ twoAdminsToConfirm: boolean; namesShownToMembers: boolean }>(anchor, id, 'POST', `${NAMES_PATH}/settings`, settings);

    const postGeneration = (anchor: string, id: I, g: Pick<NamesGeneration, 'statement' | 'signature'>, replay = false) =>
        call<{ id: string; n: number; code?: string }>(anchor, id, 'POST', `${NAMES_PATH}/generations`, { statement: g.statement, signature: g.signature, ...(replay ? { replay: true } : {}) });
    const putCopy = (anchor: string, id: I, c: NamesCopy, limitMs?: number) =>
        call<{ seq: number; code?: string }>(anchor, id, 'PUT', `${NAMES_PATH}/copy`, { header: c.header, signature: c.signature, box: c.box }, limitMs);
    /** Every fetch is logged on the node as `copy_restored` and other admins see it: only ever for a restore, never to check. */
    const getCopy = (anchor: string, id: I, limitMs?: number) => call<unknown>(anchor, id, 'GET', `${NAMES_PATH}/copy`, undefined, limitMs);
    const postShare = (anchor: string, id: I, s: NamesShare) =>
        call<{ to: string }>(anchor, id, 'POST', `${NAMES_PATH}/shares`, { header: s.header, signature: s.signature, box: s.box });

    /**
     * Where this phone keeps its pin for one community: by this member's key and the community's address, both the phone's
     * own (never the server's word), so a server can't hand the phone an empty pin by naming another community.
     */
    function namesTrustStoreKey(publicKey: string, anchor: string): string {
        return `beanpool:names-trust:${publicKey.toLowerCase()}:${platform.address(anchor) ?? anchor}`;
    }

    /**
     * One read-modify-write of a pin at a time (round 12): every function here that saves the pin runs its whole body, reads
     * included, on one promise chain per pin label, after the one before it settles. So an open that reads the pin, waits on
     * the network and saves it can never write back over a Remove, a check or a new key saved while it waited. A failure in
     * one link doesn't wedge the chain. The functions on the chain never call each other (no re-entry). Nothing on it waits
     * for good: every request has a time limit ({@link NAMES_REQUEST_TIMEOUT_MS}), and the rest is local (the {@link NamesPinStore};
     * on the phone AsyncStorage, and SecureStore with no authentication asked for: no prompt, no scan). A link is never let go while it still runs: one let
     * go with its request out could save its pin later, which is the race this chain is for.
     */
    const pinChains = new Map<string, Promise<void>>();
    function withPin<T>(publicKey: string, anchor: string, fn: () => Promise<T>): Promise<T> {
        const label = namesTrustStoreKey(publicKey, anchor);
        const before = pinChains.get(label) ?? Promise.resolve();
        const run = before.then(fn);
        const tail = run.then(() => undefined, () => undefined);
        pinChains.set(label, tail);
        void tail.then(() => { if (pinChains.get(label) === tail) pinChains.delete(label); });
        return run;
    }

    /** This phone's pin for the community, or null: none kept, one that doesn't open, or a store that failed this time. */
    async function readNamesPinFrom(store: NamesPinStore, publicKey: string, anchor: string): Promise<NamesPin | null> {
        const kept = await readKeptPin(store, publicKey, anchor);
        return kept.kind === 'pin' ? kept.pin : null;
    }
    async function readKeptPin(store: NamesPinStore, publicKey: string, anchor: string): Promise<KeptPin> {
        const label = namesTrustStoreKey(publicKey, anchor);
        let blob: string | null;
        let secret: string | null;
        try {
            blob = await store.getItem(label);
            if (!blob) return { kind: 'none' };
            secret = await store.getSecret(namesPinSecretName(label));
        } catch {
            return { kind: 'unreadable' };
        }
        if (!secret || !/^[0-9a-f]{64}$/.test(secret)) return { kind: 'damaged' };
        try {
            const json = openNamesPinBlob(blob, fromHex(secret), label);
            const pin = json ? readNamesPin(JSON.parse(json), publicKey) : null;
            return pin ? { kind: 'pin', pin } : { kind: 'damaged' };
        } catch {
            return { kind: 'damaged' };
        }
    }

    /** Seals and keeps the pin; false when it couldn't be kept (then nothing that depends on it is sent). */
    async function writeNamesPinTo(store: NamesPinStore, publicKey: string, anchor: string, pin: NamesPin): Promise<boolean> {
        try {
            const label = namesTrustStoreKey(publicKey, anchor);
            const name = namesPinSecretName(label);
            let secret = await store.getSecret(name);
            if (!secret || !/^[0-9a-f]{64}$/.test(secret)) {
                // Written once, before the first pin that holds a key.
                secret = bytesToHex(newNamesListKey());
                await store.setSecret(name, secret);
            }
            await store.setItem(label, sealNamesPinBlob(JSON.stringify(pin), fromHex(secret), label));
            return true;
        } catch {
            return false;
        }
    }
    /** The last copy the node confirmed for this pin: its number, what it held and its box digest. Public values only. */
    const copiedLabel = (publicKey: string, anchor: string) => `beanpool:names-copied:${publicKey.toLowerCase()}:${platform.address(anchor) ?? anchor}`;
    async function lastCopied(store: NamesPinStore, publicKey: string, anchor: string): Promise<Copied | null> {
        try {
            const raw = await store.getItem(copiedLabel(publicKey, anchor));
            const c = raw ? JSON.parse(raw) as Copied : null;
            return c && typeof c.seq === 'number' && typeof c.part === 'string' && typeof c.digest === 'string' ? c : null;
        } catch {
            return null;
        }
    }
    async function keepCopied(store: NamesPinStore, publicKey: string, anchor: string, c: Copied): Promise<void> {
        try { await store.setItem(copiedLabel(publicKey, anchor), JSON.stringify(c)); } catch { /* the next open saves again */ }
    }
    /** A copy made and not yet confirmed, by pin label: a retry sends the very same one (the same header gets `exists`). */
    const copiesInFlight = new Map<string, { part: string; copy: NamesCopy }>();
    /** 429 `too_many_copies`: no copy is sent for that pin until this time (an hour); the list still opens. */
    const copiesPausedUntil = new Map<string, number>();

    /**
     * Whether the node needs a new copy of this pin (design §3's table): `no` when its copy is this pin's, `yes` when it
     * holds an older one or none (self-healing) or the pin changed since the last copy it confirmed, `higher` when it holds a
     * newer one (another phone signed in with this key; stage 3b merges it), `off` when the node keeps no copies (no myCopy).
     */
    async function copyDue(store: NamesPinStore, publicKey: string, anchor: string, pin: NamesPin, state: Pick<NamesState, 'myCopy'>): Promise<'no' | 'yes' | 'higher' | 'off'> {
        if (state.myCopy === undefined) return 'off';
        const mine = state.myCopy;
        if (mine && mine.seq > pin.copy.seq) return 'higher';
        if (!mine || mine.seq < pin.copy.seq) return 'yes';
        const last = await lastCopied(store, publicKey, anchor);
        return last && last.seq === pin.copy.seq && last.digest === mine.digest && last.part === copiedPart(pin) ? 'no' : 'yes';
    }

    /**
     * The open's copy rule (`copyHeld`, design §3 item 2) for a request that sends statements or shares outside an open:
     * the copy first, when due. A copy that fails is returned, and the caller sends nothing. The pin as kept otherwise.
     */
    async function copyFirst(anchor: string, identity: I, store: NamesPinStore, pin: NamesPin, state: Pick<NamesState, 'myCopy'>): Promise<NamesResult<NamesPin>> {
        const due = await copyDue(store, identity.publicKey, anchor, pin, state);
        if (due !== 'yes' && due !== 'higher') return { ok: true, value: pin };
        const copied = await saveCopy(anchor, identity, store, pin, state);
        return copied.ok ? { ok: true, value: copied.pin } : copied;
    }

    /**
     * Saves this pin's locked copy on the node, unless the node already confirmed this very copy (on the pin's chain; the
     * caller holds it). The pin with its copy number moved on is kept on this phone first, so a retry reuses the number and
     * the same copy (`exists`); a 409 `stale_copy` moves past the node's number once. A failure is returned, never thrown:
     * the caller then sends neither the generation nor the shares that depend on it (design §9.4). Returns the pin as kept,
     * and the node's copy as it now stands (`mine`), for a later step of the same request to pass on. `limitMs`: each PUT's
     * limit, asked as it goes out (Sign Out's, which shrinks to its deadline); the request limit otherwise.
     */
    /**
     * The address a copy is sealed to at save, and compared with at restore and merge (a copy saved under another of the
     * community's addresses is taken and said, never refused: §5.6 (b)): the device's `address` (the phone's `communityAddress`), with the scheme and host in lower
     * case and a default port dropped, so one community typed two ways is one address and says nothing.
     */
    function copyAddress(anchor: string): string | null {
        const a = platform.address(anchor);
        const m = a?.match(/^(https?):\/\/([^/?#]+)(.*)$/i);
        if (!a || !m) return a;
        const scheme = m[1].toLowerCase();
        return `${scheme}://${m[2].toLowerCase().replace(scheme === 'https' ? /:443$/ : /:80$/, '')}${m[3]}`;
    }

    async function saveCopy(anchor: string, identity: I, store: NamesPinStore, pin: NamesPin, state: Pick<NamesState, 'myCopy'>, limitMs?: () => number): Promise<{ ok: true; pin: NamesPin; mine: NamesMyCopy | null | undefined } | NamesFailure> {
        if (state.myCopy === undefined) return { ok: true, pin, mine: undefined };
        const label = namesTrustStoreKey(identity.publicKey, anchor);
        const part = copiedPart(pin);
        const last = await lastCopied(store, identity.publicKey, anchor);
        // Already there: the node's own word matches the copy this phone last saw confirmed, and the pin is unchanged since.
        const mine = state.myCopy;
        if (last && mine && last.seq === pin.copy.seq && last.part === part && mine.seq === last.seq && mine.digest === last.digest) return { ok: true, pin, mine };
        // A newer copy on the node is another phone's (design §3, "higher seq"): never written over before stage 3b's merge.
        // No copy was saved and nothing sent: the next open merges that copy and tries again (ruling §4).
        if (state.myCopy && state.myCopy.seq > pin.copy.seq) return copyFailure('copy_newer', NAMES_COPY.copyNotSaved);
        if ((copiesPausedUntil.get(label) ?? 0) > Date.now()) return copyFailure('too_many_copies', NAMES_COPY.copyNotSaved);
        const address = copyAddress(anchor);
        if (!address) return copyFailure('copy_not_saved', NAMES_COPY.copyNotSaved);
        let now = pin;
        for (let round = 0; round < 2; round++) {
            const flying = copiesInFlight.get(label);
            let copy: NamesCopy;
            if (flying && flying.part === part && flying.copy.seq === now.copy.seq) copy = flying.copy;
            else {
                const next = namesPinForNextCopy(now);
                if (!(await writeNamesPinTo(store, identity.publicKey, anchor, next))) return NOT_KEPT;
                now = next;
                try {
                    copy = makeNamesCopy({ pin: now, address, me: identity });
                } catch {
                    return copyFailure('copy_too_big', NAMES_COPY.copyTooBig);
                }
                copiesInFlight.set(label, { part, copy });
            }
            const put = await putCopy(anchor, identity, copy, limitMs?.());
            if (put.ok) {
                copiesInFlight.delete(label);
                await keepCopied(store, identity.publicKey, anchor, { seq: copy.seq, part, digest: copy.boxDigest });
                return { ok: true, pin: now, mine: { seq: copy.seq, headN: copy.headN, headId: copy.headId, savedAt: copy.savedAt, digest: copy.boxDigest } };
            }
            if (put.code === 'too_many_copies') copiesPausedUntil.set(label, Date.now() + COPY_HOUR_MS);
            // The phone's words, never the node's code (`stale_copy`, `too_many_copies`); a timeout keeps its own, for the caller.
            if (!(put.code === 'stale_copy' && typeof put.seq === 'number' && round === 0)) return put.code === NAMES_TIMED_OUT ? put : { ...put, message: NAMES_COPY.copyNotSaved };
            copiesInFlight.delete(label);
            now = { ...now, copy: { seq: Math.max(now.copy.seq, put.seq) } };
        }
        return copyFailure('copy_not_saved', NAMES_COPY.copyNotSaved);
    }

    /**
     * No pin on this phone for this key and address (design §5): the node's copy, fetched, checked (§2, and §3 against the
     * state just fetched) and kept, to sync from. `null`: a fresh pin, only when the node holds no copy or the admin asked to
     * start afresh (the fresh-pin rule). Any other outcome is a failure, with nothing written and nothing uploaded: a node
     * that is down is "try again", never a fresh start.
     */
    async function restoreFromCopy(anchor: string, identity: I, store: NamesPinStore, state: NamesState, afresh: boolean): Promise<NamesResult<NamesPin | null>> {
        const mine = state.myCopy ?? null;
        if (!mine) return { ok: true, value: null };
        // "Start afresh on this phone" (asked first): a fresh pin numbered past the node's copy, so its first copy replaces it.
        if (afresh) return { ok: true, value: { ...emptyNamesPin(state.communityId, identity.publicKey), copy: { seq: mine.seq } } };
        const got = await getCopy(anchor, identity);
        if (!got.ok) {
            if (got.status === 404 && got.code === 'no_copy') return { ok: true, value: null };
            return got.status === 0 ? { ...got, code: got.code ?? 'copy_unreachable', message: NAMES_COPY.copyUnreachable } : got;
        }
        const address = copyAddress(anchor) ?? anchor;
        // A copy saved under another of the community's addresses is this account's own record, and is taken (design
        // DESIGN-names-list-web-fable.md §5.6 (b)); the next save names this phone's address. Another community's is refused.
        const r = restoreNamesCopy(got.value, { me: identity, communityId: state.communityId, address });
        if (!r.ok) return copyFailure('copy_bad', NAMES_COPY.copyBad);
        const checked = checkNamesCopyAgainst(r.pin, r.copy, state, mine);
        if (!checked.ok) return copyFailure('copy_stale', NAMES_COPY.copyStale(r.copy.savedAt));
        if (!(await writeNamesPinTo(store, identity.publicKey, anchor, r.pin))) return NOT_KEPT;
        await keepCopied(store, identity.publicKey, anchor, { seq: r.copy.seq, part: copiedPart(r.pin), digest: r.copy.boxDigest });
        // Said once, by the next open that says the kept words (kept on the phone, so also across an app restart).
        const head = r.pin.chain[r.pin.chain.length - 1];
        await keepUnsaid(store, identity.publicKey, anchor, [
            ...(head ? [NAMES_COPY.copyRestored(r.copy.savedAt, head.n, namesListKeyCode(head.id))] : []),
            ...(r.otherAddress ? [NAMES_COPY.copyOtherAddress(r.otherAddress, address)] : []),
        ]);
        return { ok: true, value: r.pin };
    }

    /**
     * This phone has a pin and the node holds a newer copy of this key's (another phone signed in as this admin and saved
     * after this one): fetched, checked (§2) and merged ({@link mergeNamesPins}), kept, and said once. A copy that device
     * saved under another of the community's addresses is merged the same, and the address said (§5.6 (b)). Any failure
     * keeps this phone's pin as it is (never rolled back); the copy then waits (`copy_newer`) and no shares go.
     */
    async function mergeNewerCopy(anchor: string, identity: I, store: NamesPinStore, state: NamesState, local: NamesPin, limitMs?: number): Promise<NamesPin> {
        const got = await getCopy(anchor, identity, limitMs);
        if (!got.ok) return local;
        const address = copyAddress(anchor) ?? anchor;
        const r = restoreNamesCopy(got.value, { me: identity, communityId: state.communityId, address });
        if (!r.ok || r.copy.seq <= local.copy.seq || state.myCopy?.seq !== r.copy.seq) return local;
        const merged = mergeNamesPins(local, r.pin);
        if (!(await writeNamesPinTo(store, identity.publicKey, anchor, merged.pin))) return local;
        // Said once by the next open: the merge, then each key one record trusted that stands removed here (ruling §4), and
        // the address a copy was saved under when it was the community's other one (§5.6 (b)).
        await keepUnsaid(store, identity.publicKey, anchor, [
            NAMES_COPY.secondDevice, ...merged.recheck.map((k) => NAMES_COPY.checkAgainOtherDevice(callsignIn(state, k))),
            ...(r.otherAddress ? [NAMES_COPY.copyOtherAddress(r.otherAddress, address)] : []),
        ]);
        return merged.pin;
    }

    /**
     * Sign Out (design §5): for each community where this key keeps a names pin, the copy saved (or found already saved) and
     * the node's `myCopy.digest` confirmed against the copy this phone last saw confirmed. On the pin's chain, so nothing
     * writes the pin after the wipe that follows; a chain still held by something else at the deadline is let go, and this
     * link then does nothing when its turn comes. Returns the ones not confirmed; the caller decides the words and never
     * blocks (no hard gates). `anchors`: the community addresses this key keeps a pin for (from the store's labels).
     */
    async function keptUnread(store: NamesPinStore, publicKey: string, anchor: string): Promise<NamesCopyUnconfirmed> {
        const kept = await readKeptPin(store, publicKey, anchor);
        return kept.kind === 'pin' ? unreadHolders(anchor, kept.pin, publicKey.toLowerCase()) : { anchor, onlyKey: null };
    }

    async function saveNamesCopiesBeforeLeaving(
        identity: I, anchors: readonly string[], store: NamesPinStore = platform.store,
        limits: { requestMs: number; totalMs: number } = { requestMs: NAMES_SIGN_OUT_REQUEST_MS, totalMs: NAMES_SIGN_OUT_TOTAL_MS },
    ): Promise<NamesCopyUnconfirmed[]> {
        const until = Date.now() + limits.totalMs;
        const left = () => Math.max(0, Math.min(limits.requestMs, until - Date.now()));
        const out: NamesCopyUnconfirmed[] = [];
        for (const anchor of anchors) {
            let gaveUp = false;
            let started = false;
            const work = withPin(identity.publicKey, anchor, async (): Promise<NamesCopyUnconfirmed | null> => {
                if (gaveUp) return null;
                started = true;
                const kept = await readKeptPin(store, identity.publicKey, anchor);
                if (kept.kind !== 'pin') return null;
                const head = kept.pin.chain[kept.pin.chain.length - 1];
                const me = identity.publicKey.toLowerCase();
                // The node's holder list unread (no time left, or the state failed): see unreadHolders.
                if (left() <= 0) return unreadHolders(anchor, kept.pin, me);
                const s = await fetchNamesState(anchor, identity, left());
                if (!s.ok) return unreadHolders(anchor, kept.pin, me);
                // An empty or missing holder list says nothing about who holds the key: its words are the unread ones (the
                // copy is still saved below).
                const holders = (s.value.holdersOfCurrent ?? []).map((k) => k.toLowerCase());
                const notSaved: NamesCopyUnconfirmed = holders.length === 0 ? unreadHolders(anchor, kept.pin, me)
                    : { anchor, onlyKey: head && holders.every((k) => k === me) ? head.n : null };
                if (s.value.myCopy === undefined || left() <= 0) return notSaved;
                // Another phone saved a newer copy: merged first, as the open does, so this one is saved past both.
                const pin = s.value.myCopy && s.value.myCopy.seq > kept.pin.copy.seq ? await mergeNewerCopy(anchor, identity, store, s.value, kept.pin, left()) : kept.pin;
                if (left() <= 0) return notSaved;
                const saved = await saveCopy(anchor, identity, store, pin, s.value, left);
                if (!saved.ok) return notSaved;
                const last = await lastCopied(store, identity.publicKey, anchor);
                return saved.mine && last && saved.mine.digest === last.digest && saved.mine.seq === saved.pin.copy.seq ? null : notSaved;
            });
            // The chain may be held by an open still waiting on its own (longer) limits: past the deadline, this one is let go.
            let timer: ReturnType<typeof setTimeout> | undefined;
            const deadline = new Promise<'late'>((resolve) => { timer = setTimeout(() => resolve('late'), Math.max(0, until - Date.now())); });
            try {
                const first = await Promise.race([work, deadline]);
                // Let go: decided from the pin as it is kept (read only, no request), as when the state can't be read.
                const confirmed = first === 'late' ? (started ? await work : ((gaveUp = true), await keptUnread(store, identity.publicKey, anchor))) : first;
                if (confirmed) out.push(confirmed);
            } finally {
                clearTimeout(timer);
            }
        }
        return out;
    }

    /**
     * "Check each other" (design §3.3): what was scanned (a QR code: the other phone's key) or typed (its 20 digits). A QR
     * code pins the key it shows, even when it isn't the one the server lists for `picked` (then `mismatch`, said loudly:
     * nothing is sent to the server's key, and nothing to the scanned one unless the server lists it as an admin). A typed
     * code can only be compared: with `picked`'s key, or with each admin the server lists; a mismatch pins nothing.
     */
    async function checkEachOther(
        store: NamesPinStore, identity: Pick<I, 'publicKey'>, anchor: string, state: Pick<NamesState, 'communityId' | 'admins'> & Partial<Pick<NamesState, 'shares'>>,
        scannedOrTyped: string, picked?: Pick<NamesAdminRow, 'pubkey'> | null,
    ): Promise<EachOtherCheck> {
        const read = readNamesKeyCheck(scannedOrTyped);
        if (!read) return { ok: false, reason: 'unreadable' };
        let key: string;
        let mismatch = false;
        if (read.kind === 'key') {
            key = read.pubkey;
            mismatch = !!picked && picked.pubkey.toLowerCase() !== key;
        } else if (picked) {
            if (!namesKeyCheckMatches(scannedOrTyped, picked.pubkey)) return { ok: false, reason: 'mismatch' };
            key = picked.pubkey.toLowerCase();
        } else {
            const found = state.admins.find((a) => namesKeyCheckMatches(scannedOrTyped, a.pubkey));
            if (!found) return { ok: false, reason: 'no_match' };
            key = found.pubkey.toLowerCase();
        }
        if (key === identity.publicKey.toLowerCase()) return { ok: false, reason: 'self' };
        return withPin(identity.publicKey, anchor, async (): Promise<EachOtherCheck> => {
            // A pin there but not read this time is never replaced by an empty one (round 15, :380): the check fails, and
            // everything kept stays. One that will never open is replaced, as the open replaces it.
            const kept = await readKeptPin(store, identity.publicKey, anchor);
            if (kept.kind === 'unreadable') return { ok: false, reason: 'not_kept' };
            const pin = kept.kind === 'pin' ? kept.pin : null;
            const base = pin && pin.communityId === state.communityId ? pin : emptyNamesPin(state.communityId, identity.publicKey);
            if (!(await writeNamesPinTo(store, identity.publicKey, anchor, checkNamesKeyInPerson(base, key)))) return { ok: false, reason: 'not_kept' };
            // A check of a key is the admin changing their mind about removing it, as checkNamesKeyInPerson says (round 16).
            unkeptRemovals.get(namesTrustStoreKey(identity.publicKey, anchor))?.delete(key);
            await rememberChecked(store, identity.publicKey, anchor, key, state.shares);
            return { ok: true, pinned: key, mismatch };
        });
    }

    /**
     * The admins this phone checked in person, each with the signatures of the share headers their phone had sent when it
     * was checked (round 11). Until that admin's phone sends a newer header, it hasn't opened since the check, and it will
     * send the keys the next time it does: the words say so rather than "meet them". Public values only (keys, signatures).
     */
    const checkedLabel = (publicKey: string, anchor: string) => `beanpool:names-checked:${publicKey.toLowerCase()}:${platform.address(anchor) ?? anchor}`;

    async function rememberChecked(store: NamesPinStore, publicKey: string, anchor: string, key: string, shares: unknown): Promise<void> {
        try {
            const raw = await store.getItem(checkedLabel(publicKey, anchor));
            const map = raw ? JSON.parse(raw) as Record<string, string[]> : {};
            map[key] = headersFrom(shares, key);
            await store.setItem(checkedLabel(publicKey, anchor), JSON.stringify(map));
        } catch { /* a convenience for the words only */ }
    }

    /** The admins checked in person here whose phones have sent no header since; the rest are forgotten. */
    async function justCheckedNow(store: NamesPinStore, publicKey: string, anchor: string, state: Pick<NamesState, 'shares'>): Promise<string[]> {
        try {
            const raw = await store.getItem(checkedLabel(publicKey, anchor));
            if (!raw) return [];
            const map = JSON.parse(raw) as Record<string, string[]>;
            const still: Record<string, string[]> = {};
            for (const [k, sigs] of Object.entries(map)) if (headersFrom(state.shares, k).every((sig) => sigs.includes(sig))) still[k] = sigs;
            if (Object.keys(still).length !== Object.keys(map).length) await store.setItem(checkedLabel(publicKey, anchor), JSON.stringify(still));
            return Object.keys(still);
        } catch {
            return [];
        }
    }

    /**
     * Removals the admin tapped that this phone couldn't keep (round 16, :186): its pin couldn't be read or saved, so nothing
     * was removed, and the next name would go under a key the lost phone holds. Until a Remove of that key is tried again and
     * kept (or the key is checked, the admin changing their mind), nothing is written ({@link saveNamesEntry}) and the screen
     * offers the Remove again. In memory only, by pin label: the store just failed, and an app started afresh opens from the
     * pin as it is.
     */
    const unkeptRemovals = new Map<string, Set<string>>();

    /** The keys whose Remove this phone couldn't keep, still to be tried again (round 16). */
    function unkeptRemovalsOf(identity: Pick<I, 'publicKey'>, anchor: string): string[] {
        return [...(unkeptRemovals.get(namesTrustStoreKey(identity.publicKey, anchor)) ?? [])];
    }

    /** "Remove @X's old key" (asked first): the next open makes a new key without it. False when it couldn't be kept. */
    async function removeOldKey(store: NamesPinStore, identity: Pick<I, 'publicKey'>, anchor: string, key: string): Promise<boolean> {
        return withPin(identity.publicKey, anchor, async () => {
            const pin = await readNamesPinFrom(store, identity.publicKey, anchor);
            const kept = !!pin && await writeNamesPinTo(store, identity.publicKey, anchor, removeNamesKey(pin, key));
            const label = namesTrustStoreKey(identity.publicKey, anchor);
            const unkept = unkeptRemovals.get(label) ?? new Set<string>();
            if (kept) unkept.delete(key.toLowerCase());
            else unkept.add(key.toLowerCase());
            if (unkept.size) unkeptRemovals.set(label, unkept);
            else unkeptRemovals.delete(label);
            return kept;
        });
    }

    /**
     * The screen's Remove (round 16, :186): the removal kept, then the list opened again. A Remove whose pin couldn't be read
     * or saved stops here with its own words (`remove_not_kept`), and the list isn't opened as if it had been removed.
     */
    async function removeOldKeyAndOpen(anchor: string, identity: I, store: NamesPinStore, admin: Pick<NamesAdminRow, 'pubkey' | 'callsign'>): Promise<NamesResult<NamesOpened>> {
        if (!(await removeOldKey(store, identity, anchor, admin.pubkey))) {
            return { ok: false, status: 0, code: 'remove_not_kept', message: NAMES_COPY.removeNotKept([admin.callsign]) };
        }
        return openNamesList(anchor, identity, store);
    }

    /**
     * The walk's notices are said once (they come from taking a statement, which happens once). An operation that syncs but
     * isn't an open (a save, a follow, a new key, Put back, Send again) keeps them here, and the next open says them (round 14).
     * An open reads them without taking them, and forgets them only once it has said them (round 15, :598): after its list
     * read for a ready plan, at its end for any other. An open that fails keeps its own words here too. Every change to this
     * store runs on the pin's chain.
     */
    const unsaidLabel = (publicKey: string, anchor: string) => `beanpool:names-unsaid:${publicKey.toLowerCase()}:${platform.address(anchor) ?? anchor}`;
    async function keepUnsaid(store: NamesPinStore, publicKey: string, anchor: string, words: string[]): Promise<void> {
        if (!words.length) return;
        try {
            const raw = await store.getItem(unsaidLabel(publicKey, anchor));
            const was = raw ? JSON.parse(raw) as string[] : [];
            await store.setItem(unsaidLabel(publicKey, anchor), JSON.stringify([...new Set([...was, ...words])].slice(-50)));
        } catch { /* words only */ }
    }
    async function peekUnsaid(store: NamesPinStore, publicKey: string, anchor: string): Promise<string[]> {
        try {
            const raw = await store.getItem(unsaidLabel(publicKey, anchor));
            const words = raw ? JSON.parse(raw) : [];
            return Array.isArray(words) ? words.filter((w): w is string => typeof w === 'string') : [];
        } catch {
            return [];
        }
    }
    /** Forgets the kept words that were just said; any kept since (a save during the list read) stay. */
    async function forgetSaid(store: NamesPinStore, publicKey: string, anchor: string, said: string[]): Promise<void> {
        try {
            const raw = await store.getItem(unsaidLabel(publicKey, anchor));
            if (!raw) return;
            const was = JSON.parse(raw);
            const gone = new Set(said);
            const left = Array.isArray(was) ? was.filter((w): w is string => typeof w === 'string' && !gone.has(w)) : [];
            if (!Array.isArray(was) || left.length !== was.length) await store.setItem(unsaidLabel(publicKey, anchor), JSON.stringify(left));
        } catch { /* words only */ }
    }

    /**
     * The node's state, the sync, the pin kept. `say`: an open says the notices itself; anything else keeps them for the next
     * open. `landed`: this phone's own statement, if this sync took it and the pin keeping that was saved (round 16, :690).
     */
    async function look(anchor: string, identity: I, store: NamesPinStore, say = false, afresh = false): Promise<NamesResult<Synced & { kept: boolean; landed: MadeKey | null }>> {
        const s = await fetchNamesState(anchor, identity);
        if (!s.ok) return s;
        // The same for an open (round 15): a pin that a store failed to read this time is never synced from empty and saved.
        const was = await readKeptPin(store, identity.publicKey, anchor);
        if (was.kind === 'unreadable') return NOT_READ;
        let from: NamesPin | null = was.kind === 'pin' ? was.pin : null;
        if (!from) {
            // None kept, or one that will never open: the node's locked copy first (design §5).
            const restored = await restoreFromCopy(anchor, identity, store, s.value, afresh);
            if (!restored.ok) return restored;
            from = restored.value;
        } else if (s.value.myCopy && s.value.myCopy.seq > from.copy.seq) {
            from = await mergeNewerCopy(anchor, identity, store, s.value, from);
        }
        const r = syncNames({ pin: from, state: s.value, me: identity });
        if (r.plan.kind === 'refused' && r.plan.reason === 'other_community') {
            return { ok: true, value: { state: s.value, pin: r.pin, plan: r.plan, notices: r.notices, generations: r.generations, kept: true, landed: null } };
        }
        const kept = await writeNamesPinTo(store, identity.publicKey, anchor, r.pin);
        // A pin not saved still holds the statement as pending: the next sync takes it again, and says it there.
        const landed = kept ? landedKey(from, r.pin, r.generations) : null;
        if (!say) await keepUnsaid(store, identity.publicKey, anchor, [...(landed ? madeKeyWords(s.value, landed, '') : []), ...noticeWords(r.notices, s.value)]);
        return { ok: true, value: { state: s.value, pin: r.pin, plan: r.plan, notices: r.notices, generations: r.generations, kept, landed } };
    }

    /**
     * Sends a generation this phone made, written ahead (`pending`, with its key) before the request (design §8, D1: never a
     * statement of this phone's on the node whose key it lacks). On 201 the next sync takes it from the node and moves its key
     * into the ring. The key is dropped only on an answer that says the node did not store it. On anything else (a 5xx, no
     * answer) it stays: the next sync takes it if the node has it, sends it again while the node is where it was, and drops
     * it once the node moved on (409 `stale` included: the sync then takes the winner).
     */
    async function sendGeneration(anchor: string, identity: I, store: NamesPinStore, pin: NamesPin, g: Pick<NamesGeneration, 'statement' | 'signature'>, state: Pick<NamesState, 'myCopy'>): Promise<NamesResult<true>> {
        // The copy before the statement (design §3, item 1): a copy that fails sends nothing, and the key stays pending here.
        const copied = await saveCopy(anchor, identity, store, pin, state);
        if (!copied.ok) return copied;
        const sent = await postGeneration(anchor, identity, g);
        if (sent.ok) return { ok: true, value: true };
        if (neverLanded(sent)) await writeNamesPinTo(store, identity.publicKey, anchor, { ...copied.pin, pending: null });
        return sent;
    }

    async function makeAndSend(anchor: string, identity: I, store: NamesPinStore, synced: Pick<Synced, 'pin' | 'state'>, drops: string[]): Promise<NamesResult<true>> {
        const made = makeNamesGenerationFor(synced.pin, identity, drops);
        if (!(await writeNamesPinTo(store, identity.publicKey, anchor, made.pin))) return NOT_KEPT;
        // The copy, with the new key pending in it, before the statement (design §3, item 1; §9.4): a copy that fails sends
        // neither the statement nor a claim, and the key stays pending here for the next open (a retry, never a key that
        // exists only on a phone that may be wiped).
        const copied = await saveCopy(anchor, identity, store, made.pin, synced.state);
        if (!copied.ok) return copied;
        const first = await postGeneration(anchor, identity, made.generation);
        if (first.ok) return { ok: true, value: true };
        // The node counts a holder on its own word (design Addendum 4): a phone that took the head's key from a box but has
        // sent no header since isn't one, and its own new key is refused (409 `ask_for_share`). It says so by sending its
        // signed header to the admins it trusts (never to a key this statement drops), then sends the statement once more.
        const claim = first.code === 'ask_for_share' ? await claimHeldKey(anchor, identity, synced, drops) : false;
        if (claim === true) return sendGeneration(anchor, identity, store, copied.pin, made.generation, { myCopy: copied.mine });
        if (neverLanded(first)) await writeNamesPinTo(store, identity.publicKey, anchor, { ...copied.pin, pending: null });
        // A claim that ran out of time (round 15, :574): the open stops on it, as on a statement's own (one limit per open).
        return claim === false ? first : claim;
    }

    /**
     * Sends this phone's ring, under its signed header, to every trusted listed admin but `drops`: true when one landed. A
     * request that ran out of time stops the claim and comes back as it is, so the open stops there too (round 15, :574).
     */
    async function claimHeldKey(anchor: string, identity: I, synced: Pick<Synced, 'pin' | 'state'>, drops: string[]): Promise<boolean | NamesFailure> {
        const { pin, state } = synced;
        const head = pin.chain[pin.chain.length - 1];
        if (!head || !pin.ring[head.id]) return false;
        let landed = false;
        for (const a of state.admins) {
            const to = a.pubkey.toLowerCase();
            if (to === pin.me || !pin.trusted.includes(to) || drops.includes(to)) continue;
            // Never vouching for a key this statement drops, nor one this phone removed by hand (round 11).
            const share = namesSharesToSend(pin, state, identity, to, drops)[0];
            if (!share) continue;
            const done = await postShare(anchor, identity, share);
            if (done.ok) landed = true;
            else if (done.code === NAMES_TIMED_OUT) return done; // the connection stopped answering: stop here (round 14)
        }
        // Nobody else to tell (the only other holder is the key being dropped): a claim to itself (design Addendum 5).
        const self = landed ? null : namesSelfClaim(pin, state, identity, drops);
        if (self) {
            const done = await postShare(anchor, identity, self);
            if (done.ok) landed = true;
            else if (done.code === NAMES_TIMED_OUT) return done;
        }
        return landed;
    }

    /**
     * What the screen does on opening (design §4): the node's state; the sync from this phone's pin (kept again); a
     * generation the plan makes without asking (the first, or a new one without an admin who left or was removed here), or
     * this phone's own that never landed, sent again; the keys sent to every admin this phone trusts that lacks one; then,
     * only when the plan is ready, the list. A refusal stops before anything is read or written.
     */
    async function openNamesList(anchor: string, identity: I, store: NamesPinStore = platform.store): Promise<NamesResult<NamesOpened>> {
        return readTheList(anchor, identity, store, await withPin(identity.publicKey, anchor, () => openUnlocked(anchor, identity, store)));
    }

    /** The open, on the pin's chain (the caller holds it). */
    async function openUnlocked(anchor: string, identity: I, store: NamesPinStore, afresh = false): Promise<NamesResult<NamesOpened>> {
        let l = await look(anchor, identity, store, true, afresh);
        if (!l.ok) return l;
        const unsaid = await peekUnsaid(store, identity.publicKey, anchor);
        const notices: NamesNotice[] = [...l.value.notices];
        /**
         * The keys of this phone's that landed on this open (round 16, :690): one it made here and the node answered, or one
         * made before whose answer never came, sent again here or taken from the node. Their words are said here, once.
         */
        const landed: MadeKey[] = l.value.landed ? [l.value.landed] : [];
        let askedFor = '';
        /** The words for the keys that landed; `sending`: whom they reached, once the open got that far (said with the last). */
        const madeWords = (state: NamesState, sending: string): string[] => {
            const last = landed.map((m) => m.drops.length > 0).lastIndexOf(true);
            return landed.flatMap((m, i) => madeKeyWords(state, m, i === last ? sending : ''));
        };
        let seen = l.value.state;
        /** A failure from here keeps this open's own words for the next open (round 15, :598); the kept ones never left. */
        const failed = async (r: NamesFailure): Promise<NamesResult<NamesOpened>> => {
            await keepUnsaid(store, identity.publicKey, anchor, [...madeWords(seen, ''), ...noticeWords(notices, seen)]);
            return r;
        };
        if (!l.value.kept) return failed(NOT_KEPT);
        const pend = l.value.pin.pending;
        const cur = l.value.state.current?.id ?? '-';
        if (pend && pend.statement.split('\n')[3] === cur && !(l.value.plan.kind === 'refused' && l.value.plan.reason === 'other_community')) {
            // Ours, never landed, and the node is still where it was: the same statement again (never a second key).
            const sent = await sendGeneration(anchor, identity, store, l.value.pin, pend, l.value.state);
            if (!sent.ok && sent.status === 0) return failed(sent);
            l = await look(anchor, identity, store, true);
            if (!l.ok) return failed(l);
            notices.push(...l.value.notices);
            if (l.value.landed) landed.push(l.value.landed);
        } else if (l.value.plan.kind === 'make_first' || l.value.plan.kind === 'make_new') {
            const drops = l.value.plan.kind === 'make_new' ? l.value.plan.drops : [];
            // Its words come from the look that takes it (round 16, :690): here once the node answered, or on a later open.
            const sent = await makeAndSend(anchor, identity, store, l.value, drops);
            if (!sent.ok && (sent.status === 0 || sent.code === 'not_kept')) return failed(sent);
            if (!sent.ok && sent.code === 'ask_for_share') askedFor = askForShareWords(l.value.state, identity.publicKey);
            l = await look(anchor, identity, store, true);
            if (!l.ok) return failed(l);
            notices.push(...l.value.notices);
            if (l.value.landed) landed.push(l.value.landed);
        }
        const { state, pin, plan, generations } = l.value;
        seen = state;
        const sentTo: string[] = [];
        let kept = pin;
        let toSend = plan.kind === 'ready' ? namesSharesToSend(pin, state, identity) : [];
        // The copy at the end of the open, before the shares (design §3, items 2-4): when this pin changed since the copy the
        // node confirmed (a sync, a check, a Remove, a put-back or a follow), or the node's is older or gone. Not for `seen`.
        // One that fails sends no shares; the list still opens.
        let copyHeld = '';
        if (!(plan.kind === 'refused' && plan.reason === 'other_community')) {
            const due = await copyDue(store, identity.publicKey, anchor, pin, state);
            const copied = due === 'yes' || due === 'higher' ? await saveCopy(anchor, identity, store, pin, state) : null;
            if (copied?.ok) kept = copied.pin;
            else if (copied && copied.code === NAMES_TIMED_OUT) return failed(copied);
            else if (copied) {
                toSend = [];
                copyHeld = copied.message;
            }
        }
        const due = toSend.map((s) => s.to);
        for (const share of toSend) {
            const done = await postShare(anchor, identity, share);
            if (done.ok) sentTo.push(share.to);
            // A request ran out of time (round 14): stop here, so one open waits one limit, not one per request. The next
            // open sends any share still due; the list isn't read. A connection that fails at once costs nothing: go on.
            else if (done.code === NAMES_TIMED_OUT) return failed(done);
        }
        const sending = landed.some((m) => m.drops.length)
            ? NAMES_COPY.newKeySent(sentTo.map((k) => callsignIn(state, k)), due.filter((k) => !sentTo.includes(k)).map((k) => callsignIn(state, k)))
            : '';
        const words = [...madeWords(state, sending), ...unsaid, ...noticeWords(notices, state)];
        if (askedFor) words.push(askedFor);
        if (copyHeld) words.push(copyHeld);
        // The rolled-back card's estimate, before anything is read; the exact count comes on the ready read after it.
        const estimate = plan.kind === 'refused' && plan.reason === 'rolled_back' ? Math.max(0, pin.seen.length - (state.counts?.entries ?? 0)) : 0;
        if (estimate) words.push(NAMES_COPY.lostSinceCopy(estimate));
        const justChecked = await justCheckedNow(store, identity.publicKey, anchor, state);
        const said = [...new Set(words)];
        // A ready plan's words are said with the list, after its read (readTheList); any other plan's are said now.
        if (plan.kind !== 'ready') await forgetSaid(store, identity.publicKey, anchor, said);
        return {
            ok: true,
            value: {
                state, plan, pin: kept, ring: namesRingKeys(kept), generations, list: null, notices: said,
                made: landed.length ? landed.flatMap((m) => m.drops) : null, sentTo, justChecked,
                toCheck: state.admins.filter((a) => a.pubkey !== identity.publicKey && !kept.trusted.includes(a.pubkey)),
                lost: estimate,
            },
        };
    }

    /**
     * The list read, after the pin's chain is let go (round 14): a big list on a slow link can take minutes, and nothing it
     * does needs the chain until it saves `seen`, which is a short link of its own that reads the pin afresh and saves nothing
     * when that read fails (round 15). So a Remove or a check tapped during a long read isn't held up, and isn't written over
     * (round 12's race stays closed).
     */
    async function readTheList(anchor: string, identity: I, store: NamesPinStore, opened: NamesResult<NamesOpened>): Promise<NamesResult<NamesOpened>> {
        if (!opened.ok || opened.value.plan.kind !== 'ready') return opened;
        const o = opened.value;
        const got = await fetchNamesList(anchor, identity, false, o.state.counts?.entries ?? 2000);
        if (!got.ok) {
            // Nothing was said (round 15, :598): this open's words are kept for the next one, on the pin's chain.
            await withPin(identity.publicKey, anchor, () => keepUnsaid(store, identity.publicKey, anchor, o.notices));
            return got;
        }
        const list = got.value;
        return withPin(identity.publicKey, anchor, async (): Promise<NamesResult<NamesOpened>> => {
            await forgetSaid(store, identity.publicKey, anchor, o.notices);
            // Names this phone saw that are neither on the node nor deleted by an admin: a loss, said with its count.
            // Only what the pin had seen when the read began can be missing from it; an id seen since (a Save that landed during
            // the read) is kept, never counted lost.
            const now = await readNamesPinFrom(store, identity.publicKey, anchor);
            if (!now) {
                // The pin couldn't be read again (round 15, :690): nothing is saved, never the pin as the open had it, which would
                // undo a Remove, a check or a new key saved during the read. `seen` stays; the next ready read counts any loss.
                return { ok: true, value: { ...o, list, lost: 0 } };
            }
            const before = new Set(o.pin.seen ?? []);
            const since = (now.seen ?? []).filter((id) => !before.has(id));
            const read = namesSeenAfterRead({ ...now, seen: o.pin.seen ?? [] }, list.entries.map((e) => e.id), list.deleted ?? []);
            const after = { pin: { ...read.pin, seen: [...new Set([...read.pin.seen, ...since])].slice(0, 2000) }, gone: read.gone };
            await writeNamesPinTo(store, identity.publicKey, anchor, after.pin);
            const gone = after.gone.length;
            return {
                ok: true,
                value: {
                    ...o, pin: after.pin, ring: namesRingKeys(after.pin), list, lost: gone,
                    notices: gone ? [...o.notices, NAMES_COPY.lostEntries(gone)] : o.notices,
                    toCheck: o.state.admins.filter((a) => a.pubkey !== identity.publicKey && !after.pin.trusted.includes(a.pubkey)),
                },
            };
        });
    }

    // ── The asked actions ────────────────────────────────────────────────────────────────────────

    /**
     * A new key on this phone, asked first: "Start again" on an empty history when nobody holds the current key, or a new key
     * off this phone's head when nobody who is an admin holds the head's key (what was sealed under it stays locked). Starting
     * again (design addendum (c)) first takes the node's whole key history onto this phone's, for its drops and its place only
     * (no trust, no key), and saves it; then it is the same new key off the head. Then the list opens again.
     */
    async function makeKeyOnThisPhone(anchor: string, identity: I, store: NamesPinStore = platform.store): Promise<NamesResult<NamesOpened>> {
        return readTheList(anchor, identity, store, await withPin(identity.publicKey, anchor, () => makeKeyUnlocked(anchor, identity, store)));
    }

    async function makeKeyUnlocked(anchor: string, identity: I, store: NamesPinStore): Promise<NamesResult<NamesOpened>> {
        let l = await look(anchor, identity, store);
        if (!l.ok) return l;
        const first = l.value.plan;
        if (first.kind === 'refused' && first.reason === 'untrusted_maker' && first.canStartAgain && l.value.pin.chain.length === 0) {
            // Start again is a follow on an empty chain (design Addendum 3).
            const taken = followNamesServer(l.value.pin, l.value.state).pin;
            if (taken.chain.length === 0) return { ok: false, status: 0, code: 'no_plan', message: NAMES_COPY.missingRecord };
            if (!(await writeNamesPinTo(store, identity.publicKey, anchor, taken))) return NOT_KEPT;
            l = await look(anchor, identity, store);
            if (!l.ok) return l;
        }
        const { plan } = l.value;
        if (!(plan.kind === 'wait' && plan.canMakeNew)) return { ok: false, status: 0, code: 'no_plan', message: 'There is no new key to make here.' };
        const sent = await makeAndSend(anchor, identity, store, l.value, plan.drops);
        if (!sent.ok && sent.code === 'ask_for_share') return { ...sent, message: askForShareWords(l.value.state, identity.publicKey) };
        if (!sent.ok) return sent;
        return openUnlocked(anchor, identity, store);
    }

    /**
     * "Put the key history back" (asked first, design §4.3.6): every statement this phone took after the node's current
     * one, sent again in order (one it has already is fine), then the open sends the keys again.
     */
    async function putHistoryBack(anchor: string, identity: I, store: NamesPinStore = platform.store): Promise<NamesResult<NamesOpened>> {
        return readTheList(anchor, identity, store, await withPin(identity.publicKey, anchor, async (): Promise<NamesResult<NamesOpened>> => {
            const l = await look(anchor, identity, store);
            if (!l.ok) return l;
            if (!(l.value.plan.kind === 'refused' && l.value.plan.reason === 'rolled_back')) return openUnlocked(anchor, identity, store);
            const copied = await copyFirst(anchor, identity, store, l.value.pin, l.value.state);
            if (!copied.ok) return copied;
            for (const link of namesReplay(copied.value, l.value.state)) {
                const sent = await postGeneration(anchor, identity, link, true);
                if (!sent.ok) return sent;
            }
            return openUnlocked(anchor, identity, store);
        }));
    }

    /**
     * "Follow the server's history" (asked first; design Addendum 3): offered on a different history whose server path is
     * whole (`canFollow`). This phone's chain goes back to the last statement it shares with the server's, and the rest of
     * the server's path is taken for its drops and its place only: every signature checked, no trust, no key, no check in
     * person needed. The words say whom it stopped trusting. Then the list opens again: before this phone writes, it makes
     * a key without every admin it had removed, unless the statement that removed them on this phone is on the followed
     * path (rule (a): a removal is carried by its own statement, never by another one that drops the same key).
     */
    async function followServerHistory(anchor: string, identity: I, store: NamesPinStore = platform.store): Promise<NamesResult<NamesOpened>> {
        return readTheList(anchor, identity, store, await withPin(identity.publicKey, anchor, () => followUnlocked(anchor, identity, store)));
    }

    async function followUnlocked(anchor: string, identity: I, store: NamesPinStore): Promise<NamesResult<NamesOpened>> {
        const l = await look(anchor, identity, store);
        if (!l.ok) return l;
        const { plan, state } = l.value;
        // Addendum 4: also on a stop at a maker no trusted admin vouches for (a non-empty chain; an empty one is Start again).
        if (!(plan.kind === 'refused' && (plan.reason === 'different_history' || plan.reason === 'untrusted_maker') && plan.canFollow && l.value.pin.chain.length > 0)) {
            return { ok: false, status: 0, code: 'no_plan', message: 'There is no key history to follow here.' };
        }
        const followed = followNamesServer(l.value.pin, state);
        if (!(await writeNamesPinTo(store, identity.publicKey, anchor, followed.pin))) return NOT_KEPT;
        const listed = new Set(state.admins.map((a) => a.pubkey.toLowerCase()));
        const said = followed.dropped.map((d) => (listed.has(d.key)
            ? NAMES_COPY.checkAgain(callsignIn(state, d.key), d.n)
            : NAMES_COPY.newKeyBy(callsignIn(state, d.maker), [callsignIn(state, d.key)])));
        const opened = await openUnlocked(anchor, identity, store);
        if (!opened.ok) {
            await keepUnsaid(store, identity.publicKey, anchor, said); // said on the next open (round 15, :598)
            return opened;
        }
        return { ok: true, value: { ...opened.value, notices: [...new Set([...said, ...opened.value.notices])] } };
    }

    /**
     * "Start afresh on this phone" (asked first; design §5): offered only when the node's copy of this admin's record was
     * refused (COPY_REFUSED_CODES). The only path on which a phone with no pin starts from a fresh one while the node holds
     * a copy, and its first copy replaces that one. Then the list opens as on a new phone: check codes with another admin.
     */
    async function startAfreshOnThisPhone(anchor: string, identity: I, store: NamesPinStore = platform.store): Promise<NamesResult<NamesOpened>> {
        return readTheList(anchor, identity, store, await withPin(identity.publicKey, anchor, () => openUnlocked(anchor, identity, store, true)));
    }

    /** "Send the keys to @X again": the same share the open sends, now, to one admin this phone trusts. */
    function sendKeysAgain(anchor: string, identity: I, store: NamesPinStore, to: string): Promise<NamesResult<{ to: string }>> {
        return withPin(identity.publicKey, anchor, async (): Promise<NamesResult<{ to: string }>> => {
            const l = await look(anchor, identity, store);
            if (!l.ok) return l;
            if (l.value.plan.kind !== 'ready') return { ok: false, status: 0, code: 'no_plan', message: NAMES_COPY.notReady };
            const copied = await copyFirst(anchor, identity, store, l.value.pin, l.value.state);
            if (!copied.ok) return copied;
            const share = namesSharesToSend(copied.value, l.value.state, identity, to)[0];
            if (!share) return { ok: false, status: 0, code: 'check_in_person', message: NAMES_COPY.checkFirst(callsignIn(l.value.state, to.toLowerCase())) };
            return postShare(anchor, identity, share);
        });
    }

    function addNamesEntry(anchor: string, identity: I, keyId: string, sealed: { id: string; ciphertext: string }) {
        return call<{ id: string }>(anchor, identity, 'POST', `${NAMES_PATH}/entries`, { id: sealed.id, ciphertext: sealed.ciphertext, keyId });
    }

    /**
     * An invite bound to this entry (community modes slice 3): redeeming it confirms the joiner against it, by this admin.
     * `body` (DESIGN-invites-and-names-list-amend3-fable.md §2, Q1): a vouch preset and, for the credit committee, a voucher
     * budget the joiner is made a voucher with; only what is given is sent ({@link namesInviteBody}).
     */
    function inviteForNamesEntry(anchor: string, identity: I, entryId: string, body: NamesInviteBody = {}) {
        return call<{ invite: { code: string } }>(anchor, identity, 'POST', `${NAMES_PATH}/entries/${encodeURIComponent(entryId)}/invite`, namesInviteBody(body));
    }

    /**
     * Revoke the live invite on this entry from the entry's line (invites-vouching I2): its maker or an owner. Bound invites
     * reach no admin as a code, so the entry names it. The vouch it held comes back to its maker's budget.
     */
    function revokeEntryInvite(anchor: string, identity: I, entryId: string) {
        return call<{ revoked: number; returned: number; promiseEnded: boolean }>(anchor, identity, 'DELETE', `${NAMES_PATH}/entries/${encodeURIComponent(entryId)}/invite`);
    }

    /** Every bound invite on this community, for the admins: used or not, and what each did. */
    function readBoundInvites(anchor: string, identity: I) {
        return call<{ invites: BoundInvite[] }>(anchor, identity, 'GET', `${NAMES_PATH}/invites`);
    }

    function editNamesEntry(anchor: string, identity: I, keyId: string, sealed: { id: string; ciphertext: string }) {
        return call<{ id: string }>(anchor, identity, 'PUT', `${NAMES_PATH}/entries/${encodeURIComponent(sealed.id)}`, { ciphertext: sealed.ciphertext, keyId });
    }

    /** The removals this phone stands by, by callsign, as the pin has them now (for the screen after an action failed). */
    function pendingRemovals(store: NamesPinStore, identity: Pick<I, 'publicKey'>, anchor: string, state: Pick<NamesState, 'callsigns' | 'admins'> | null): Promise<string[]> {
        return withPin(identity.publicKey, anchor, async () => {
            const pin = await readNamesPinFrom(store, identity.publicKey, anchor);
            return pin ? removalsPending(pin).map((k) => (state ? callsignIn(state, k) : '')) : [];
        });
    }

    /**
     * Writes an entry (rule 4), deciding from the pin, never from the screen's last open (round 13): on the pin's chain, a
     * fresh look at the node and the pin; nothing is written while a removal this phone stands by isn't carried by a key of
     * its own yet (the words say so: open the list again), or while the plan isn't ready; otherwise it is sealed under the
     * head's key. `entryId` is an edit's; `addId` a new entry's, chosen when its form opened ({@link newEntryId}), so a Save
     * after a lost answer sends the same id and the node answers `entry_exists`, which is done: never a second entry. When
     * the node's current moved on (409 `stale_key`) it looks again and tries once more. An add that lands is seen at once.
     */
    function saveNamesEntry(
        anchor: string, identity: I, store: NamesPinStore, opened: Pick<NamesOpened, 'plan' | 'pin' | 'ring'>, text: { name: string; note: string },
        entryId?: string, addId?: string,
    ): Promise<NamesResult<{ id: string; keyId: string; ciphertext: string; opened: NamesOpened | null }>> {
        void opened; // the screen's snapshot: never the ground for a write
        // One id for every try: an add that landed but whose answer was lost comes back `entry_exists`.
        const id = entryId ?? addId ?? newNamesEntryId();
        return withPin(identity.publicKey, anchor, async (): Promise<NamesResult<{ id: string; keyId: string; ciphertext: string; opened: NamesOpened | null }>> => {
            for (let tries = 0; tries < 2; tries++) {
                const l = await look(anchor, identity, store);
                if (!l.ok) return l;
                const { pin, plan, state } = l.value;
                // A Remove this phone couldn't keep (round 16, :186): nothing is written until it is tried again and kept.
                const unkept = unkeptRemovalsOf(identity, anchor);
                if (unkept.length) return { ok: false, status: 0, code: 'remove_not_kept', message: NAMES_COPY.removeNotKept(unkept.map((k) => callsignIn(state, k))) };
                const removing = removalsPending(pin);
                if (removing.length) return { ok: false, status: 0, code: 'still_removing', message: NAMES_COPY.stillRemoving(removing.map((k) => callsignIn(state, k))) };
                const head = pin.chain[pin.chain.length - 1];
                if (plan.kind !== 'ready' || !head || !pin.ring[head.id]) return { ok: false, status: 0, code: 'not_ready', message: NAMES_COPY.notReady };
                const sealed = sealedFor(fromHex(pin.ring[head.id]), head.id, text, id);
                if (!sealed.ok) return { ok: false, status: 0, code: 'bad_text', message: sealed.error };
                const sent = entryId ? await editNamesEntry(anchor, identity, head.id, sealed) : await addNamesEntry(anchor, identity, head.id, sealed);
                const landed = sent.ok || (sent.code === 'entry_exists' && !entryId);
                if (landed) {
                    // Seen at once (round 11): a take-over that loses it is said, with no read in between. On the chain already.
                    if (!entryId) {
                        const now = await readNamesPinFrom(store, identity.publicKey, anchor);
                        if (now && !now.seen.includes(sealed.id) && now.seen.length < 2000) await writeNamesPinTo(store, identity.publicKey, anchor, { ...now, seen: [...now.seen, sealed.id] });
                    }
                    return { ok: true, value: { id: sealed.id, keyId: head.id, ciphertext: sealed.ciphertext, opened: null } };
                }
                if (sent.code !== 'stale_key') return sent;
            }
            return { ok: false, status: 0, code: 'not_ready', message: NAMES_COPY.notReady };
        });
    }

    return {
        device: platform.device,
        setNamesRequestTimeout,
        fetchNamesState,
        fetchNamesList,
        fetchNamesLog,
        fetchHealthExceptions,
        fetchHealthSummary,
        fetchHealthLog,
        confirmMember,
        secondConfirmation,
        revokeConfirmation,
        fetchVouchers,
        fetchVoucherCard,
        makeNamesVoucher,
        makeAdminVoucher,
        stopNamesVoucher,
        setVoucherBudget,
        deleteNamesEntry,
        setNamesSettings,
        namesTrustStoreKey,
        readNamesPinFrom,
        writeNamesPinTo,
        saveNamesCopiesBeforeLeaving,
        checkEachOther,
        unkeptRemovalsOf,
        removeOldKey,
        removeOldKeyAndOpen,
        openNamesList,
        makeKeyOnThisPhone,
        putHistoryBack,
        followServerHistory,
        startAfreshOnThisPhone,
        sendKeysAgain,
        addNamesEntry,
        inviteForNamesEntry,
        revokeEntryInvite,
        readBoundInvites,
        editNamesEntry,
        pendingRemovals,
        saveNamesEntry,
    };
}

/** The flows one device made ({@link createNamesFlows}). */
export type NamesFlows<I extends NamesSigner = NamesSigner> = ReturnType<typeof createNamesFlows<I>>;
