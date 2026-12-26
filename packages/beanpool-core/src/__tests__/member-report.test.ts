/**
 * Reporting and blocking a member (member-report.ts; DESIGN-web-phone-parity-2612-fable.md §2.3, §2.5, slice R0): what a tap
 * on either sheet sends, over every row, and the sheets' words.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
    blockCountLine, blockSheet, CHILD_SAFETY_HINT, MODERATORS_SEE_BLOCK_COUNT, planReportOrBlock, REPORT_REASONS, reportSheet, seesReports,
    type ReportOrBlockSend,
} from '../member-report.js';
import { CHILD_SAFETY_REASON, pickedChildSafety, reportKind, type ReportKind } from '../report-kind.js';
import { PSEUDO_LANG, setLanguage } from '../words.js';

/** The five reasons, typed out: each is what the node reads, so a changed letter is a changed report. */
const FIVE: Record<string, ReportKind> = {
    'Spam or scam': 'spam or scam',
    'Offensive content': 'offensive content',
    'Misleading post': 'misleading post',
    'Child safety': 'child safety',
    Other: 'other',
};
/** No reason picked: nothing, and everything that isn't one of the five, the fixed sentences a block filed among them. */
const NOT_PICKED: Array<string | null | undefined> = [
    undefined, null, '', ' ', 'child safety', 'Child safety ', 'Child safety: a picked reason and words in one', 'Seguridad infantil',
    'Abusive user reported via Trust Profile', 'Abusive user reported via Chat', 'Abusive content reported via Post',
    'Blocked from the enterprise page', 'User Blocked by Member',
];
/** What the member wrote, and what of it follows the reason. */
const WROTE: Array<[string | null | undefined, string]> = [
    [undefined, ''], [null, ''], ['', ''], ['  \n ', ''],
    ['Three times this week', ': Three times this week'],
    ['  padded\n', ': padded'],
    ['child sexual abuse', ': child sexual abuse'],
    ['Other: not a reason', ': Other: not a reason'],
];

/** What goes for each of the ticks, with a reason picked and with none. `R` is the one report, `B` the block. */
const TABLE: Array<{ report: boolean; block: boolean; picked: boolean; goes: Array<'R' | 'B'>; needsReason: boolean }> = [
    { report: false, block: false, picked: false, goes: [], needsReason: false },
    { report: false, block: false, picked: true, goes: [], needsReason: false },
    { report: false, block: true, picked: false, goes: ['B'], needsReason: false },
    // The tick taken off again after a reason was picked: the block alone, and no report nobody asked for.
    { report: false, block: true, picked: true, goes: ['B'], needsReason: false },
    { report: true, block: false, picked: false, goes: [], needsReason: true },
    { report: true, block: false, picked: true, goes: ['R'], needsReason: false },
    // Not the block alone: the member asked for both, and the button waits for the reason.
    { report: true, block: true, picked: false, goes: [], needsReason: true },
    { report: true, block: true, picked: true, goes: ['R', 'B'], needsReason: false },
];

/** What every report's note starts with, and all it says of someone whose role is not known. */
const READ_BY = "Your community's moderators read this and see it came from you.";

/** Every ask there is: each row of the table, by each reason of its kind, by each way of writing. */
const ROWS = TABLE.flatMap((row) => (row.picked ? Object.keys(FIVE) : NOT_PICKED).flatMap((reason) =>
    WROTE.map(([words, after]) => ({ ...row, reason, words, after }))));

const reportsIn = (sends: readonly ReportOrBlockSend[]) => sends.flatMap((s) => (s.kind === 'report' ? [s.reason] : []));

describe('planReportOrBlock', () => {
    it('sends exactly what the member asked for, on every row', () => {
        expect(TABLE).toHaveLength(8);
        expect(ROWS).toHaveLength(4 * (5 + NOT_PICKED.length) * WROTE.length);
        for (const { report, block, reason, words, after, goes, needsReason } of ROWS) {
            const sends = goes.map((g) => (g === 'R' ? { kind: 'report', reason: `${reason}${after}` } : { kind: 'block' }));
            expect(planReportOrBlock({ report, block, reason, words }), JSON.stringify({ report, block, reason, words })).toEqual({ sends, needsReason });
        }
    });

    it('a block alone sends no report, whatever reason and words are left over', () => {
        const alone = ROWS.filter((r) => r.block && !r.report);
        expect(alone.length).toBeGreaterThan(0);
        for (const r of alone) expect(planReportOrBlock(r).sends).toEqual([{ kind: 'block' }]);
        expect(planReportOrBlock({ report: false, block: true })).toEqual({ sends: [{ kind: 'block' }], needsReason: false });
    });

    it('never more than one report, always before the block, and never without one of the five reasons first', () => {
        let sent = 0;
        for (const r of ROWS) {
            const { sends } = planReportOrBlock(r);
            const reports = reportsIn(sends);
            expect(reports.length).toBeLessThanOrEqual(1);
            if (!reports.length) continue;
            sent++;
            expect(sends[0].kind).toBe('report');
            expect(Object.keys(FIVE).some((f) => reports[0] === f || reports[0].startsWith(`${f}: `)), reports[0]).toBe(true);
        }
        expect(sent).toBe(2 * 5 * WROTE.length);
    });

    it('Child safety reaches the node as picked from every row that reports, with words and without, with the block and without', () => {
        const rows = ROWS.filter((r) => r.report && r.reason === CHILD_SAFETY_REASON);
        expect(rows).toHaveLength(2 * WROTE.length);
        for (const r of rows) {
            const [reason] = reportsIn(planReportOrBlock(r).sends);
            expect(pickedChildSafety(reason), reason).toBe(true);
            expect(reportKind(reason)).toBe('child safety');
            // The node keeps and judges the first 500 characters: the choice is always inside them.
            expect(reason.startsWith('Child safety')).toBe(true);
        }
    });

    it('child safety written in under another reason still reads as it to the node', () => {
        for (const reason of Object.keys(FIVE)) {
            const [sent] = reportsIn(planReportOrBlock({ report: true, block: true, reason, words: 'child sexual abuse' }).sends);
            expect(reportKind(sent), sent).toBe('child safety');
        }
    });
});

describe('the reasons', () => {
    it('are the five the node sorts by, in the order both apps show them, Child safety to the letter', () => {
        expect([...REPORT_REASONS]).toEqual(Object.keys(FIVE));
        expect(REPORT_REASONS).toContain(CHILD_SAFETY_REASON);
        for (const reason of REPORT_REASONS) expect(reportKind(reason)).toBe(FIVE[reason]);
        expect(CHILD_SAFETY_HINT).toBe('A child at risk, or sexual content involving a minor.');
    });
});

describe('the Block sheet', () => {
    it('says what a block does and that they are not told, and the button follows the tick', () => {
        expect(blockSheet({ name: 'Sam', alsoReport: false })).toEqual({
            title: 'Block Sam?',
            body: "You won't see Sam's posts in the Market or the forum, and Sam's direct messages won't reach you. In group chats you still see each other's messages. Sam is not told.",
            countLine: null,
            alsoReport: 'Also report Sam to the moderators',
            reportNote: null,
            why: 'Why?',
            fewWords: 'A few words (optional)',
            cancel: 'Cancel',
            submit: 'Block',
            done: 'Sam is blocked. You can unblock them in Settings, under Blocked members.',
        });
        expect(blockSheet({ name: 'Sam', alsoReport: true })).toEqual({ ...blockSheet({ name: 'Sam', alsoReport: false }), submit: 'Block and report', reportNote: READ_BY });
    });

    it('claims only what a block hides on both apps: never every post, every message, the Pulse or the Map (review of #3490)', () => {
        for (const name of ['Sam', null]) {
            const { body } = blockSheet({ name, alsoReport: false });
            expect(body).toMatch(/in the Market or the forum/);
            expect(body).toMatch(/direct messages won't reach you/);
            expect(body).toMatch(/In group chats you still see each other's messages/);
            expect(body).not.toMatch(/posts or messages|can't message you|Pulse|Map|instantly|notify/);
        }
    });

    it('with the tick on, says of the report what the Report sheet says, for each thing that can be known of them', () => {
        for (const name of ['Sam', null]) for (const sees of [true, false, null, undefined]) {
            expect(blockSheet({ name, alsoReport: true, sees }).reportNote).toBe(reportSheet({ name, sees }).note);
            expect(blockSheet({ name, alsoReport: false, sees }).reportNote).toBeNull();
        }
    });

    it('says nothing of a count the moderators cannot see yet (slice R3 turns it on)', () => {
        expect(MODERATORS_SEE_BLOCK_COUNT).toBe(false);
        for (const name of ['Sam', '', null]) for (const alsoReport of [true, false]) {
            expect(blockSheet({ name, alsoReport }).countLine).toBeNull();
        }
        expect(blockCountLine('Sam')).toBeNull();
        expect(blockCountLine('Sam', true)).toBe('Your moderators see how many members have blocked Sam, not who.');
        expect(blockCountLine(null, true)).toBe('Your moderators see how many members have blocked them, not who.');
    });
});

describe('the Report sheet', () => {
    it('says who reads it and what the member it names is told', () => {
        expect(reportSheet({ name: 'Sam', sees: false })).toEqual({
            title: 'Report Sam',
            note: `${READ_BY} Sam is not told who sent it.`,
            why: 'Why?',
            fewWords: 'A few words (optional)',
            alsoBlock: 'Also block Sam',
            cancel: 'Cancel',
            submit: 'Submit report',
            done: "Thanks. This community's moderators will take a look.",
        });
    });

    it('about an owner, an admin or a moderator: says they may see it and who sent it, never that they are not told (review of #3490)', () => {
        for (const role of ['owner', 'admin', 'moderator']) expect(seesReports(role), role).toBe(true);
        expect(reportSheet({ name: 'Sam', sees: true }).note)
            .toBe(`${READ_BY} Sam helps run this community, so they may see this report and who sent it.`);
        for (const name of ['Sam', null]) expect(reportSheet({ name, sees: true }).note).not.toMatch(/not told/);
    });

    it('about someone whose role is not known: says who reads it, and promises nothing', () => {
        expect(seesReports(null)).toBe(false);
        expect(seesReports(undefined)).toBeNull();
        for (const name of ['Sam', null]) for (const sees of [null, undefined]) expect(reportSheet({ name, sees }).note).toBe(READ_BY);
    });
});

describe('both sheets', () => {
    afterEach(() => setLanguage('en'));

    /** Every sentence either sheet can show for `name`, R3's line among them. */
    const all = (name: string | null | undefined) => [
        ...[true, false, null].flatMap((sees) => [
            ...Object.values(blockSheet({ name, alsoReport: false, sees })), ...Object.values(blockSheet({ name, alsoReport: true, sees })),
            ...Object.values(reportSheet({ name, sees })),
        ]), blockCountLine(name, true),
    ].filter((s): s is string => s !== null);

    it('with no name to show, every sentence is whole without one', () => {
        for (const name of ['', '   ', '\u200b', null, undefined]) {
            for (const said of all(name)) expect(said, said).not.toMatch(/\{|\}|undefined|null| {2}|^ | [.?,']/);
            expect(blockSheet({ name, alsoReport: false }).title).toBe('Block this member?');
            expect(reportSheet({ name }).title).toBe('Report this member');
        }
    });

    it('a name is shown as written, one with braces in it too, without its invisible characters', () => {
        expect(blockSheet({ name: '{name}', alsoReport: false }).title).toBe('Block {name}?');
        expect(reportSheet({ name: '\u202eSam\u200b ' }).title).toBe('Report Sam');
    });

    it('go through the words layer whole: nothing stays plain English in another language', () => {
        setLanguage(PSEUDO_LANG);
        for (const name of ['Sam', null]) for (const said of all(name)) expect(said, said).toMatch(/^\[.*\]$/s);
    });
});
