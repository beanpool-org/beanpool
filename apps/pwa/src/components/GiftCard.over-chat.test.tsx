/** The credit sheets over an open chat (a refused Release opens one there): Back closes the sheet, and the chat stays under it. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../lib/members-on-demand', () => ({ membersByKeys: vi.fn(async () => []) }));
vi.mock('../lib/starter-offers', () => ({ readPricingGuide: vi.fn(async () => null) }));

import { GiftMomentHost } from './GiftCard';
import { giftSheetFor, showGiftMoment } from '../lib/gift-moment';
import { useChatBack } from '../lib/chat-back';

const REFUSED = { code: 'GIFT_WAITING', gift: { held_c: 5000, open: false, from: [], people: 0, community: true } };
const settled = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const back = async () => { window.history.back(); await settled(); };
const depth = () => (window.history.state as { bpChat?: number } | null)?.bpChat ?? 0;
function Chat() {
    const [open, setOpen] = React.useState(true);
    useChatBack(open, () => setOpen(false));
    return (
        <>
            {open ? <p>the chat</p> : <p>the list</p>}
            <GiftMomentHost community="Riverside" me="Sam" beans onComposer={vi.fn()} onNavigate={vi.fn()} />
        </>
    );
}

afterEach(async () => { act(() => showGiftMoment(null)); cleanup(); await settled(); });

describe('a credit sheet over a chat', () => {
    it('Back closes the sheet first, then the chat', async () => {
        render(<Chat />);
        await settled();
        await act(async () => { expect(giftSheetFor(REFUSED)).toBe(true); });
        await settled();
        expect(depth()).toBe(2);
        await back();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.getByText('the chat')).toBeInTheDocument();
        await back();
        expect(screen.getByText('the list')).toBeInTheDocument();
        expect(depth()).toBe(0);
    });

    it('from the refusal on to the ideas is still one step', async () => {
        render(<Chat />);
        await settled();
        await act(async () => { giftSheetFor(REFUSED); });
        await settled();
        fireEvent.click(screen.getByTestId('gift-spend-post'));
        await settled();
        expect(screen.getByTestId('gift-ideas-sheet')).toBeInTheDocument();
        expect(depth()).toBe(2);
        await back();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.getByText('the chat')).toBeInTheDocument();
    });
});
