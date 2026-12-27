/**
 * People on the web: removing a friend is asked first and sticks (bug + UX sweep 23 Dec, bundle B6: P26, P25, W25).
 *
 * The community removes first and the list follows: one it took, or had no such friend for, takes them off; anything
 * else is said in a line and they stay listed (the phone's sync mirrors the community's list, so a removal it never took
 * would come back there). The question is the phone's: "Remove {name} from your friends?". The whole row opens the
 * person, as on the phone, and the empty Friends line's "Community" opens Community.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PeoplePage } from './PeoplePage';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';

vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../lib/blocklist', () => ({ getBlockedUsers: vi.fn(() => []), onBlocklistUpdated: vi.fn(() => () => {}) }));
vi.mock('./InvitePage', () => ({ InvitePage: () => <div data-testid="invite-page" /> }));
vi.mock('../lib/visitor-lobby-gate', () => ({ communityInfoOnce: vi.fn(async () => ({})) }));
vi.mock('../lib/member-area', () => ({ readMyArea: vi.fn(async () => null) }));

const ME = 'a'.repeat(64);
const BOB = 'b'.repeat(64);
const ZED = 'z'.repeat(64);
const identity: BeanPoolIdentity = { publicKey: ME, privateKey: 'mock-private-key-hex', callsign: 'Me', createdAt: '2026-09-17T00:00:00.000Z' };
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
/** A removal whose answer was lost: the community may have taken it, so never "still your friend" (core LOST_ANSWER_WORDS). */
const LOST = 'Your community’s server didn’t answer, so they may have been removed from your friends. Remove them again to find out.';
const NOT_REMOVED = 'That did not go through, so they are still your friend. Please try again.';
type Answer = 'took' | 'none-there' | 'refused' | 'unreachable' | 'gateway' | 'proxy-refused';
/** What api.ts refusalError throws for an answer that isn't the node's JSON: its status text, its status, `unsaid`. */
const page = (status: number, words: string) => Object.assign(new Error(words), { status, unsaid: true });

beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(api, 'getFriends').mockResolvedValue([{ publicKey: BOB, callsign: 'Bob', avatarUrl: null, addedAt: ago(2), isGuardian: false } as any]);
    vi.spyOn(api as any, 'getAddedYou').mockResolvedValue({ addedYou: [], more: 0 });
    vi.spyOn(api, 'getMembers').mockResolvedValue([
        { publicKey: BOB, callsign: 'Bob', avatarUrl: null, joinedAt: ago(40), invitedBy: '', inviteCode: '' },
        { publicKey: ZED, callsign: 'Zed', avatarUrl: null, joinedAt: ago(9), invitedBy: '', inviteCode: '' },
    ] as any);
});
afterEach(() => cleanup());

async function removeBob(answer: Answer, confirmed = true) {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(confirmed);
    const remove = vi.spyOn(api, 'removeFriendApi');
    if (answer === 'took') remove.mockResolvedValue({ success: true });
    else if (answer === 'none-there') remove.mockRejectedValue(new Error('Failed to remove friend — friend relationship not found'));
    else if (answer === 'refused') remove.mockRejectedValue(new Error('The community is busy. Try again soon.'));
    else if (answer === 'gateway') remove.mockRejectedValue(page(502, 'Bad Gateway'));
    else if (answer === 'proxy-refused') remove.mockRejectedValue(page(403, 'Forbidden'));
    else remove.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<PeoplePage identity={identity} onNavigate={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Bob from friends' }));
    expect(confirm).toHaveBeenCalledWith('Remove Bob from your friends?');
    return remove;
}

describe('removing a friend on the web', () => {
    // [the community's answer, Bob still listed, the line shown]
    const ROWS: Array<[Answer, boolean, string | null]> = [
        ['took', false, null],
        ['none-there', false, null],
        ['refused', true, 'The community is busy. Try again soon.'],
        // A lost answer (the browser's "Failed to fetch", a gateway's page): it may have gone, and Remove again finds out.
        ['unreachable', true, LOST],
        ['gateway', true, LOST],
        // A proxy's page below 500 turned it away: nothing was removed, never its "Forbidden".
        ['proxy-refused', true, NOT_REMOVED],
    ];
    it.each(ROWS)('the community %s: still listed %s, says %s', async (answer, listed, line) => {
        const remove = await removeBob(answer);
        await waitFor(() => expect(remove).toHaveBeenCalledWith(ME, BOB));
        if (line) expect(await screen.findByTestId('remove-refusal')).toHaveTextContent(line);
        else await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove Bob from friends' })).toBeNull());
        expect(screen.queryByTestId('remove-refusal')?.textContent ?? null).toBe(line);
        expect(!!screen.queryByRole('button', { name: 'Remove Bob from friends' })).toBe(listed);
    });

    it('asked first: Cancel sends nothing and keeps them', async () => {
        const remove = await removeBob('took', false);
        expect(remove).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'Remove Bob from friends' })).toBeInTheDocument();
        expect(screen.queryByTestId('remove-refusal')).toBeNull();
    });
});

describe('the whole row opens the person, as on the phone', () => {
    it('Friends: a tap on the row\'s middle (its "Added" line) opens them; Remove and Message stay their own', async () => {
        const open = vi.fn();
        const navigate = vi.fn();
        render(<PeoplePage identity={identity} onNavigate={navigate} onOpenProfile={open} />);
        const row = (await screen.findByText('Added 2d ago')).closest('[data-testid="friend-row"]') as HTMLElement;
        fireEvent.click(screen.getByText('Added 2d ago'));
        expect(open).toHaveBeenCalledWith(BOB);
        const opener = screen.getByRole('button', { name: "View Bob's profile" });
        expect(row.contains(opener)).toBe(true);
        // It fills the row as the Community row's does (grow; flex-1's zero basis let 💬 and Remove crush the name: walk 25 Dec).
        expect(opener.className).toMatch(/\bgrow\b/);
        expect(opener.contains(screen.getByRole('button', { name: 'Message Bob' }))).toBe(false);
        expect(opener.contains(screen.getByRole('button', { name: 'Remove Bob from friends' }))).toBe(false);
    });

    it('Community: a tap on the row\'s "Joined" line opens them', async () => {
        const open = vi.fn();
        render(<PeoplePage identity={identity} initialView="community" onOpenProfile={open} />);
        fireEvent.click(await screen.findByText('Joined 1w ago'));
        expect(open).toHaveBeenCalledWith(ZED);
        expect(screen.getByRole('button', { name: "View Zed's profile" }).className).toMatch(/\bgrow\b/);
    });
});

describe('Friends with nobody yet', () => {
    it('"Community" in the line opens Community', async () => {
        vi.spyOn(api, 'getFriends').mockResolvedValue([]);
        const onViewChange = vi.fn();
        render(<PeoplePage identity={identity} onViewChange={onViewChange} />);
        await screen.findByText('No friends yet');
        fireEvent.click(screen.getByRole('button', { name: 'Community' }));
        expect(onViewChange).toHaveBeenCalledWith('community');
        expect(screen.getByRole('tab', { name: '🏘️ Community' })).toHaveAttribute('aria-selected', 'true');
    });
});

// Slice SM9 (23 Dec sweep N19, decided 27 Dec): a row is one line, at most 64 px at 320 px with 130% text; e2e/people-row-shots.mjs
// measures that in a browser. The buttons sit beside the name, and a long name is cut with an ellipsis, never wrapped under
// them and never broken mid-word ("Tes / s", owed web walk 25 Dec: the person's button grows from the name's own width).
describe('a person\'s row is one line: friend and Community rows laid out alike', () => {
    for (const [which, testId] of [['Friends', 'friend-row'], ['Community', 'community-row']] as const) {
        it(which, async () => {
            render(<PeoplePage identity={identity} onNavigate={vi.fn()} />);
            if (which === 'Community') fireEvent.click(await screen.findByRole('tab', { name: /Community/ }));
            const row = (await screen.findAllByTestId(testId))[0];
            expect(row).toHaveClass('flex', 'items-center');
            expect(row).not.toHaveClass('flex-wrap');
            const person = row.children[0] as HTMLElement;
            expect(person).toHaveClass('grow', 'min-w-0');
            expect(person).not.toHaveClass('flex-1');
            expect(within(person).getByTestId('person-name')).toHaveClass('truncate');
            const buttons = row.children[1] as HTMLElement;
            expect(buttons).toHaveClass('shrink-0', 'ml-auto');
        });
    }
});
