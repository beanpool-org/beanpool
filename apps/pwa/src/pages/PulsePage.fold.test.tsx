/**
 * The web's Pulse draws at most three posts in a row from one person, the rest of the run as one row (core pulse-fold.ts, the
 * phone's rule; Marty, 28 Dec 2026). What a member sees and taps, over more than two pages and from Home's card.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { setLanguage } from '@beanpool/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PulsePage } from './PulsePage';
import { getPulseFeed, type PulseFeedItem } from '../lib/api';
import type { BeanPoolIdentity } from '../lib/identity';

vi.mock('../lib/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/api')>()),
    getPulseFeed: vi.fn(),
    getMemberChannels: vi.fn().mockResolvedValue({ channels: [] }),
    getPulseNudges: vi.fn().mockResolvedValue({ nudges: [] }),
}));

const identity = { publicKey: 'me-pk', privateKey: 'priv', callsign: 'Me' } as unknown as BeanPoolIdentity;
const post = (who: string, n: number): PulseFeedItem => ({
    id: `${who}${n}`, ownerPubkey: `${who}-key`, url: `https://example.org/${who}/${n}`, platform: 'website', category: 'food',
    title: `${who} post ${n}.`, thumbnailUrl: null, callsign: who === 'd' ? 'Damo' : 'Ana', avatarUrl: 'bundled://leaf',
    source: 'oauth', isVerified: false, publishedAt: '2026-11-15T01:00:00.000Z',
});
const damo = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => post('d', from + i));
const feed = (items: PulseFeedItem[], nextCursor: string | null = null) => ({ items, nextCursor });

const damoDrawn = () => Array.from(document.querySelectorAll('article h3'))
    .flatMap((h) => { const m = /^d post (\d+)\.$/.exec(h.textContent ?? ''); return m ? [Number(m[1])] : []; });
const foldRow = () => document.querySelector<HTMLButtonElement>('[data-testid^="pulse-fold-"]')!;
const show = (props: Partial<Parameters<typeof PulsePage>[0]> = {}) => render(<PulsePage identity={identity} onOpenProfile={vi.fn()} {...props} />);

beforeEach(() => { vi.mocked(getPulseFeed).mockReset(); });
afterEach(() => { cleanup(); });

describe('the Pulse: three in a row from one person, then folded', () => {
    it('three posts, then one row that opens the rest in place and closes them again; it says open or closed', async () => {
        vi.mocked(getPulseFeed).mockResolvedValue(feed([...damo(1, 15), post('a', 1)]));
        show();
        await screen.findByText('d post 1.');
        expect(damoDrawn()).toEqual([1, 2, 3]);
        expect(screen.getByText('a post 1.')).toBeTruthy();
        const row = screen.getByRole('button', { name: '12 more from Damo' });
        expect(row.getAttribute('aria-expanded')).toBe('false');
        expect(row.className).toContain('min-h-[44px]');
        fireEvent.click(row);
        expect(damoDrawn()).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
        expect(foldRow().getAttribute('aria-expanded')).toBe('true');
        fireEvent.click(foldRow());
        expect(damoDrawn()).toEqual([1, 2, 3]);
    });

    it('a run over three pages: a page that would show nothing new is followed by the next, the number only once it is true, open stays open', async () => {
        let third!: (v: ReturnType<typeof feed>) => void;
        vi.mocked(getPulseFeed)
            .mockResolvedValueOnce(feed(damo(1, 5), 'c1'))
            .mockResolvedValueOnce(feed(damo(6, 10), 'c2'))
            .mockReturnValueOnce(new Promise((resolve) => { third = resolve; }));
        show();
        await waitFor(() => expect(vi.mocked(getPulseFeed)).toHaveBeenCalledTimes(3));
        expect(vi.mocked(getPulseFeed).mock.calls.map((c) => c[0]?.cursor)).toEqual([undefined, 'c1', 'c2']);
        expect(foldRow().getAttribute('aria-label')).toBe('More from Damo');
        fireEvent.click(foldRow());
        third(feed([...damo(11, 12), post('a', 1)]));
        await screen.findByText('a post 1.');
        expect(foldRow().getAttribute('aria-label')).toBe('9 more from Damo');
        expect(foldRow().getAttribute('aria-expanded')).toBe('true');
        expect(damoDrawn()).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
        expect(vi.mocked(getPulseFeed)).toHaveBeenCalledTimes(3);

        // Read again from the top, with a newer post on the run: still open.
        vi.mocked(getPulseFeed).mockResolvedValueOnce(feed([post('d', 99), ...damo(1, 12), post('a', 1)]));
        fireEvent.click(screen.getByRole('button', { name: 'Refresh feed' }));
        await screen.findByText('d post 99.');
        expect(foldRow().getAttribute('aria-expanded')).toBe('true');
        expect(damoDrawn()).toContain(12);
    });

    it('a page that did not come is not asked for again by itself', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.mocked(getPulseFeed).mockResolvedValueOnce(feed(damo(1, 5), 'c1')).mockRejectedValue(new Error('offline'));
        show();
        await screen.findByTestId('pulse-more-failed');
        expect(vi.mocked(getPulseFeed)).toHaveBeenCalledTimes(2);
    });

    it('a post Home sent the member for opens the row it is folded in, and is said to be taken', async () => {
        const onOpenItemTaken = vi.fn();
        vi.mocked(getPulseFeed).mockResolvedValue(feed([...damo(1, 8), post('a', 1)]));
        show({ openItemId: 'd6', onOpenItemTaken });
        await screen.findByText('d post 6.');
        expect(foldRow().getAttribute('aria-expanded')).toBe('true');
        expect(onOpenItemTaken).toHaveBeenCalled();
    });

    it('a long name is cut and the number stays: only the name gives way', async () => {
        vi.mocked(getPulseFeed).mockResolvedValue(feed(damo(1, 9).map((p) => ({ ...p, callsign: 'Damo of the very long valley name' }))));
        show();
        await screen.findByText('d post 1.');
        const pieces = Array.from(foldRow().querySelector('span.whitespace-pre')!.children).map((e) => [e.textContent, /\btruncate\b/.test(e.className)]);
        expect(pieces).toEqual([['6 more from ', false], ['Damo of the very long valley name', true], ['', false]]);
    });

    it('in Urdu the pieces run from the right, so a name in that script lands where the sentence puts it', async () => {
        const direction = () => foldRow().querySelector('span.whitespace-pre')!.getAttribute('dir');
        vi.mocked(getPulseFeed).mockResolvedValue(feed(damo(1, 9)));
        show();
        await screen.findByText('d post 1.');
        expect(direction()).toBe('ltr');
        cleanup();
        setLanguage('ur', [JSON.parse(readFileSync(path.resolve(__dirname, '../../../../packages/beanpool-core/words/ur.json'), 'utf8'))]);
        try {
            show();
            await screen.findByText('d post 1.');
            expect(direction()).toBe('rtl');
        } finally {
            setLanguage('en');
        }
    });
});
