/**
 * The app shell in the member's language (words S3, web sweep W3): the tab names (the phone's tab words), the mobile
 * header's title and its pill, the sidebar, and the community's status under the title, in the pseudo-locale (`xx`).
 * The tabs' own screens are their sweeps' (Home S2, the Market W1, ...), so this checks the shell alone. And a
 * language change redraws the shell at once, each tab's share of the row following its name in that language.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { App, NAV_LABEL_FONT_SIZE, NAV_LABEL_MIN_SCALE, navTabWeight, NAV_TAB_MIN_WIDTH } from './App';
import { contrastRatio } from '@beanpool/core';
import { backToEnglish, bracketed, showIn, xx } from './words-xx.test-support';
import { AS_WRITTEN, bypassing } from './words-w3.test-support';

window.matchMedia = window.matchMedia || vi.fn().mockImplementation(() => ({
    matches: false, media: '', onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
}));

vi.mock('./components/InstallPrompt', () => ({ InstallPrompt: () => null }));
vi.mock('./lib/identity', () => ({
    loadIdentity: vi.fn(async () => ({ publicKey: 'my-user-pubkey', privateKey: 'my-user-privkey', callsign: 'Alice' })),
    updateCallsign: vi.fn(),
}));
vi.mock('./lib/sync', () => ({
    connectToAnchor: vi.fn(() => () => {}),
    onSystemAnnouncement: vi.fn(() => () => {}),
    onSyncActivity: vi.fn(() => () => {}),
    onSocketOpen: vi.fn(() => () => {}),
}));
vi.mock('./lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('./lib/api', () => ({
    getNodeApiUrl: vi.fn(() => ''),
    registerMember: vi.fn(async () => ({ ok: true })),
    checkMembership: vi.fn(async () => ({ isMember: true })),
    getMyUnread: vi.fn(async () => ({ unread: 0, requests: 0, asOf: '2026-11-01T00:00:00.000Z' })),
    getMyMarketplaceTransactions: vi.fn(async () => []),
    getCommunityHealth: vi.fn(async () => ({ online: true, version: '1.2.18', nodeName: 'Riverbend', memberCount: 14, postCount: 30 })),
    getMarketplacePosts: vi.fn(async () => []),
    getBalance: vi.fn(async () => ({ balance: 100, creditLimit: 50 })),
    getPulseFeed: vi.fn(async () => ({ items: [], nextCursor: null })),
    getMemberProfile: vi.fn(async () => ({ publicKey: 'my-user-pubkey', callsign: 'Alice', role: 'member', bio: '' })),
    getMemberRatings: vi.fn(async () => []),
    getRatingsGiven: vi.fn(async () => []),
    getFriends: vi.fn(async () => []),
    getPublicChannels: vi.fn(async () => []),
    getMyActiveRecoveryCollections: vi.fn(async () => ({ count: 0, collections: [] })),
    getTreasuryDetail: vi.fn(async () => null),
    getTreasuries: vi.fn(async () => []),
    getUnseenNotices: vi.fn(async () => []),
    markNoticesSeen: vi.fn(async () => ({ success: true, marked: 0 })),
}));
// The tabs' screens are their own sweeps': stand-ins, so the shell is what is drawn.
vi.mock('./components/SyncStatus', () => ({ SyncStatus: () => <div data-testid="sync-status" /> }));
vi.mock('./pages/MarketplacePage', () => ({ MarketplacePage: () => <div data-testid="marketplace-page" /> }));
vi.mock('./pages/HomePage', () => ({ HomePage: () => <div data-testid="home-page" /> }));

const TAB_WORDS = ['Home', 'Market', 'Map', 'Chat', 'Commons', 'Ledger'];

beforeEach(() => { localStorage.clear(); });
afterEach(() => { backToEnglish(); });

async function openApp() {
    render(<App />);
    return screen.findByTestId('mobile-bottom-nav');
}
const shellUnwrapped = () => [
    screen.getByTestId('mobile-bottom-nav'),
    document.querySelector('aside')!,
    screen.getByTestId('header-pill'),
    screen.getByTestId('header-title').parentElement!,
].flatMap((el) => bypassing(el, { others: ['Alice', 'AL', 'Riverbend', ...AS_WRITTEN] }));

describe('the app shell in the pseudo-locale: every word on it came through t() (words W3)', () => {
    it('the tab names, the header\'s title and pill, the sidebar, and the community\'s status under the title', async () => {
        await showIn('xx');
        const nav = await openApp();
        expect([...nav.querySelectorAll('[data-nav-label]')].map((l) => l.textContent)).toEqual(TAB_WORDS.map((w) => xx(w)));
        expect(screen.getByTestId('header-title')).toHaveTextContent(xx('Home'));
        expect(within(screen.getByTestId('header-pill')).getByRole('button', { name: xx('Help for this screen') })).toBeInTheDocument();
        fireEvent.click(screen.getByTestId('header-title'));
        expect(await screen.findByText(xx('Members:'))).toBeInTheDocument();
        expect(bracketed()).toBeGreaterThan(15);
        expect(shellUnwrapped()).toEqual([]);
        // Each tab's share of the row follows its name as drawn (a longer language's longer word gets the room).
        for (const label of nav.querySelectorAll<HTMLElement>('[data-nav-label]')) {
            expect((label.closest('button') as HTMLButtonElement).style.flexGrow).toBe(String(navTabWeight(label.textContent!)));
        }
    });

    it('a language change redraws the shell at once: from English to the pseudo-locale and back', async () => {
        const nav = await openApp();
        expect(within(nav).getByText('Market')).toBeInTheDocument();
        await showIn('xx');
        expect(within(nav).getByText(xx('Market'))).toBeInTheDocument();
        expect(screen.getByTestId('header-title')).toHaveTextContent(xx('Home'));
        await act(async () => { backToEnglish(); });
    });
});

describe('the bottom bar\'s names (DESIGN-looks-colour-roles §5.2)', () => {
    // Only these two spies: restoreAllMocks would also take back matchMedia and the node's stubbed answers above.
    const spies: Array<{ mockRestore(): void }> = [];
    afterEach(() => { vi.unstubAllGlobals(); spies.splice(0).forEach((spy) => spy.mockRestore()); });

    it('are sized by the screen and not by the text setting: 11px at 320, up to 13, shrinking 15% at most', () => {
        expect(NAV_LABEL_FONT_SIZE).toBe('clamp(11px, 3.4vw, 13px)');
        expect(NAV_LABEL_MIN_SCALE).toBe(0.85);
    });

    it('on a tab you are not on read at 4.5:1 or more in every look, even over a white banner', async () => {
        const nav = await openApp();
        const chip = within(nav).getByText('Market').parentElement!;
        expect(chip.style.color).toBe('rgb(254, 254, 254)');
        expect(chip.style.background).toBe('rgba(0, 0, 0, 0.45)');
        expect(nav.querySelector('.bg-black\\/30')).not.toBeNull();
        // The banner is a photo in every look; white is the worst it can be. Black at 30%, then the chip's black at 45%.
        const under = Math.round(255 * 0.7 * 0.55).toString(16).padStart(2, '0');
        expect(contrastRatio('#fefefe', `#${under}${under}${under}`)).toBeGreaterThanOrEqual(4.5);
    });

    /** Six tabs, laid out by hand: each name's own width at full size, and the share of the row its tab starts with (a tab
     *  is never under the 44px floor, whatever its share). */
    const LAYOUT: Record<string, { words: number; share: number; fit: 'untouched' | 'shrunk' | 'widened' }> = {
        Home: { words: 20.4, share: 40, fit: 'untouched' },
        Market: { words: 40, share: 40, fit: 'untouched' },
        Map: { words: 45, share: 32.59, fit: 'shrunk' },
        Commons: { words: 46.23, share: 46, fit: 'shrunk' },
        Chat: { words: 60, share: 40, fit: 'widened' },
        // Fits at the floor by 0.05px only: too close, so its tab gives it the spare.
        Ledger: { words: 51.7, share: 40, fit: 'widened' },
    };

    /**
     * jsdom lays nothing out: a name is as wide as `layout` says times its scale (and times `bold` while its tab is lit), a
     * tab as wide as its share or what it was widened to, and its chip holds that inside its borders.
     */
    function layOut(layout: Record<string, { words: number; share: number }>, bold = 1) {
        vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
        const words = (label: HTMLElement) => layout[label.textContent!].words
            * Number(label.style.getPropertyValue('--nav-label-scale') || 1) * (label.classList.contains('font-extrabold') ? bold : 1);
        const tab = (button: HTMLElement) => Math.max(parseFloat(button.style.minWidth) || 0, layout[button.querySelector('[data-nav-label]')!.textContent!].share);
        const borders = (el: Element) => (parseFloat(getComputedStyle(el).borderLeftWidth) || 0) + (parseFloat(getComputedStyle(el).borderRightWidth) || 0);
        Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
            configurable: true,
            value(this: Range) { return { width: words(this.commonAncestorContainer as HTMLElement) } as DOMRect; },
        });
        spies.push({ mockRestore: () => { delete (Range.prototype as Partial<Range>).getBoundingClientRect; } });
        spies.push(vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            const button = this.closest<HTMLElement>('[data-testid="mobile-bottom-nav"] button');
            const width = !button ? 0 : this === button ? tab(button) : tab(button) + borders(this);
            return { width, left: 0, right: width, top: 0, bottom: 0, height: 0 } as DOMRect;
        }));
        return (nav: HTMLElement, name: string) => {
            const label = within(nav).getByText(name);
            const button = label.closest('button')!;
            return {
                scale: label.style.getPropertyValue('--nav-label-scale'),
                minWidth: button.style.minWidth,
                need: words(label),
                room: tab(button),
            };
        };
    }

    it('are fitted by fractions of a px: a name a hair too wide is drawn under its room, one that fits is left alone', async () => {
        const read = layOut(LAYOUT);
        const nav = await openApp();
        for (const [name, { fit }] of Object.entries(LAYOUT)) {
            const { scale, minWidth, need, room } = read(nav, name);
            expect(need, `${name} is not cut`).toBeLessThanOrEqual(room);
            if (fit === 'untouched') {
                expect({ scale, minWidth }, name).toEqual({ scale: '', minWidth: '44px' });
                continue;
            }
            expect(Number(scale), `${name} is never under the floor`).toBeGreaterThanOrEqual(NAV_LABEL_MIN_SCALE);
            expect(room - need, `${name} is left some room`).toBeGreaterThanOrEqual(0.4);
            expect(parseFloat(minWidth) > NAV_TAB_MIN_WIDTH, `${name}'s tab is widened`).toBe(fit === 'widened');
        }
    });

    it('are fitted again when another tab is lit, whose name is then bolder and wider', async () => {
        // Each name fits its tab by 0.5px until it is bold. Nothing tells the fit but the tab being lit.
        const even = Object.fromEntries(Object.keys(LAYOUT).map((name) => [name, { words: 43.5, share: 40 }]));
        const read = layOut(even, 1.05);
        const nav = await openApp();
        expect(read(nav, 'Market').scale).toBe('');
        await act(async () => { fireEvent.click(within(nav).getByText('Market').closest('button')!); });
        const lit = read(nav, 'Market');
        expect(lit.scale).not.toBe('');
        expect(lit.need).toBeLessThanOrEqual(lit.room);
        expect(read(nav, 'Home').scale).toBe('');
    });
});
