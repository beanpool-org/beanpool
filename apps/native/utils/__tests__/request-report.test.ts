/** Which line Report on a request hands over, and what it reads as (utils/request-report.ts). */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../db', () => ({ reportDmLine: vi.fn() }));
vi.mock('../blocklist', () => ({ blockUser: vi.fn(), isUserBlocked: vi.fn() }));

import { busyError } from '@beanpool/core';
import { reportDmLine } from '../db';
import { blockUser, isUserBlocked } from '../blocklist';
import { ReportedNotBlockedError, reportRequestAndBlock, requestLineIn, wordsOfLine } from '../request-report';

const ME = 'me-key';
const line = (id: string, senderId: string, rawTimestamp: string, o: object = {}) => ({ id, senderId, rawTimestamp, timestamp: 'shown', ...o });
/** The request's `at`: the lines below are at or after it, unless a case says otherwise. */
const AT = '2026-11-01T09:00:00.000Z';

describe('requestLineIn', () => {
    it('is the other person\'s newest line by the node\'s time, in any order, whatever the bubble\'s clock face says', () => {
        const older = { ...line('a', 'bo', '2026-11-01T09:00:00.000Z'), timestamp: '9:00 pm' };
        const newer = { ...line('b', 'bo', '2026-11-01T14:00:00.000Z'), timestamp: '2:00 pm' };
        expect(requestLineIn([older, newer], ME, AT)?.id).toBe('b');
        expect(requestLineIn([newer, older], ME, AT)?.id).toBe('b');
    });

    it('is never my own line or the node\'s notice, and null with no line of theirs', () => {
        const mine = line('m', ME, '2026-11-01T15:00:00.000Z');
        const notice = line('n', 'SYSTEM', '2026-11-01T16:00:00.000Z');
        const system = line('s', 'bo', '2026-11-01T17:00:00.000Z', { type: 'system' });
        expect(requestLineIn([line('b', 'bo', '2026-11-01T14:00:00.000Z'), mine, notice, system], ME, AT)?.id).toBe('b');
        expect(requestLineIn([mine, notice], ME, AT)).toBeNull();
    });

    // The deciding review of #2705: a delete leaves the request waiting, and the node refuses a tombstone (400 disclosure_form).
    it('is never a tombstone: an older line of theirs if there is one, else null', () => {
        const older = line('a', 'bo', '2026-11-01T09:00:00.000Z');
        const deleted = line('b', 'bo', '2026-11-01T14:00:00.000Z', { type: 'removed' });
        const removed = line('c', 'bo', '2026-11-01T15:00:00.000Z', { metadata: { removed: true } });
        expect(requestLineIn([older, deleted, removed], ME, AT)?.id).toBe('a');
        expect(requestLineIn([deleted], ME, AT)).toBeNull();
    });

    // The deciding review of #2705: a request lapses after 30 days, and the opener's next line is a new request. If they delete
    // that, the line of the lapsed one is no line of this request: the web says no report went, and so does the phone.
    it('stops at the request\'s `at`: a line from before it is never handed over, as on the web', () => {
        const lapsed = line('old', 'bo', '2026-10-01T09:00:00.000Z');
        const deleted = line('new', 'bo', AT, { type: 'removed' });
        expect(requestLineIn([lapsed, deleted], ME, AT)).toBeNull();
        expect(requestLineIn([lapsed, line('next', 'bo', AT)], ME, AT)?.id).toBe('next');
    });

    it('counts a line at the request\'s `at`, and none with no `at` or no time, as the web and core do', () => {
        const atIt = line('a', 'bo', AT);
        expect(requestLineIn([atIt], ME, AT)?.id).toBe('a');
        expect(requestLineIn([atIt], ME, null)).toBeNull();
        expect(requestLineIn([atIt], ME, undefined)).toBeNull();
        expect(requestLineIn([{ id: 'x', senderId: 'bo' }], ME, AT)).toBeNull();
    });
});

describe('reportRequestAndBlock', () => {
    const LINE = { id: 'l1', text: 'Buy my crypto' };
    beforeEach(() => {
        vi.mocked(reportDmLine).mockReset();
        vi.mocked(blockUser).mockReset().mockResolvedValue(true);
        vi.mocked(isUserBlocked).mockReset().mockResolvedValue(false);
    });
    const refusal = (status: number) => Object.assign(new Error('refused'), { status });

    it('reports the line, then blocks with no second report', async () => {
        await expect(reportRequestAndBlock('c1', LINE, 'bo', 'Harassment', ME)).resolves.toBe('reported');
        expect(reportDmLine).toHaveBeenCalledWith('c1', 'l1', 'Buy my crypto', 'Harassment');
        expect(blockUser).toHaveBeenCalledWith('bo');
    });

    // The deciding review of #2705: a sender who deletes their line must not take the moderators out of it. On main, Block on
    // this card always filed a report of the person, and with no reporter blockUser files none.
    it('with no line left, the block reports the person, in this account\'s name and with the member\'s reason', async () => {
        await expect(reportRequestAndBlock('c1', null, 'bo', 'Harassment', ME)).resolves.toBe('no_line');
        expect(reportDmLine).not.toHaveBeenCalled();
        expect(blockUser).toHaveBeenCalledWith('bo', ME, 'Harassment');
    });

    it('Child safety and the member\'s own words go with that report as they were chosen, so the urgent alert still fires', async () => {
        await reportRequestAndBlock('c1', null, 'bo', 'Child safety: they asked my age', ME);
        expect(blockUser).toHaveBeenCalledWith('bo', ME, 'Child safety: they asked my age');
    });

    it('their name goes with that report, to say whose it was if it never goes; a report that went as the line needs none', async () => {
        await reportRequestAndBlock('c1', null, 'bo', 'Harassment', ME, undefined, 'Bo');
        expect(blockUser).toHaveBeenLastCalledWith('bo', ME, 'Harassment', undefined, 'Bo');
        await reportRequestAndBlock('c1', LINE, 'bo', 'Harassment', ME, undefined, 'Bo');
        expect(blockUser).toHaveBeenLastCalledWith('bo');
    });

    it('a refusal by the node never costs the block, and the block reports the person: what this phone holds may be a line the node has no more', async () => {
        for (const status of [404, 400, 403]) {
            vi.mocked(blockUser).mockClear();
            vi.mocked(reportDmLine).mockRejectedValueOnce(refusal(status));
            await expect(reportRequestAndBlock('c1', LINE, 'bo', 'Harassment', ME)).resolves.toBe('refused');
            expect(blockUser).toHaveBeenCalledWith('bo', ME, 'Harassment');
        }
    });

    it('over the hourly limit it blocks and reports nobody: a report of the person would meet the same limit', async () => {
        vi.mocked(reportDmLine).mockRejectedValueOnce(refusal(429));
        await expect(reportRequestAndBlock('c1', LINE, 'bo', 'Harassment', ME)).resolves.toBe('over_limit');
        expect(blockUser).toHaveBeenCalledWith('bo');
    });

    // Deciding review of #2960 (round 2): a busy network's 429 (Cloudflare in front of the node; core busyError, status 429,
    // code `busy`, no node answer) was read as the moderators' hourly limit, so Report blocked the sender with NO report
    // (Child safety included) and said "You have sent a lot of reports recently". It is no answer from the node.
    it('a busy network blocks nobody and reports nobody: the busy sentence throws, the sheet stays for a second try', async () => {
        vi.mocked(reportDmLine).mockRejectedValueOnce(busyError('3'));
        await expect(reportRequestAndBlock('c1', LINE, 'bo', 'Child safety: they asked my age', ME)).rejects.toThrow('Busy right now. Try again in a moment.');
        expect(blockUser).not.toHaveBeenCalled();
        // The second try sends the report, with its reason, and only then blocks.
        vi.mocked(reportDmLine).mockResolvedValueOnce(undefined as never);
        await expect(reportRequestAndBlock('c1', LINE, 'bo', 'Child safety: they asked my age', ME)).resolves.toBe('reported');
        expect(reportDmLine).toHaveBeenLastCalledWith('c1', 'l1', 'Buy my crypto', 'Child safety: they asked my age');
        expect(blockUser).toHaveBeenCalledTimes(1);
        expect(blockUser).toHaveBeenCalledWith('bo');
    });

    it("the node's own report limit (its JSON 429, a node answer) is no busy error: it still blocks without a report", async () => {
        vi.mocked(reportDmLine).mockRejectedValueOnce(Object.assign(new Error('You have sent a lot of reports recently.'), { status: 429, code: 'rate_limited', nodeAnswered: true }));
        await expect(reportRequestAndBlock('c1', LINE, 'bo', 'Harassment', ME)).resolves.toBe('over_limit');
        expect(blockUser).toHaveBeenCalledWith('bo');
    });

    it('no answer from the node blocks nobody: the sheet stays for a second try', async () => {
        vi.mocked(reportDmLine).mockRejectedValueOnce(new Error('Network request failed'));
        await expect(reportRequestAndBlock('c1', LINE, 'bo', 'Harassment', ME)).rejects.toThrow('Network request failed');
        expect(blockUser).not.toHaveBeenCalled();
    });

    it('a block that did not happen says "Reported" only when the report went', async () => {
        vi.mocked(blockUser).mockResolvedValue(false);
        await expect(reportRequestAndBlock('c1', LINE, 'bo', 'Harassment', ME)).rejects.toBeInstanceOf(ReportedNotBlockedError);
        await expect(reportRequestAndBlock('c1', null, 'bo', 'Harassment', ME)).rejects.not.toBeInstanceOf(ReportedNotBlockedError);
        vi.mocked(reportDmLine).mockRejectedValueOnce(refusal(429));
        await expect(reportRequestAndBlock('c1', LINE, 'bo', 'Harassment', ME)).rejects.not.toBeInstanceOf(ReportedNotBlockedError);
    });
});

describe('wordsOfLine', () => {
    it('is what it reads as here, and never the words standing in for a line that did not open', () => {
        expect(wordsOfLine({ text: 'Hello' })).toBe('Hello');
        expect(wordsOfLine({ text: 'This message could not be verified', unattributed: true })).toBe('');
        expect(wordsOfLine({ text: null })).toBe('');
    });
});
