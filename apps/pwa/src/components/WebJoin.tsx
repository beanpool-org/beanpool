/**
 * Joining through the open door in a web browser: screens 0 to 4 of design G11 §2 (the lobby, "have you used
 * BeanPool before?", your name, the sign-in, and the return). WelcomePage shows it on a node whose
 * door is open, and takes over again for the steps every new member has (photo, 12 words, tour) once `onJoined` says
 * the node has said yes. The logic is lib/web-join.ts; the key waits in identity.ts's pending slot.
 *
 * Self-contained on purpose: WelcomePage and App.tsx change again for the visitor lobby (G9), and these screens should
 * not have to move with them.
 *
 * ## Two doors (two-doors design §2, §3; slice S5)
 *
 * On a node whose door takes 12 words alone (`wordsDoor`, the node's `features.wordsDoor`), the sign-in screen offers
 * two ways in, side by side: 12 words first, then the sign-ins. The key is made as the name screen opens, and the door
 * work for the 12 words (lib/words-work.ts) starts at once and runs while the name is typed, so at ordinary levels the
 * join never waits for it. Joining by 12 words sends one signed `POST /api/join { door: 'words' }` from this page; no
 * provider is visited. A sign-in carries work only when the node asks for it, solved on the way back from the provider.
 * A refused piece of work is replaced and the join sent again once, unseen; said only the second time. A node without
 * the 12-words door sees exactly today's screens.
 *
 * On a busy day the node may ask a 12-words join for a person check (lib/web-join.ts): Join leaves for the check's own
 * page, and the answer carries the join on by itself. A check that doesn't load or doesn't pass is said at the two ways
 * in, and the sign-ins never need one.
 */

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { NAME_BOX_WORDS, notANameIn, t, tn, word } from '@beanpool/core';
import { keyLineWords, twoSentences } from './key-lines';
import { joinHeading, ownCommunityAddress } from '../lib/join-names';
import { Sentence } from './Sentence';
import {
    clearUnsentPendingJoin,
    completePendingJoin,
    generateIdentity,
    lastSentAt,
    loadPendingJoin,
    markPendingJoinSent,
    pendingJoinSent,
    releaseSentPendingJoin,
    savePendingJoin,
    IdentityHeldError,
    InviteSentHeldError,
    PendingJoinHeldError,
    PENDING_JOIN_RATE_LIMITED_TTL_MS,
    PENDING_JOIN_TTL_MS,
    SENT_JOIN_CAN_LAND_MS,
    type BeanPoolIdentity,
    type JoinProvider,
    type NodeRefusedJoin,
    type PendingJoin,
    NO_STORAGE_SENTENCE,
    STORE_WOULD_NOT_OPEN_SENTENCE,
    loadIdentityStrict,
    IdentityStoreUnavailableError,
} from '../lib/identity';
import {
    browserKeyProblem,
    NONCE_FRESH_MS,
    captureAuthReturn,
    checkCallsign,
    checkSentJoin,
    consumeCapturedAuthReturn,
    doorOutcome,
    doorRefusalMessage,
    DoorUnreachableError,
    joinBody,
    joinVerdict,
    matchAuthReturn,
    offeredProviders,
    probeMembership,
    doorCheckUrl,
    providerAuthUrl,
    providerLabel,
    refusalMessage,
    requestDoorWork,
    requestJoinNonce,
    submitJoin,
    wordsJoinBody,
    MAX_JOIN_CALLSIGN,
    NAME_CHECK_DEBOUNCE_MS,
    type AuthReturn,
    type CallsignCheck,
    type DoorCheck,
    type DoorOutcome,
    type JoinNonce,
    type SignInProof,
} from '../lib/web-join';
import { recoveryStored, sealJoinRecovery, type SealedJoinRecovery } from '../lib/join-recovery';
import {
    busySentence,
    signInBusySentence,
    secondsLeft,
    solveInWorker,
    BUSY_LEVEL,
    type DoorWorkProgress,
    type DoorWorkSolution,
    type DoorWorkSolver,
} from '../lib/door-work';
import { WordsWork, type WordsWorkState } from '../lib/words-work';
import { DOOR_WORK_PARTS } from '@beanpool/core/door-work';

/** The node's word on the sign-in recovery copy a join carried (lib/join-recovery.ts). */
export interface JoinRecoveryResult {
    /** The node stored it: this sign-in also brings the account back. */
    enrolled: boolean;
    provider: JoinProvider;
}

export interface JoinedResult {
    /** The member's identity, now in this browser's identity slot, with the name the node gave it. */
    identity: BeanPoolIdentity;
    /** The name they asked for, when the node gave them another (it was taken). */
    requestedCallsign: string | null;
    /** The key was brought here (phone or 12 words), not made for this join. */
    restored: boolean;
    /**
     * Sign-in recovery enrolled with the join (G11-c): the sign-in it went with, and whether the node stored the copy
     * sealed to it (`enrolled`). Null when the node said nothing about one: none went, or the answer that let the
     * member in was not the join's own (the node was asked afterwards).
     */
    recovery: JoinRecoveryResult | null;
    /**
     * A key brought here (`restored`) was waiting while a join this browser sent earlier was asked about, and that join
     * had landed: this identity is that join's, and the key brought here was not added.
     */
    earlierJoinKept: boolean;
    /** The door the join went through: `words` when it went with the 12 words alone, so the account has one way back. */
    door: 'words' | 'sign-in';
}

interface Props {
    /** The node has said yes; the identity is saved. */
    onJoined: (result: JoinedResult) => void;
    /**
     * "I use BeanPool on my phone" / "I have my 12 words": WelcomePage's own restore screens. 'signin': the account back
     * with the sign-in it joined with (components/WebRestore.tsx, G11-d), `provider` offered first when there is one.
     */
    onRestore: (how: 'phone' | 'words' | 'signin', provider?: JoinProvider) => void;
    /** A key restored here that is not a member of this community yet: it goes through the door as it is. */
    restored?: BeanPoolIdentity | null;
    /**
     * The door isn't open: WelcomePage shows these screens only to settle a join that went out from this browser
     * (review 4106962311). Nothing is sent from here. The node is asked about that join; a member is in, and once the
     * node says it never landed and can no longer land, `onSettled` hands the page back.
     */
    settleOnly?: boolean;
    /** settleOnly: the sent join (this key, this latest sentAt) never landed and can't now; null when none was stored. */
    onSettled?: (cleared: { publicKey: string; sentAt: number } | null) => void;
    /** This browser already holds another account (saved from another tab, say): open it. Reloads the page if unset. */
    onExisting?: (identity: BeanPoolIdentity) => void;
    /** Reloads the page. Swappable in tests. */
    reload?: () => void;
    /** Leaves the page for the provider. Swappable in tests. */
    navigate?: (url: string) => void;
    /** This web app's origin, for the return URL. Swappable in tests. */
    origin?: string;
    /** Tests only: a captured return, in place of this page's URL. */
    authReturn?: AuthReturn | null;
    /**
     * Opened from the global lobby (G9b), which is screen 0 itself: the screen to land on when nothing is in flight,
     * instead of this lobby's. 'guard' from the lobby's Join, 'restore' from its "Already have BeanPool?".
     */
    start?: 'guard' | 'restore';
    /** Back to the listings, from the screen this opened on (and from this lobby's own screen, with a notice). */
    onLobby?: () => void;
    /** The node takes a join with 12 words alone, beside the sign-in (its `features.wordsDoor`). */
    wordsDoor?: boolean;
    /**
     * This community keeps no copies of members' accounts (its rule `none`, vault rethink VR2; WelcomePage's info read):
     * the sign-in only lets the member in, so the door promises no locked copy and no way back, as Safety Backup then says.
     */
    keepsNoCopies?: boolean;
    /**
     * This page is the app's own global community (WelcomePage's info read, lib/global-entry.ts isAppsGlobal): the first screen
     * says "Join the global community". Anywhere else it says "Join {name}".
     */
    appsGlobal?: boolean;
    /** This community's own name, from its public card (WelcomePage reads it): `null` for none, and the first screen then says its address. */
    communityName?: string | null;
    /** Solves the door work. A Web Worker on this origin (lib/door-work.ts); swappable in tests. */
    solveWork?: DoorWorkSolver;
}

type Screen =
    | { name: 'loading' }
    | { name: 'lobby' }
    | { name: 'guard' }
    | { name: 'restore' }
    | { name: 'name' }
    | { name: 'providers' }
    /**
     * `securing`: the sign-in recovery copy is being made (lib/join-recovery.ts), before the join goes. `setting`: the
     * door work is not done yet, and the join waits for it ("Setting up your account…").
     */
    | { name: 'joining'; securing?: boolean; setting?: boolean }
    | { name: 'unknown'; checking: boolean }
    | { name: 'checking'; checking: boolean }
    /**
     * A key restored here while a sent join holds the one pending slot: `canLand`, that join may still go through
     * (until `until`); otherwise the node says it is not a member and it can no longer land, and the member may let it
     * go ('abandon') for the restored key.
     */
    | { name: 'held'; canLand: boolean; until: number }
    | { name: 'abandon'; until: number }
    | { name: 'unavailable'; message: string }
    /** `provider`: the sign-in that already has an account here, which can bring it back (G11-d). */
    | { name: 'already_joined'; message: string; provider: JoinProvider }
    /**
     * This browser already holds `held`, saved from another tab or window while this page was open, and nothing here
     * replaces it. `joined`: what became of this page's key (`pending`): no join went with it ('none', and it was let
     * go), the node took it ('member'), or one went and may have landed ('maybe'). Either of those two is kept here.
     */
    | { name: 'taken'; held: BeanPoolIdentity; joined: 'none' | 'member' | 'maybe' }
    /** Something could not be saved or finished: the notice says what, and Reload is the way on. */
    | { name: 'failed' };

/**
 * What a notice or a screen says: a sentence of this screen's own, said through t() as it is drawn (so a change of
 * language redraws it), or a lib file's English as it came, translated by its words in key-lines.ts where it can be
 * (the community's own words are shown as they came).
 */
export type Said = string | (() => string);
export type Notice = { tone: 'error' | 'info'; text: Said } | null;

/** A notice's or a screen's words, in the member's language. */
export function saidWords(said: Said): string {
    return typeof said === 'function' ? said() : keyLineWords(said);
}

/** Sentences said in more than one place: marked here, translated where they are shown. */
export const JOIN_WORDS = {
    unreachable: word("Can't reach the community right now. Try again in a minute."),
    wentWrong: word('Something went wrong on this page. Reload it to try again.'),
    wentWrongKept: word("Something went wrong on this page before we could finish. Your join is kept on this device: reload the page and it will check whether you're in."),
    tooOld: word('This browser is too old to hold a BeanPool account. Try an up-to-date Chrome, Firefox, Safari or Edge.'),
    /** After the node's sign-up refusal: the limit is counted per network, so a class or a meetup joining together meets it. */
    sharedNetwork: word('Everyone joining from the same network counts together: at a campus, an office or a meetup it may be other people joining, not you.'),
    /** The person check came back without passing, or never came back: the sign-ins beside this sentence need none. */
    checkDidNotPass: word("The quick check didn't work in this browser. Try again, or sign in to join now."),
    /** Under the 12-words button on a busy day, before anyone leaves the page for it. */
    checkFirst: word('Lots of people are joining right now, so this way starts with a quick check from Cloudflare. Or sign in to join now.'),
} as const;

export const UNREACHABLE = JOIN_WORDS.unreachable;
/** The one sentence for a browser that can't hold a key: its storage is missing or blocked, or it is too old. */
export function keyProblemSentence(problem: 'storage' | 'reload' | 'old' | null): string {
    return problem === 'storage' ? keyLineWords(NO_STORAGE_SENTENCE) : problem === 'reload' ? keyLineWords(STORE_WOULD_NOT_OPEN_SENTENCE) : t(JOIN_WORDS.tooOld);
}
/**
 * What joining takes, said on the door's first screen (here, and the global lobby's Join card): both doors where the
 * node takes 12 words alone (two-doors design §2.6), one sign-in where it does not.
 */
export function joinTakes(wordsDoor: boolean): string {
    return wordsDoor ? t('It takes a name, and 12 secret words or a sign-in. No invite needed.') : t('It takes a name and one sign-in. No invite needed.');
}
export const TOO_OLD = JOIN_WORDS.tooOld;

/** A key restored just now, as a pending join of its own. */
function restoredPending(r: BeanPoolIdentity): PendingJoin {
    const now = Date.now();
    return { identity: r, provider: null, nonce: null, startedAt: now, expiresAt: now + PENDING_JOIN_TTL_MS, restored: true };
}

/**
 * The account this browser holds, when it is not the key `p` holds: another tab or window saved it after this page
 * opened (App shows this page only to a browser with none). Asked before a key is made, a sign-in starts or a join
 * goes, so a second tab never makes a second member (review 4106962020); completePendingJoin refuses the rest.
 */
async function accountHeldElsewhere(p: PendingJoin | null): Promise<BeanPoolIdentity | null> {
    const held = await loadIdentityStrict();
    return held?.publicKey && held.publicKey !== p?.identity.publicKey ? held : null;
}

export const primaryButton: React.CSSProperties = {
    width: '100%', padding: '0.85rem 0.5rem', borderRadius: '10px', border: 'none',
    background: 'var(--bp-info-fill)', color: 'var(--bp-info-on)', fontSize: '1rem', fontWeight: 700,
    cursor: 'pointer', fontFamily: 'inherit', marginBottom: '0.75rem',
};

export const secondaryButton: React.CSSProperties = {
    width: '100%', padding: '0.8rem 0.5rem', borderRadius: '10px',
    border: '1px solid var(--border-primary, #334155)', background: 'transparent',
    color: 'var(--text-primary)', fontSize: '0.95rem', fontWeight: 600,
    cursor: 'pointer', fontFamily: 'inherit', marginBottom: '0.75rem',
};

export const quietButton: React.CSSProperties = {
    background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '0.85rem',
    cursor: 'pointer', marginTop: '0.5rem', fontFamily: 'inherit', padding: '0.25rem',
};

export const heading: React.CSSProperties = { fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.5rem' };
export const lede: React.CSSProperties = { color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '1.25rem', lineHeight: 1.5 };

/**
 * Run `step` and hand any failure to `onFail`: a promise that rejects, and a throw before `step` has returned one
 * (review 4108355852), which `step().catch(onFail)` would let escape. Started at once, as a direct call would be.
 */
export function runStep(step: () => Promise<unknown>, onFail: (e: unknown) => void): void {
    let running: Promise<unknown>;
    try {
        running = step();
    } catch (e) {
        onFail(e);
        return;
    }
    Promise.resolve(running).catch(onFail);
}

export function NoticeLine({ notice }: { notice: Notice }) {
    if (!notice) return null;
    return notice.tone === 'error' ? (
        <div role="alert" data-testid="join-notice"
            className="bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-700 text-red-800 dark:text-red-300 p-2.5 rounded-xl text-xs mb-4 text-center leading-relaxed font-medium">
            {saidWords(notice.text)}
        </div>
    ) : (
        <p role="status" data-testid="join-notice" style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '1rem', lineHeight: 1.5 }}>
            {saidWords(notice.text)}
        </p>
    );
}

/** The door work's progress: 8 steps, one a part (design §3.3), as a bar and as words. */
export function WorkBar({ done, of = DOOR_WORK_PARTS }: { done: number; of?: number }) {
    return (
        <div role="progressbar" aria-label={t('Setting up your account')} aria-valuemin={0} aria-valuemax={of} aria-valuenow={done}
            aria-valuetext={t('{done} of {total}', { done, total: of })} data-testid="join-work-bar"
            style={{ display: 'flex', gap: '0.25rem', marginBottom: '0.25rem' }}>
            {Array.from({ length: of }, (_, i) => (
                <span key={i} style={{
                    flex: 1, minWidth: 0, height: '0.5rem', borderRadius: '0.25rem',
                    background: i < done ? 'var(--bp-ink-info)' : 'var(--border-primary)',
                }} />
            ))}
        </div>
    );
}

/**
 * Under the 12-words button: nothing while the work is ordinary (nobody waits for it), the busy-level sentence with
 * this browser's own estimate from level 3, and the node's sentence when the 12 words can't be used right now. The
 * sign-ins below are always the other way in.
 */
export function WordsWorkLine({ work }: { work: WordsWorkState }) {
    if (work.status === 'solving' && work.level >= BUSY_LEVEL) {
        return (
            <p role="status" data-testid="join-busy" style={{ color: 'var(--text-primary)', fontSize: '0.8rem', lineHeight: 1.5, marginTop: '0.5rem', marginBottom: 0 }}>
                {keyLineWords(busySentence(secondsLeft(work.level, work.progress)))}
            </p>
        );
    }
    if (work.status === 'check') {
        return (
            <p role="status" data-testid="join-check-first" style={{ color: 'var(--text-primary)', fontSize: '0.8rem', lineHeight: 1.5, marginTop: '0.5rem', marginBottom: 0 }}>
                {t(JOIN_WORDS.checkFirst)}
            </p>
        );
    }
    if (work.status === 'busy' || work.status === 'closed' || work.status === 'failed') {
        return (
            <p role="alert" data-testid="join-words-problem" style={{ color: 'var(--text-primary)', fontSize: '0.8rem', lineHeight: 1.5, marginTop: '0.5rem', marginBottom: 0 }}>
                {keyLineWords(work.message)}
            </p>
        );
    }
    return null;
}

export function WebJoin({
    onJoined, onRestore, restored = null, settleOnly = false, onSettled, onExisting, reload, navigate, origin, authReturn, start, onLobby,
    wordsDoor = false, keepsNoCopies = false, appsGlobal = false, communityName = null, solveWork,
}: Props) {
    // Which community the first screen joins (join names N1): the global community's own words at ours, else "Join {name}",
    // the name being this community's own, or the address this page is served from where it has none.
    const joinsAs = communityName ?? ownCommunityAddress();
    const [screen, setScreen] = useState<Screen>({ name: 'loading' });
    const [showWords, setShowWords] = useState(false);
    const wordsId = useId();
    const [notice, setNotice] = useState<Notice>(null);
    const [pending, setPending] = useState<PendingJoin | null>(null);
    const [name, setName] = useState('');
    const [nameCheck, setNameCheck] = useState<CallsignCheck | null>(null);
    const [busy, setBusy] = useState(false);
    const [canHoldKey, setCanHoldKey] = useState<boolean | null>(null);
    // Why it can't, in the words for it: no place to keep an account (an in-app browser, a blocked profile) or too old.
    const [keyProblem, setKeyProblem] = useState<Parameters<typeof keyProblemSentence>[0]>('old');
    const keyProblemText = keyProblemSentence(keyProblem);
    const [nonceHeld, setNonceHeld] = useState<{ value: JoinNonce; at: number } | null>(null);
    const nonce = nonceHeld?.value ?? null;
    const [nonceProblem, setNonceProblem] = useState<Said | null>(null);
    // The last join sent, kept in memory only: a 503 is retried with the same sign-in (the node did not spend it).
    // `proof` null: a 12-words join, which carries no sign-in.
    const lastJoin = useRef<{ pending: PendingJoin; proof: SignInProof | null } | null>(null);
    // The sign-in recovery copy made for that sign-in and key, so a retry sends the same join without sealing again.
    const lastSealed = useRef<{ proof: SignInProof; publicKey: string; recovery: SealedJoinRecovery | null } | null>(null);
    const mounted = useRef(true);
    // Set on every mount: React's StrictMode (main.tsx) runs this effect, its cleanup, and the effect again.
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    // Held in a ref so every callback below stays the same function for the life of the screens: a parent re-render
    // must not ask for another nonce.
    const onJoinedRef = useRef(onJoined);
    onJoinedRef.current = onJoined;
    const settleOnlyRef = useRef(settleOnly);
    settleOnlyRef.current = settleOnly;
    const onSettledRef = useRef(onSettled);
    onSettledRef.current = onSettled;
    // A join with this page's key has gone (from here or before this page opened): what a failure says depends on it.
    const joinWent = useRef(false);

    // ---------- the 12-words door and its work (two-doors design §2, §3) ----------
    // Shut here by the node (`sign_in_required`, or a work route that takes none): the sign-in is the way in from then on.
    const [wordsShut, setWordsShut] = useState(false);
    const wordsOpen = wordsDoor && !wordsShut && !settleOnly;
    const solver = solveWork ?? solveInWorker;
    const solverRef = useRef(solver);
    solverRef.current = solver;
    // The 12-words door's work for the pending key: asked for as the key is made, and kept ready (lib/words-work.ts).
    const keeper = useRef<WordsWork | null>(null);
    const [work, setWork] = useState<WordsWorkState>({ status: 'idle' });
    // A sign-in's work, when the node asks for some: how far it has got, for the joining screen.
    const [signInWork, setSignInWork] = useState<{ level: number; progress: DoorWorkProgress | null } | null>(null);
    // A refused piece of work is replaced and the join sent again once by itself; the second refusal is said.
    const workRetried = useRef(false);
    // A 12-words join waiting for its work ("Setting up your account…"): stopped by ← Choose another way, which takes
    // the member back to the two doors with the same key and its work still being made.
    const waitingForWork = useRef<AbortController | null>(null);
    // The node has asked this page's sign-in joins for work: every one from now on brings it (a busy network stays busy).
    const signInWorkWanted = useRef(false);
    // Back from the person check with a token: the next 12-words work carries it (lib/words-work.ts passCheck).
    const checkToken = useRef<string | null>(null);
    // The names the node has answered for, so going back and forth over one name asks once.
    const nameChecks = useRef(new Map<string, CallsignCheck>());
    // Declared before use through refs: a refused piece of work sends the join again through the same path a tap takes.
    const joinByWordsRef = useRef<(p: PendingJoin, auto?: boolean) => Promise<void>>(async () => {});
    const submitRef = useRef<(p: PendingJoin, proof: SignInProof, auto?: boolean) => Promise<void>>(async () => {});
    const leaveForCheckRef = useRef<(p: PendingJoin, check: DoorCheck) => Promise<void>>(async () => {});

    const go = navigate ?? ((url: string) => window.location.assign(url));
    const here = origin ?? window.location.origin;
    const reloadPage = reload ?? (() => window.location.reload());

    // ---------- when something can't be finished ----------

    /**
     * Said, with Reload (review 4106962149): never "Joining…" with nothing to press. Whatever failed, a sent join's key
     * is still stored marked sent (identity.ts), so the reload asks the node about it.
     */
    const failed = useCallback((e: unknown) => {
        console.error('[WebJoin] could not finish:', e);
        if (!mounted.current) return;
        setBusy(false);
        if (!joinWent.current && !settleOnlyRef.current) {
            // Nothing has gone: the lobby, which starts again from the top, says so.
            setNotice({ tone: 'error', text: () => t(JOIN_WORDS.wentWrong) });
            setScreen({ name: 'lobby' });
            return;
        }
        setNotice({ tone: 'error', text: joinWent.current ? () => t(JOIN_WORDS.wentWrongKept) : () => t(JOIN_WORDS.wentWrong) });
        setScreen({ name: 'failed' });
    }, []);

    /** Every step after a join has gone runs through this, from a Try again or the return: none is left to fail unseen. */
    const afterJoin = useCallback((step: () => Promise<unknown>) => {
        runStep(step, failed);
    }, [failed]);

    /**
     * This browser holds another account, saved from another tab or window while this page was open: nothing here
     * replaces it (identity.ts, review 4106962020). This page's key, `p`, is let go if no join went with it (it was made
     * for this join, or brought here and is still where it came from). If one went, it stays here, marked sent: `joined`
     * (the node said yes) or maybe, and the member is told, with its 12 words to hand.
     */
    const showTaken = useCallback(async (held: BeanPoolIdentity, p: PendingJoin | null, joined: boolean) => {
        let kept: PendingJoin | null = joined ? p : null;
        if (p && !joined) {
            try {
                kept = await clearUnsentPendingJoin(p.identity.publicKey);
            } catch (e) {
                // Nothing was cleared: an unsent key stays until its clock drops it, a sent one as it is.
                console.error('[WebJoin] could not let the unsent key go:', e);
                kept = pendingJoinSent(p) ? p : null;
            }
        }
        if (!mounted.current) return;
        lastJoin.current = null;
        setPending(kept);
        setShowWords(false);
        setBusy(false);
        setNotice(null);
        setScreen({ name: 'taken', held, joined: joined ? 'member' : kept ? 'maybe' : 'none' });
    }, []);

    // ---------- the node's answer to a join ----------

    const finish = useCallback(async (p: PendingJoin, nodeCallsign: string | null, recovery: JoinRecoveryResult | null, earlierJoinKept = false) => {
        const identity = { ...p.identity, callsign: nodeCallsign || p.identity.callsign };
        try {
            await completePendingJoin(identity);
        } catch (e) {
            // The node has the member; this browser did not keep the key as its identity. The pending join still holds
            // it (the move is one transaction), marked sent, so no clock drops it. One that was not marked yet (a
            // restored key the nonce request found a member) is marked now, if this browser can still write at all.
            if (!pendingJoinSent(p)) await markPendingJoinSent(p).catch(() => {});
            if (e instanceof IdentityHeldError) return showTaken(e.held, { ...p, identity }, true);
            // A reload finds it, asks the node, and is told "a member".
            console.error('[WebJoin] joined, but the identity could not be saved:', e);
            setNotice({ tone: 'error', text: () => t("You're in, but this browser couldn't save your account. Reload the page to finish.") });
            setScreen({ name: 'failed' });
            return;
        }
        lastJoin.current = null;
        onJoinedRef.current({
            identity,
            requestedCallsign: nodeCallsign && nodeCallsign !== p.identity.callsign ? p.identity.callsign : null,
            restored: p.restored,
            recovery,
            earlierJoinKept,
            door: p.door === 'words' ? 'words' : 'sign-in',
        });
    }, [showTaken]);

    /** Back to the sign-in buttons with the same key, saying why. */
    const toProviders = useCallback((p: PendingJoin, n: Notice) => {
        setPending(p);
        setNotice(n);
        setScreen({ name: 'providers' });
    }, []);

    // Declared before use through a ref, because an expired sign-in retries itself through the same path a tap takes.
    const signInRef = useRef<(p: PendingJoin, provider: JoinProvider, fresh?: JoinNonce | null) => Promise<void>>(async () => {});

    /**
     * Keep `p` and show it. identity.ts keeps a sent mark it finds stored for this key, whatever `p` says, and this
     * page shows what was stored.
     */
    const keep = useCallback(async (p: PendingJoin): Promise<PendingJoin> => {
        const stored = await savePendingJoin(p);
        setPending(stored);
        return stored;
    }, []);

    /**
     * What the member sees after an answer that did not let them in. `p` is the pending join as it now stands: unsent
     * only when the node has confirmed it (settleAnswer), and otherwise still sent. Nothing here can change that:
     * `keep` keeps a stored mark, and clearUnsentPendingJoin never deletes a sent pending join.
     */
    const showOutcome = useCallback(async (outcome: DoorOutcome, p: PendingJoin, proof: SignInProof | null) => {
        switch (outcome.kind) {
            case 'joined':
            case 'already_member':
                // joinVerdict takes these as a yes before they get here.
                setScreen({ name: 'unknown', checking: false });
                return;
            case 'already_joined': {
                // One sign-in account, one identity: this key is not needed, and must not linger as a second one. The
                // node answers this only for a key that is not a member (a member's gets already_member).
                if (!proof) break;
                const kept = await clearUnsentPendingJoin(p.identity.publicKey);
                setPending(kept);
                setScreen({ name: 'already_joined', message: outcome.message, provider: proof.provider });
                return;
            }
            case 'check':
                return leaveForCheckRef.current(p, outcome.check);
            case 'work': {
                // The work was refused (it ran out, the node restarted, it was spent): new work, and the same join once
                // more, unseen (design §3.3). Nothing was spent on the node: it checks the work before the sign-in.
                if (proof) signInWorkWanted.current = true;
                if (!workRetried.current) {
                    workRetried.current = true;
                    return proof ? submitRef.current(p, proof, true) : joinByWordsRef.current(p, true);
                }
                const next = await keep({ ...p, nonce: null });
                return toProviders(next, { tone: 'error', text: outcome.message });
            }
            case 'sign_in_required': {
                // The node's operator has turned the 12-words door off: the sign-in is the way in.
                setWordsShut(true);
                const next = await keep({ ...p, nonce: null });
                const said = outcome.message;
                return toProviders(next, { tone: 'error', text: () => t('{reason} Choose a sign-in below.', { reason: keyLineWords(said) }) });
            }
            case 'expired': {
                if (!proof) break;
                if (!p.retriedExpired) {
                    // Once, by itself, with a fresh nonce: most often somebody took longer than ten minutes.
                    const next = await keep({ ...p, retriedExpired: true });
                    setNotice({ tone: 'info', text: outcome.message });
                    return signInRef.current(next, proof.provider, null);
                }
                const next = await keep({ ...p, nonce: null });
                return toProviders(next, { tone: 'error', text: outcome.message });
            }
            case 'rate_limited': {
                // Kept for an hour, so trying again later uses this key rather than making a second one.
                const next = await keep({ ...p, nonce: null, expiresAt: Date.now() + PENDING_JOIN_RATE_LIMITED_TTL_MS });
                const said = outcome.message;
                return toProviders(next, { tone: 'error', text: () => twoSentences(keyLineWords(said), t(JOIN_WORDS.sharedNetwork)) });
            }
            case 'unavailable':
                setPending(p);
                setScreen({ name: 'unavailable', message: outcome.message });
                return;
            case 'door_closed': {
                const kept = await clearUnsentPendingJoin(p.identity.publicKey);
                setPending(kept);
                setNotice({ tone: 'error', text: outcome.message });
                setScreen({ name: 'lobby' });
                return;
            }
            case 'refused': {
                const next = await keep({ ...p, nonce: null });
                return toProviders(next, { tone: 'error', text: outcome.message });
            }
        }
        // A sign-in's answer to a 12-words join (never sent so): said as it is, back at the two ways in.
        const next = await keep({ ...p, nonce: null });
        return toProviders(next, { tone: 'error', text: 'message' in outcome ? outcome.message : () => t(JOIN_WORDS.wentWrong) });
    }, [keep, toProviders]);

    /**
     * Any answer but a yes: the node is asked, signed by this key, before anything else happens to it (a 5xx, a lost
     * or garbled answer, or a refusal from something in front of the node can all come after it took the member). A
     * member is in. Otherwise the key keeps its sent mark unless the door refused this join definitely (`refusal`) and
     * the node now says the key is not a member: releaseSentPendingJoin checks both against what is stored.
     */
    const settleAnswer = useCallback(async (p: PendingJoin, proof: SignInProof | null, refusal: NodeRefusedJoin | null, outcome: DoorOutcome | null) => {
        lastJoin.current = { pending: p, proof };
        setScreen(refusal ? { name: 'joining' } : { name: 'unknown', checking: true });
        const probe = await probeMembership(p.identity);
        if (probe.kind === 'member') return finish(p, probe.callsign, null);
        let now = p;
        if (refusal && probe.kind === 'not_member') {
            const r = await releaseSentPendingJoin({ kind: 'refused', refusal, notMember: probe.answer });
            if (r.pending?.identity.publicKey === p.identity.publicKey) now = r.pending;
        }
        lastJoin.current = { pending: now, proof };
        if (!mounted.current) return;
        if (!outcome) {
            setPending(now);
            setScreen({ name: 'unknown', checking: false });
            return;
        }
        return showOutcome(outcome, now, proof);
    }, [finish, showOutcome]);

    /**
     * The work a sign-in join carries: none at ordinary rates (and from a node from before the work), else the node's
     * challenge solved here while the joining screen says "Setting up your account…". A network's ceiling is said now,
     * before anything is sent, so the sign-in is not spent; anything else unexpected, the join itself answers.
     */
    const signInWorkFor = useCallback(async (p: PendingJoin, proof: SignInProof): Promise<
        { kind: 'work'; work: DoorWorkSolution | null } | { kind: 'refused'; outcome: DoorOutcome }
    > => {
        let asked;
        try {
            asked = await requestDoorWork(p.identity, 'sign-in');
        } catch (e) {
            if (!(e instanceof DoorUnreachableError)) console.error('[WebJoin] could not ask for work:', e);
            return { kind: 'work', work: null };
        }
        // The person check is the 12-words door's: a sign-in never needs one.
        if (asked.kind === 'none' || asked.kind === 'check') return { kind: 'work', work: null };
        if (asked.kind === 'refused') {
            const outcome = doorOutcome(asked.answer, proof.provider);
            return outcome.kind === 'rate_limited' ? { kind: 'refused', outcome } : { kind: 'work', work: null };
        }
        const w = asked.work;
        if (mounted.current) {
            setSignInWork({ level: w.level, progress: null });
            setScreen({ name: 'joining', setting: true });
        }
        try {
            const run = solverRef.current(w.challenge, {
                onProgress: (progress) => { if (mounted.current) setSignInWork({ level: w.level, progress }); },
            });
            const counters = await run.done;
            return { kind: 'work', work: counters ? { challenge: w.challenge, counters } : null };
        } catch (e) {
            // Sent without it: the node says `work_required`, and the join is tried once more with new work.
            console.warn('[WebJoin] the sign-in\'s work could not be done here:', (e as Error)?.message || e);
            return { kind: 'work', work: null };
        } finally {
            if (mounted.current) setSignInWork(null);
        }
    }, []);

    /** `auto`: sent again by itself after the node refused the work; anything else is the member's own try. */
    const submit = useCallback(async (p: PendingJoin, proof: SignInProof, auto = false) => {
        if (!auto) workRetried.current = false;
        setNotice(null);
        // The sign-in also becomes this account's way back (G11-c, lib/join-recovery.ts): the key and its words sealed
        // to it, in the join. Made before anything is written or sent, from the key and words `p` already holds, so
        // nothing about the pending join waits on it; a seal that fails is null, and the join goes without a copy. A
        // retry of the same sign-in with the same key sends the copy already made.
        const made = lastSealed.current;
        let sealed: SealedJoinRecovery | null;
        if (made && made.proof === proof && made.publicKey === p.identity.publicKey) {
            sealed = made.recovery;
            setScreen({ name: 'joining' });
        } else {
            setScreen({ name: 'joining', securing: true });
            sealed = await sealJoinRecovery(p.identity, proof.provider, proof.sub);
            lastSealed.current = { proof, publicKey: p.identity.publicKey, recovery: sealed };
            if (mounted.current) setScreen({ name: 'joining' });
        }

        // The work the join carries, when the node asked for some (below).
        let carried: DoorWorkSolution | null = null;
        /** Send the join once, with the copy or without it. */
        const send = async (from: PendingJoin, recovery: SealedJoinRecovery | null): Promise<void> => {
            // Another tab saved an account here while this one was at the sign-in: nothing is sent (one browser, one account).
            const held = await accountHeldElsewhere(from);
            if (held) return showTaken(held, from, false);
            // Marked sent BEFORE it goes, and not sent if that cannot be written: once the node has the join, the answer
            // can be lost, and this record may be the only copy of a member's key. The nonce is on its way to the node;
            // the page never offers it again. Nor sent while another key an invite went with from this browser is kept
            // unsettled (another tab's): that one may be a member's, and is settled first (4112075367).
            let sent: PendingJoin;
            try {
                sent = await markPendingJoinSent({ ...from, nonce: null, door: 'sign-in' }, Date.now(), { refuseWhileInviteKept: true });
            } catch (e) {
                // Another account is held here (a store that failed to open once, a tab that saved meanwhile): nothing is sent.
                if (e instanceof IdentityHeldError) return await showTaken(e.held, from, false);
                console.error('[WebJoin] the join could not be marked sent, so it was not sent:', e);
                return toProviders(from, {
                    tone: 'error',
                    text: e instanceof IdentityStoreUnavailableError
                        ? e.message
                        : e instanceof PendingJoinHeldError
                        ? () => t('An earlier join from this browser is still being checked. Reload the page to finish it.')
                        : e instanceof InviteSentHeldError
                            ? () => t('An invite sent from this browser is still being checked, so nothing was sent. Reload the page to finish it.')
                            : () => t("This browser couldn't save your account, so nothing was sent. Try again, or try another browser."),
                });
            }
            joinWent.current = true;
            setPending(sent);
            lastJoin.current = { pending: sent, proof };
            const body = joinBody(sent.identity.callsign, proof, recovery ? { shares: recovery.shares } : undefined, carried);
            let answer;
            try {
                answer = await submitJoin(sent.identity, body);
            } catch (e) {
                if (e instanceof DoorUnreachableError) return settleAnswer(sent, proof, null, null);
                throw e;
            }
            const verdict = joinVerdict(answer, sent, proof.provider);
            // The node could not read the copy, and said so before it checked the sign-in or wrote anything (400
            // `recovery_invalid`: the nonce is not spent). The same join goes again without it, once, through the same
            // sent mark: a copy is never what keeps somebody out.
            if (recovery && verdict.kind === 'refused' && verdict.refusal.code === 'recovery_invalid') {
                console.warn('[WebJoin] the community could not read the sign-in recovery copy; joining without it');
                lastSealed.current = { proof, publicKey: sent.identity.publicKey, recovery: null };
                return send(sent, null);
            }
            if (verdict.kind === 'joined' && recovery && !recoveryStored(verdict.recovery)) {
                // In, without the copy: the words are the way back, and Settings will say not connected. Why, for a log.
                const said = (verdict.recovery as { error?: unknown } | null)?.error;
                console.warn(`[WebJoin] joined, but the community did not store the sign-in recovery copy: ${typeof said === 'string' ? said.slice(0, 200) : 'no reason given'}`);
            }
            switch (verdict.kind) {
                case 'joined': return finish(sent, verdict.callsign, verdict.recovery ? { enrolled: recoveryStored(verdict.recovery), provider: proof.provider } : null);
                case 'already_member': return finish(sent, null, null);
                case 'refused': return settleAnswer(sent, proof, verdict.refusal, verdict.outcome);
                case 'unknown': return settleAnswer(sent, proof, null, verdict.outcome);
            }
        };
        // Work, once the node has asked this browser for some (`work_required`: from the 30th join an hour from one
        // network), after the copy and before anything is marked sent, so a refusal here spends nothing. At ordinary
        // rates none is asked, and the join goes exactly as before. A copy the node can't read is sent again without
        // it, with the same work (the node reads the copy before the work, so that work is not spent).
        if (auto || signInWorkWanted.current) {
            const asked = await signInWorkFor(p, proof);
            if (!mounted.current) return;
            if (asked.kind === 'refused') return showOutcome(asked.outcome, p, proof);
            carried = asked.work;
            setScreen({ name: 'joining' });
        }
        return send(p, sealed);
    }, [finish, settleAnswer, toProviders, showTaken, signInWorkFor, showOutcome]);
    submitRef.current = submit;

    /** Carry on with this pending join's key and name: the sign-in, or the name first when it has none. */
    const resume = useCallback((p: PendingJoin, n: Notice = null) => {
        setPending(p);
        setName(p.identity.callsign);
        setNotice(n);
        setScreen(p.identity.callsign.trim().length >= 2 ? { name: 'providers' } : { name: 'name' });
    }, []);

    /**
     * A join that went out before this page opened: only the node's word decides what becomes of its key (the
     * answer may have been lost after the node took the member). A member is in, and gets every step a new member
     * gets. Otherwise the key is kept, still marked sent, and signing in again carries on with it: a definite refusal
     * of that new join is what can let it go. A key restored just now cannot take the one pending slot from it: the
     * 'held' screen says whether it may still land, and once it cannot, lets the member choose to let it go.
     */
    const settleSent = useCallback(async (p: PendingJoin) => {
        joinWent.current = true;
        setPending(p);
        setName(p.identity.callsign);
        setNotice(null);
        setScreen({ name: 'checking', checking: true });
        const check = await checkSentJoin(p);
        if (!mounted.current) return;
        const replacing = restored && restored.publicKey !== p.identity.publicKey ? restored : null;
        switch (check.kind) {
            case 'member':
                return finish(p, check.callsign, null, !!replacing);
            case 'not_member':
            case 'may_still_land':
                if (settleOnlyRef.current) {
                    // The door isn't open, so nothing can be sent again from here. A join that can no longer land is
                    // settled: WelcomePage goes on, and its key stays kept as it is. One that still can, the member
                    // waits for, told how long (review 4106962311).
                    if (check.kind === 'not_member') {
                        onSettledRef.current?.({ publicKey: p.identity.publicKey, sentAt: lastSentAt(p) });
                        return;
                    }
                    setScreen({ name: 'held', canLand: true, until: lastSentAt(p) + SENT_JOIN_CAN_LAND_MS });
                    return;
                }
                if (replacing) {
                    setScreen({ name: 'held', canLand: check.kind === 'may_still_land', until: lastSentAt(p) + SENT_JOIN_CAN_LAND_MS });
                    return;
                }
                return resume(p, {
                    tone: 'info',
                    text: () => (check.kind === 'may_still_land'
                        ? (p.door === 'words' ? t("Your join hasn't reached the community yet. Join again to finish.") : t("Your join hasn't reached the community yet. Sign in again to finish."))
                        : (p.door === 'words' ? t("Your join didn't reach the community. Join again to finish.") : t("Your join didn't reach the community. Sign in again to finish."))),
                });
            case 'unknown':
                setScreen({ name: 'checking', checking: false });
                return;
        }
    }, [finish, resume, restored]);

    /**
     * "Check again" and "Try again" on a sent join: asked on the pending join as stored now, never this tab's copy.
     * Another tab may have sent it again since (a later join, which may still land) or settled it.
     */
    const checkAgain = useCallback(async () => {
        const p = await loadPendingJoin();
        if (!mounted.current) return;
        if (p && pendingJoinSent(p)) return settleSent(p);
        // Settled meanwhile, somewhere else: go on from what is stored.
        if (settleOnlyRef.current) {
            onSettledRef.current?.(null);
            return;
        }
        const held = await accountHeldElsewhere(p);
        if (held) return showTaken(held, p, false);
        if (p) return resume(p);
        setNotice(null);
        setScreen({ name: 'lobby' });
    }, [settleSent, showTaken, resume]);

    // ---------- starting a sign-in ----------

    const fetchNonce = useCallback(async (p: PendingJoin): Promise<JoinNonce | null> => {
        setNonceProblem(null);
        try {
            const got = await requestJoinNonce(p.identity);
            if ('nonce' in got) {
                if (mounted.current) setNonceHeld({ value: got.nonce, at: Date.now() });
                return got.nonce;
            }
            if (got.answer.status === 409 && got.answer.body.code === 'already_member') {
                // A restored key that is a member here already: nothing to join.
                await finish(p, null, null);
                return null;
            }
            if (mounted.current) setNonceProblem(doorRefusalMessage(got.answer));
        } catch (e) {
            // Said either way, with Try again beside it: never "Getting the sign-ins ready…" for good.
            if (!(e instanceof DoorUnreachableError)) console.error('[WebJoin] could not ask for a sign-in:', e);
            // Held as a function (React would run one passed bare as an updater), so it is said in the language of the moment.
            const why: Said = e instanceof DoorUnreachableError ? () => t(JOIN_WORDS.unreachable) : () => t(JOIN_WORDS.wentWrong);
            if (mounted.current) setNonceProblem(() => why);
        }
        return null;
    }, [finish]);

    const signIn = useCallback(async (
        p: PendingJoin,
        provider: JoinProvider,
        fresh: JoinNonce | null = nonceHeld && Date.now() - nonceHeld.at < NONCE_FRESH_MS ? nonceHeld.value : null,
    ) => {
        setBusy(true);
        try {
            const held = await accountHeldElsewhere(p);
            if (held) return await showTaken(held, p, false);
            // A nonce is single use and lives ten minutes: every trip to a provider takes a fresh one.
            const n = fresh ?? await fetchNonce(p);
            if (!n) {
                setScreen({ name: 'providers' });
                setPending(p);
                return;
            }
            const clientId = n.clientIds[provider];
            if (!clientId) return toProviders(p, { tone: 'error', text: () => t("{provider} sign-in isn't available here.", { provider: providerLabel(provider) }) });
            const now = Date.now();
            const next: PendingJoin = {
                ...p,
                provider,
                nonce: n.nonce,
                startedAt: now,
                expiresAt: Math.max(p.expiresAt, now + PENDING_JOIN_TTL_MS),
            };
            await savePendingJoin(next);
            setNonceHeld(null); // spent: this one is on its way to the provider
            go(providerAuthUrl(provider, { clientId, origin: here, nonce: n.nonce }));
        } catch (e) {
            // A join with another key went out from this browser (another tab, say): that one is settled first.
            if (e instanceof PendingJoinHeldError) return settleSent(e.held);
            console.error('[WebJoin] could not start the sign-in:', e);
            toProviders(p, { tone: 'error', text: () => t(JOIN_WORDS.wentWrong) });
        } finally {
            if (mounted.current) setBusy(false);
        }
    }, [nonceHeld, fetchNonce, toProviders, go, here, showTaken, settleSent]);
    signInRef.current = signIn;

    // ---------- the 12-words door ----------

    /**
     * The node asked this key for the person check: off to its page, as a sign-in leaves for a provider. Kept first, so
     * the page finds this join when it comes back, or says so when it comes back without an answer (the first effect below).
     */
    const leaveForCheck = useCallback(async (p: PendingJoin, check: DoorCheck) => {
        const next = await keep({ ...p, nonce: null, checkHop: true });
        go(doorCheckUrl(check, p.identity.publicKey, here, document.documentElement.classList.contains('dark') ? 'dark' : 'light'));
        toProviders(next, null);
    }, [keep, toProviders, go, here]);
    leaveForCheckRef.current = leaveForCheck;

    /**
     * Join with 12 words alone (two-doors design §2.1): the pending key, its name and the door work, in one signed
     * request. Sent like a sign-in join (marked sent first, every answer but a yes asked about), with no provider.
     * `auto`: sent again by itself after the node refused the work.
     */
    const joinByWords = useCallback(async (p: PendingJoin, auto = false) => {
        if (!auto) workRetried.current = false;
        setBusy(true);
        setNotice(null);
        try {
            const held = await accountHeldElsewhere(p);
            if (held) return await showTaken(held, p, false);
            let k = keeper.current;
            if (!k || k.identity.publicKey !== p.identity.publicKey) {
                k?.dispose();
                k = new WordsWork(p.identity, { solver: solverRef.current, onChange: (s) => { if (mounted.current) setWork(s); } });
                keeper.current = k;
            }
            const sentToken = !!checkToken.current;
            if (checkToken.current) k.passCheck(checkToken.current);
            checkToken.current = null;
            // Ready by now at ordinary levels; otherwise the joining screen waits for it, saying so, with the way back to
            // the two doors beside it (design §3.5: always the faster door beside it).
            waitingForWork.current?.abort();
            const wait = new AbortController();
            waitingForWork.current = wait;
            if (k.current.status !== 'ready') setScreen({ name: 'joining', setting: true });
            const got = await k.take(wait.signal);
            if (waitingForWork.current === wait) waitingForWork.current = null;
            // Stopped waiting: the member chose another way, and nothing goes until they choose again.
            if (!mounted.current || !got) return;
            if (!got.ok) {
                if (got.state.status === 'check') {
                    // Asked again straight after a token: the node couldn't judge it. Said, not hopped, so this can't go
                    // round in a circle with the member never told. Join is still there for another go.
                    if (sentToken) return toProviders(p, { tone: 'error', text: () => t(JOIN_WORDS.checkDidNotPass) });
                    return await leaveForCheck(p, got.state.check);
                }
                // The node didn't take the check's token: said at the top, because the door's next ask will say something else.
                if (sentToken && got.state.status === 'failed') return toProviders(p, { tone: 'error', text: got.state.message });
                // Busy or failed: said under the 12-words button (WordsWorkLine), beside the sign-ins. Shut here: the
                // 12-words choice goes, so it is said at the top.
                if (got.state.status !== 'closed') return toProviders(p, null);
                setWordsShut(true);
                return toProviders(p, { tone: 'error', text: got.state.message });
            }
            setScreen({ name: 'joining' });
            // Another tab saved an account here meanwhile: nothing is sent (one browser, one account).
            const heldNow = await accountHeldElsewhere(p);
            if (heldNow) return await showTaken(heldNow, p, false);
            let sent: PendingJoin;
            try {
                sent = await markPendingJoinSent({ ...p, provider: null, nonce: null, door: 'words' }, Date.now(), { refuseWhileInviteKept: true });
            } catch (e) {
                if (e instanceof PendingJoinHeldError) return await settleSent(e.held);
                if (e instanceof IdentityHeldError) return await showTaken(e.held, p, false);
                console.error('[WebJoin] the join could not be marked sent, so it was not sent:', e);
                return toProviders(p, {
                    tone: 'error',
                    text: e instanceof IdentityStoreUnavailableError
                        ? e.message
                        : e instanceof InviteSentHeldError
                        ? () => t('An invite sent from this browser is still being checked, so nothing was sent. Reload the page to finish it.')
                        : () => t("This browser couldn't save your account, so nothing was sent. Try again, or try another browser."),
                });
            }
            joinWent.current = true;
            setPending(sent);
            lastJoin.current = { pending: sent, proof: null };
            let answer;
            try {
                answer = await submitJoin(sent.identity, wordsJoinBody(sent.identity.callsign, got.work));
            } catch (e) {
                if (e instanceof DoorUnreachableError) return await settleAnswer(sent, null, null, null);
                throw e;
            }
            const verdict = joinVerdict(answer, sent, null);
            switch (verdict.kind) {
                case 'joined': return await finish(sent, verdict.callsign, null);
                case 'already_member': return await finish(sent, null, null);
                case 'refused': return await settleAnswer(sent, null, verdict.refusal, verdict.outcome);
                case 'unknown': return await settleAnswer(sent, null, null, verdict.outcome);
            }
        } catch (e) {
            if (e instanceof PendingJoinHeldError) return settleSent(e.held);
            failed(e);
        } finally {
            if (mounted.current) setBusy(false);
        }
    }, [finish, settleAnswer, toProviders, showTaken, failed, settleSent, leaveForCheck]);
    joinByWordsRef.current = joinByWords;

    /**
     * The key for a 12-words join is made as the name screen opens, so its door work can run while the name is typed
     * (two-doors design §3.4). Kept as the pending join, as the sign-in's key is: a reload carries on with it, and going
     * back past the name lets it go (startOver). Only where the 12-words door is open; elsewhere the key is made at Next.
     */
    // The key being made, so a Next tapped meanwhile carries on with it rather than making a second (chooseName).
    const makingKey = useRef<Promise<PendingJoin | null> | null>(null);
    useEffect(() => {
        if (!wordsOpen || screen.name !== 'name' || pending || makingKey.current) return;
        const making = (async (): Promise<PendingJoin | null> => {
            try {
                const held = await accountHeldElsewhere(null);
                if (held) {
                    await showTaken(held, null, false);
                    return null;
                }
                const identity = await generateIdentity('');
                const now = Date.now();
                return await keep({ identity, provider: null, nonce: null, startedAt: now, expiresAt: now + PENDING_JOIN_TTL_MS, restored: false });
            } catch (e) {
                if (e instanceof PendingJoinHeldError) await settleSent(e.held);
                // Otherwise made at Next instead (chooseName), as on a node without the 12-words door.
                else console.error('[WebJoin] could not make a key for the 12 words yet:', e);
                return null;
            } finally {
                makingKey.current = null;
            }
        })();
        makingKey.current = making;
    }, [wordsOpen, screen.name, pending, keep, showTaken, settleSent]);

    // The pending key's 12-words work: started on the name and sign-in screens, kept for that key, let go with it.
    const pendingKey = pending?.identity.publicKey ?? null;
    // Let go with it: a key that is no longer this page's pending join (← Back past the name, another tab's account, a
    // shut door) has its renewals and any solve under way stopped, so no signed work request goes for a key that is gone.
    useEffect(() => {
        if (keeper.current && keeper.current.identity.publicKey !== pendingKey) {
            keeper.current.dispose();
            keeper.current = null;
            setWork({ status: 'idle' });
        }
    }, [pendingKey]);
    useEffect(() => {
        if (!wordsOpen || !pending || (screen.name !== 'name' && screen.name !== 'providers')) return;
        if (keeper.current?.identity.publicKey !== pending.identity.publicKey) {
            keeper.current?.dispose();
            keeper.current = new WordsWork(pending.identity, { solver: solverRef.current, onChange: (s) => { if (mounted.current) setWork(s); } });
            setWork(keeper.current.current);
        }
        keeper.current.start();
        // `pending` is read for its key alone, which pendingKey stands for: a new name on the same key keeps its work.
    }, [wordsOpen, pendingKey, screen.name]);
    useEffect(() => () => {
        keeper.current?.dispose();
        keeper.current = null;
    }, []);

    // ---------- where the page starts ----------

    useEffect(() => {
        let cancelled = false;
        browserKeyProblem().then((problem) => {
            if (cancelled) return;
            setKeyProblem(problem);
            setCanHoldKey(problem === null);
        });
        (async () => {
            // Settling only: a sign-in that came back is not sent (the door isn't open), as WelcomePage drops one.
            const ret = settleOnlyRef.current ? null : authReturn !== undefined ? authReturn : captureAuthReturn();
            let p = await loadPendingJoin();
            if (cancelled) return;
            if (settleOnlyRef.current) {
                if (p && pendingJoinSent(p)) return settleSent(p);
                // Settled already (another tab, say): nothing to ask about.
                onSettledRef.current?.(null);
                return;
            }
            if (ret) {
                consumeCapturedAuthReturn();
                if (!p) {
                    // Nothing was started here, or it expired: whatever came back is not this page's to send.
                    setNotice({ tone: 'error', text: refusalMessage('no_pending', ret.provider) });
                    setScreen({ name: 'lobby' });
                    return;
                }
                if (ret.check) {
                    // Back from the person check: with its token the join carries on by itself; the node judges the token.
                    const back = await keep({ ...p, checkHop: false });
                    setName(back.identity.callsign);
                    if (ret.check.token) {
                        checkToken.current = ret.check.token;
                        return joinByWords(back);
                    }
                    return toProviders(back, ret.check.error === 'closed' ? null : { tone: 'error', text: () => t(JOIN_WORDS.checkDidNotPass) });
                }
                const outcome = matchAuthReturn(ret, p);
                if (outcome.kind === 'token') {
                    const proof: SignInProof = { provider: outcome.provider, idToken: outcome.idToken, nonce: outcome.nonce, sub: outcome.sub };
                    setPending(p);
                    setName(p.identity.callsign);
                    return submit(p, proof);
                }
                // A foreign or unfinished return leaves the pending join as it was: it may still be this page's own.
                const text: Said = outcome.kind === 'cancelled' ? () => t('Sign-in was cancelled.')
                    : outcome.kind === 'provider_error' ? outcome.message
                    : refusalMessage(outcome.reason, p.provider ?? ret.provider);
                setName(p.identity.callsign);
                return toProviders(p, { tone: outcome.kind === 'cancelled' ? 'info' : 'error', text });
            }
            // A join that went out: the node is asked before anything else happens to its key.
            if (p && pendingJoinSent(p)) return settleSent(p);
            // Another tab saved an account here since App opened this page: said now, before anything is started.
            const held = await accountHeldElsewhere(p);
            if (cancelled) return;
            if (held && held.publicKey !== restored?.publicKey) return showTaken(held, p, false);
            if (restored && p?.identity.publicKey !== restored.publicKey) {
                // A key restored just now wins over an older join left pending here that never went out.
                p = await savePendingJoin(restoredPending(restored));
                if (cancelled) return;
            }
            if (p?.checkHop) {
                // Left for the person check and back with no answer: its page didn't load (the browser's Back, a reload).
                const back = await keep({ ...p, checkHop: false });
                return resume(back, { tone: 'error', text: () => t(JOIN_WORDS.checkDidNotPass) });
            }
            if (p) {
                // A reload, a closed tab, or a key restored here: carry on with the same key and name.
                resume(p);
                return;
            }
            // Opened from the global lobby's Join or "Already have BeanPool?": that screen, the lobby being screen 0.
            setScreen(start === 'guard' ? { name: 'guard' } : start === 'restore' ? { name: 'restore' } : { name: 'lobby' });
        })().catch((e) => {
            if (cancelled) return;
            // Another tab sent a join with another key while this one was starting: that one is settled first.
            if (e instanceof PendingJoinHeldError) {
                afterJoin(() => settleSent(e.held));
                return;
            }
            // Before a join went, or after (the return's answer, then a write that failed): said, with Reload.
            failed(e);
        });
        return () => { cancelled = true; };
        // Once, on arrival: `restored` is fixed for the life of this component (WelcomePage remounts it to change it).
    }, []);

    // The sign-in screen asks for its nonce (and so which sign-ins to show) as it opens.
    useEffect(() => {
        if (screen.name !== 'providers' || !pending || nonce) return;
        void fetchNonce(pending);
    }, [screen.name, pending, nonce, fetchNonce]);

    // ---------- the screens' actions ----------

    async function chooseName() {
        const trimmed = name.trim().slice(0, MAX_JOIN_CALLSIGN).trim();
        if (trimmed.length < 2) {
            setNotice({ tone: 'error', text: () => t('Please choose a name of at least 2 letters.') });
            return;
        }
        // An invite or a web address is no name (core name-box.ts; card callsign-link-guard): the node refuses it too.
        const notAName = notANameIn(name);
        if (notAName) {
            setNotice({ tone: 'error', text: () => t(NAME_BOX_WORDS[notAName]) });
            return;
        }
        setBusy(true);
        setNotice(null);
        try {
            // The 12-words door's key, still being made as the name screen opened: this name goes with that key.
            const base = pending ?? (makingKey.current ? await makingKey.current : null);
            // Another tab saved an account here since this page opened: no key is made for a second one.
            const held = await accountHeldElsewhere(base);
            if (held) return await showTaken(held, base, false);
            const now = Date.now();
            // Going back to change the name keeps the key already made: one person, one key.
            const identity = base ? { ...base.identity, callsign: trimmed } : await generateIdentity(trimmed);
            // A key made as the name screen opened (the 12-words door) gets its clock from now, as a key made here would.
            const next: PendingJoin = base
                ? { ...base, identity, expiresAt: Math.max(base.expiresAt, now + PENDING_JOIN_TTL_MS) }
                : { identity, provider: null, nonce: null, startedAt: now, expiresAt: now + PENDING_JOIN_TTL_MS, restored: false };
            await keep(next);
            setScreen({ name: 'providers' });
        } catch (e) {
            if (e instanceof PendingJoinHeldError) {
                // A join with another key went out from this browser (another tab, say): that one comes first.
                setBusy(false);
                return settleSent(e.held);
            }
            console.error('[WebJoin] could not make a key:', e);
            setNotice({ tone: 'error', text: () => t('This browser could not make your key. Try again, or try another browser.') });
        } finally {
            setBusy(false);
        }
    }

    // Live "is this name free?" on the name screen. Never blocks: the node lands a taken name on a free variant. Signed
    // by the joining key when there is one, so the node counts it against the door's limiter for that key (two-doors
    // design §4.4) rather than the 15 a minute every check from one network shares; asked once the field rests, and
    // once per name.
    const joiningKey = pending?.identity ?? null;
    useEffect(() => {
        if (screen.name !== 'name') return;
        const trimmed = name.trim();
        setNameCheck(null);
        if (trimmed.length < 2) return;
        const known = nameChecks.current.get(trimmed.toLowerCase());
        if (known) {
            setNameCheck(known);
            return;
        }
        let cancelled = false;
        const t = setTimeout(() => {
            checkCallsign(trimmed, joiningKey).then((r) => {
                if (r !== 'unknown') nameChecks.current.set(trimmed.toLowerCase(), r);
                if (!cancelled) setNameCheck(r);
            });
        }, NAME_CHECK_DEBOUNCE_MS);
        return () => { cancelled = true; clearTimeout(t); };
    }, [name, screen.name, joiningKey]);

    /** From "Setting up your account…": the two doors again, the same key, its work carrying on; nothing is sent. */
    function chooseAnotherWay() {
        waitingForWork.current?.abort();
        waitingForWork.current = null;
        setBusy(false);
        if (pending) toProviders(pending, null);
        else setScreen({ name: 'lobby' });
    }

    async function startOver() {
        const p = pending;
        setBusy(true);
        try {
            // Back past the name, before any sign-in worked: the key made for this join is dropped, never kept as a
            // spare. Unless a join with it has gone (from this tab or another: the store says, not this tab's copy),
            // in which case it is kept, and the node is asked whether it is in.
            const kept = p ? await clearUnsentPendingJoin(p.identity.publicKey) : null;
            if (!mounted.current) return;
            if (kept) {
                const check = await checkSentJoin(kept);
                if (!mounted.current) return;
                if (check.kind === 'member') return finish(kept, check.callsign, null);
                // Kept, and joining from here carries on with the same key.
                setPending(kept);
                setName(kept.identity.callsign);
                setNotice(null);
                setScreen({ name: 'guard' });
                return;
            }
            setPending(null);
            setNonceHeld(null);
            setName('');
            setNotice(null);
            setScreen({ name: 'guard' });
        } catch (e) {
            console.error('[WebJoin] could not go back:', e);
            setNotice({ tone: 'error', text: () => t('Something went wrong on this page. Reload it to try again.') });
        } finally {
            if (mounted.current) setBusy(false);
        }
    }

    /**
     * The member chose, on the 'abandon' screen, to let go of a sent join the node says it never took, for the key they
     * restored. Only that record goes (the key and sentAt they were shown); if another tab has sent it again since, it
     * is checked again instead.
     */
    async function abandonHeld() {
        const p = pending;
        if (!p || !restored) return;
        setBusy(true);
        try {
            const out = await releaseSentPendingJoin({ kind: 'abandoned', publicKey: p.identity.publicKey, sentAt: p.sentAt });
            if (!mounted.current) return;
            if (!out.released) {
                if (out.pending) return settleSent(out.pending);
                setScreen({ name: 'lobby' });
                return;
            }
            resume(await savePendingJoin(restoredPending(restored)));
        } catch (e) {
            if (e instanceof PendingJoinHeldError) return settleSent(e.held);
            console.error('[WebJoin] could not let the earlier join go:', e);
            setNotice({ tone: 'error', text: () => t('Something went wrong on this page. Reload it to try again.') });
        } finally {
            if (mounted.current) setBusy(false);
        }
    }

    /**
     * "Try again" after no answer, an answer that said nothing sure, or a 5xx: ask the node first. The last join may
     * have landed after all, and a join sent again would be answered about the door and the rate limit before the
     * member table (open-join.ts), which says nothing about the last one. Only a node that says "not a member" is sent
     * the same sign-in again; one that cannot be asked is not.
     */
    async function retryLastJoin() {
        const last = lastJoin.current;
        if (!last) return;
        setScreen({ name: 'unknown', checking: true });
        const probe = await probeMembership(last.pending.identity);
        if (!mounted.current) return;
        if (probe.kind === 'member') return finish(last.pending, probe.callsign, null);
        if (probe.kind === 'unknown') {
            setScreen({ name: 'unknown', checking: false });
            return;
        }
        return last.proof ? submit(last.pending, last.proof) : joinByWords(last.pending);
    }

    // ---------- drawing ----------

    /** "← Back" from the screen this opened on: to the listings when the global lobby opened it there. */
    const backFrom = (here: 'guard' | 'restore') => {
        setNotice(null);
        if (onLobby && start === here) onLobby();
        else setScreen({ name: 'lobby' });
    };

    const offered = nonce ? offeredProviders(nonce) : [];
    const callsign = pending?.identity.callsign ?? '';

    let body: React.ReactNode;
    switch (screen.name) {
        case 'loading':
            body = <p role="status" style={lede}>{t('One moment…')}</p>;
            break;

        case 'lobby':
            body = (
                <>
                    <h3 dir="auto" style={{ ...heading, overflowWrap: 'anywhere' }}>{joinHeading(appsGlobal, joinsAs)}</h3>
                    <p style={lede}>
                        {t('Post what you can offer and what you need, and talk with the people here. {joinTakes}', { joinTakes: joinTakes(wordsOpen) })}
                    </p>
                    <NoticeLine notice={notice} />
                    {canHoldKey === false ? (
                        <p role="alert" data-testid="join-too-old" style={{ ...lede, color: 'var(--text-primary)' }}>{keyProblemText}</p>
                    ) : (
                        <button type="button" data-testid="join-start" style={primaryButton} disabled={canHoldKey === null}
                            onClick={() => { setNotice(null); setScreen({ name: 'guard' }); }}>
                            {t('Join')}
                        </button>
                    )}
                    <button type="button" style={quietButton} onClick={() => { setNotice(null); setScreen({ name: 'restore' }); }}>
                        {t('Already have BeanPool?')}
                    </button>
                    {onLobby && (
                        <div>
                            <button type="button" style={quietButton} onClick={onLobby}>{t('← Back to the listings')}</button>
                        </div>
                    )}
                </>
            );
            break;

        case 'guard':
            // Asked once, before a key is made: two keys made separately can never be merged into one account.
            body = (
                <>
                    <h3 style={heading}>{t('Have you used BeanPool before?')}</h3>
                    {/* Opened straight from the global lobby's Join, this screen is the first to need a key, so a
                        browser that can't hold one hears it here, as the lobby's Join says it. */}
                    {canHoldKey === false ? (
                        <p role="alert" data-testid="guard-too-old" style={{ ...lede, color: 'var(--text-primary)' }}>{keyProblemText}</p>
                    ) : (
                        <>
                            <p style={lede}>{t('One person, one account. If you already have one, bring it here instead of making another.')}</p>
                            <button type="button" data-testid="join-new" style={primaryButton} onClick={() => { setNotice(null); setScreen({ name: 'name' }); }}>
                                {t("I'm new to BeanPool")}
                            </button>
                            <button type="button" style={secondaryButton} onClick={() => onRestore('phone')}>
                                {t('I use BeanPool on my phone')}
                            </button>
                            <button type="button" style={secondaryButton} onClick={() => onRestore('words')}>
                                {t('I have my 12 words')}
                            </button>
                            <button type="button" data-testid="join-guard-signin" style={secondaryButton} onClick={() => onRestore('signin')}>
                                {t('I joined with a sign-in before')}
                            </button>
                            {/* The account someone already has, wherever it is, comes here; a new one never merges with it
                                (DESIGN-global-entry-fable.md §D). */}
                            <p data-testid="join-guard-one-account" style={{ ...lede, marginTop: '0.75rem', marginBottom: '0.5rem' }}>
                                {t("Already on BeanPool, on any phone or computer? Don't start a new account here: bring yours, so you have one account everywhere.")}
                            </p>
                        </>
                    )}
                    <button type="button" style={quietButton} onClick={() => backFrom('guard')}>{t('← Back')}</button>
                </>
            );
            break;

        case 'restore':
            body = (
                <>
                    <h3 style={heading}>{t('Bring your account here')}</h3>
                    {/* Every way back ends with this browser holding the key, so a browser that can't hold one hears
                        that here, as the lobby's Join does, instead of "can't reach the community" (review 4109643191). */}
                    {canHoldKey === false ? (
                        <p role="alert" data-testid="restore-too-old" style={{ ...lede, color: 'var(--text-primary)' }}>{keyProblemText}</p>
                    ) : (
                        <>
                            <p style={lede}>{t('Use the sign-in you joined with, the phone app, or your 12 words.')}</p>
                            <button type="button" data-testid="join-restore-signin" style={primaryButton} disabled={canHoldKey === null}
                                onClick={() => onRestore('signin')}>
                                {t('Use my sign-in')}
                            </button>
                            <button type="button" style={secondaryButton} disabled={canHoldKey === null} onClick={() => onRestore('phone')}>
                                {t('Link with my phone')}
                            </button>
                            <button type="button" style={secondaryButton} disabled={canHoldKey === null} onClick={() => onRestore('words')}>
                                {t('Use my 12 words')}
                            </button>
                        </>
                    )}
                    <button type="button" style={quietButton} onClick={() => backFrom('restore')}>{t('← Back')}</button>
                </>
            );
            break;

        case 'name': {
            const trimmed = name.trim();
            body = (
                <>
                    <h3 style={heading}>{t('What should we call you?')}</h3>
                    <p style={lede}>{t('The name people here will see. At least 2 letters.')}</p>
                    <label htmlFor="join-callsign" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
                        {t('Your name')}
                    </label>
                    <input
                        id="join-callsign"
                        data-testid="join-callsign"
                        type="text"
                        value={name}
                        maxLength={MAX_JOIN_CALLSIGN}
                        autoComplete="nickname"
                        placeholder={t('e.g. Alice')}
                        disabled={busy}
                        onChange={(e) => { setName(e.target.value); setNotice(null); }}
                        onKeyDown={(e) => { if (e.key === 'Enter') void chooseName(); }}
                        style={{
                            width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '0.75rem 1rem', borderRadius: '10px',
                            border: '1px solid var(--border-input)', background: 'var(--bg-secondary)',
                            color: 'var(--text-primary)', fontSize: '1rem', fontFamily: 'inherit', outline: 'none',
                            marginBottom: '0.5rem',
                        }}
                    />
                    <p role="status" style={{ fontSize: '0.8rem', minHeight: '1.2em', marginBottom: '0.75rem', textAlign: 'left', color: 'var(--text-muted)' }}>
                        {trimmed.length >= 2 && nameCheck === 'available' && t('✓ Available')}
                        {trimmed.length >= 2 && nameCheck === 'taken' && t("Someone here is already called {name}. You can keep it (we'll add a number) or choose another.", { name: trimmed })}
                    </p>
                    <NoticeLine notice={notice} />
                    <button type="button" data-testid="join-name-next" style={primaryButton} disabled={busy} onClick={() => void chooseName()}>
                        {busy ? t('One moment…') : t('Next →')}
                    </button>
                    <button type="button" style={quietButton} disabled={busy} onClick={() => void startOver()}>
                        {t('← Back')}
                    </button>
                </>
            );
            break;
        }

        case 'providers':
            body = wordsOpen ? (
                // Two ways in, side by side (two-doors design §2.6): 12 words first, the sign-ins below. Neither is the
                // lesser one: each is a full-width choice with one plain line about what it means for getting back in.
                <>
                    <h3 style={heading}>{t('How would you like to join?')}</h3>
                    <p style={{ fontSize: '0.85rem', marginBottom: '1rem' }}>
                        <Sentence text={t('Joining as {name}')} parts={{ name: <strong data-testid="join-as" dir="auto">{callsign}</strong> }} />
                    </p>
                    <NoticeLine notice={notice} />
                    <section data-testid="door-words" aria-labelledby="door-words-title" style={{ marginBottom: '1.25rem' }}>
                        <h4 id="door-words-title" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
                            {t('With 12 secret words')}
                        </h4>
                        <button type="button" data-testid="join-words" style={{ ...primaryButton, marginBottom: '0.5rem' }}
                            disabled={busy || !pending || work.status === 'closed'} onClick={() => pending && void joinByWords(pending)}>
                            {t('Create an account with 12 secret words')}
                        </button>
                        <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem', lineHeight: 1.5, margin: 0 }}>
                            {t('No Google, Apple or Facebook needed. Your 12 words are the only way back in.')}
                        </p>
                        <WordsWorkLine work={work} />
                    </section>
                    <section data-testid="door-sign-in" aria-labelledby="door-sign-in-title">
                        <h4 id="door-sign-in-title" style={{ fontSize: '0.95rem', fontWeight: 700, marginBottom: '0.5rem' }}>{t('Or sign in')}</h4>
                        {nonceProblem ? (
                            <>
                                <p role="alert" data-testid="join-nonce-problem" style={{ ...lede, color: 'var(--text-primary)' }}>{saidWords(nonceProblem)}</p>
                                <button type="button" style={secondaryButton} onClick={() => pending && void fetchNonce(pending)}>{t('Try again')}</button>
                            </>
                        ) : !nonce ? (
                            <p role="status" style={lede}>{t('Getting the sign-ins ready…')}</p>
                        ) : offered.length === 0 ? (
                            <p role="alert" style={lede}>{t('This community has no sign-in a browser can use yet.')}</p>
                        ) : (
                            offered.map((provider) => (
                                <button key={provider} type="button" data-testid={`join-provider-${provider}`} style={secondaryButton}
                                    disabled={busy || !pending} onClick={() => pending && void signIn(pending, provider)}>
                                    {providerLabel(provider)}
                                </button>
                            ))
                        )}
                        {!keepsNoCopies && (
                            <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem', lineHeight: 1.5, margin: 0 }}>
                                {t('Also a way back if you lose this device.')}
                            </p>
                        )}
                        <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem', lineHeight: 1.5, marginTop: '0.5rem' }}>
                            {keepsNoCopies
                                ? t("We keep only a scrambled reference to your sign-in, never your email or name from there. This community keeps no copies of members' accounts, so the sign-in only lets you in: your 12 words are your way back.")
                                : t("We keep only a scrambled reference to your sign-in, never your email or name from there. It also locks a copy of your account, so the sign-in can bring it back. The people who run this community's server can open that copy.")}
                        </p>
                    </section>
                    <button type="button" style={quietButton} onClick={() => { setNotice(null); setScreen({ name: 'name' }); }}>
                        {t('← Change name')}
                    </button>
                </>
            ) : (
                <>
                    <h3 style={heading}>{t("Prove you're a person")}</h3>
                    <p style={lede}>{t('One sign-in, once. After this your 12 words are your account everywhere.')}</p>
                    <p style={{ fontSize: '0.85rem', marginBottom: '1rem' }}>
                        <Sentence text={t('Joining as {name}')} parts={{ name: <strong data-testid="join-as" dir="auto">{callsign}</strong> }} />
                    </p>
                    <NoticeLine notice={notice} />
                    {nonceProblem ? (
                        <>
                            <p role="alert" data-testid="join-nonce-problem" style={{ ...lede, color: 'var(--text-primary)' }}>{saidWords(nonceProblem)}</p>
                            <button type="button" style={secondaryButton} onClick={() => pending && void fetchNonce(pending)}>{t('Try again')}</button>
                        </>
                    ) : !nonce ? (
                        <p role="status" style={lede}>{t('Getting the sign-ins ready…')}</p>
                    ) : offered.length === 0 ? (
                        <p role="alert" style={lede}>{t('This community has no sign-in a browser can use yet.')}</p>
                    ) : (
                        <>
                            <p style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>{t('Sign in with')}</p>
                            {offered.map((provider) => (
                                <button key={provider} type="button" data-testid={`join-provider-${provider}`} style={secondaryButton}
                                    disabled={busy || !pending} onClick={() => pending && void signIn(pending, provider)}>
                                    {providerLabel(provider)}
                                </button>
                            ))}
                        </>
                    )}
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem', lineHeight: 1.5, marginTop: '0.5rem' }}>
                        {keepsNoCopies
                            ? t("Why a sign-in? It stops one person making many accounts. We keep only a scrambled reference to it, never your email or name from there. This community keeps no copies of members' accounts, so the sign-in only lets you in: your 12 words are your way back.")
                            : t("Why a sign-in? It stops one person making many accounts. We keep only a scrambled reference to it, never your email or name from there. It also locks a copy of your account, so this sign-in can bring it back. The people who run this community's server can open that copy.")}
                    </p>
                    <button type="button" style={quietButton} onClick={() => { setNotice(null); setScreen({ name: 'name' }); }}>
                        {t('← Change name')}
                    </button>
                </>
            );
            break;

        case 'joining': {
            // The work the join is waiting for: a sign-in's own, or the 12 words' (design §3.4: the 8-step bar).
            const setting = !screen.setting ? null
                : signInWork ?? (work.status === 'solving' ? { level: work.level, progress: work.progress } : null);
            // A 12-words join waiting for its work, rather than a sign-in's own: the other door is offered beside it.
            const forWords = !!screen.setting && !signInWork;
            body = screen.setting ? (
                <div data-testid="join-setting-up">
                    <p role="status" style={{ ...lede, color: 'var(--text-primary)', fontWeight: 600, marginBottom: '0.75rem' }}>
                        {t('Setting up your account…')}
                    </p>
                    <WorkBar done={setting?.progress?.done ?? 0} />
                    {setting && setting.level >= BUSY_LEVEL && (
                        <p data-testid="join-busy" style={{ ...lede, marginTop: '0.75rem' }}>
                            {forWords
                                ? keyLineWords(busySentence(secondsLeft(setting.level, setting.progress)))
                                : keyLineWords(signInBusySentence(secondsLeft(setting.level, setting.progress)))}
                        </p>
                    )}
                    {forWords && (
                        <button type="button" data-testid="join-setting-back" style={quietButton} onClick={chooseAnotherWay}>
                            {t('← Choose another way')}
                        </button>
                    )}
                </div>
            ) : (
                <p role="status" data-testid="join-joining" style={{ ...lede, color: 'var(--text-primary)', fontWeight: 600 }}>
                    {screen.securing ? t('Securing your account…') : t('Joining as {name}…', { name: callsign })}
                </p>
            );
            break;
        }

        case 'unknown':
            body = screen.checking ? (
                <p role="status" data-testid="join-unknown" style={lede}>{t("We can't tell if that worked. Checking…")}</p>
            ) : (
                <>
                    <p role="alert" data-testid="join-unknown" style={{ ...lede, color: 'var(--text-primary)' }}>
                        {t("We can't tell if that worked, and you're not in yet. Check your connection, then try again.")}
                    </p>
                    <button type="button" style={primaryButton} onClick={() => afterJoin(retryLastJoin)}>{t('Try again')}</button>
                    {/* The same key, kept: if the join did land, the next nonce request answers "already a member". */}
                    <button type="button" style={quietButton} onClick={() => pending && toProviders(pending, null)}>{t('← Choose another way')}</button>
                </>
            );
            break;

        case 'checking':
            // A key with no name yet (a re-key ask left in the slot, WebRekey) is checked without one (#1783 review N8).
            body = screen.checking ? (
                <p role="status" data-testid="join-checking" style={lede}>
                    {callsign ? t("Checking whether you've joined as {name}…", { name: callsign }) : t("Checking whether you've joined…")}
                </p>
            ) : (
                <>
                    <p role="alert" data-testid="join-checking" style={{ ...lede, color: 'var(--text-primary)' }}>
                        {callsign
                            ? t("We can't tell yet whether you joined as {name}. Your account is kept on this device. Check your connection, then try again.", { name: callsign })
                            : t("We can't tell yet whether you joined. Your account is kept on this device. Check your connection, then try again.")}
                    </p>
                    <button type="button" style={primaryButton} onClick={() => afterJoin(checkAgain)}>{t('Try again')}</button>
                    {/* Kept either way: from the lobby, joining again carries on with this same key. Settling only, there is
                        no lobby: the door isn't open, and nothing else here may run until the node has answered. */}
                    {!settleOnly && (
                        <button type="button" style={quietButton} onClick={() => { setNotice(null); setScreen({ name: 'lobby' }); }}>{t('← Back')}</button>
                    )}
                </>
            );
            break;

        case 'held': {
            const minutes = Math.max(1, Math.ceil((screen.until - Date.now()) / 60_000));
            const brought = restored?.callsign.trim() || null;
            const wait = settleOnly
                ? tn(minutes, 'Wait about {n} minute, then check again.', 'Wait about {n} minutes, then check again.')
                : tn(minutes, 'Wait about {n} minute, then check again, or go back and finish joining as {name}.', 'Wait about {n} minutes, then check again, or go back and finish joining as {name}.', { name: callsign });
            body = (
                <>
                    <h3 style={heading}>{screen.canLand ? t('Your earlier join may still go through') : t("Your earlier join didn't go through")}</h3>
                    {screen.canLand ? (
                        <p role="alert" data-testid="join-held" style={{ ...lede, color: 'var(--text-primary)' }}>
                            {twoSentences(t('This browser started joining as {name}, and that join may still go through, so its account is kept here for now.', { name: callsign }), wait)}
                        </p>
                    ) : (
                        <p role="alert" data-testid="join-held" style={{ ...lede, color: 'var(--text-primary)' }}>
                            {brought
                                ? t("The community says {name} isn't a member, and that earlier join can no longer go through. To join as {brought}, this browser has to let go of it first. Or finish joining as {name} instead.", { name: callsign, brought })
                                : t("The community says {name} isn't a member, and that earlier join can no longer go through. To join as the account you brought here, this browser has to let go of it first. Or finish joining as {name} instead.", { name: callsign })}
                        </p>
                    )}
                    {screen.canLand ? (
                        <button type="button" style={primaryButton} onClick={() => afterJoin(checkAgain)}>{t('Check again')}</button>
                    ) : (
                        <button type="button" style={primaryButton} onClick={() => setScreen({ name: 'abandon', until: screen.until })}>
                            {brought ? t('Use {name} instead', { name: brought }) : t('Use the account I brought here')}
                        </button>
                    )}
                    {/* Settling only, the door isn't open: there is no joining again from here, and no lobby to go back to. */}
                    {!settleOnly && (
                        <>
                            <button type="button" style={secondaryButton} onClick={() => pending && resume(pending)}>{t('Finish joining as {name}', { name: callsign })}</button>
                            <button type="button" style={quietButton} onClick={() => { setNotice(null); setScreen({ name: 'lobby' }); }}>{t('← Back')}</button>
                        </>
                    )}
                </>
            );
            break;
        }

        case 'abandon':
            body = (
                <>
                    <h3 style={heading}>{t('Let go of {name}?', { name: callsign })}</h3>
                    <p role="alert" data-testid="join-abandon" style={{ ...lede, color: 'var(--text-primary)' }}>
                        {t("This deletes {name}'s key and its 12 words from this browser for good. The community says it never took that join, so no account there is lost, but this can't be undone.", { name: callsign })}
                    </p>
                    <NoticeLine notice={notice} />
                    <button type="button" data-testid="join-abandon-confirm" disabled={busy} onClick={() => void abandonHeld()}
                        style={{ ...primaryButton, background: 'var(--bp-danger-fill)', color: 'var(--bp-danger-on)' }}>
                        {t('Let go of {name}', { name: callsign })}
                    </button>
                    <button type="button" style={quietButton} disabled={busy}
                        onClick={() => setScreen({ name: 'held', canLand: false, until: screen.until })}>
                        {t('← Keep it')}
                    </button>
                </>
            );
            break;

        case 'unavailable':
            body = (
                <>
                    <p role="alert" data-testid="join-unavailable" style={{ ...lede, color: 'var(--text-primary)' }}>{keyLineWords(screen.message)}</p>
                    <button type="button" style={primaryButton} onClick={() => afterJoin(retryLastJoin)}>{t('Try again')}</button>
                    <button type="button" style={quietButton} onClick={() => pending && toProviders({ ...pending }, null)}>{t('← Choose another way')}</button>
                </>
            );
            break;

        case 'already_joined':
            body = (
                <>
                    <h3 style={heading}>{t("You're already here")}</h3>
                    <p role="alert" data-testid="join-already-joined" style={{ ...lede, color: 'var(--text-primary)' }}>{keyLineWords(screen.message)}</p>
                    <button type="button" data-testid="join-restore-signin" style={primaryButton} onClick={() => onRestore('signin', screen.provider)}>
                        {t('Restore with {provider}', { provider: providerLabel(screen.provider) })}
                    </button>
                    <button type="button" data-testid="join-restore-words" style={secondaryButton} onClick={() => onRestore('words')}>
                        {t('Restore with my 12 words')}
                    </button>
                    <button type="button" data-testid="join-restore-phone" style={secondaryButton} onClick={() => onRestore('phone')}>
                        {t('Link with my phone')}
                    </button>
                    <button type="button" style={quietButton} onClick={() => setScreen({ name: 'lobby' })}>{t('← Back')}</button>
                </>
            );
            break;

        case 'taken': {
            const heldName = screen.held.callsign.trim() || null;
            // This page's key: kept here when a join went with it, and then its 12 words are one tap away.
            const mine = pending?.identity.callsign.trim() || null;
            const words = screen.joined !== 'none' ? pending?.identity.mnemonic ?? null : null;
            // What became of this page's join, what is kept, and how to use it here instead: three sentences, each whole.
            const took = screen.joined === 'member'
                ? (mine ? t('The community took {name} too, so you have two accounts there now.', { name: mine }) : t('The community took that account too, so you have two accounts there now.'))
                : (mine ? t('The join from this page, as {name}, may have gone through too.', { name: mine }) : t('The join from this page may have gone through too.'));
            const kept = mine ? t("{name}'s key is kept on this device. Write down its 12 words to keep it.", { name: mine }) : t('Its key is kept on this device. Write down its 12 words to keep it.');
            const useHere = mine
                ? (heldName
                    ? t('To use {name} here instead, sign out of {held} in Settings, then restore {name} with those words.', { name: mine, held: heldName })
                    : t('To use {name} here instead, sign out of the other account in Settings, then restore {name} with those words.', { name: mine }))
                : (heldName
                    ? t('To use that account here instead, sign out of {held} in Settings, then restore that account with those words.', { held: heldName })
                    : t('To use that account here instead, sign out of the other account in Settings, then restore that account with those words.'));
            body = (
                <>
                    <h3 style={heading}>{t('This browser already has an account')}</h3>
                    <p role="alert" data-testid="join-taken" style={{ ...lede, color: 'var(--text-primary)' }}>
                        {heldName
                            ? t('{name} was saved in this browser from another tab or window while this page was open. A browser holds one account, so it stays as it is.', { name: heldName })
                            : t('An account was saved in this browser from another tab or window while this page was open. A browser holds one account, so it stays as it is.')}
                    </p>
                    {screen.joined === 'none' ? (
                        <p style={lede}>{t('Nothing was sent from this page, so no second account was made.')}</p>
                    ) : (
                        <p style={{ ...lede, color: 'var(--text-primary)' }}>
                            {twoSentences(took, twoSentences(kept, useHere))}
                        </p>
                    )}
                    {words && (
                        <>
                            {/* One button that shows and hides them (review 4108355858): it stays where it is, so focus
                                does too, and the words can be put away again on a shared screen. */}
                            <button type="button" style={secondaryButton} aria-expanded={showWords}
                                aria-controls={showWords ? wordsId : undefined} onClick={() => setShowWords((shown) => !shown)}>
                                {showWords
                                    ? (mine ? t("Hide {name}'s 12 words", { name: mine }) : t('Hide its 12 words'))
                                    : (mine ? t("Show {name}'s 12 words", { name: mine }) : t('Show its 12 words'))}
                            </button>
                            {showWords && (
                                // As the Safety Backup step lays them out: as many columns as whole words fit (one on a
                                // 320px phone at 1.3x text), and a word someone copies onto paper is never broken across lines.
                                // The words are English in every language: the browser's page translation may not rewrite
                                // them (translate="no" + notranslate; #1947 confirmation N-B).
                                <ol id={wordsId} data-testid="join-taken-words" translate="no" className="notranslate" aria-label={mine ? t("{name}'s 12 words", { name: mine }) : t('Its 12 words')} style={{
                                    listStyle: 'none', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 6.5em), 1fr))',
                                    gap: '0.4rem', padding: 0, margin: '0 0 0.75rem', overflowWrap: 'normal',
                                }}>
                                    {words.map((w, i) => (
                                        <li key={i} style={{
                                            background: 'var(--bg-secondary, #1e293b)', borderRadius: 8, padding: '0.5rem 0.4rem',
                                            fontSize: '0.8rem', fontFamily: 'monospace', textAlign: 'center', minWidth: 0,
                                        }}>
                                            <span style={{ color: 'var(--text-muted)', fontSize: '0.65rem' }}>{i + 1}. </span>
                                            <strong>{w}</strong>
                                        </li>
                                    ))}
                                </ol>
                            )}
                        </>
                    )}
                    <button type="button" style={primaryButton} onClick={() => (onExisting ? onExisting(screen.held) : reloadPage())}>
                        {heldName ? t('Open {name}', { name: heldName }) : t('Open it')}
                    </button>
                </>
            );
            break;
        }

        case 'failed':
            body = (
                <>
                    {/* A heading like every other screen's (review 4108355867); the notice under it says what happened. */}
                    <h3 style={heading}>{t('Not finished yet')}</h3>
                    <NoticeLine notice={notice ?? { tone: 'error', text: () => t(JOIN_WORDS.wentWrong) }} />
                    <button type="button" style={primaryButton} onClick={() => reloadPage()}>{t('Reload page')}</button>
                </>
            );
            break;
    }

    return (
        // `data-words-work`: where the 12-words door's work stands, for the browser checks (e2e/app-csp-check.mjs).
        <div data-testid={`join-screen-${screen.name}`} data-words-work={wordsOpen ? work.status : undefined}
            style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            {body}
        </div>
    );
}
