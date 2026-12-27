/**
 * The header's sync chip in the member's language (walk of 27 Dec, also seen 7): the word for the state, how long ago,
 * and the chip's spoken name all come through the words layer. The pseudo-locale brackets every sentence that did.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { SyncStatus } from './SyncStatus';
import * as api from '../lib/api';
import * as identityLib from '../lib/identity';
import * as syncLib from '../lib/sync';
import { backToEnglish, bypassing, showIn } from '../words-xx.test-support';

const NOW = new Date('2026-05-01T12:00:00.000Z').getTime();

describe('the sync chip in the pseudo-locale', () => {
    beforeEach(() => {
        vi.spyOn(Date, 'now').mockReturnValue(NOW);
        vi.spyOn(identityLib, 'loadIdentity').mockResolvedValue({
            publicKey: 'pk-test', privateKey: 'sk-test', callsign: 'TestUser', createdAt: '2026-05-01T00:00:00.000Z',
        });
        vi.spyOn(api, 'checkMembership').mockResolvedValue({ isMember: true } as Awaited<ReturnType<typeof api.checkMembership>>);
    });

    afterEach(() => { cleanup(); backToEnglish(); vi.restoreAllMocks(); });

    const connectedSince = (msAgo: number | null) => vi.spyOn(syncLib, 'onSyncChange').mockImplementation((cb) => {
        cb({ connected: msAgo !== null, lastSyncTime: msAgo === null ? null : NOW - msAgo, merkleRoot: null, accountCount: 0 });
        return () => {};
    });

    it.each([
        { unit: 'seconds', msAgo: 5_000 },
        { unit: 'minutes', msAgo: 5 * 60_000 },
        { unit: 'hours', msAgo: 5 * 3_600_000 },
    ])('connected, synced $unit ago: the word, the time and the spoken name are all translated', async ({ msAgo }) => {
        connectedSince(msAgo);
        await showIn('xx');
        render(<SyncStatus stacked />);
        await waitFor(() => expect(screen.getByTestId('sync-chip').textContent).toMatch(/5/));
        expect(bypassing(document.body)).toEqual([]);
    });

    it('not connected: the offline word is translated', async () => {
        vi.spyOn(api, 'checkMembership').mockRejectedValue(new TypeError('Failed to fetch'));
        connectedSince(null);
        await showIn('xx');
        render(<SyncStatus />);
        await waitFor(() => expect(screen.getByTestId('sync-chip')).toBeInTheDocument());
        expect(bypassing(document.body)).toEqual([]);
    });

    it('a guest: the guest word is translated', async () => {
        vi.spyOn(api, 'checkMembership').mockResolvedValue({ isMember: false } as Awaited<ReturnType<typeof api.checkMembership>>);
        connectedSince(5_000);
        await showIn('xx');
        render(<SyncStatus isMember={false} />);
        await waitFor(() => expect(screen.getByTestId('sync-chip')).toBeInTheDocument());
        expect(bypassing(document.body)).toEqual([]);
    });
});
