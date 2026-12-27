/**
 * The web's one Report / Block / Unblock sheet (DESIGN-web-phone-parity-2612-fable.md §2.3, slice R2). The rule and the words
 * are core's (packages/beanpool-core member-report.test.ts); here: what the sheet sends, in which order, and what it says when
 * part of it fails. The doors that open it are held in their own pages' tests, with member-sheet.test-support.ts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberSheet, type MemberSheetProps } from './MemberSheet';
import { reportAbuse } from '../lib/api';
import { blockUser, isUserBlocked, unblockUser } from '../lib/blocklist';
import { membersByKeys } from '../lib/members-on-demand';

vi.mock('../lib/api', () => ({ reportAbuse: vi.fn() }));
vi.mock('../lib/blocklist', () => ({ blockUser: vi.fn(), unblockUser: vi.fn(), isUserBlocked: vi.fn() }));
vi.mock('../lib/blocked-here', () => ({ afterBlockWords: vi.fn(async (said: string) => `${said}\n\nBlocked in Riverside.`) }));
vi.mock('../lib/members-on-demand', () => ({ memberKeysBatches: (keys: string[]) => [keys], membersByKeys: vi.fn() }));

const report = vi.mocked(reportAbuse);
const block = vi.mocked(blockUser);
const THEM = 'them-pk';

beforeEach(() => {
    vi.clearAllMocks();
    report.mockResolvedValue({ success: true } as any);
    block.mockResolvedValue(true as any);
    vi.mocked(unblockUser).mockResolvedValue(true as any);
    vi.mocked(isUserBlocked).mockReturnValue(false);
    vi.mocked(membersByKeys).mockResolvedValue([{ publicKey: THEM, callsign: 'Bob', nodeRole: null }] as any);
});
afterEach(cleanup);

const settle = () => act(async () => { await Promise.resolve(); });
async function open(kind: MemberSheetProps['kind'], more: Partial<MemberSheetProps> = {}) {
    const onClose = vi.fn();
    const onBlockChanged = vi.fn();
    render(<MemberSheet kind={kind} me="me-pk" targetPubkey={THEM} name="Bob" onClose={onClose} onBlockChanged={onBlockChanged} {...more} />);
    await settle();
    return { onClose, onBlockChanged };
}
const go = async () => { fireEvent.click(screen.getByTestId('member-sheet-go')); await settle(); await settle(); };
const pick = (reason: string) => fireEvent.click(screen.getByRole('button', { name: reason }));

describe('Block', () => {
    it('alone: the block goes, no report does, and the page hears of it only once the member has read so', async () => {
        const { onClose, onBlockChanged } = await open('block');
        expect(screen.queryByTestId('member-sheet-note')).toBeNull();
        await go();
        expect(block.mock.calls).toEqual([[THEM]]);
        expect(report).not.toHaveBeenCalled();
        expect(screen.getByTestId('member-sheet-done').textContent).toContain('Blocked in Riverside.');
        expect(onBlockChanged).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(onBlockChanged.mock.calls).toEqual([[true]]);
    });

    it('with Also report ticked: nothing goes without a reason; then the report, naming no post, before the block', async () => {
        await open('block');
        fireEvent.click(screen.getByTestId('also-report'));
        expect(screen.getByTestId('member-sheet-go')).toBeDisabled();
        pick('Offensive content');
        await go();
        expect(report.mock.calls).toEqual([['me-pk', THEM, 'Offensive content']]);
        expect(block.mock.calls).toEqual([[THEM]]);
        expect(report.mock.invocationCallOrder[0]).toBeLessThan(block.mock.invocationCallOrder[0]);
    });

    it('the report went and the block did not: both are said, and the next tap sends the block alone', async () => {
        const { onBlockChanged, onClose } = await open('block');
        fireEvent.click(screen.getByTestId('also-report'));
        pick('Spam or scam');
        block.mockRejectedValueOnce(new Error('Couldn’t reach your community, so they are not blocked.'));
        await go();
        expect(screen.getByTestId('member-sheet-error')).toHaveTextContent('Couldn’t reach your community, so they are not blocked.');
        expect(screen.getByRole('status').textContent).toBe("Thanks. This community's moderators will take a look.");
        expect(screen.queryByTestId('member-sheet-done')).toBeNull();
        await go();
        expect(report).toHaveBeenCalledTimes(1);
        expect(block).toHaveBeenCalledTimes(2);
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(onClose).toHaveBeenCalled();
        expect(onBlockChanged.mock.calls).toEqual([[true]]);
    });

    it('a report that failed stops there: no block, the choice and the words kept', async () => {
        const { onBlockChanged } = await open('block');
        fireEvent.click(screen.getByTestId('also-report'));
        pick('Child safety');
        fireEvent.change(screen.getByRole('textbox'), { target: { value: 'my son' } });
        report.mockRejectedValueOnce(new Error('Could not reach the node.'));
        await go();
        expect(screen.getByTestId('member-sheet-error')).toHaveTextContent('Could not reach the node.');
        expect(block).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: /Child safety$/ })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('textbox')).toHaveValue('my son');
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(onBlockChanged).not.toHaveBeenCalled();
    });
});

describe('Report', () => {
    it('needs a reason, sends it once, and blocks only when asked', async () => {
        await open('report');
        expect(screen.getByTestId('member-sheet-go')).toBeDisabled();
        pick('Misleading post');
        await go();
        expect(report.mock.calls).toEqual([['me-pk', THEM, 'Misleading post']]);
        expect(block).not.toHaveBeenCalled();
    });

    it('a second block is not offered on someone already blocked', async () => {
        vi.mocked(isUserBlocked).mockReturnValue(true);
        await open('report');
        expect(screen.queryByTestId('also-block')).toBeNull();
    });

    // (a) of the brief: an owner, admin or moderator can read the report, so the sheet never says they are not told.
    it.each([
        ['owner', /helps run this community, so they may see this report/, /is not told/],
        ['admin', /helps run this community, so they may see this report/, /is not told/],
        ['moderator', /helps run this community, so they may see this report/, /is not told/],
        [null, /Bob is not told who sent it/, /helps run/],
    ])('about someone whose role is %s, the note says what is true of them', async (nodeRole, says, neverSays) => {
        vi.mocked(membersByKeys).mockResolvedValue([{ publicKey: THEM, callsign: 'Bob', nodeRole }] as any);
        await open('report');
        const note = screen.getByTestId('member-sheet-note').textContent ?? '';
        expect(note).toMatch(says);
        expect(note).not.toMatch(neverSays);
    });

    it.each([['the directory has no row', []], ['the directory did not answer', null]])('%s: it promises neither', async (_why, rows) => {
        if (rows) vi.mocked(membersByKeys).mockResolvedValue(rows as any);
        else vi.mocked(membersByKeys).mockRejectedValue(new Error('offline'));
        await open('report');
        const note = screen.getByTestId('member-sheet-note').textContent ?? '';
        expect(note).toMatch(/That includes Bob, if they help run this community/);
        expect(note).not.toMatch(/is not told|helps run/);
    });
});

describe('Unblock', () => {
    it('asks, unblocks, and says so; a failure is said and changes nothing', async () => {
        const { onBlockChanged } = await open('unblock');
        vi.mocked(unblockUser).mockRejectedValueOnce(new Error('still blocked'));
        await go();
        expect(screen.getByTestId('member-sheet-error')).toHaveTextContent('still blocked');
        await go();
        expect(screen.getByTestId('member-sheet-done')).toHaveTextContent('Bob has been unblocked.');
        expect(report).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(onBlockChanged.mock.calls).toEqual([[false]]);
    });
});

describe('no door on the web blocks or reports behind the member’s back', () => {
    const src = join(import.meta.dirname, '..');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/\.test[.-]/.test(f))
        .map((f) => ({ f, text: readFileSync(join(src, f), 'utf8') }));

    it('no fixed reason is sent for a member who wrote none', () => {
        expect(files.length).toBeGreaterThan(200);
        for (const { f, text } of files) expect(text, f).not.toMatch(/Abusive (?:user|content) reported via|Blocked from the enterprise page|User Blocked by Member/);
    });

    it('no block or unblock of a person is asked in the browser’s own box', () => {
        for (const { f, text } of files) expect(text, f).not.toMatch(/confirm\(\s*t\((['"`])(?:Block|Unblock) \{name\}/);
    });
});
