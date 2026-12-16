import React, { useEffect, useId, useState } from 'react';
import { FIRST_TRADE_WORDS as W, NEEDS_COUNT_WORDS as N, giftOwnerWords } from '@beanpool/core';
import type { NodeProfile } from '../../lib/profiles';
import { GATED_LOOK, gatedProps, guardGated } from '../../lib/gated-control';
import { buildAdminHeaders, resolveNodeApiUrl } from '../../lib/node-client';
import type { RolesViewer } from './NodeRolesPanel';
import { nodeCredential } from '../../lib/profiles';
import { t as say, tn, freshProofRefusal, FRESH_PROOF_WORDS } from '../../lib/fresh-proof';
import { isHundredths } from '@beanpool/core';
import { beansText } from '../../lib/beans';

/**
 * People & Safety → "Community health" (community modes slice 6; apps/server engine/community-health.ts).
 *
 * The community's totals, which are public by rule; the two lines that make a confirmed member an exception
 * in a known community (an owner moves them); and who opened the exceptions, when. The exceptions themselves open on an
 * admin's phone, where the names list is: this page never shows a balance of one member, and there is no export. A node
 * older than the panel answers 404, and nothing is shown. How far new members get reads as its own part, for owners and
 * admins, in counts and medians (engine/time-to-first-trade.ts); a node older than that part sends none, and it isn't shown. The
 * Needs asked this month and answered within a week read beside it (engine/needs-this-month.ts): counts only, the answered figure
 * in steps and held back under a few; a node older than that sends none, and it isn't shown.
 *
 * Credit someone gave members (credit unlock FO5, DESIGN-credit-unlock-offer-fable.md §2.9, D4; engine/gift-reminder.ts):
 * four counts, and under them an owner's Remind button, one notice to each member whose credit waits on a first Offer, at
 * most once in 30 days for the whole community. Counts only, before and after: never who. The node decides who may press it
 * (an owner's own key session: never an admin, a token or the assistant); an admin sees the button closed, with why. A node
 * older than this sends neither, and the part isn't shown; where Beans are off it sends null, and it isn't shown.
 *
 * Operator manual text: packages/beanpool-guide/operators/people/running-a-known-community.md.
 */

/**
 * The community's totals as the node sends them (server engine/community-health.ts communityTotals): the four money figures
 * are whole hundredths of a Bean, in `*_c` fields; the rest are counts.
 */
type Totals = { beansInCirculation_c: number; sumOfCredit_c: number; sumOfDebt_c: number; membersInDebit: number; commonsPot_c: number; tradesThisMonth: number; newMembers?: NewMembers | null; needs?: NeedsThisMonth | null; gifts?: GiftCounts | null };
/**
 * Credit someone gave members (server engine/gift-reminder.ts giftCounts): how many hold some, how many of them have shared an
 * Offer (it is theirs to use), how many still wait, and how many shared one but have no Offer up now.
 */
export type GiftCounts = { holding: number; shared: number; waiting: number; openedNoOfferUp: number };
/**
 * The owners' reminder (giftReminderState): how many it would reach now, the last one's date and count (never who), and while
 * that is within `days`, when the next may go.
 */
export type GiftReminder = { days: number; toRemind: number; last: { at: string; count: number } | null; nextAt: string | null };
/** What a press answers, and what a refusal because one went already carries. */
export type GiftReminded = { reminded: { at: string; count: number }; nextAt: string };
export type FirstTradeWindow = { joined: number; firstListing: number; firstTrade: number | null; daysToFirstListing: number | null; daysFromListingToTrade: number | null };
export type NewMembers = { beans: boolean; anyTrades: boolean; minGroup: number; last90Days: FirstTradeWindow; allTime: FirstTradeWindow };
/**
 * Needs asked this month, and how many of them someone other than the asker put in a request on within a week of the Need
 * going up (the first request is the first answer). `answeredWithinWeek` null: held back, or no deals here; never read as 0.
 */
export type NeedsThisMonth = { deals: boolean; minGroup: number; posted: number; answeredWithinWeek: number | null };
type Lines = { debtLinePct: number; quietDays: number };
type LogLine = {
    id: string; actorCallsign: string | null; actor: string; action?: string; subjectCallsign?: string | null;
    /** The automation token that looked under its maker's key (`actor`): its id and name, never its secret. */
    token?: { id: string; name: string } | null;
    at: string;
};

/** Who looked: the admin, and "by token <name>" when a script looked under their key, so it isn't read as theirs. */
export function logWho(l: LogLine): string {
    const who = l.actorCallsign ?? `${l.actor.slice(0, 8)}…`;
    const t = l.token;
    if (!t || typeof t !== 'object' || typeof t.id !== 'string') return who;
    return `${who} by token ${typeof t.name === 'string' && t.name.trim() ? t.name.trim() : t.id}`;
}

/**
 * What a line in the access log says the admin did: opened the exceptions, looked at a member's balance while removing
 * them, or looked at trades and alerts: the disputes, one dispute, the stranded escrows, the alerts that named a member.
 */
export function logDid(l: LogLine): string {
    if (l.action === 'offboard_preview') return `saw ${l.subjectCallsign ? `${l.subjectCallsign}'s` : "a member's"} balance while removing them on`;
    if (l.action === 'offboard_settled') return 'removed a member and saw the balance it settled on';
    if (l.action === 'disputes_listed') return 'opened the disputes list on';
    if (l.action === 'dispute_opened') return 'opened a dispute on';
    if (l.action === 'stranded_escrows_read') return 'opened the escrows a member’s removal left stuck on';
    if (l.action === 'alerts_read') return `read the alerts that named ${l.subjectCallsign ?? 'a member'} on`;
    return 'opened it on';
}
/** When the rule starts here, and a tightened line's date while it waits. Absent from a node older than the rule. */
type Rule = { from: string | null; started: boolean; debtLineFrom: string | null; quietDaysFrom: string | null };
export type Health = { totals: Totals; settings: Lines; known: boolean; rule: Rule | null; giftReminder: GiftReminder | null; log: LogLine[]; tradeLog: LogLine[] };
type Status = { kind: 'saved' | 'error'; text: string };

const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const numOrNull = (v: unknown) => (num(v) ? v as number : null);

function readWindow(v: unknown): FirstTradeWindow | null {
    const w = v as Partial<FirstTradeWindow> | null | undefined;
    if (!w || !num(w.joined) || !num(w.firstListing)) return null;
    return {
        joined: w.joined!, firstListing: w.firstListing!, firstTrade: numOrNull(w.firstTrade),
        daysToFirstListing: numOrNull(w.daysToFirstListing), daysFromListingToTrade: numOrNull(w.daysFromListingToTrade),
    };
}

/** How far new members get, or null on a node older than it. Whatever isn't a number reads as held back, never as 0. */
export function readNewMembers(v: unknown): NewMembers | null {
    const o = v as Partial<NewMembers> | null | undefined;
    const last90Days = readWindow(o?.last90Days);
    const allTime = readWindow(o?.allTime);
    if (!o || !last90Days || !allTime || typeof o.beans !== 'boolean') return null;
    return { beans: o.beans, anyTrades: o.anyTrades === true, minGroup: num(o.minGroup) ? o.minGroup! : 5, last90Days, allTime };
}

/** The month's Needs, or null on a node older than it. An answered figure that isn't a number reads as held back, never as 0. */
export function readNeeds(v: unknown): NeedsThisMonth | null {
    const o = v as Partial<NeedsThisMonth> | null | undefined;
    if (!o || !num(o.posted) || typeof o.deals !== 'boolean') return null;
    return { deals: o.deals, minGroup: num(o.minGroup) ? o.minGroup! : 5, posted: o.posted!, answeredWithinWeek: numOrNull(o.answeredWithinWeek) };
}

const count = (v: unknown) => num(v) && Number.isInteger(v) && (v as number) >= 0;
const isTime = (x: unknown): x is string => typeof x === 'string' && Number.isFinite(Date.parse(x));

/** The four counts, or null: a node older than them, Beans off, or anything that isn't four whole counts. */
export function readGiftCounts(v: unknown): GiftCounts | null {
    const o = v as Partial<GiftCounts> | null | undefined;
    if (!o || !count(o.holding) || !count(o.shared) || !count(o.waiting) || !count(o.openedNoOfferUp)) return null;
    return { holding: o.holding!, shared: o.shared!, waiting: o.waiting!, openedNoOfferUp: o.openedNoOfferUp! };
}

/** The reminder's state, or null on a node older than it (or Beans off). */
export function readGiftReminder(v: unknown): GiftReminder | null {
    const o = v as Partial<GiftReminder> | null | undefined;
    if (!o || !count(o.toRemind) || !count(o.days) || !(o.days! > 0)) return null;
    const l = o.last as Partial<{ at: string; count: number }> | null | undefined;
    const last = l && isTime(l.at) && count(l.count) ? { at: l.at, count: l.count! } : null;
    return { days: o.days!, toRemind: o.toRemind!, last, nextAt: isTime(o.nextAt) ? o.nextAt : null };
}

/** A press's answer (or a refusal that says one went already): when, how many, and from when the next may go. */
export function readGiftReminded(v: unknown): GiftReminded | null {
    const o = v as Partial<GiftReminded> | null | undefined;
    const r = o?.reminded as Partial<{ at: string; count: number }> | undefined;
    if (!o || !r || !isTime(r.at) || !count(r.count) || !isTime(o.nextAt)) return null;
    return { reminded: { at: r.at, count: r.count! }, nextAt: o.nextAt };
}

function readRule(v: unknown): Rule | null {
    const r = v as Partial<Rule> | null | undefined;
    if (!r || typeof r.started !== 'boolean') return null;
    const when = (x: unknown) => (typeof x === 'string' && Number.isFinite(Date.parse(x)) ? x : null);
    return { from: when(r.from), started: r.started, debtLineFrom: when(r.debtLineFrom), quietDaysFrom: when(r.quietDaysFrom) };
}

/** "16 November": the day a line or the rule applies from. */
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'long' });

export function readHealth(v: unknown): Health | null {
    const o = v as Partial<Health> | null;
    const t = o?.totals as Partial<Totals> | undefined;
    const s = o?.settings as Partial<Lines> | undefined;
    if (!o || !t || !s || !isHundredths(t.sumOfCredit_c) || !isHundredths(t.sumOfDebt_c) || !num(t.membersInDebit) || !num(s.debtLinePct) || !num(s.quietDays)) return null;
    return {
        totals: {
            beansInCirculation_c: isHundredths(t.beansInCirculation_c) ? t.beansInCirculation_c : 0, sumOfCredit_c: t.sumOfCredit_c, sumOfDebt_c: t.sumOfDebt_c,
            membersInDebit: t.membersInDebit!, commonsPot_c: isHundredths(t.commonsPot_c) ? t.commonsPot_c : 0, tradesThisMonth: num(t.tradesThisMonth) ? t.tradesThisMonth! : 0,
            newMembers: readNewMembers(t.newMembers),
            needs: readNeeds(t.needs),
            gifts: readGiftCounts(t.gifts),
        },
        settings: { debtLinePct: s.debtLinePct!, quietDays: s.quietDays! },
        known: o.known === true,
        rule: readRule(o.rule),
        giftReminder: readGiftReminder(o.giftReminder),
        log: Array.isArray(o.log) ? o.log.filter((l): l is LogLine => !!l && typeof (l as LogLine).at === 'string') : [],
        tradeLog: Array.isArray(o.tradeLog) ? o.tradeLog.filter((l): l is LogLine => !!l && typeof (l as LogLine).at === 'string') : [],
    };
}

/** Whole hundredths in words: 4925 → "49.25 Beans" (never rounded to a whole Bean). */
const beans = (c: number) => beansText(c);

const waited = (days: number | null) => (days === null ? say(W.heldBack) : days === 0 ? say(W.underADay) : tn(days, W.days.one, W.days.other));

/** One window's rows. With no Beans there are no trade rows at all, so no zero can read as a measure. */
export function firstTradeRows(w: FirstTradeWindow, n: NewMembers): Array<[string, string]> {
    const rows: Array<[string, string]> = [
        [say(W.joined), w.joined.toLocaleString('en')],
        [say(W.firstListing), w.firstListing.toLocaleString('en')],
        [say(W.toListing), waited(w.daysToFirstListing)],
    ];
    if (!n.beans) return rows;
    const noTrades = say(W.noTrades);
    rows.push(
        [say(W.firstTrade), !n.anyTrades ? noTrades : w.firstTrade === null ? say(W.heldBack) : say(W.atLeast, { n: w.firstTrade })],
        [say(W.listingToTrade), !n.anyTrades ? noTrades : waited(w.daysFromListingToTrade)],
    );
    return rows;
}

/** The Needs block's rows. With no deals there is no answered row at all, so no zero can read as "nobody helps". */
export function needsRows(n: NeedsThisMonth): Array<[string, string]> {
    const rows: Array<[string, string]> = [[say(N.posted), n.posted.toLocaleString('en')]];
    // 0 only where nothing was asked at all (the node never sends a 0 for a figure it holds back).
    if (n.deals) rows.push([say(N.answered), n.answeredWithinWeek === null ? say(W.heldBack) : n.answeredWithinWeek === 0 ? '0' : say(W.atLeast, { n: n.answeredWithinWeek })]);
    return rows;
}

/** The four counts' rows. */
export function giftRows(g: GiftCounts): Array<[string, string]> {
    return [
        [say('Hold credit someone gave them'), g.holding.toLocaleString('en')],
        [say('Shared a first Offer'), g.shared.toLocaleString('en')],
        [say('Still waiting'), g.waiting.toLocaleString('en')],
        [say('Opened, with no Offer up now'), g.openedNoOfferUp.toLocaleString('en')],
    ];
}

/**
 * Credit someone gave members: the four counts, and the owners' reminder under them. While the last reminder is within its 30
 * days: when it went, how many, and from when the next may go. Otherwise, with someone waiting: how many, how many a reminder
 * would reach when that is fewer (anyone given credit in the last 30 days was told then), and the button while it would reach
 * anyone. `blocked`: not an owner (the node refuses anyway); the button stays, closed, with why beside it.
 */
function GiftSection({ counts, reminder, blocked, activeNode, onReminded }: {
    counts: GiftCounts; reminder: GiftReminder | null; blocked: boolean; activeNode: NodeProfile; onReminded: (done: GiftReminded) => void;
}) {
    const ids = useId();
    const ownerOnlyId = `${ids}-gift-owner-only`;
    const [sending, setSending] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const recent = reminder?.last && reminder.nextAt ? { last: reminder.last, nextAt: reminder.nextAt } : null;
    const canSend = !!reminder && !recent && reminder.toRemind > 0;

    const remind = async () => {
        if (blocked || sending || !canSend) return;
        setSending(true);
        setProblem(null);
        try {
            const res = await fetch(resolveNodeApiUrl(activeNode.url, '/api/local/admin/community-health/remind'), {
                method: 'POST',
                headers: buildAdminHeaders(nodeCredential(activeNode)),
                body: '{}',
            });
            const body = await res.json().catch(() => ({})) as Record<string, unknown>;
            // Sent, or refused because another owner sent one meanwhile: either way the answer says when, and how many.
            const done = readGiftReminded(body);
            if (done) onReminded(done);
            if (done) return;
            const fresh = freshProofRefusal(res.status, body);
            const freshWords = fresh ? (fresh.kind === 'phone' ? say(FRESH_PROOF_WORDS.phone) : say(FRESH_PROOF_WORDS.stepUp)) : null;
            setProblem(freshWords ?? (typeof body.error === 'string' && body.error.trim() ? body.error : say('Not sent: the node refused.')));
        } catch {
            setProblem(say('Not sent: the node could not be reached.'));
        } finally {
            setSending(false);
        }
    };

    return (
        <div data-testid="gift-counts" className="space-y-2">
            <h4 className="text-sm font-bold text-white m-0 break-words">{say('Credit members were given')}</h4>
            <p className="text-xs text-nature-400 m-0 leading-relaxed break-words">
                {say('Credit a person or the community gave a member opens once that member shares a first Offer. Counts only: no names.')}
            </p>
            <dl className="grid gap-2 sm:grid-cols-2 m-0">
                {giftRows(counts).map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-nature-800 bg-nature-950 p-3 min-w-0">
                        <dt className="text-xs text-nature-400 break-words">{label}</dt>
                        <dd className="m-0 text-sm font-bold text-white break-words">{value}</dd>
                    </div>
                ))}
            </dl>
            {recent && (
                <p data-testid="gift-reminded" role="status" className="text-xs text-emerald-300 m-0 leading-relaxed break-words">
                    {giftOwnerWords.reminded(recent.last.count, dayOf(recent.last.at), dayOf(recent.nextAt))}
                </p>
            )}
            {reminder && !recent && counts.waiting > 0 && (
                <div className="space-y-2">
                    <p data-testid="gift-waiting" className="text-xs text-nature-300 m-0 leading-relaxed break-words">{giftOwnerWords.waiting(counts.waiting)}</p>
                    {reminder.toRemind < counts.waiting && (
                        <p data-testid="gift-reach" className="text-xs text-nature-400 m-0 leading-relaxed break-words">
                            {tn(reminder.toRemind,
                                'A reminder would reach {n} person: anyone given credit in the last {days} days was told then.',
                                'A reminder would reach {n} people: anyone given credit in the last {days} days was told then.',
                                { days: reminder.days })}
                        </p>
                    )}
                    {canSend && (
                        <div className="flex flex-wrap items-center gap-3">
                            <button
                                type="button"
                                data-testid="gift-remind"
                                {...gatedProps(blocked, ownerOnlyId)}
                                onClick={guardGated(blocked, () => { void remind(); })}
                                disabled={!blocked && sending}
                                aria-busy={sending}
                                className={`min-h-[48px] px-5 rounded-xl bg-bp-cta-fill hover:bg-bp-cta-hover text-bp-cta-on text-xs font-bold transition-all disabled:opacity-50 ${blocked ? GATED_LOOK : ''}`}
                            >
                                {giftOwnerWords.remind()}
                            </button>
                            {blocked && (
                                <p id={ownerOnlyId} className="text-xs text-nature-400 m-0 leading-relaxed break-words">
                                    {say('Only an owner of this community can send a reminder.')}
                                </p>
                            )}
                        </div>
                    )}
                </div>
            )}
            {problem && <p role="alert" className="text-xs text-red-300 m-0 break-words">{problem}</p>}
        </div>
    );
}

function NeedsSection({ data }: { data: NeedsThisMonth }) {
    return (
        <div data-testid="needs-this-month" className="space-y-2">
            <h4 className="text-sm font-bold text-white m-0 break-words">{say(N.title)}</h4>
            <dl className="grid gap-2 sm:grid-cols-2 m-0">
                {needsRows(data).map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-nature-800 bg-nature-950 p-3 min-w-0">
                        <dt className="text-xs text-nature-400 break-words">{label}</dt>
                        <dd className="m-0 text-sm font-bold text-white break-words">{value}</dd>
                    </div>
                ))}
            </dl>
            {data.deals && <p className="text-xs text-nature-400 m-0 leading-relaxed break-words">{say(N.definition)}</p>}
            {data.deals && <p className="text-xs text-nature-400 m-0 leading-relaxed break-words">{say(N.steps, { n: data.minGroup })}</p>}
        </div>
    );
}

function FirstTradeSection({ data }: { data: NewMembers }) {
    const windows: Array<[string, string, FirstTradeWindow]> = [
        ['first-trade-90-days', say(W.last90Days), data.last90Days],
        ['first-trade-all-time', say(W.allTime), data.allTime],
    ];
    return (
        <div data-testid="first-trade" className="space-y-2">
            <h4 className="text-sm font-bold text-white m-0 break-words">{say(W.title)}</h4>
            <p className="text-xs text-nature-400 m-0 leading-relaxed break-words">{say(W.intro)}</p>
            <div className="grid gap-3 sm:grid-cols-2">
                {windows.map(([testId, heading, w]) => (
                    <section key={testId} aria-label={heading} data-testid={testId} className="rounded-xl border border-nature-800 bg-nature-950 p-3 min-w-0 space-y-2">
                        <h5 className="text-xs font-bold text-nature-300 m-0 break-words">{heading}</h5>
                        <dl className="m-0 space-y-2">
                            {firstTradeRows(w, data).map(([label, value]) => (
                                <div key={label} className="min-w-0">
                                    <dt className="text-xs text-nature-400 break-words">{label}</dt>
                                    <dd className="m-0 text-sm font-bold text-white break-words">{value}</dd>
                                </div>
                            ))}
                        </dl>
                    </section>
                ))}
            </div>
            {!data.beans && <p data-testid="first-trade-no-beans" className="text-xs text-nature-300 m-0 leading-relaxed break-words">{say(W.beansOff)}</p>}
            <p className="text-xs text-nature-400 m-0 leading-relaxed break-words">{say(W.typical)}</p>
            <p className="text-xs text-nature-400 m-0 leading-relaxed break-words">{say(W.smallGroup, { n: data.minGroup })}</p>
            {data.beans && <p className="text-xs text-nature-400 m-0 leading-relaxed break-words">{say(W.listedFirst)}</p>}
            {data.beans && <p className="text-xs text-nature-400 m-0 leading-relaxed break-words">{say(W.steps, { n: data.minGroup })}</p>}
        </div>
    );
}

export function CommunityHealthPanel({ activeNode, viewer }: { activeNode: NodeProfile; viewer: RolesViewer }) {
    const [health, setHealth] = useState<Health | null>(null);
    const [loading, setLoading] = useState(true);
    const [pct, setPct] = useState('');
    const [days, setDays] = useState('');
    const [saving, setSaving] = useState(false);
    const [status, setStatus] = useState<Status | null>(null);
    const ids = useId();
    const ownerOnlyId = `${ids}-owner-only`;
    const blocked = !(viewer.kind === 'token' || viewer.role === 'owner');

    useEffect(() => {
        let mounted = true;
        setHealth(null);
        setLoading(true);
        setStatus(null);
        (async () => {
            try {
                const res = await fetch(resolveNodeApiUrl(activeNode.url, '/api/local/admin/community-health'), {
                    headers: buildAdminHeaders(nodeCredential(activeNode)),
                }).catch(() => null);
                if (!res || !res.ok) return;
                const h = readHealth(await res.json().catch(() => null));
                if (!mounted || !h) return;
                setHealth(h);
                setPct(String(h.settings.debtLinePct));
                setDays(String(h.settings.quietDays));
            } finally {
                if (mounted) setLoading(false);
            }
        })();
        return () => { mounted = false; };
    }, [activeNode.url, activeNode.id]);

    if (loading && !health) {
        return (
            <div data-testid="community-health-loading" className="bg-nature-900/90 border border-nature-800 rounded-2xl p-4 sm:p-6 shadow-xl flex items-center gap-3 text-xs text-nature-400">
                <span className="animate-spin text-base">🔄</span>
                <span>Loading community health…</span>
            </div>
        );
    }

    if (!health) return null;

    const pctN = /^\d{1,3}$/.test(pct) ? Number(pct) : NaN;
    const daysN = /^\d{1,4}$/.test(days) ? Number(days) : NaN;
    const problem = !(pctN >= 1 && pctN <= 100) ? 'The debt line is a whole percentage, from 1 to 100.'
        : !(daysN >= 7 && daysN <= 3650) ? 'The days without a sale are a whole number from 7 to 3,650.' : null;
    const changed = pctN !== health.settings.debtLinePct || daysN !== health.settings.quietDays;

    const save = async () => {
        if (blocked || problem || !changed) return;
        setSaving(true);
        setStatus(null);
        try {
            const res = await fetch(resolveNodeApiUrl(activeNode.url, '/api/local/admin/community-health'), {
                method: 'POST',
                headers: buildAdminHeaders(nodeCredential(activeNode)),
                body: JSON.stringify({ debtLinePct: pctN, quietDays: daysN }),
            });
            const body = await res.json().catch(() => ({})) as { error?: unknown; debtLinePct?: unknown; quietDays?: unknown };
            if (res.ok && num(body.debtLinePct) && num(body.quietDays)) {
                setHealth({ ...health, settings: { debtLinePct: body.debtLinePct as number, quietDays: body.quietDays as number } });
                setStatus({ kind: 'saved', text: 'Saved. A looser line applies now; a tighter one reaches members 14 days from now.' });
                // The answer has the lines, not their dates: "applies from" comes from a fresh read.
                const again = await fetch(resolveNodeApiUrl(activeNode.url, '/api/local/admin/community-health'), {
                    headers: buildAdminHeaders(nodeCredential(activeNode)),
                }).catch(() => null);
                const fresh = again?.ok ? readHealth(await again.json().catch(() => null)) : null;
                if (fresh) setHealth(fresh);
            } else {
                setStatus({
                    kind: 'error',
                    text: typeof body.error === 'string' && body.error.trim() ? body.error : 'Not saved: the node refused.',
                });
            }
        } catch (err: unknown) {
            setStatus({ kind: 'error', text: err instanceof Error && err.message ? err.message : 'Not saved: the node could not be reached.' });
        } finally {
            setSaving(false);
        }
    };

    const t = health.totals;
    const noBeans = t.newMembers?.beans === false;
    const rows: Array<[string, string]> = [
        ['Beans in circulation', beans(t.beansInCirculation_c)],
        ['Credit held (all balances above 0)', beans(t.sumOfCredit_c)],
        ['Debt owed (all balances below 0)', beans(t.sumOfDebt_c)],
        ['Members in debit', t.membersInDebit.toLocaleString('en')],
        ['Commons pot', beans(t.commonsPot_c)],
        // No Beans, no trades: a 0 here would read as a measure (the part below says why there is none).
        ...(noBeans ? [] : [['Trades this month', t.tradesThisMonth.toLocaleString('en')] as [string, string]]),
    ];
    const input = `w-full min-h-[48px] rounded-xl border border-nature-800 bg-nature-950 px-3 text-sm text-white ${blocked ? GATED_LOOK : ''}`;
    return (
        <section aria-labelledby={`${ids}-title`} data-testid="community-health-panel" className="bg-nature-900/90 border border-nature-800 rounded-2xl p-4 sm:p-6 space-y-4 shadow-xl">
            <div>
                <h3 id={`${ids}-title`} className="text-base font-bold text-white m-0 break-words">🌱 Community health</h3>
                <p className="text-xs text-nature-400 m-0 mt-1 leading-relaxed break-words">
                    The whole community&apos;s totals: any member may know these. Nobody&apos;s own balance or trades are shown here.
                </p>
            </div>

            <dl className="grid gap-2 sm:grid-cols-2 m-0">
                {rows.map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-nature-800 bg-nature-950 p-3 min-w-0">
                        <dt className="text-xs text-nature-400 break-words">{label}</dt>
                        <dd className="m-0 text-sm font-bold text-white break-words">{value}</dd>
                    </div>
                ))}
            </dl>

            {t.newMembers && <FirstTradeSection data={t.newMembers} />}
            {t.needs && <NeedsSection data={t.needs} />}
            {t.gifts && (
                <GiftSection counts={t.gifts} reminder={health.giftReminder} blocked={blocked} activeNode={activeNode}
                    onReminded={(done) => setHealth((h) => (h && h.giftReminder
                        ? { ...h, giftReminder: { ...h.giftReminder, last: done.reminded, nextAt: done.nextAt } } : h))} />
            )}

            <div className="space-y-2">
                <h4 className="text-sm font-bold text-white m-0 break-words">When admins may see a member&apos;s balance</h4>
                <p className="text-xs text-nature-400 m-0 leading-relaxed break-words">
                    {health.known
                        ? 'In this known community, a confirmed member shows on an admin\'s phone if they pass either line. Admins never see anyone\'s trades. Every time an admin opens that list, it is written below.'
                        : 'Only a community that confirms its members has these exceptions. Until confirmation is on, nobody\'s balance is shown to an admin.'}
                </p>
                {health.known && health.rule && !health.rule.started && health.rule.from && (
                    <p data-testid="health-rule-starts" className="text-xs text-nature-300 m-0 leading-relaxed break-words">
                        The rule starts on {dayOf(health.rule.from)}. Until then, only members confirmed since the notice began are listed.
                    </p>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                    <label htmlFor={`${ids}-pct`} className="block min-w-0">
                        <span className="block text-xs font-bold text-nature-300 mb-1">Past this % of their credit line</span>
                        <input id={`${ids}-pct`} inputMode="numeric" value={pct} readOnly={blocked}
                            onChange={(e) => { setPct(e.target.value.trim()); setStatus(null); }} className={input} />
                        {health.rule?.debtLineFrom && <span data-testid="health-debt-line-from" className="block text-xs text-nature-300 mt-1 break-words">Applies from {dayOf(health.rule.debtLineFrom)}</span>}
                    </label>
                    <label htmlFor={`${ids}-days`} className="block min-w-0">
                        <span className="block text-xs font-bold text-nature-300 mb-1">In debit with no sale for (days)</span>
                        <input id={`${ids}-days`} inputMode="numeric" value={days} readOnly={blocked}
                            onChange={(e) => { setDays(e.target.value.trim()); setStatus(null); }} className={input} />
                        {health.rule?.quietDaysFrom && <span data-testid="health-quiet-days-from" className="block text-xs text-nature-300 mt-1 break-words">Applies from {dayOf(health.rule.quietDaysFrom)}</span>}
                    </label>
                </div>
                {problem && !blocked && <p role="alert" className="text-xs text-amber-200 m-0 break-words">{problem}</p>}
                {blocked && (
                    <p id={ownerOnlyId} className="text-xs text-nature-400 m-0 leading-relaxed break-words">
                        Only an owner of this community can change these lines.
                    </p>
                )}
                <div className="flex flex-wrap items-center gap-3">
                    <button
                        type="button"
                        {...gatedProps(blocked, ownerOnlyId)}
                        onClick={guardGated(blocked, () => { void save(); })}
                        disabled={!blocked && (saving || !!problem || !changed)}
                        aria-busy={saving}
                        className={`min-h-[48px] px-5 rounded-xl bg-bp-cta-fill hover:bg-bp-cta-hover text-bp-cta-on text-xs font-bold transition-all disabled:opacity-50 ${blocked ? GATED_LOOK : ''}`}
                    >
                        {saving ? 'Saving…' : 'Save the lines'}
                    </button>
                    {status && (
                        <p role={status.kind === 'error' ? 'alert' : 'status'} className={`text-xs m-0 break-words ${status.kind === 'error' ? 'text-red-300' : 'text-emerald-300'}`}>
                            {status.text}
                        </p>
                    )}
                </div>
            </div>

            <div className="space-y-2">
                <h4 className="text-sm font-bold text-white m-0 break-words">Who looked at a member&apos;s balance</h4>
                {health.log.length === 0 ? (
                    <p data-testid="health-log-empty" className="text-xs text-nature-400 m-0 break-words">Nobody has opened it.</p>
                ) : (
                    <ul data-testid="health-log" className="m-0 p-0 list-none space-y-1">
                        {health.log.map((l) => (
                            <li key={l.id} className="text-xs text-nature-300 break-words">
                                <span className="font-bold text-white">{logWho(l)}</span> {logDid(l)} {new Date(l.at).toLocaleString()}
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {/* The looks at trades and alerts: a list of their own, so they can't push a balance look out of the one above. */}
            <div className="space-y-2">
                <h4 className="text-sm font-bold text-white m-0 break-words">Who looked at trades and alerts</h4>
                {health.tradeLog.length === 0 ? (
                    <p data-testid="health-trade-log-empty" className="text-xs text-nature-400 m-0 break-words">Nobody has looked.</p>
                ) : (
                    <ul data-testid="health-trade-log" className="m-0 p-0 list-none space-y-1">
                        {health.tradeLog.map((l) => (
                            <li key={l.id} className="text-xs text-nature-300 break-words">
                                <span className="font-bold text-white">{logWho(l)}</span> {logDid(l)} {new Date(l.at).toLocaleString()}
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </section>
    );
}
