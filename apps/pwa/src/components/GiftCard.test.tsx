import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { giftCard, setLanguage, type GiftCard } from '@beanpool/core';

vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../lib/members-on-demand', () => ({ membersByKeys: vi.fn(async () => [{ publicKey: 'pk-giver', callsign: 'Marty', avatarUrl: '/api/avatar/pk-giver?size=thumb&k=key' }]) }));
vi.mock('../lib/starter-offers', () => ({ readPricingGuide: vi.fn(async () => null) }));

import { GiftMomentHost, HomeGiftCard, ideaDraft } from './GiftCard';
import { giftSheetFor, giftThanksFor, noteGiftContext, peekGiftThanked, showGiftMoment, takeGiftThanked } from '../lib/gift-moment';

/**
 * Credit someone gave you, on the web (scratch/fable-design/DESIGN-credit-unlock-offer-fable.md §2.5-§2.8, slice FO4): what
 * Home's card, the ideas sheet, the spending sheet and the thank-you draw, from core's model and the node's answers only.
 */

const WAITING = { state: 'waiting', amount_c: 10000, from: [{ key: 'pk-giver', name: 'Marty' }], community: false, latestAt: '2026-12-01T00:00:00.000Z' };
const base = { gift: WAITING, community: 'Riverside', me: 'Sam', beans: true } as const;
const props = (card: GiftCard, more: Record<string, unknown> = {}) => ({
    id: 'gift-card', card, wide: false, ideas: null, onPick: vi.fn(), onOther: vi.fn(), onAsk: vi.fn(), onMore: vi.fn(),
    onPutAway: vi.fn(), onExpand: vi.fn(), onSeeOffer: vi.fn(), ...more,
});

beforeEach(() => { showGiftMoment(null); takeGiftThanked(); });
/** Drawn, and the giver's photo read (an answer that lands after the paint). */
const draw = async (el: React.ReactElement) => { await act(async () => { render(el); }); };
afterEach(() => { cleanup(); setLanguage('en'); });

describe('Home\'s card', () => {
    it('the full card: the giver\'s name and photo (not a button), the ask, three ideas, More ideas and Not now', async () => {
        const p = props(giftCard(base)!);
        await draw(<HomeGiftCard {...p} />);
        const card = screen.getByTestId('home-gift-card');
        expect(card).toHaveAttribute('data-shape', 'card');
        expect(within(card).getByRole('heading', { name: 'Marty gave you 100 Beans of credit' })).toBeInTheDocument();
        expect(card).toHaveTextContent("Share one thing you could offer, and they're yours to use.");
        expect(card).toHaveTextContent("A community flourishes when each of us shares something. What's one thing you could offer? It can be small.");
        // The photo is drawn and says nothing (the name is beside it); it is never inside a button.
        const photo = card.querySelector('img')!;
        expect(photo).toHaveAttribute('alt', '');
        expect(photo.closest('button')).toBeNull();
        expect(photo).toHaveAttribute('src', '/api/avatar/pk-giver?size=thumb&k=key');
        const ideas = within(card).getAllByRole('button').filter(b => b.dataset.testid?.startsWith('home-gift-idea-'));
        expect(ideas.map(b => b.textContent)).toEqual([expect.stringContaining('A lift into town'), expect.stringContaining('Lemons from my tree'), expect.stringContaining('An hour in the garden')]);
        // An hour with no guide figure opens at 40 (decided 5 Dec 2026): the row says so.
        expect(ideas[2]).toHaveTextContent('40 Beans an hour');
        fireEvent.click(ideas[0]);
        expect(p.onPick).toHaveBeenCalledWith(expect.objectContaining({ title: 'A lift into town' }));
        fireEvent.click(screen.getByText('More ideas ›'));
        expect(p.onMore).toHaveBeenCalled();
        fireEvent.click(screen.getByText('Not now'));
        expect(p.onPutAway).toHaveBeenCalled();
    });

    it('the wide card: Marty\'s whole sentence, all five ideas and Something else as chips, and Not sure? Ask Marty', async () => {
        const { giftIdeasSheet } = await import('@beanpool/core');
        const ideas = giftIdeasSheet({ beans: true, gift: WAITING });
        const p = props(giftCard({ ...base, wide: true })!, { wide: true, ideas });
        await draw(<HomeGiftCard {...p} />);
        const card = screen.getByTestId('home-gift-card');
        expect(card).toHaveAttribute('data-wide', 'true');
        expect(screen.getByTestId('home-gift-more')).toHaveTextContent("Something you love doing, something you're good at, or something you have plenty of.");
        for (const title of ['A lift into town', 'Lemons from my tree', 'An hour in the garden', 'Teach something I know', 'Lend a tool', 'Something else']) {
            expect(within(card).getByText(title)).toBeInTheDocument();
        }
        expect(screen.queryByText('More ideas ›')).toBeNull();
        fireEvent.click(screen.getByText('Not sure? Ask Marty ›'));
        expect(p.onAsk).toHaveBeenCalledWith({ pubkey: 'pk-giver', name: 'Marty' });
        fireEvent.click(screen.getByTestId('home-gift-other'));
        expect(p.onOther).toHaveBeenCalled();
    });

    it('after Not now: one line, and a tap opens the card again', async () => {
        const card = giftCard({ ...base, dismissed: { 'gift-not-now': '2026-12-02T00:00:00.000Z' } })!;
        expect(card.kind).toBe('band');
        const p = props(card);
        await draw(<HomeGiftCard {...p} />);
        expect(screen.getByTestId('home-gift-card')).toHaveAttribute('data-shape', 'band');
        fireEvent.click(screen.getByRole('button', { name: 'Your 100 Beans from Marty are waiting' }));
        expect(p.onExpand).toHaveBeenCalled();
    });

    it('opened: the thank-you, words only, with See my Offer and Done', async () => {
        const card = giftCard({ ...base, gift: { ...WAITING, state: 'opened', openedAt: '2026-12-03T00:00:00.000Z' } })!;
        const p = props(card);
        await draw(<HomeGiftCard {...p} />);
        const thanks = screen.getByTestId('home-gift-card');
        expect(within(thanks).getByRole('heading', { name: 'Thank you, Sam' })).toBeInTheDocument();
        expect(thanks).toHaveTextContent('Your offer is up for your neighbours to see.');
        expect(thanks).toHaveTextContent('Your 100 Beans from Marty are yours to use.');
        fireEvent.click(screen.getByText('See my Offer'));
        expect(p.onSeeOffer).toHaveBeenCalled();
        fireEvent.click(screen.getByText('Done'));
        expect(p.onPutAway).toHaveBeenCalled();
    });

    it('in the pseudo-locale every word goes through t(): nothing English is left', async () => {
        setLanguage('xx');
        await draw(<HomeGiftCard {...props(giftCard(base)!)} />);
        const words = (screen.getByTestId('home-gift-card').textContent ?? '').replace(/[🚗🍋🌱›]/gu, '');
        expect(words).not.toMatch(/Marty gave you|A community flourishes|More ideas|Not now/);
    });
});

describe('over any screen (App\'s host)', () => {
    const host = () => {
        const onComposer = vi.fn();
        const onNavigate = vi.fn();
        render(<GiftMomentHost community="Riverside" me="Sam" beans onComposer={onComposer} onNavigate={onNavigate} />);
        return { onComposer, onNavigate };
    };

    it('a spending door refused GIFT_WAITING: the one sheet from the node\'s answer, then the ideas, then the composer filled in', async () => {
        const { onComposer, onNavigate } = host();
        await act(async () => { giftSheetFor({ code: 'GIFT_WAITING', gift: { held_c: 10000, open: false, from: [{ pubkey: 'pk-giver', name: 'Marty' }], community: false } }); });
        const sheet = screen.getByRole('dialog', { name: 'Your 100 Beans from Marty are waiting' });
        expect(sheet).toHaveTextContent("Share one thing you could offer, and they're yours to use.");
        expect(within(sheet).queryByText(/Contribution|locked|unlock|free/i)).toBeNull();
        fireEvent.click(within(sheet).getByText('Post my Offer'));
        const ideas = screen.getByRole('dialog', { name: 'What could you offer?' });
        expect(within(ideas).getByText('Teach something I know')).toBeInTheDocument();
        expect(within(ideas).getByText('Something else')).toBeInTheDocument();
        fireEvent.click(within(ideas).getByText('Not sure? Ask Marty ›'));
        expect(onNavigate).toHaveBeenCalledWith('messages', 'pk-giver');
        expect(screen.queryByRole('dialog')).toBeNull();
        // Again, and an idea: the composer with its words, its price and the photo box's line (D5). Nothing posts here.
        await act(async () => { showGiftMoment({ kind: 'ideas', gift: null }); });
        fireEvent.click(screen.getByText('An hour in the garden'));
        expect(onComposer).toHaveBeenCalledWith(expect.objectContaining({
            type: 'offer', title: 'An hour in the garden', credits: 40, priceType: 'hourly', shop: false,
            photoHint: 'Add one photo: you, your garden, your tools, anything that shows it.',
        }));
    });

    it('the Need door with no gift (OFFER_FIRST): its line, Post my Offer, Not now closes', async () => {
        host();
        await act(async () => { giftSheetFor({ code: 'OFFER_FIRST' }); });
        const sheet = screen.getByRole('dialog', { name: 'Share one thing you could offer first. Then ask for anything.' });
        expect(within(sheet).getByText('Post my Offer')).toBeInTheDocument();
        fireEvent.click(within(sheet).getByText('Not now'));
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('a community that gave it is named by its own name, from Home', async () => {
        noteGiftContext({ community: 'Hilltop' });
        host();
        await act(async () => { giftSheetFor({ code: 'GIFT_WAITING', gift: { held_c: 5000, open: false, from: [], community: true } }); });
        expect(screen.getByRole('dialog', { name: 'Your 50 Beans from Hilltop are waiting' })).toBeInTheDocument();
    });

    it('the Post that opened it: the thank-you; Done is kept for Home, See my Offer opens the Offer', async () => {
        const { onNavigate } = host();
        const opened = { amount_c: 10000, from: [{ key: 'pk-giver', name: 'Marty' }], community: false };
        expect(giftThanksFor({ post: { id: 'p1' } })).toBe(false);
        await act(async () => { expect(giftThanksFor({ giftOpened: opened, post: { id: 'p1' } })).toBe(true); });
        expect(screen.getByRole('dialog', { name: 'Thank you, Sam' })).toHaveTextContent('Your 100 Beans from Marty are yours to use.');
        fireEvent.click(screen.getByText('See my Offer'));
        expect(onNavigate).toHaveBeenCalledWith('marketplace', 'p1');
        expect(peekGiftThanked()).not.toBeNull();
    });

    it('ideaDraft never opens a shop by itself and carries the photo line', async () => {
        const { starterRowFor, GIFT_IDEAS } = await import('@beanpool/core');
        const draft = ideaDraft(starterRowFor(GIFT_IDEAS[4]!, { beans: true }));
        expect(draft).toEqual(expect.objectContaining({ title: 'Lend a tool', credits: 0, shop: false, photoHint: expect.stringContaining('Add one photo') }));
    });
});
