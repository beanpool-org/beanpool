/**
 * The Market's list card on a small screen (DESIGN-market-small-screens-2612 §3.3, slice SM3): 320 px at any text size, or
 * 360 px with large text. The kind, You and the price; the title on up to two lines; the poster's photo and name, then how
 * far. The category, the stars and the badge's word are on the listing's page. From 360 up the card is as it was, and the
 * map's pop-up keeps the old card at every width. e2e/market-rows-320.mjs measures the real card in a browser.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MarketplaceCard } from './MarketplaceCard';
import type { MarketplacePost } from '../lib/marketplace';

const post = {
    id: 'p-floor', type: 'need', category: 'labour', title: 'Help moving a bookcase up the front stairs', description: '', credits: 10,
    priceType: 'fixed', authorPublicKey: 'a'.repeat(64), authorCallsign: 'Vic', active: true, status: 'active',
    createdAt: new Date().toISOString(), photos: [],
} as unknown as MarketplacePost;
const rating = { average: 4.6, count: 12, asProvider: { average: 4.6, count: 12 }, asReceiver: { average: 0, count: 0 } } as any;

function screenOf(width: number, textSize = '') {
    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true });
    document.documentElement.style.fontSize = textSize;
}
const draw = (props: Partial<Parameters<typeof MarketplaceCard>[0]> = {}) =>
    render(<MarketplaceCard post={post} viewMode="list" distanceKm={1.2} authorRating={rating} {...props} />);

afterEach(() => { cleanup(); screenOf(1024); });

describe.each([[320, ''], [320, '130%'], [360, '130%']])('the list card at the floor: %i px, text %s', (width, textSize) => {
    it('has the kind, the price, a two-line title, and the poster with the badge as a picture only', () => {
        screenOf(width, textSize);
        draw();
        expect(screen.queryByTestId('card-category-chip')).toBeNull();
        const title = screen.getByText(post.title);
        expect(title.className).toContain('line-clamp-2');
        const author = screen.getByTestId('author-floor');
        expect(screen.getByTestId('author-name').textContent).toBe('Vic');
        // The badge says its name to a screen reader and draws no word; no stars.
        expect(screen.getByTestId('author-tier').getAttribute('aria-label')).toBeTruthy();
        expect(author.textContent).not.toMatch(/Newcomer|★/);
        expect(screen.queryByTestId('author-stars')).toBeNull();
        // Who, then how far, on a line that wraps rather than squeezing the name.
        const who = screen.getByTestId('listing-list-who');
        expect(who.className).toContain('flex-wrap');
        expect(who.contains(author)).toBe(true);
        expect(who.contains(screen.getByTestId('card-distance'))).toBe(true);
    });
});

describe('the list card from 360 up, and the map pop-up', () => {
    it('is as it was: the category chip and the whole author line', () => {
        screenOf(360);
        draw();
        expect(screen.getByTestId('card-category-chip')).toBeInTheDocument();
        expect(screen.queryByTestId('author-floor')).toBeNull();
    });

    it('a map pop-up keeps the old card on a small screen', () => {
        screenOf(320, '130%');
        draw({ popUp: true });
        expect(screen.getByTestId('card-category-chip')).toBeInTheDocument();
        expect(screen.queryByTestId('author-floor')).toBeNull();
    });

    it('a card already drawn follows the window as it narrows and widens', () => {
        screenOf(800);
        draw();
        expect(screen.queryByTestId('author-floor')).toBeNull();
        act(() => { screenOf(320); window.dispatchEvent(new Event('resize')); });
        expect(screen.getByTestId('author-floor')).toBeInTheDocument();
        act(() => { screenOf(800); window.dispatchEvent(new Event('resize')); });
        expect(screen.queryByTestId('author-floor')).toBeNull();
    });
});
