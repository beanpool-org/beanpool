/**
 * A delete that has been asked for, held above every page (review of #3520): once it is asked, it is never out of sight, and
 * its answer is never lost, wherever the member goes. Settings' panel (components/DeleteAccountPanel.tsx) asks; App draws it
 * over the whole app (components/DeleteRunDialog.tsx), "Deleting…" with nothing to press, then what came of it.
 *
 * - One at a time: while one is up, a second delete or a Sign out doesn't start.
 * - It acts on the account it is about, and no other: signed by that one, sent and cleared only while this browser still holds
 *   it (lib/delete-here.ts purgeHere, lib/leave-browser.ts leaveAfterDelete).
 * - This browser is touched only on the community's yes.
 * - Once an ask had no clear answer, only a yes or the delete route's own no settles it (@beanpool/core afterEarlierAsk),
 *   however the member asks again. This tab keeps which are unclear ({@link noteUnclear}).
 * - The browser's Back stays in this page while it is up: the ask puts one step of its own on the history for Back to take,
 *   and a Back puts it on again ({@link holdBack}).
 * - A page loaded again before the answer came (a refresh, a second Back) can't be told the answer: the ask is noted in this tab
 *   (sessionStorage) until there is a clear one, and {@link resumeDelete} says so: no answer, so we can't tell, try again.
 */
import { useSyncExternalStore } from 'react';
import { afterEarlierAsk, deleteUnclear, type DeleteNotDone } from '@beanpool/core';
import { purgeHere, stillAt, type WebDeletePlan } from './delete-here';
import type { AccountHeld, BeanPoolIdentity } from './identity';
import { leaveAfterDelete } from './leave-browser';

/** What came of it, kept as it is and worded as it is drawn, so a change of language redraws it. */
export type DeleteOutcome =
    /** `held`: whose account this browser held by then. Only that one's ('same') was cleared. */
    | { kind: 'deleted'; held: AccountHeld }
    | { kind: 'not-done'; why: DeleteNotDone }
    /** The community deleted the account, and this browser couldn't finish. */
    | { kind: 'deleted-but'; reason: string };

export interface DeleteRun {
    identity: BeanPoolIdentity;
    /** What the panel said the delete does, which the member said yes to. */
    plan: WebDeletePlan;
    /** Null while it is out: asked, and not answered; or answered yes, and this browser not cleared yet. */
    outcome: DeleteOutcome | null;
}

/** We don't know whether it was deleted: asking again is what finds out. */
export const cantTell = (outcome: DeleteOutcome | null) => outcome?.kind === 'not-done' && deleteUnclear(outcome.why);

let current: DeleteRun | null = null;
const listeners = new Set<() => void>();
function set(run: DeleteRun | null): void {
    current = run;
    for (const l of [...listeners]) l();
}

export function useDeleteRun(): DeleteRun | null {
    return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => current, () => null);
}

/** A delete is up: out, or its answer not put away yet. */
export const deleteIsUp = () => current !== null;

/** Settings' Delete my account, at the tap. */
export function askToDelete(identity: BeanPoolIdentity, plan: WebDeletePlan): void {
    if (current) return;
    void send(identity, plan);
}

/** "Try again", where it wasn't done: the same delete, asked again. */
export function tryDeleteAgain(): void {
    if (current?.outcome?.kind === 'not-done') void send(current.identity, current.plan);
}

/** The member puts the answer away. Nothing while it is out, nor once the account has gone (the page loads again by itself). */
export function closeDeleteRun(): void {
    if (!current?.outcome || current.outcome.kind === 'deleted') return;
    noteAsk(null);
    set(null);
    letGoOfBack();
}

async function send(identity: BeanPoolIdentity, plan: WebDeletePlan): Promise<void> {
    const ask = { publicKey: identity.publicKey, plan };
    const earlierUnclear = cantTell(current?.outcome ?? null) || unclearAsks().includes(askName(ask));
    noteAsk(ask);
    noteUnclear(ask, true);
    holdBack();
    set({ identity, plan, outcome: null });
    const outcome = await outcomeOf(identity, plan, earlierUnclear);
    // One that can't tell keeps the note until it is put away: a page being loaded again cancels its own request, and hears that
    // as no answer on its way out.
    if (!cantTell(outcome)) { noteAsk(null); noteUnclear(ask, false); }
    set({ identity, plan, outcome });
    if (outcome.kind === 'deleted') setTimeout(() => window.location.reload(), 1500);
}

async function outcomeOf(identity: BeanPoolIdentity, plan: WebDeletePlan, earlierUnclear: boolean): Promise<DeleteOutcome> {
    // purgeHere says every failure itself; one it didn't foresee is no answer, never a delete, nor a dialog with no way out.
    const answer = await purgeHere(identity, plan).catch(() => ({ kind: 'no-answer' as const }));
    if (answer.kind !== 'deleted') return { kind: 'not-done', why: afterEarlierAsk(answer, earlierUnclear) };
    try {
        return { kind: 'deleted', held: await leaveAfterDelete(identity, plan) };
    } catch (e) {
        return { kind: 'deleted-but', reason: e instanceof Error ? e.message : String(e) };
    }
}

// ── The browser's Back ──────────────────────────────────────────────────────────────────────────────────────────

/** Marks the step this file puts on the browser's history, at the page's own address. */
const STEP = 'bpDeleteUp';
const onOurStep = () => !!(window.history.state as Record<string, unknown> | null)?.[STEP];

/** While a delete is up, the page's place in the history has our step on top, so Back takes that and the page stays. */
export function holdBack(): void {
    try {
        if (!onOurStep()) window.history.pushState({ ...window.history.state, [STEP]: true }, '');
    } catch { /* a browser that refuses it: the note below still says what is known */ }
}

/** The answer is put away: our step comes off again, so the member's next Back is their own. */
function letGoOfBack(): void {
    try {
        if (onOurStep()) window.history.back();
    } catch { /* one Back that goes nowhere */ }
}

// ── A page loaded again before the answer ───────────────────────────────────────────────────────────────────────

const ASKED_KEY = 'bp_delete_asked';
interface Ask { publicKey: string; plan: WebDeletePlan }

function noteAsk(ask: Ask | null): void {
    try {
        if (ask) sessionStorage.setItem(ASKED_KEY, JSON.stringify(ask));
        else sessionStorage.removeItem(ASKED_KEY);
    } catch { /* no storage: only a page loaded again would miss it */ }
}

function notedAsk(): Ask | null {
    try {
        const ask = JSON.parse(sessionStorage.getItem(ASKED_KEY) ?? 'null') as Ask | null;
        return ask && typeof ask.publicKey === 'string' && typeof ask.plan?.here === 'string' ? ask : null;
    } catch {
        return null;
    }
}

// ── The asks with no clear answer yet ───────────────────────────────────────────────────────────────────────────

const UNCLEAR_KEY = 'bp_delete_unclear';
const askName = ({ publicKey, plan }: Ask) => `${publicKey} ${plan.here}`;

function unclearAsks(): string[] {
    try {
        const kept: unknown = JSON.parse(sessionStorage.getItem(UNCLEAR_KEY) ?? '[]');
        return Array.isArray(kept) ? kept : [];
    } catch {
        return [];
    }
}

/**
 * Kept from the moment an ask goes until one is settled: beside the note above, which goes when the member puts the answer away,
 * so Delete my account pressed again still knows. In this tab, as the note is.
 */
function noteUnclear(ask: Ask, unclear: boolean): void {
    try {
        const others = unclearAsks().filter((name) => name !== askName(ask));
        sessionStorage.setItem(UNCLEAR_KEY, JSON.stringify(unclear ? [...others, askName(ask)] : others));
    } catch { /* no storage: Try again still knows, from the answer it is pressed on */ }
}

/**
 * App, once it knows whose account this page holds: a delete asked for in this tab whose answer the page never heard is said
 * as one that didn't answer. Not for another account, nor once the web app talks to another community: only a yes, or the member,
 * moves it.
 */
export function resumeDelete(identity: BeanPoolIdentity): void {
    if (current) return;
    const ask = notedAsk();
    if (!ask) return;
    if (ask.publicKey !== identity.publicKey || !stillAt(ask.plan)) { noteAsk(null); return; }
    holdBack();
    set({ identity, plan: ask.plan, outcome: { kind: 'not-done', why: { kind: 'no-answer' } } });
}

/** Tests only: a page loaded afresh, which holds nothing. The note in this tab stays, as it does for a real load. */
export function resetDeleteRunForTest(): void {
    set(null);
}
