/**
 * Reporting and blocking a member (member-report.ts; DESIGN-web-phone-parity-2612-fable.md §2.3, §2.5, slice R0): what a tap
 * on either sheet sends, over every row, and the sheets' words.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
    blockCountLine, blockSheet, CHILD_SAFETY_HINT, memberMenu, MODERATORS_SEE_BLOCK_COUNT, planReportOrBlock, removalVoteNote, REPORT_REASONS, reportSheet, seesReports,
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
            body: "You won't see Sam's posts in the Market or get direct messages from them. You may still see Sam in group chats and some other places. Sam is not told.",
            countLine: 'Your moderators see how many members have blocked Sam, not who.',
            alsoReport: 'Also report Sam to the moderators',
            reportNote: null,
            why: 'Why?',
            fewWords: 'A few words (optional)',
            cancel: 'Cancel',
            submit: 'Block',
            done: 'Sam is blocked. You can unblock them in Settings, under Blocked members.',
        });
        expect(blockSheet({ name: 'Sam', alsoReport: true })).toEqual({
            ...blockSheet({ name: 'Sam', alsoReport: false }), submit: 'Block and report', reportNote: reportSheet({ name: 'Sam' }).note,
        });
    });

    // The review of #3490, note 2: shared chats and Pulse still show someone blocked (the guide's "Blocking someone").
    it('promises only what a block hides on both apps: Market posts and direct messages, never "posts or messages" whole', () => {
        for (const name of ['Sam', null]) {
            const { body } = blockSheet({ name, alsoReport: false });
            expect(body).toMatch(/posts in the Market or get direct messages from them\./);
            expect(body).toMatch(/You may still see (Sam|them) in group chats and some other places\./);
            expect(body).not.toMatch(/posts or messages|can't message you/);
        }
    });

    it('says the moderators see how many members blocked them, never who, whichever way the tick stands (slice R3)', () => {
        expect(MODERATORS_SEE_BLOCK_COUNT).toBe(true);
        for (const alsoReport of [true, false]) {
            expect(blockSheet({ name: 'Sam', alsoReport }).countLine).toBe('Your moderators see how many members have blocked Sam, not who.');
            for (const name of ['', null]) {
                expect(blockSheet({ name, alsoReport }).countLine).toBe('Your moderators see how many members have blocked them, not who.');
            }
        }
        expect(blockCountLine('Sam', false)).toBeNull();
    });
});

describe('the Report sheet', () => {
    it('says who reads it and what the member it names is told', () => {
        expect(reportSheet({ name: 'Sam', inQueue: false })).toEqual({
            title: 'Report Sam',
            note: "Your community's moderators read this and see it came from you. Sam is not told who sent it.",
            why: 'Why?',
            fewWords: 'A few words (optional)',
            alsoBlock: 'Also block Sam',
            cancel: 'Cancel',
            submit: 'Submit report',
            done: "Thanks. This community's moderators will take a look.",
        });
    });

    // The review of #3490, note 1: the Reports queue shows everyone who opens it every report with its reporter's name, a
    // report about themself too, so "is not told who sent it" is true only of a member with no role.
    it('promises the member is not told only when they are known to hold no role, on both sheets', () => {
        const readBy = "Your community's moderators read this and see it came from you.";
        for (const [inQueue, sam, them] of [
            [true, 'Sam helps run this community, so they may see this report.', 'This member helps run this community, so they may see this report.'],
            [false, 'Sam is not told who sent it.', 'The member is not told who sent it.'],
            [null, 'That includes Sam, if they help run this community.', 'That includes the member you report, if they help run this community.'],
            [undefined, 'That includes Sam, if they help run this community.', 'That includes the member you report, if they help run this community.'],
        ] as const) {
            for (const [name, line] of [['Sam', sam], [null, them]] as const) {
                expect(reportSheet({ name, inQueue }).note).toBe(`${readBy} ${line}`);
                expect(blockSheet({ name, inQueue, alsoReport: true }).reportNote).toBe(`${readBy} ${line}`);
                expect(blockSheet({ name, inQueue, alsoReport: false }).reportNote).toBeNull();
            }
        }
    });

    it('reads the role from a member\'s card, and says "not known" for a card that names none either way', () => {
        for (const nodeRole of ['owner', 'admin', 'moderator']) expect(seesReports({ publicKey: 'a', nodeRole })).toBe(true);
        expect(seesReports({ publicKey: 'a', nodeRole: null })).toBe(false);
        for (const card of [undefined, null, 'owner', {}, { publicKey: 'a' }]) expect(seesReports(card)).toBeNull();
    });
});

describe('the More menu, and asking for a removal vote', () => {
    it('names the member, or says "this member" with no name', () => {
        expect(memberMenu({ name: 'Sam' })).toEqual({ report: 'Report Sam', block: 'Block Sam', unblock: 'Unblock Sam' });
        for (const name of ['', null, undefined]) expect(memberMenu({ name })).toEqual({ report: 'Report this member', block: 'Block this member', unblock: 'Unblock this member' });
    });

    it('one sentence for both apps, naming the Report on a profile, never a block as the way to report', () => {
        expect(removalVoteNote()).toBe('A vote on removing a member opens only when an admin pauses them. To ask for one, report them with Report on their profile.');
    });
});

describe('both sheets', () => {
    afterEach(() => setLanguage('en'));

    /** Every sentence either sheet can show for `name`, R3's line among them. */
    const all = (name: string | null | undefined) => [
        ...Object.values(blockSheet({ name, alsoReport: false })), ...Object.values(blockSheet({ name, alsoReport: true })),
        ...([true, false, null] as const).flatMap((inQueue) => [...Object.values(reportSheet({ name, inQueue })), blockSheet({ name, alsoReport: true, inQueue }).reportNote]),
        ...Object.values(memberMenu({ name })), blockCountLine(name, true),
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
