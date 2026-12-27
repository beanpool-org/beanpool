/**
 * A free deal holds no Beans (walk of 27 Dec, also seen 4): Your deals draws no red "− 0", and the chat's deal strip says
 * "Mark as done", never "Release".
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MyDealsModal } from './MyDealsModal';
import { ChatDealStrip } from './ChatDealStrip';
import type { MarketplaceTransaction } from '../lib/api';

const ME = 'me-pk';
const deal = (amount_c: number) => ({
    id: 'tx-1', postId: 'post-1', postTitle: 'Spare jars', buyerPublicKey: ME, buyerCallsign: 'Mia', sellerPublicKey: 'seller-pk',
    sellerCallsign: 'Sam', amount_c, status: 'pending', createdAt: new Date().toISOString(),
}) as unknown as MarketplaceTransaction;

afterEach(cleanup);

const figure = (amount_c: number) => {
    render(<MyDealsModal visible identity={{ publicKey: ME }} onClose={vi.fn()} posts={[]} transactions={[deal(amount_c)]} />);
    return screen.getByTestId('deal-amount-tx-1');
};

describe('a free deal in Your deals', () => {
    it('shows 0 with no minus and no loss colour', () => {
        const el = figure(0);
        expect(el.textContent).not.toMatch(/[−-]/);
        expect(el.className).not.toMatch(/red|danger/);
    });

    it('a priced deal still shows what leaves you', () => {
        const el = figure(500);
        expect(el.textContent).toMatch(/−/);
    });
});

describe("a free deal in a chat's deal strip", () => {
    const strip = (amount_c: number) => render(<ChatDealStrip deals={[deal(amount_c)]} me={ME} peerName="Sam" showsBeans busy={false}
        onOpen={vi.fn()} onRelease={vi.fn()} onCancel={vi.fn()} onReview={vi.fn()} />);

    it('the payer is offered Mark as done, never Release', () => {
        strip(0);
        expect(screen.getByRole('button', { name: /Mark Spare jars as done/i })).toHaveTextContent('Mark as done');
        expect(document.body.textContent).not.toMatch(/release/i);
    });

    it('the other side of a free deal is told whose step it is, never "Awaiting release"', () => {
        render(<ChatDealStrip deals={[deal(0)]} me="seller-pk" peerName="Mia" showsBeans busy={false}
            onOpen={vi.fn()} onRelease={vi.fn()} onCancel={vi.fn()} onReview={vi.fn()} />);
        expect(document.body.textContent).toContain('Waiting on Mia to mark it done');
        expect(document.body.textContent).not.toMatch(/release/i);
    });

    it('a priced deal still says Release', () => {
        strip(500);
        expect(screen.getByRole('button', { name: /release/i })).toBeInTheDocument();
    });
});
