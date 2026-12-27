/**
 * The poll in the Market (DESIGN-market-small-screens-2612 §3.3 and question 8, slice SM3). On a small screen the list card
 * is short: the question, "Closes 12 Feb" and "Vote ›", one button that opens the poll's page. At every width, no running
 * result (no bar, count, percentage or voter) shows before the member's own vote; the poll's page and the grid follow the
 * same rule, and a visitor, who has no vote, reads the counts.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDate } from '@beanpool/core';
import { PollCard } from './PollCard';

vi.mock('../lib/api', async () => ({
    ...(await vi.importActual<typeof import('../lib/api')>('../lib/api')),
    votePoll: vi.fn(), closePoll: vi.fn(), myNodeRoleOnce: vi.fn(async () => null),
}));

const me: any = { publicKey: 'me-pk', privateKey: 'k', callsign: 'Me' };
const closes = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + 9, 12);
const CLOSES = `Closes ${formatDate(closes, 'day-month')}`;
const poll: any = {
    id: 'poll-short', type: 'poll', category: 'community', title: 'What would make trading here easier for you this month?',
    authorPublicKey: 'alice-pk', authorCallsign: 'Alice', createdAt: new Date().toISOString(), status: 'active', active: true,
    credits: 0, priceType: 'fixed', repeatable: false, pollClosesAt: closes.toISOString(), totalVotes: 5, userVotedOptionId: null, pollOpenVote: true,
    pollOptions: [{ id: 'a', text: 'Better matches', votes: 3, percentage: 60 }, { id: 'b', text: 'More events', votes: 2, percentage: 40 }],
    pollVotes: [{ voterPubkey: 'v1', voterCallsign: 'Bob', optionId: 'a', createdAt: new Date().toISOString() }],
};

function screenOf(width: number, textSize = '') {
    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true });
    document.documentElement.style.fontSize = textSize;
}
afterEach(() => { cleanup(); screenOf(1024); });

describe('the short poll card on a small screen', () => {
    it('is the question on two lines, the date and "Vote ›": one button that opens the poll', () => {
        screenOf(320, '130%');
        const onOpen = vi.fn();
        render(<PollCard post={poll} identity={me} viewMode="list" onOpen={onOpen} />);
        expect(screen.getByTestId('poll-short-question').className).toContain('line-clamp-2');
        expect(screen.getByTestId('poll-status').textContent).toBe(CLOSES);
        expect(screen.getByTestId('poll-short-action').textContent).toBe('Vote ›');
        expect(screen.getAllByRole('button')).toEqual([screen.getByTestId('poll-short-card')]);
        expect(screen.queryByText('Better matches')).toBeNull();
        expect(screen.queryByRole('progressbar')).toBeNull();
        expect(document.body.textContent).not.toMatch(/%|votes? cast|Voters/);
        fireEvent.click(screen.getByTestId('poll-short-card'));
        expect(onOpen).toHaveBeenCalledTimes(1);
    });

    it('says "You answered ✓" once voted, and "See results ›" once closed', () => {
        screenOf(320, '130%');
        render(<PollCard post={{ ...poll, userVotedOptionId: 'a' }} identity={me} viewMode="list" onOpen={vi.fn()} />);
        expect(screen.getByTestId('poll-short-action').textContent).toBe('You answered ✓');
        cleanup();
        render(<PollCard post={{ ...poll, status: 'completed' }} identity={me} viewMode="list" onOpen={vi.fn()} />);
        expect(screen.getByTestId('poll-short-action').textContent).toBe('See results ›');
        expect(screen.getByTestId('poll-status').textContent).toBe('Closed');
    });

    it("is not the poll's own page, which has the answers at any width", () => {
        screenOf(320, '130%');
        render(<PollCard post={poll} identity={me} />);
        expect(screen.queryByTestId('poll-short-card')).toBeNull();
        expect(screen.getByText('Better matches')).toBeInTheDocument();
    });
});

describe('no result before the member has voted', () => {
    it.each([['the list card from 360 up', 'list' as const], ["the poll's page", undefined]])('%s: the answers, with no bar, count, percentage or voters', (_where, viewMode) => {
        screenOf(800);
        render(<PollCard post={poll} identity={me} viewMode={viewMode} />);
        expect(screen.getByText('Better matches')).toBeInTheDocument();
        expect(screen.queryByRole('progressbar')).toBeNull();
        expect(screen.queryByTestId('poll-option-result')).toBeNull();
        expect(screen.queryByText(/Show Voters/)).toBeNull();
        expect(document.body.textContent).not.toMatch(/%/);
        // The turnout stays: it says nothing of how the vote is going.
        expect(screen.getByText(/5 votes cast/)).toBeInTheDocument();
    });

    it('once voted, closed, or read by a visitor: the bars, the counts and the percentages', () => {
        screenOf(800);
        for (const [post, props] of [[{ ...poll, userVotedOptionId: 'a' }, { identity: me }], [{ ...poll, status: 'completed' }, { identity: me }], [poll, { visitor: true }]] as const) {
            render(<PollCard post={post} {...props} />);
            expect(screen.getAllByRole('progressbar')).toHaveLength(2);
            expect(screen.getByText('60%')).toBeInTheDocument();
            cleanup();
        }
    });
});
