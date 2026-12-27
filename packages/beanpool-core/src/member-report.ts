/**
 * Reporting a member and blocking a member, one rule and one set of words for the phone and the web
 * (scratch/fable-design/DESIGN-web-phone-parity-2612-fable.md §2.2 to §2.5, slice R0; Marty, 27 Dec 2026: "all of Fable's
 * picks, as written").
 *
 * Two wishes, never mixed up: "I don't want to see this person" is a block, private, and accuses nobody; "the moderators
 * should look at this person" is a report, with a reason the member picked. Each sheet offers the other as a tick that
 * starts off. {@link planReportOrBlock} says what goes for what the member ticked and picked; each app keeps its own way
 * of sending it (its blocklist.ts and its report call).
 *
 * Pure: every sentence is a `word()` key or a `t()` call, in the member's language where it is drawn.
 */
import { cleanName } from './name-line.js';
import { t, word } from './words.js';

/**
 * The reasons a member picks from, on every report screen. Each is SENT as written here (English, the node's to read:
 * report-kind.ts) and SHOWN through t(). "Child safety" is report-kind.ts's CHILD_SAFETY_REASON to the letter: the node
 * tells the owners and admins at once when a report starts with it.
 */
export const REPORT_REASONS = Object.freeze([
    word('Spam or scam'), word('Offensive content'), word('Misleading post'), word('Child safety'), word('Other'),
] as const);

/** What "Child safety" is for: the line under the reasons, on every report screen. */
export const CHILD_SAFETY_HINT = word('A child at risk, or sexual content involving a minor.');

/** What the member ticked, picked and wrote on either sheet. */
export interface ReportOrBlockAsk {
    /** The report goes: true on the Report sheet; the "Also report" tick on the Block sheet. */
    report: boolean;
    /** The block goes: true on the Block sheet; the "Also block" tick on the Report sheet. */
    block: boolean;
    /** The reason picked: one of {@link REPORT_REASONS}, as written there. Anything else is no reason picked. */
    reason?: string | null;
    /** The member's own words, if any. */
    words?: string | null;
}

/**
 * One thing to send. A report's `reason` goes to the node as it is: the reason picked first, where the node reads it, then
 * the member's words. It is a report of the member and names no post: a block from a listing never counts towards hiding it.
 */
export type ReportOrBlockSend = { kind: 'report'; reason: string } | { kind: 'block' };

export interface ReportOrBlockPlan {
    /** What goes, in this order. Empty: nothing goes, and the sheet's main button is off. */
    sends: readonly ReportOrBlockSend[];
    /** A report is asked for and no reason is picked yet: nothing goes, not the block either, until one is. */
    needsReason: boolean;
}

/**
 * What a tap on the sheet's main button sends.
 *
 * - A block alone sends no report. A reason left from a tick the member took off again is not sent.
 * - A report never goes without a reason the member picked, so no app can file a sentence of its own in their name.
 * - Report and block together: one report, then the block, so what is reported is still there to report.
 * - "Child safety" goes first and unchanged from every row, so the node's urgent alert fires whichever sheet it came from.
 */
export function planReportOrBlock({ report, block, reason, words }: ReportOrBlockAsk): ReportOrBlockPlan {
    const picked = REPORT_REASONS.find((r) => r === reason);
    if (report && !picked) return { sends: [], needsReason: true };
    const sends: ReportOrBlockSend[] = [];
    if (report && picked) {
        const said = (words ?? '').trim();
        sends.push({ kind: 'report', reason: said ? `${picked}: ${said}` : picked });
    }
    if (block) sends.push({ kind: 'block' });
    return { sends, needsReason: false };
}

/**
 * Whether the moderators see how many members have blocked someone (design §2.5, slice R3): they do, as a number and never
 * who (server engine/blocked-by-count.ts), so the Block sheet says so before a member blocks anyone.
 */
export const MODERATORS_SEE_BLOCK_COUNT = true as boolean;

/** The Block sheet's line about that count, or null where there is none. `shown` is for the tests: a screen reads {@link blockSheet}. */
export function blockCountLine(name: string | null | undefined, shown: boolean = MODERATORS_SEE_BLOCK_COUNT): string | null {
    if (!shown) return null;
    const who = cleanName(name);
    return who
        ? t('Your moderators see how many members have blocked {name}, not who.', { name: who })
        : t('Your moderators see how many members have blocked them, not who.');
}

/** The node roles whose holders open the Reports queue (the node's admin-auth.ts MODERATOR_ROUTES): every report in it, with who sent it. */
const READS_REPORTS: ReadonlySet<unknown> = new Set(['owner', 'admin', 'moderator']);

/**
 * Whether a member can open their community's Reports queue, so would see a report about themself and who sent it. Read from
 * their card as `GET /api/members?keys=` gives it (`nodeRole`). Null when there is no card, or it names no role either way:
 * not known, and a sheet then promises nothing ({@link reportSheet}).
 */
export function seesReports(card: unknown): boolean | null {
    if (!card || typeof card !== 'object' || !('nodeRole' in card)) return null;
    return READS_REPORTS.has((card as { nodeRole: unknown }).nodeRole);
}

/**
 * Who reads a report and what the member it names can see of it. "Is not told who sent it" only of a member known to hold no
 * role: an owner, admin or moderator sees every report and its sender in the queue, one about themself too ({@link seesReports}).
 */
function reportNote(who: string, inQueue: boolean | null | undefined): string {
    if (inQueue === true) {
        return who
            ? t("Your community's moderators read this and see it came from you. {name} helps run this community, so they may see this report.", { name: who })
            : t("Your community's moderators read this and see it came from you. This member helps run this community, so they may see this report.");
    }
    if (inQueue === false) {
        return who
            ? t("Your community's moderators read this and see it came from you. {name} is not told who sent it.", { name: who })
            : t("Your community's moderators read this and see it came from you. The member is not told who sent it.");
    }
    return who
        ? t("Your community's moderators read this and see it came from you. That includes {name}, if they help run this community.", { name: who })
        : t("Your community's moderators read this and see it came from you. That includes the member you report, if they help run this community.");
}

/** What both sheets show once a report is being written: under the tick on the Block sheet, at once on the Report sheet. */
export interface ReportFieldWords {
    /** Over the reasons. */
    why: string;
    /** The words box: its label and its placeholder. */
    fewWords: string;
}

const reportFields = (): ReportFieldWords => ({ why: t('Why?'), fewWords: t('A few words (optional)') });

export interface BlockSheetWords extends ReportFieldWords {
    title: string;
    body: string;
    /** {@link blockCountLine}: what the moderators see of a block. */
    countLine: string | null;
    /** The tick, off when the sheet opens. */
    alsoReport: string;
    /** Under the tick once it is on: who reads the report, as on the Report sheet. Null while it is off. */
    reportNote: string | null;
    cancel: string;
    /** The main button, as the tick stands. */
    submit: string;
    /** Said once the block is in place. */
    done: string;
}

/**
 * The Block sheet's words, in the member's language. `name` as the screen has it; with none (a profile not read yet) each
 * sentence is a whole one without it, never a stand-in glued in. `alsoReport`: the tick as it stands. `inQueue`:
 * {@link seesReports} of the member, left out or null while not known.
 *
 * The body names only what a block hides on both apps today: their posts in the Market, and their direct messages, which the
 * node keeps from the member too. Shared chats and Pulse still show them on both apps, and the phone's Map their pins (the
 * guide's "Blocking someone"), so the next sentence says they can still turn up.
 */
export function blockSheet({ name, alsoReport, inQueue }: { name: string | null | undefined; alsoReport: boolean; inQueue?: boolean | null }): BlockSheetWords {
    const who = cleanName(name);
    const same = { ...reportFields(), countLine: blockCountLine(name), reportNote: alsoReport ? reportNote(who, inQueue) : null, cancel: t('Cancel'), submit: alsoReport ? t('Block and report') : t('Block') };
    return who ? {
        ...same,
        title: t('Block {name}?', { name: who }),
        body: t("You won't see {name}'s posts in the Market or get direct messages from them. You may still see {name} in group chats and some other places. {name} is not told.", { name: who }),
        alsoReport: t('Also report {name} to the moderators', { name: who }),
        done: t('{name} is blocked. You can unblock them in Settings, under Blocked members.', { name: who }),
    } : {
        ...same,
        title: t('Block this member?'),
        body: t("You won't see their posts in the Market or get direct messages from them. You may still see them in group chats and some other places. They are not told."),
        alsoReport: t('Also report them to the moderators'),
        done: t('This member is blocked. You can unblock them in Settings, under Blocked members.'),
    };
}

export interface ReportSheetWords extends ReportFieldWords {
    title: string;
    /** Under the title: who reads it, and what the reported member can see of it. */
    note: string;
    /** The tick, off when the sheet opens. */
    alsoBlock: string;
    cancel: string;
    /** The main button, off until a reason is picked. */
    submit: string;
    /** Said once the node has taken the report. */
    done: string;
}

/** The Report sheet's words, in the member's language; `name` and `inQueue` as in {@link blockSheet}. */
export function reportSheet({ name, inQueue }: { name: string | null | undefined; inQueue?: boolean | null }): ReportSheetWords {
    const who = cleanName(name);
    const same = {
        ...reportFields(), note: reportNote(who, inQueue), cancel: t('Cancel'), submit: t('Submit report'),
        done: t("Thanks. This community's moderators will take a look."),
    };
    return who ? {
        ...same,
        title: t('Report {name}', { name: who }),
        alsoBlock: t('Also block {name}', { name: who }),
    } : {
        ...same,
        title: t('Report this member'),
        alsoBlock: t('Also block this member'),
    };
}

/** The rows of the More (⋯) menu on a member's profile, and the labels of any other door onto the two sheets. */
export interface MemberMenuWords {
    report: string;
    block: string;
    /** In Block's place for someone the member has blocked. */
    unblock: string;
}

export function memberMenu({ name }: { name: string | null | undefined }): MemberMenuWords {
    const who = cleanName(name);
    return who
        ? { report: t('Report {name}', { name: who }), block: t('Block {name}', { name: who }), unblock: t('Unblock {name}', { name: who }) }
        : { report: t('Report this member'), block: t('Block this member'), unblock: t('Unblock this member') };
}

/** Propose a Decision, about a member: how to ask for a vote on removing one. The one sentence for both apps. */
export function removalVoteNote(): string {
    return t('A vote on removing a member opens only when an admin pauses them. To ask for one, report them with Report on their profile.');
}
