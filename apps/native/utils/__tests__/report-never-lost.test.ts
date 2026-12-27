/**
 * Every place on the phone that reports a person, with a block or alone, x what the community answers: each row ends with the
 * report taken, kept to be sent again, or the member told that it did not go; and nothing says it went before it did. The web's
 * table is apps/pwa src/components/report-never-lost.test.tsx (the deciding review of #3521: there, Report on a message request
 * sent nothing for someone blocked already, and said it had). The phone sends a report whether or not the block is new: held here.
 *
 * Real here: utils/request-report.ts, utils/member-report.ts and utils/blocklist.ts, over in-memory storage. The node is a
 * stand-in, for fetch and for db.ts's two report calls. What each sheet draws of an outcome is report-block-sheet-render.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SAM = 'ee'.repeat(32);
const HERE = 'https://riverside.example';
const THERE = 'https://hilltop.example';

const mem = vi.hoisted(() => ({ async: new Map<string, string>(), secure: new Map<string, string>() }));
const node = vi.hoisted(() => ({
    reports: [] as { reason: string; at: string }[],
    report: 'takes' as 'takes' | 'refuses' | 'no answer',
    block: 'takes' as 'takes' | 'answer lost',
    line: 'takes' as 'takes' | 'refuses',
}));
/** The node's answer to a report, by whichever way it came. */
const answerTo = vi.hoisted(() => (reason: string, at: string) => {
    if (node.report === 'no answer') return 'no answer' as const;
    if (node.report === 'refuses') return 'refused' as const;
    node.reports.push({ reason, at });
    return 'taken' as const;
});
vi.mock('react-native', () => ({
    Platform: { OS: 'ios' },
    DeviceEventEmitter: { emit: vi.fn(), addListener: vi.fn(() => ({ remove: vi.fn() })) },
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (key: string) => mem.async.get(key) ?? null),
        setItem: vi.fn(async (key: string, value: string) => { mem.async.set(key, value); }),
        removeItem: vi.fn(async (key: string) => { mem.async.delete(key); }),
        getAllKeys: vi.fn(async () => [...mem.async.keys()]),
        multiRemove: vi.fn(async (keys: string[]) => { keys.forEach((k) => mem.async.delete(k)); }),
    },
}));
vi.mock('expo-secure-store', () => ({
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
    getItemAsync: vi.fn(async (key: string) => mem.secure.get(key) ?? null),
    setItemAsync: vi.fn(async (key: string, value: string) => { mem.secure.set(key, value); }),
    deleteItemAsync: vi.fn(async (key: string) => { mem.secure.delete(key); }),
}));
vi.mock('expo-crypto', async () => {
    const { randomBytes } = await import('node:crypto');
    return { getRandomBytes: vi.fn((len: number) => new Uint8Array(randomBytes(len))), randomUUID: () => 'test-uuid' };
});
vi.mock('../nodes', () => ({ getDatabaseFilenameForNode: vi.fn((url: string) => url), addSavedNode: vi.fn(), isGuestNode: vi.fn(async () => false) }));
vi.mock('../db', () => {
    const failed = (message: string, status?: number, code?: string) => Object.assign(new Error(message), { status, code, nodeAnswered: status !== undefined });
    const report = async (reason: string, at: string) => {
        const answer = answerTo(reason, at);
        if (answer === 'no answer') throw failed('Could not reach the node.');
        if (answer === 'refused') throw failed('You are not a member of this community.', 403, 'not_a_member');
        return { success: true };
    };
    return {
        reportAbuse: vi.fn(async (_me: string, _target: string, reason: string) => report(reason, 'https://riverside.example')),
        reportDmLine: vi.fn(async (_c: string, _m: string, _w: string, reason: string, community?: string) => {
            if (node.line === 'refuses') throw failed('That message is not here any more.', 404, 'not_found');
            return report(reason, community ?? 'https://riverside.example');
        }),
    };
});

import { planReportOrBlock, reportsNotSentWords } from '@beanpool/core';
import type { BeanPoolIdentity } from '../identity';

/** A fresh run of the app, with `me` on the phone. */
async function phone() {
    vi.resetModules();
    const identity = await import('../identity');
    const me: BeanPoolIdentity = await identity.draftIdentity('Ana');
    mem.async.set('beanpool_anchor_url', HERE);
    mem.async.set('beanpool_nodes', JSON.stringify([{ url: HERE }, { url: THERE }]));
    await identity.importIdentity(me);
    const blocklist = await import('../blocklist');
    runs.push(blocklist);
    return { me: me.publicKey, blocklist, requests: await import('../request-report'), members: await import('../member-report') };
}
type Phone = Awaited<ReturnType<typeof phone>>;
const runs: { blockSyncsEndedForTests(): Promise<void> }[] = [];

beforeEach(() => {
    mem.async.clear();
    mem.secure.clear();
    Object.assign(node, { reports: [], report: 'takes', block: 'takes', line: 'takes' });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const reply = (status: number, body: object) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) }) as unknown as Response;
        if (url.endsWith('/api/reports')) {
            const answer = answerTo(JSON.parse(String(init?.body)).reason, url.replace('/api/reports', ''));
            if (answer === 'no answer') throw new TypeError('Network request failed');
            return answer === 'taken' ? reply(200, { success: true }) : reply(403, { error: 'You are not a member of this community.', code: 'not_a_member' });
        }
        if (node.block === 'answer lost') throw new TypeError('Network request failed');
        return reply(200, { blocked: [{ publicKey: SAM }], added: [SAM], max: 500 });
    }));
});
afterEach(async () => {
    await Promise.all(runs.splice(0).map((run) => run.blockSyncsEndedForTests()));
    vi.unstubAllGlobals();
});

/** What the member reads after one tap: `went` true when it is said to have gone, `told` when it is said that it did not. */
interface Said { went?: boolean; told?: boolean }
const threw = async (send: () => Promise<Said>): Promise<Said> => { try { return await send(); } catch { return { told: true }; } };
type Send = (on: Phone, reason: string) => Promise<Said>;

/** Report on a request (components/MessageRequestsPane.tsx, app/chat/[id].tsx): "Reported" for the line, else what of it did not go. */
const request = (line: { id: string } | null, community?: string): Send => ({ requests, me }, reason) => threw(async () => {
    const outcome = await requests.reportRequestAndBlock('c1', line, SAM, reason, me, community, 'Sam');
    return { went: outcome === 'reported' };
});
/** The Report and Block sheets (components/ReportBlockSheet.tsx), as they send and as they word what became of it. */
const sheet = (view: 'report' | 'block', also: boolean): Send => ({ members, me }, reason) => threw(async () => {
    const { sends } = planReportOrBlock({ report: view === 'report' || also, block: view === 'block' || also, reason });
    const became = await members.sendReportOrBlock(me, SAM, sends, 'Sam');
    return { went: became === 'sent', told: members.reportNotGoneWords(became, sends).join(' ').includes('Your report could not be sent.') };
});

const PLACES: Record<string, { send: Send; line?: typeof node.line; at?: string; blocks: boolean }> = {
    'message request, its message deleted': { send: request(null), blocks: true },
    'message request, its message refused': { send: request({ id: 'm1' }), line: 'refuses', blocks: true },
    'message request in another community, its message deleted': { send: request(null, THERE), at: THERE, blocks: true },
    'message request, its message there': { send: request({ id: 'm1' }), blocks: false },
    'profile: Report': { send: sheet('report', false), blocks: false },
    'profile: Report, Also block': { send: sheet('report', true), blocks: true },
    'profile, listing, event, enterprise: Block, Also report': { send: sheet('block', true), blocks: true },
};

async function fate({ blocklist, me }: Phone, reason: string, said: Said, at = HERE): Promise<'taken' | 'waiting' | 'told' | 'LOST'> {
    const taken = node.reports.some((r) => r.reason === reason && r.at === at);
    if (said.went) expect(taken, 'said to have gone only once the community took it').toBe(true);
    if (taken) return 'taken';
    const queue = JSON.parse(mem.async.get(`beanpool_pending_abuse_reports:${me}`) ?? '[]') as { reason: string; community: string }[];
    if (queue.some((r) => r.reason === reason && r.community === at)) return 'waiting';
    const untold = await blocklist.notSentReports();
    const words = untold ? reportsNotSentWords(untold.reports).lines : [];
    return said.told || words.includes('Your report about Sam did not go.') ? 'told' : 'LOST';
}

const CHILD = 'Child safety';
describe('a report is taken, kept to be sent again, or told not to have gone', () => {
    for (const [name, place] of Object.entries(PLACES)) {
        describe(name, () => {
            const open = async () => {
                node.line = place.line ?? 'takes';
                const on = await phone();
                return { on, tap: async (reason: string) => fate(on, reason, await place.send(on, reason), place.at) };
            };
            for (const reason of [CHILD, 'Spam or scam']) {
                it(`${reason}, a new block, then the same again: taken`, async () => {
                    const { on, tap } = await open();
                    expect(await tap(reason)).toBe('taken');
                    expect(await on.blocklist.isUserBlocked(SAM)).toBe(place.blocks || name.startsWith('message request'));
                    expect(await tap(reason)).toBe('taken');
                });

                it(`${reason}, blocked already: taken`, async () => {
                    const { on, tap } = await open();
                    await on.blocklist.blockUser(SAM);
                    expect(node.reports).toEqual([]);
                    expect(await tap(reason)).toBe('taken');
                });

                it(`${reason}, the block's answer lost: taken all the same`, async () => {
                    const { tap } = await open();
                    node.block = 'answer lost';
                    expect(await tap(reason)).toBe('taken');
                });

                it(`${reason}, refused for good: told`, async () => {
                    const { tap } = await open();
                    node.report = 'refuses';
                    expect(await tap(reason)).toBe('told');
                });

                it(`${reason}, no answer, then given up on: kept or told, then told`, async () => {
                    const { on, tap } = await open();
                    node.report = 'no answer';
                    expect(await tap(reason)).toBe(place.blocks ? 'waiting' : 'told');
                    node.report = 'refuses';
                    await on.blocklist.retryPendingReports();
                    expect(await fate(on, reason, place.blocks ? {} : { told: true }, place.at)).toBe('told');
                });
            }

            it('Other, then Child safety: both are taken, someone blocked by the first or not', async () => {
                const { tap } = await open();
                expect(await tap('Other')).toBe('taken');
                expect(await tap(CHILD)).toBe('taken');
            });
        });
    }
});

describe('the table holds every place on the phone that reports a person', () => {
    const root = join(__dirname, '..', '..');
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === '__tests__' ? [] : files(join(dir, e.name)))
        : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
    const all = ['app', 'components', 'utils', 'services'].flatMap((d) => files(join(root, d))).map((f) => [relative(root, f).split(sep).join('/'), readFileSync(f, 'utf8')] as const);
    const using = (what: RegExp) => all.filter(([, src]) => what.test(src)).map(([f]) => f).sort();

    it('with a block: the two ways above and no other', () => {
        expect(using(/\bsendReportOrBlock\(/)).toEqual(['components/ReportBlockSheet.tsx', 'utils/member-report.ts']);
        expect(using(/\breportRequestAndBlock\(/)).toEqual(['app/chat/[id].tsx', 'components/MessageRequestsPane.tsx', 'utils/request-report.ts']);
    });

    // A report on its own is never kept: each of these says that it went after the community took it, or says why it did not.
    const ALONE: Record<string, RegExp> = {
        'app/post/[id].tsx': /await reportAbuse\(/,
        'app/treasury-detail.tsx': /await reportAbuse\(/,
        'components/EventDetail.tsx': /await reportAbuse\(/,
        'components/ListingCopy.tsx': /await reportAbuse\(/,
        'components/learn/KnowledgeDetail.tsx': /await reportAbuse\(/,
        'components/EventChatView.tsx': /\breportEvent\(/,
        'components/GroupChatView.tsx': /\breportGroupChatLine\(/,
        'app/chat/[id].tsx': /await reportDmLine\(/,
        'app/forum/[id].tsx': /await reportForumPost\(/,
        'app/outside-chat/[id].tsx': /await reportOutsideLine\(/,
        'components/PulseFeedCard.tsx': /await onReport\(/,
    };
    it('alone: every one is on this list', () => {
        const alone = /(?<!function )\b(reportAbuse|reportEvent|reportGroupChatLine|reportDmLine|reportForumPost|reportOutsideLine|onReport)\((?!\s*\w+:)/;
        expect(using(alone).filter((f) => !f.startsWith('utils/'))).toEqual(Object.keys(ALONE).sort());
    });
    for (const [file, call] of Object.entries(ALONE)) {
        it(`alone, ${file}: "Reported" after the community took it, and a failure says so`, () => {
            const src = all.find(([f]) => f === file)![1];
            const from = src.search(call);
            expect(from).toBeGreaterThan(-1);
            const rest = src.slice(from);
            const failure = rest.search(/\} catch \(\w+(: any)?\) \{/);
            expect(failure).toBeGreaterThan(-1);
            const failed = rest.slice(failure, failure + 700);
            expect(failed).toMatch(/Alert\.alert\(\s*(halfDone \? t\('Reported'\) : )?t\('(Not sent|Not saved|Error|Could not report)'\)/);
            // The one failure that says "Reported" is of the block: the report went.
            expect(rest.slice(0, failure)).not.toMatch(/t\('(Not sent|Error)'\)/);
            expect(rest).toMatch(/t\('Reported'\)|LEARN_LINES\.reported/);
        });
    }
});
