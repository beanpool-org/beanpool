/**
 * Every place on the web that reports a person, with a block or alone, x what the community answers: each row ends with the
 * report taken, waiting (and the member told that it waits), or the member told that it did not go; and it is said to have been
 * sent only once the community took it.
 *
 * The deciding review of #3521: Report on a message request sent nothing for someone blocked already, and said it had. Two ways
 * there, both rows below: the block's answer was lost and the member submitted again, and "Other" then Child safety on one card.
 *
 * Real here: the two cards, lib/dm-line-report.ts, lib/blocklist.ts and the bar (ReportNewsBar). lib/api is a stand-in node. The
 * phone's table is apps/native utils/__tests__/report-never-lost.test.ts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

const SAM = 'b2'.repeat(32);
const ME = 'a1'.repeat(32);
const OFFLINE = 'Couldn’t reach your community. Check your connection and try again.';
const REFUSED = 'You are not a member of this community.';
const FULL = 'You can block up to 500 people. Unblock someone to block another.';

const node = vi.hoisted(() => ({
    blocked: [] as string[],
    /** The reasons of the reports of Sam it took, in order. */
    reports: [] as string[],
    report: 'takes' as 'takes' | 'refuses' | 'no answer',
    block: 'takes' as 'takes' | 'answer lost' | 'full',
    /** What it does with the request's own line. */
    line: 'takes' as 'takes' | 'refuses' | 'deleted',
}));
vi.mock('../lib/api', () => {
    const fail = (message: string, status?: number, code?: string) => Object.assign(new Error(message), { status, code });
    const list = () => ({ blocked: node.blocked.map((publicKey) => ({ publicKey, blockedAt: '2026-12-27T00:00:00.000Z' })), max: 500 });
    const takeReport = async (reason: string) => {
        if (node.report === 'no answer') throw fail(OFFLINE);
        if (node.report === 'refuses') throw fail(REFUSED, 403, 'not_a_member');
        node.reports.push(reason);
        return { success: true };
    };
    return {
        reportAbuse: vi.fn(async (_me: string, _target: string, reason: string) => takeReport(reason)),
        reportDmLineApi: vi.fn(async (_id: string, reason: string) => {
            if (node.line === 'refuses') throw fail('That message is not here any more.', 404, 'not_found');
            return takeReport(reason);
        }),
        getConversationMessages: vi.fn(async () => ({ messages: [{ id: 'm1', type: node.line === 'deleted' ? 'removed' : 'text', ciphertext: 'cc', nonce: 'nn' }] })),
        getBlockList: vi.fn(async () => list()),
        addToBlockList: vi.fn(async (key: string) => {
            if (node.block === 'full') throw fail(FULL, 409, 'block_limit');
            const added = node.blocked.includes(key) ? [] : [key];
            node.blocked.push(...added);
            if (node.block === 'answer lost') throw fail(OFFLINE);
            return { ...list(), added };
        }),
        removeFromBlockList: vi.fn(),
        clearBlockList: vi.fn(),
    };
});
vi.mock('../lib/dm-requests', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/dm-requests')>()), requestPreviewLines: () => [{ id: 'm1', words: 'Hello' }] }));
vi.mock('../lib/blocked-here', () => ({ afterBlockWords: vi.fn(async (said: string) => said) }));
vi.mock('../lib/members-on-demand', () => ({ memberKeysBatches: (keys: string[]) => [keys], membersByKeys: vi.fn(async () => []) }));

import { reportSheet } from '@beanpool/core';
import { ReportModal } from './ReportModal';
import { MemberSheet } from './MemberSheet';
import { ReportNewsBar } from './ReportNewsBar';
import { REPORT_WORDS } from '../lib/reportReasons';
import { reportRequestAndBlock } from '../lib/dm-line-report';
import { requestReportNotSentWords } from '../lib/dm-requests';
import { getPendingReports, resetBlocklistForTests, retryPendingReports, startBlocklist } from '../lib/blocklist';

const REQUEST = { id: 'c1', peerCallsign: 'Sam', request: { from: SAM, state: 'pending', at: '2026-12-27T00:00:00.000Z' } } as never;
const modal = { isOpen: true, onClose: () => {}, reporterPubkey: ME, targetPubkey: SAM, targetName: 'Sam' } as const;
/** Report on a request, as MessagesPage's requestReportCard sends it (held to its source below). */
const requestCard = () => (
    <ReportModal {...modal} onSubmitReason={async (reason) => {
        const outcome = await reportRequestAndBlock(REQUEST, { publicKey: ME, privateKey: '' }, reason);
        if (outcome !== 'reported') throw new Error(requestReportNotSentWords(outcome));
    }} />
);

interface Place { card: () => ReactNode; line?: typeof node.line; tick?: 'also-report' | 'also-block'; go: string }
const SUBMIT = 'Submit report';
const PLACES: Record<string, Place> = {
    'message request, its message deleted': { card: requestCard, line: 'deleted', go: SUBMIT },
    'message request, its message refused': { card: requestCard, line: 'refuses', go: SUBMIT },
    'message request, its message there': { card: requestCard, go: SUBMIT },
    'profile, chat: Report': { card: () => <MemberSheet kind="report" me={ME} targetPubkey={SAM} name="Sam" onClose={() => {}} />, go: SUBMIT },
    'profile, chat: Report, Also block': { card: () => <MemberSheet kind="report" me={ME} targetPubkey={SAM} name="Sam" onClose={() => {}} />, tick: 'also-block', go: SUBMIT },
    'profile, chat, listing, event, enterprise: Block, Also report': { card: () => <MemberSheet kind="block" me={ME} targetPubkey={SAM} name="Sam" onClose={() => {}} />, tick: 'also-report', go: 'Block and report' },
    'event, enterprise and the other cards: Report': { card: () => <ReportModal {...modal} targetPostId="post_9" />, go: SUBMIT },
    'a line of a group or of a chat: Report': { card: () => <ReportModal {...modal} onSubmitReason={(reason) => import('../lib/api').then((api) => api.reportDmLineApi('m1', reason, {} as never)).then(() => {})} />, go: SUBMIT },
};
const byRequest = (name: string) => name.startsWith('message request') && !name.endsWith('there');

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const pick = (reason: string) => fireEvent.click(screen.getByRole('button', { name: reason }));
/** The main button, while the card has one (it goes once the card says it is done). */
const submit = async (place: Place) => {
    const button = screen.queryByRole('button', { name: place.go });
    if (button) fireEvent.click(button);
    await settle();
    return !!button;
};
async function open(place: Place, reason: string) {
    if (place.line) node.line = place.line;
    startBlocklist(ME);
    render(<><ReportNewsBar />{place.card()}</>);
    await settle();
    // "Also block" is not offered of someone blocked already.
    if (place.tick && screen.queryByTestId(place.tick)) fireEvent.click(screen.getByTestId(place.tick));
    pick(reason);
}

/** What says that it went: ReportModal's words, and the sheet's (core reportSheet). */
const GONE = [REPORT_WORDS.sent, reportSheet({ name: 'Sam' }).done];
/** What says that the report did not go: the node's own words or the app's on the card, or the bar. */
const NOT_GONE = [OFFLINE, REFUSED, 'That did not go through. Please try again.', 'Your report could not be sent.', 'Your report about Sam did not go.'];
/** What became of the report with `reason`, by what the node has, what waits, and what the member can read now. */
function fate(reason: string): 'taken' | 'waiting' | 'told' | 'LOST' {
    const said = document.body.textContent ?? '';
    const taken = node.reports.includes(reason);
    if (GONE.some((s) => said.includes(s))) expect(taken, 'said to have gone only once the community took it').toBe(true);
    if (taken) return 'taken';
    if (getPendingReports().some((p) => p.reason === reason) && said.includes('Your report about Sam has not gone yet.')) return 'waiting';
    return NOT_GONE.some((s) => said.includes(s)) ? 'told' : 'LOST';
}

beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => { /* blocklist.ts says each report that did not go */ });
    resetBlocklistForTests();
    Object.assign(node, { blocked: [], reports: [], report: 'takes', block: 'takes', line: 'takes' });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const CHILD = 'Child safety';
describe('a report is taken, waits or is told not to have gone', () => {
    for (const [name, place] of Object.entries(PLACES)) {
        describe(name, () => {
            for (const reason of [CHILD, 'Spam or scam']) {
                it(`${reason}, a new block: taken, once`, async () => {
                    await open(place, reason);
                    await submit(place);
                    expect(fate(reason)).toBe('taken');
                    expect(node.reports).toEqual([reason]);
                });

                it(`${reason}, blocked already: taken`, async () => {
                    node.blocked = [SAM];
                    await open(place, reason);
                    await submit(place);
                    expect(fate(reason)).toBe('taken');
                });

                it(`${reason}, the block's answer lost, then submitted again: told the first time, taken in the end`, async () => {
                    node.block = 'answer lost';
                    await open(place, reason);
                    await submit(place);
                    expect(fate(reason)).toBe(byRequest(name) ? 'told' : 'taken');
                    node.block = 'takes';
                    await submit(place);
                    expect(fate(reason)).toBe('taken');
                });

                it(`${reason}, no room for one more block: taken, or told`, async () => {
                    node.block = 'full';
                    await open(place, reason);
                    await submit(place);
                    expect(fate(reason)).toBe(byRequest(name) ? 'told' : 'taken');
                });

                it(`${reason}, refused for good: told`, async () => {
                    node.report = 'refuses';
                    await open(place, reason);
                    await submit(place);
                    expect(fate(reason)).toBe('told');
                });

                it(`${reason}, no answer, then given up on: waits or told, then told`, async () => {
                    node.report = 'no answer';
                    await open(place, reason);
                    await submit(place);
                    expect(fate(reason)).toBe(byRequest(name) ? 'waiting' : 'told');
                    node.report = 'refuses';
                    await act(() => retryPendingReports());
                    expect(getPendingReports()).toEqual([]);
                    expect(fate(reason)).toBe('told');
                });
            }

            it('Other, then Child safety on the same card: whichever the member submitted last is taken', async () => {
                await open(place, 'Other');
                await submit(place);
                expect(fate('Other')).toBe('taken');
                // A card that is done offers no second one.
                if (!byRequest(name)) {
                    expect(screen.queryByRole('button', { name: place.go })).toBeNull();
                    return;
                }
                pick(CHILD);
                expect(await submit(place)).toBe(true);
                expect(node.reports).toEqual(['Other', CHILD]);
            });
        });
    }

    it('one that waited and then went with the next try on the card is not said to wait, nor sent again', async () => {
        const place = PLACES['message request, its message deleted'];
        node.report = 'no answer';
        await open(place, 'Other');
        await submit(place);
        expect(fate('Other')).toBe('waiting');
        node.report = 'takes';
        pick(CHILD);
        await submit(place);
        expect(getPendingReports()).toEqual([]);
        expect(screen.queryByTestId('report-news')).toBeNull();
        await act(() => retryPendingReports());
        expect(node.reports).toEqual([CHILD]);
    });

    it('a Child safety one that waits is still sent when another reason went after it', async () => {
        const place = PLACES['message request, its message deleted'];
        node.report = 'no answer';
        await open(place, CHILD);
        await submit(place);
        node.report = 'takes';
        pick('Other');
        await submit(place);
        expect(getPendingReports().map((p) => p.reason)).toEqual([CHILD]);
        await act(() => retryPendingReports());
        expect(node.reports).toEqual(['Other', CHILD]);
    });
});

describe('the table holds every place on the web that reports a person', () => {
    const root = join(__dirname, '..');
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name))
        : /\.tsx?$/.test(e.name) && !/\.test\.|test-support/.test(e.name) ? [join(dir, e.name)] : []));
    const read = (f: string) => readFileSync(join(root, f), 'utf8');
    const using = (what: RegExp) => files(root).filter((f) => what.test(readFileSync(f, 'utf8'))).map((f) => relative(root, f)).sort();

    // A new place goes through one of the two cards, which the table draws, or is added here and to the table.
    it('each through the two cards, but for the Market\'s own form', () => {
        expect(using(/\breportAbuse\(/)).toEqual(['components/MemberSheet.tsx', 'components/ReportModal.tsx', 'lib/api.ts', 'lib/blocklist.ts', 'pages/MarketplacePage.tsx']);
        expect(using(/\breportRequestAndBlock\(/)).toEqual(['lib/dm-line-report.ts', 'pages/MessagesPage.tsx']);
        // The one block that carries a report.
        expect(using(/\bblockUser\([^()]*,/)).toEqual(['lib/blocklist.ts', 'lib/dm-line-report.ts']);
    });

    it('a listing\'s Report, the Market\'s own form: thanks only after the node took it, else why, with the reason kept', () => {
        const form = /await reportAbuse\(identity\.publicKey, selectedPost\.authorPublicKey, reportReason, selectedPost\.id\);\s*setReportNote\(\{ sent: true,[\s\S]*?\} catch \(e: any\) \{([\s\S]*?)\} finally/.exec(read('pages/MarketplacePage.tsx'));
        expect(form?.[1]).toContain("setReportNote({ sent: false, text: reportFailureText(e, t('Failed to submit report. Please try again.')), urgent: reportUrgentLines(reportReason) });");
        expect(form?.[1]).not.toContain('setReportReason');
    });

    it('a message request: its page says what became of it, as the card above does', () => {
        expect(read('pages/MessagesPage.tsx')).toMatch(/const outcome = await reportRequestAndBlock\(reportingRequest, identity, reason\);\s*requestReported\.current = reportingRequest;\s*[\s\S]*?if \(outcome !== 'reported'\) return requestReportNotSentWords\(outcome\);/);
    });
});
