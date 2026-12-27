/** The bar that tells the member of a report that waits or was given up on (ReportNewsBar.tsx), over the real queue (lib/blocklist.ts). */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportNewsBar } from './ReportNewsBar';
import { blockUser, resetBlocklistForTests, retryPendingReports, startBlocklist } from '../lib/blocklist';
import * as api from '../lib/api';

vi.mock('../lib/api', () => ({ reportAbuse: vi.fn(), getBlockList: vi.fn(), addToBlockList: vi.fn(), removeFromBlockList: vi.fn(), clearBlockList: vi.fn() }));

const ME = 'a1'.repeat(32);
const [SAM, KIT] = ['b2', 'c3'].map((p) => p.repeat(32));
const WAITS = (who: string) => `Your report about ${who} has not gone yet. It is tried again while this page stays open. If you close the page first, report them again from their profile.`;
const AGAIN = "To send a report again, open the member's profile, tap ⋯ (More options), then Report.";
const DANGER = 'If a child is in danger right now, call your local emergency number first.';
const lines = () => [...screen.getByTestId('report-news').querySelectorAll('p')].map((p) => p.textContent);

beforeEach(async () => {
    resetBlocklistForTests();
    vi.mocked(api.getBlockList).mockResolvedValue({ blocked: [], max: 500 });
    vi.mocked(api.addToBlockList).mockImplementation(async (key) => ({ blocked: [], max: 500, added: [key as string] }) as never);
    vi.mocked(api.reportAbuse).mockReset().mockRejectedValue(new Error('Failed to fetch'));
    startBlocklist(ME);
    render(<ReportNewsBar />);
    await act(async () => {});
});

describe('a report that did not go is told on the web', () => {
    it('nothing to tell, no bar', () => {
        expect(screen.queryByTestId('report-news')).toBeNull();
    });

    it('one that waits: whose, that it goes with the page, and for Child safety what to do now; closed, it is not said again', async () => {
        await act(async () => { await blockUser(SAM, ME, 'Other', undefined, 'Sam'); });
        expect(screen.getByRole('alert')).toBe(screen.getByTestId('report-news'));
        expect(lines()).toEqual([WAITS('Sam')]);
        await act(async () => { await blockUser(KIT, ME, 'Child safety: a'); });
        expect(lines()).toEqual([WAITS('Sam'), WAITS('a member'), DANGER]);
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        await act(async () => { await retryPendingReports(); });
        expect(screen.queryByTestId('report-news')).toBeNull();
    });

    it('one given up on after it was read as waiting is told, with how to send it again; closed, never again', async () => {
        await act(async () => { await blockUser(SAM, ME, 'Child safety: a', undefined, 'Sam'); });
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        vi.mocked(api.reportAbuse).mockRejectedValue(Object.assign(new Error('x'), { status: 403, code: 'not_a_member' }));
        await act(async () => { await retryPendingReports(); });
        expect(lines()).toEqual(['Your report about Sam did not go.', AGAIN, DANGER]);
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        await act(async () => { await retryPendingReports(); });
        expect(screen.queryByTestId('report-news')).toBeNull();
    });

    it('one that goes by itself takes its line away', async () => {
        await act(async () => { await blockUser(SAM, ME, 'Other', undefined, 'Sam'); });
        vi.mocked(api.reportAbuse).mockResolvedValue({ success: true });
        await act(async () => { await retryPendingReports(); });
        expect(screen.queryByTestId('report-news')).toBeNull();
    });
});
