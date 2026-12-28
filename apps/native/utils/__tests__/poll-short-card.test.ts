// @vitest-environment jsdom
/**
 * The 🏘️ line of an informal poll opens the Local community sheet, so it is a button of its own. It must never be drawn inside
 * the card's own button: VoiceOver reads that button as one thing and could not reach the line. Rendered with react-dom and
 * React Native stood in for, on a small screen (320 dp at 1.3x text), so the Market's list draws the short card.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

type Props = { children?: ReactNode; style?: unknown; testID?: string; numberOfLines?: number; accessibilityLabel?: string; onPress?: () => void; disabled?: boolean };
const flat = (s: unknown): Record<string, unknown> =>
    Array.isArray(s) ? Object.assign({}, ...s.map(flat)) : s && typeof s === 'object' ? { ...(s as Record<string, unknown>) } : {};
vi.mock('react-native', () => {
    const el = (tag: string) => ({ children, style, testID, accessibilityLabel, onPress, disabled }: Props) => {
        return createElement(tag, {
            'data-testid': testID, 'aria-label': accessibilityLabel, onClick: onPress, disabled,
            'data-row': flat(style).flexDirection === 'row' ? '1' : undefined,
        }, children);
    };
    return {
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
        View: el('div'), Text: el('span'), Pressable: el('button'), ActivityIndicator: () => null,
        Alert: { alert: vi.fn() }, StyleSheet: { create: <T,>(s: T) => s },
    };
});
const colours = new Proxy({}, { get: () => new Proxy({}, { get: () => '#000' }) });
vi.mock('../../app/ThemeContext', () => ({
    useTheme: () => ({ colors: colours, theme: 'light' }),
    useStyles: (make: (t: unknown) => unknown) => make({ colors: colours, theme: 'light' }),
}));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => null }));
// The line is a button, as the real one is (components/showcase/LocalCommunityMark, `line`).
vi.mock('../../components/showcase/LocalCommunityMark', () => ({
    LocalCommunityMark: ({ text }: { text: string }) => createElement('button', { 'data-testid': 'community-line' }, text),
}));
vi.mock('../db', () => ({ votePoll: vi.fn(), closePoll: vi.fn() }));
vi.mock('../node-profile', () => ({ INFORMAL_POLL_NOTE: 'An informal poll; it decides nothing' }));

import { PollCard } from '../../components/PollCard';

const poll = (extra: Record<string, unknown> = {}) => ({
    id: 'poll-1', type: 'poll', title: 'Should the lobby have a weekly swap day?', author_pubkey: 'a'.repeat(64), author_callsign: 'Ann',
    status: 'active', poll_closes_at: new Date(Date.now() + 7 * 86_400_000).toISOString(), poll_open_vote: 0, totalVotes: 3,
    pollOptions: [{ id: 'opt_yes', text: 'Yes', votes: 2 }, { id: 'opt_no', text: 'No', votes: 1 }], ...extra,
});

let container: HTMLDivElement;
let root: Root;
const ME = 'me'.padEnd(64, '0');

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});
afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
});

const STATES: Array<[string, Record<string, unknown>]> = [
    ['open, not answered', {}],
    ['open, answered', { userVotedOptionId: 'opt_yes' }],
    ['closed', { status: 'completed' }],
    ['pinned', { pinned_until: new Date(Date.now() + 86_400_000).toISOString() }],
    ['my own', { author_pubkey: ME }],
];
// The short card (the list on a small screen), and the full card (the grid's and the poll's page).
const VIEWS = [['list', true], ['grid', false], [undefined, false]] as const;

describe('the informal poll\'s 🏘️ line is never inside another button', () => {
    for (const [viewMode, short] of VIEWS) {
        it.each(STATES)(`${viewMode ?? 'page'}: %s`, async (_name, extra) => {
            await act(async () => {
                root.render(createElement(PollCard, { post: poll(extra), currentPubkey: ME, viewMode, informal: true, decisionsPreview: true }) as any);
            });
            const card = container.querySelector('[data-testid="poll-card"]')!;
            const line = card.querySelector('[data-testid="community-line"]')!;
            expect(line, 'the line is on the card').not.toBeNull();
            expect(line.parentElement!.closest('button'), 'no button round the line').toBeNull();
            const shortButton = card.querySelector('[data-testid="poll-short-card"]');
            expect(Boolean(shortButton)).toBe(short);
            if (!shortButton) return;
            // The card's own button holds no other button, and the line is read after it.
            expect(shortButton.querySelectorAll('button')).toHaveLength(0);
            expect(shortButton.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        });
    }

    it('draws no line where the community is not informal, or decisions are not previewed', async () => {
        for (const props of [{ informal: false, decisionsPreview: true }, { informal: true, decisionsPreview: false }]) {
            await act(async () => { root.render(createElement(PollCard, { post: poll(), currentPubkey: ME, viewMode: 'list', ...props }) as any); });
            expect(container.querySelector('[data-testid="community-line"]')).toBeNull();
        }
    });
});

describe("the author's name their profile is opened with", () => {
    it.each([['a name', { author_callsign: 'Ann' }, 'Ann'], ['none held', { author_callsign: null }, '']])('%s', async (_name, extra, passed) => {
        const onOpenProfile = vi.fn();
        await act(async () => { root.render(createElement(PollCard, { post: poll(extra), currentPubkey: ME, onOpenProfile }) as any); });
        await act(async () => { (container.querySelector('[data-testid="poll-author"]') as HTMLElement).click(); });
        expect(onOpenProfile).toHaveBeenCalledWith({ publicKey: 'a'.repeat(64), callsign: passed });
    });
});
