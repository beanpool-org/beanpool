import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

// No identity: the refusal is checked for what it carries back, not for the signature `request` adds.
vi.mock('../lib/identity', () => ({ loadIdentity: vi.fn(async () => null) }));
vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../lib/members-on-demand', () => ({ membersByKeys: vi.fn(async () => []) }));
vi.mock('../lib/starter-offers', () => ({ readPricingGuide: vi.fn(async () => null) }));

import { acceptMarketplacePost } from '../lib/api';
import { GiftMomentHost } from './GiftCard';
import { giftSheetFor, noteGiftContext, showGiftMoment } from '../lib/gift-moment';

/**
 * Round 2 of #3431, finding 1: credit only the community gave (`from: []`, `community: true`) names the community, and core
 * draws no sheet without that name. A spending door can be the first thing a visit opens (a shared link, the bell, a push,
 * the listing someone came for after joining), before Home has drawn and noted its own name. App's host notes App's name
 * (its health answer) for every door's check, so the sheet goes up there too. Its own file: no Home note from another test.
 */

const COMMUNITY_ONLY = { held_c: 5000, open: false, from: [], people: 0, community: true };
const fetchMock = vi.fn();
const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });

afterEach(() => { cleanup(); showGiftMoment(null); vi.unstubAllGlobals(); });

describe('a spending door before Home has drawn', () => {
    it('credit only the community gave: the door\'s refusal shows the sheet, named from App\'s health answer', async () => {
        vi.stubGlobal('fetch', fetchMock);
        fetchMock.mockResolvedValue(reply(400, { error: "GIFT_WAITING: Your 50 Beans from Riverside are waiting. Share one thing you could offer, and they're yours to use.", code: 'GIFT_WAITING', gift: COMMUNITY_ONLY }));
        const err = await acceptMarketplacePost('post-1', 'pk-me').then(() => null, (e) => e);
        expect(err.gift).toEqual(COMMUNITY_ONLY);
        // The cause: with no name known at all, core draws no sheet, and the door would fall back to its old line.
        expect(giftSheetFor(err)).toBe(false);

        // App mounts its host with its health answer's name; Home is never drawn.
        await act(async () => { render(<GiftMomentHost community="Riverside" me="Sam" beans onComposer={vi.fn()} onNavigate={vi.fn()} />); });
        let shown = false;
        await act(async () => { shown = giftSheetFor(err); });
        expect(shown).toBe(true);
        expect(screen.getByRole('dialog', { name: 'Your 50 Beans from Riverside are waiting' })).toBeInTheDocument();
    });

    it('once Home has drawn, its own name comes first', async () => {
        await act(async () => { render(<GiftMomentHost community="Riverside" me="Sam" beans onComposer={vi.fn()} onNavigate={vi.fn()} />); });
        noteGiftContext({ community: 'Hilltop' });
        await act(async () => { expect(giftSheetFor({ code: 'GIFT_WAITING', gift: COMMUNITY_ONLY })).toBe(true); });
        expect(screen.getByRole('dialog', { name: 'Your 50 Beans from Hilltop are waiting' })).toBeInTheDocument();
    });
});
