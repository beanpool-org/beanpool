/**
 * A report that could not go, or went (the walk of 28 Dec): the app's own sentence, never the browser's "Failed to fetch";
 * the emergency line for Child safety; what became of it brought into view and focused; no Submit for a report that went.
 */
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportModal } from './ReportModal';
import { MemberSheet } from './MemberSheet';
import { reportAbuse } from '../lib/api';
import { requestReportNotSentWords } from '../lib/dm-requests';

vi.mock('../lib/api', async (actual) => ({
    ...(await actual<typeof import('../lib/api')>()),
    reportAbuse: vi.fn(),
    membersByKeys: vi.fn().mockResolvedValue([]),
}));

const EMERGENCY = 'If a child is in danger right now, call your local emergency number first.';
const FAILED = 'Failed to submit report. Please try again.';
const offline = () => vi.mocked(reportAbuse).mockRejectedValue(new TypeError('Failed to fetch'));
const card = (extra: Record<string, unknown> = {}) => render(
    <ReportModal isOpen onClose={() => {}} reporterPubkey="me" targetPubkey="them" targetName="Alice" {...extra} />,
);
const send = (reason: RegExp) => {
    fireEvent.click(screen.getByRole('button', { name: reason }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit report' }));
};

const scrolled = vi.fn();
beforeEach(() => {
    vi.mocked(reportAbuse).mockReset().mockResolvedValue({ success: true });
    scrolled.mockReset();
    Element.prototype.scrollIntoView = scrolled;
});

describe('the report card', () => {
    it('with no network says its own sentence, and the emergency line for Child safety', async () => {
        offline();
        card();
        send(/^Child safety$/);
        const said = await screen.findByTestId('report-error');
        expect(said.textContent).toContain(FAILED);
        expect(said.textContent).toContain(EMERGENCY);
        expect(document.body.textContent).not.toContain('Failed to fetch');
        await waitFor(() => expect(document.activeElement).toBe(said));
        expect(scrolled).toHaveBeenCalled();
    });

    it('any other reason that did not go has no emergency line', async () => {
        offline();
        card();
        send(/^Spam or scam$/);
        expect((await screen.findByTestId('report-error')).textContent).toBe(FAILED);
    });

    it('a gateway page in the node\'s place reads as its own sentence, never the proxy\'s words', async () => {
        vi.mocked(reportAbuse).mockRejectedValue(Object.assign(new Error('Gateway Timeout'), { status: 504, unsaid: true }));
        card();
        send(/^Other$/);
        expect((await screen.findByTestId('report-error')).textContent).toBe(FAILED);
    });

    it('a report that went: the sentence has the focus, is scrolled to, and Submit is gone', async () => {
        card();
        send(/^Spam or scam$/);
        const said = await screen.findByTestId('report-sent');
        await waitFor(() => expect(document.activeElement).toBe(said));
        expect(scrolled).toHaveBeenCalled();
        expect(screen.queryByRole('button', { name: 'Submit report' })).toBeNull();
        expect(said.className).toContain('text-bp-ink-success');
    });

    it('a report sent before the card has taken its first focus: the sentence keeps the focus', async () => {
        vi.useFakeTimers();
        try {
            card();
            send(/^Spam or scam$/);
            await act(async () => { await Promise.resolve(); });
            const said = screen.getByTestId('report-sent');
            expect(document.activeElement).toBe(said);
            act(() => { vi.advanceTimersByTime(200); });
            expect(document.activeElement).toBe(said);
        } finally {
            vi.useRealTimers();
        }
    });

    it('opening the card with nothing sent puts the focus on the card', () => {
        vi.useFakeTimers();
        try {
            card();
            act(() => { vi.advanceTimersByTime(200); });
            expect(document.activeElement).toBe(screen.getByRole('dialog').firstElementChild);
        } finally {
            vi.useRealTimers();
        }
    });

    it.each(['over_limit', 'no_line', 'refused'] as const)('a report that did not go as asked (%s) is never in the success green', async (outcome) => {
        card({ onSubmitReason: async () => requestReportNotSentWords(outcome) });
        send(/^Spam or scam$/);
        const said = await screen.findByTestId('report-sent');
        expect(said.textContent).toContain(requestReportNotSentWords(outcome));
        expect(said.className).not.toContain('success');
        expect(said.className).toContain('text-bp-ink-warning');
    });

    it('done but not as asked: that sentence in place of the form, with Done and no Submit', async () => {
        card({ onSubmitReason: async () => 'You have sent a lot of reports recently, so this one did not go. They are blocked.' });
        send(/^Child safety$/);
        const said = await screen.findByTestId('report-sent');
        expect(said.textContent).toContain('so this one did not go');
        expect(said.textContent).toContain(EMERGENCY);
        await waitFor(() => expect(document.activeElement).toBe(said));
        expect(screen.queryByRole('button', { name: 'Submit report' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    });
});

describe('the member sheet\'s Report', () => {
    it('with no network says its own sentence and the emergency line, never "Failed to fetch"', async () => {
        offline();
        render(<MemberSheet kind="report" me="me" targetPubkey={'a'.repeat(64)} name="Alice" onClose={() => {}} />);
        const sheet = screen.getByTestId('member-sheet-report');
        fireEvent.click(within(sheet).getByRole('button', { name: /^Child safety$/ }));
        fireEvent.click(within(sheet).getByTestId('member-sheet-go'));
        const said = await screen.findByTestId('member-sheet-error');
        expect(said.textContent).toContain(FAILED);
        expect(said.textContent).toContain(EMERGENCY);
        expect(document.body.textContent).not.toContain('Failed to fetch');
        await waitFor(() => expect(document.activeElement).toBe(said));
    });
});
