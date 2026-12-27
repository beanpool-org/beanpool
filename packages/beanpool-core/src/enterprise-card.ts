/**
 * What an enterprise's or project's card on the Commons says, once, for the phone and the web app
 * (scratch/fable-design/DESIGN-looks-colour-roles-2612-fable.md §4.3; Marty, 27 Dec 2026: every one of the design's picks).
 *
 * - {@link enterpriseCardView}: the small card's badges and lines, in the order both apps draw them. A screen draws them
 *   and adds no words of its own but the enterprise's name.
 * - {@link enterpriseRowLine}: the one line under a kept enterprise's name in "Yours".
 * - {@link sortCommonsEnterprises}: the one order of the list.
 * - {@link commonsFindEmpty}: the one empty card under the Find list.
 * - {@link openPollCount}: what Decide's door to the Market's polls counts.
 *
 * A small card says what is different about this one: a balance of zero is not written on it (the enterprise's own page
 * always writes it). Every figure is whole hundredths of a Bean (`*_c`), and amounts are written by money-words.ts.
 * Nothing here is shown to anyone the node did not send the row to. Pure: no I/O, no Node built-ins.
 */
import { formatCount, t, tn, word, type WordKey } from './words.js';
import { formatHundredths, isHundredths } from './hundredths.js';
import { deadlineDaysRemaining, takesPledges } from './enterprise-pledge.js';
import { beansAmount, signedBeans } from './money-words.js';

/** A row of the node's /api/treasuries, as far as a card reads it. */
export interface EnterpriseCardInput {
    balance_c?: number | null;
    liveOffers?: number | null;
    earnedSurplus_c?: number | null;
    purpose?: string | null;
    goalAmount_c?: number | null;
    currentAmount_c?: number | null;
    deadlineAt?: string | null;
    lifecycle?: string | null;
    status?: string | null;
    paused?: boolean | null;
    keepers?: ReadonlyArray<unknown> | null;
}

export type EnterpriseBadgeId = 'paused' | 'winding_up' | 'closed' | 'funded' | 'project' | 'enterprise';
export interface EnterpriseCardBadge { id: EnterpriseBadgeId; text: string }

/** In the order a card draws them; `progress` (the bar) sits between `raised` and `deadline`. */
export type EnterpriseLineId = 'meta' | 'purpose' | 'owe' | 'surplus' | 'balance' | 'deficit' | 'raised' | 'deadline' | 'pledge';

export type EnterpriseLineTone = 'plain' | 'muted' | 'good' | 'warning' | 'danger';

export interface EnterpriseCardLine {
    id: EnterpriseLineId;
    text: string;
    tone: EnterpriseLineTone;
    /** The balance row's left side; `text` is its amount. */
    label?: string;
}

export interface EnterpriseCardView {
    badges: EnterpriseCardBadge[];
    lines: EnterpriseCardLine[];
    /** How far to its goal, 0 to 100; null where there is no goal. */
    progress: number | null;
    funded: boolean;
    project: boolean;
}

/** A goal in Beans, or a bounded lifecycle, makes a project. */
export function isEnterpriseProject(e: { lifecycle?: string | null; goalAmount_c?: number | null }): boolean {
    return e.lifecycle === 'bounded' || (e.goalAmount_c != null && e.goalAmount_c > 0);
}

/** The list's one order: projects first (a goal to reach), then the most live offers; ties as the node sent them. */
export function sortCommonsEnterprises<E extends { lifecycle?: string | null; goalAmount_c?: number | null; liveOffers?: number | null }>(
    enterprises: ReadonlyArray<E>,
): E[] {
    return [...enterprises].sort((a, b) =>
        Number(isEnterpriseProject(b)) - Number(isEnterpriseProject(a)) || (b.liveOffers || 0) - (a.liveOffers || 0));
}

/** The goal (null without one), what is raised toward it, and whether it is reached. */
export function enterpriseRaised(e: EnterpriseCardInput): { goal_c: number | null; raised_c: number; funded: boolean } {
    const goal_c = isHundredths(e.goalAmount_c) && e.goalAmount_c > 0 ? e.goalAmount_c : null;
    const raised_c = isHundredths(e.currentAmount_c)
        ? e.currentAmount_c
        : Math.max(0, isHundredths(e.balance_c) ? e.balance_c : 0);
    const funded = goal_c !== null && (raised_c >= goal_c || e.status === 'funded' || e.status === 'completed');
    return { goal_c, raised_c, funded };
}

function deadlineWords(deadline: string | null | undefined, now: number): { text: string; expired: boolean } | null {
    if (!deadline) return null;
    const days = deadlineDaysRemaining(deadline, now);
    if (days < 0) return { text: t('Expired'), expired: true };
    if (days === 0) return { text: t('Ends today'), expired: false };
    return { text: tn(days, '{n} day left', '{n} days left'), expired: false };
}

const offersWords = (n: number): string => tn(n, '{n} live offer', '{n} live offers');

const raisedWords = (raised_c: number, goal_c: number): string =>
    t('{amount} raised of {goal}', { amount: formatHundredths(raised_c), goal: beansAmount(goal_c) });

/** The "owe" sentence (docs/the-commons.md §2.2): only when something is owed, one way or the other. */
function oweWords(balance_c: number): string {
    const owed = Math.abs(balance_c);
    const n = { n: formatHundredths(owed) };
    return balance_c > 0
        ? tn(owed / 100, 'We owe them {n} Bean of work', 'We owe them {n} Beans of work', n)
        : tn(owed / 100, 'They owe us {n} Bean of work', 'They owe us {n} Beans of work', n);
}

export function enterpriseCardView(e: EnterpriseCardInput, now: number = Date.now()): EnterpriseCardView {
    const { goal_c, raised_c, funded } = enterpriseRaised(e);
    const project = isEnterpriseProject(e);

    const badges: EnterpriseCardBadge[] = [];
    if (e.status === 'completed') badges.push({ id: 'closed', text: t('CLOSED') });
    else if (e.status === 'winding_up') badges.push({ id: 'winding_up', text: t('⏳ WINDING UP') });
    else if (e.paused) badges.push({ id: 'paused', text: t('⏸️ PAUSED') });
    // A state badge takes the kind's place ("WINDING UP" beside "ENTERPRISE" read as a contradiction, and the two wrap at
    // 320 wide); "FUNDED" stays, because "Closed · Funded" is news.
    if (funded) badges.push({ id: 'funded', text: t('🎉 FUNDED') });
    else if (badges.length === 0) {
        badges.push(project ? { id: 'project', text: t('🌱 PROJECT') } : { id: 'enterprise', text: t('🏛️ ENTERPRISE') });
    }

    const lines: EnterpriseCardLine[] = [];
    const add = (id: EnterpriseLineId, text: string, tone: EnterpriseLineTone = 'plain', label?: string) =>
        lines.push(label ? { id, text, tone, label } : { id, text, tone });

    const state = e.status === 'completed'
        ? t('Completed · Closed')
        : e.status === 'winding_up'
            ? t('Winding up')
            : e.paused
                ? t('Paused for season')
                : offersWords(e.liveOffers ?? 0);
    const keepers = e.keepers?.length ?? 0;
    add('meta', [state, keepers > 0 ? tn(keepers, '{n} keeper', '{n} keepers') : null].filter(Boolean).join(' · '), 'muted');
    add('purpose', e.purpose || t('No stated purpose yet.'), e.purpose ? 'plain' : 'muted');

    const balance_c = isHundredths(e.balance_c) ? e.balance_c : null;
    if (balance_c !== null && balance_c !== 0) add('owe', oweWords(balance_c), 'muted');
    if (isHundredths(e.earnedSurplus_c) && e.earnedSurplus_c > 0) {
        add('surplus', t('Earned Surplus: {amount}', { amount: beansAmount(e.earnedSurplus_c) }), 'good');
    }
    // Zero is left off the small card. A balance that isn't a figure reads "—", never as nothing.
    if (balance_c !== 0) {
        add('balance', balance_c === null ? '—' : signedBeans(balance_c), balance_c !== null && balance_c < 0 ? 'warning' : 'good', t('Balance'));
    }
    if (balance_c !== null && balance_c < 0) add('deficit', t('in deficit (keepers eat last)'), 'warning');

    if (goal_c !== null) {
        add('raised', raisedWords(raised_c, goal_c), funded ? 'good' : 'plain');
        const deadline = deadlineWords(e.deadlineAt, now);
        if (deadline) add('deadline', deadline.text, deadline.expired ? 'danger' : 'muted');
        const pledges = takesPledges({
            goalAmount: goal_c, currentAmount: e.currentAmount_c, balance: balance_c, status: e.status,
            lifecycle: e.lifecycle, deadlineAt: e.deadlineAt,
        }, now);
        if (pledges) add('pledge', t('Pledge Beans'));
    }

    return { badges, lines, progress: goal_c === null ? null : Math.min(100, (raised_c / goal_c) * 100), funded, project };
}

/**
 * The line under a kept enterprise's name in "Yours". A project: what is raised of its goal, and the days left. An
 * enterprise, or a project with no goal: its balance when that isn't zero, and its live offers.
 */
export function enterpriseRowLine(e: EnterpriseCardInput, now: number = Date.now()): string {
    const { goal_c, raised_c } = enterpriseRaised(e);
    if (goal_c !== null) {
        return [raisedWords(raised_c, goal_c), deadlineWords(e.deadlineAt, now)?.text].filter(Boolean).join(' · ');
    }
    const balance_c = isHundredths(e.balance_c) ? e.balance_c : null;
    const balance = balance_c === 0 ? null : t('Balance {amount}', { amount: balance_c === null ? '—' : signedBeans(balance_c) });
    // The offers are always said, so the line is never empty (a project with no goal and nothing owed).
    return [balance, offersWords(e.liveOffers ?? 0)].filter(Boolean).join(' · ');
}

export interface CommonsFindEmpty { title: WordKey; desc: WordKey; action: 'group' | 'project' | 'enterprise' | null }

/**
 * The one empty card under the Find list, for the chip picked. `withEnterprises`: the node lists projects and
 * enterprises here; where it doesn't, every chip's list is chat groups.
 */
export function commonsFindEmpty(kind: 'all' | 'projects' | 'enterprises' | 'chat', withEnterprises: boolean): CommonsFindEmpty {
    if (!withEnterprises || kind === 'chat') {
        return { title: word('No other groups to join'), desc: word('Start one: a social circle, a working group, a guild.'), action: 'group' };
    }
    if (kind === 'projects') return { title: word('No projects to back yet'), desc: word('Got an idea that needs Beans? Start a project.'), action: 'project' };
    if (kind === 'enterprises') return { title: word('No enterprises yet'), desc: word('Something that keeps going and trades? Start an enterprise.'), action: 'enterprise' };
    return { title: word('No others yet'), desc: word('Start one with +: a chat group, a project or an enterprise.'), action: null };
}

/** How many polls a list holds that are still open, as Home's Decide card counts them (the node's decideCard). */
export function openPollCount(
    posts: ReadonlyArray<{ type?: string; status?: string | null; pollClosesAt?: string | null }>,
    now: number = Date.now(),
): number {
    return posts.filter(p => p.type === 'poll' && p.status === 'active' && !!p.pollClosesAt && Date.parse(p.pollClosesAt) > now).length;
}

/** Decide's one row to the polls, which live in the Market. `more`: there may be more than were read. */
export function pollsOpenLine(count: number, more = false): string {
    return t('Polls open: {n}', { n: more ? `${formatCount(count)}+` : formatCount(count) });
}
