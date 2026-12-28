import { render, screen, waitFor, act, fireEvent, within, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { flushSync } from 'react-dom';
import { MapPage, resetSavedMapView } from './MapPage';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';
import type { MarketplacePost } from '../lib/api';
import L from 'leaflet';
import { BRAND_COLOURS, MAP_TAP_CAP_ZOOM, STACK_LIST_SHARE, STACK_REST_MS, formatDate, formatHundredths, livePostChange, pseudoLocalise, setLanguage, zoneLabelFor } from '@beanpool/core';
import fs from 'node:fs';
import path from 'node:path';
import { loadEnabledPeers } from '../lib/peer-prefs';
import { routeLivePostChange, resetLivePostsForTest } from '../lib/live-posts';
import { resetCommunityInfoOnce } from '../lib/visitor-lobby-gate';
import { getProfileStatus } from '../lib/profile-status';
import { NO_ANSWER_WORDS } from '../lib/no-answer';
import { peekGiftMoment, showGiftMoment } from '../lib/gift-moment';
import { GiftMomentHost } from '../components/GiftCard';
import type { ComposerDraft } from '../tools/builder';
import { keepComposerPost, type KeptPost } from '../lib/composer-draft';

vi.mock('leaflet.markercluster', () => ({}));
// Make this a Need (forum slice F9): the Need the composer posts is linked to its topic through lib/forum.
const forumLinks = vi.hoisted(() => ({ link: null as null | ((...a: unknown[]) => Promise<unknown>) }));
vi.mock('../lib/forum', async (orig) => ({
    ...(await orig<typeof import('../lib/forum')>()),
    linkForumThing: vi.fn((...a: unknown[]) => (forumLinks.link ? forumLinks.link(...a) : Promise.resolve({}))),
}));

const mockCreatedMarkers: Array<{ coords: [number, number]; opts: any; listeners: Record<string, (...args: any[]) => any>; addTo?: any }> = [];

vi.mock('leaflet', () => {
    const layerGroup = {
        clearLayers: vi.fn(),
        addLayer: vi.fn(),
        addTo: vi.fn().mockReturnThis(),
        on: vi.fn(),
        getVisibleParent: vi.fn(),
    };

    return {
        default: {
            map: vi.fn((_el: unknown, opts: any) => ({
                setView: vi.fn(),
                getBoundsZoom: vi.fn(() => 18),
                panBy: vi.fn(),
                fitBounds: vi.fn(),
                on: vi.fn(),
                off: vi.fn(),
                remove: vi.fn(),
                removeLayer: vi.fn(),
                getZoom: vi.fn(() => opts?.zoom ?? 13),
                getCenter: vi.fn(() => ({ lat: opts?.center?.[0] ?? 0, lng: opts?.center?.[1] ?? 0 })),
                getContainer: vi.fn(() => ({ getBoundingClientRect: () => ({ top: 0, bottom: 640, left: 0, right: 320 }), appendChild: () => {} })),
                getSize: vi.fn(() => ({ x: 320, y: 640 })),
                latLngToContainerPoint: vi.fn(() => ({ x: 160, y: 300 })),
            })),
            tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
            control: {
                attribution: vi.fn(() => ({
                    addAttribution: vi.fn().mockReturnThis(),
                    addTo: vi.fn(),
                })),
            },
            divIcon: vi.fn((opts) => opts),
            point: (x: number, y: number) => ({ x, y }),
            marker: vi.fn((coords: [number, number], opts: any) => {
                const listeners: Record<string, (...args: any[]) => any> = {};
                const m = {
                    coords,
                    opts: {
                        ...opts,
                        ...(opts?.icon || {}),
                    },
                    listeners,
                    addTo: vi.fn().mockReturnThis(),
                    setLatLng: vi.fn(),
                    remove: vi.fn(),
                    on: vi.fn((event: string, handler: (...args: any[]) => any) => {
                        listeners[event] = handler;
                    }),
                };
                mockCreatedMarkers.push(m);
                return m;
            }),
            circle: vi.fn((center: [number, number], opts: any) => ({
                addTo: vi.fn().mockReturnThis(), setLatLng: vi.fn(), setRadius: vi.fn(),
                getBounds: vi.fn(() => ({ circleBoundsOf: center, radius: opts?.radius })),
            })),
            markerClusterGroup: vi.fn(() => layerGroup),
            // A plain layer group: nothing on the map makes one any more (event pins went into the cluster group,
            // Marty 31 Oct), kept so the events suite can show none is made.
            layerGroup: vi.fn(() => ({ clearLayers: vi.fn(), addLayer: vi.fn(), addTo: vi.fn().mockReturnThis() })),
        },
    };
});

vi.mock('../lib/blocklist', () => ({
    getBlockedUsers: vi.fn(() => []),
    onBlocklistUpdated: vi.fn(() => () => {}),
}));

vi.mock('../lib/sync', () => ({
    onSyncActivity: vi.fn(() => () => {}),
}));

vi.mock('../lib/geo', () => ({
    haversineDistance: vi.fn(() => 0),
    loadRadiusSettings: vi.fn(() => null),
}));

vi.mock('../lib/profile-status', () => ({
    getProfileStatus: vi.fn(async () => ({ complete: true })),
    describeMissing: vi.fn(() => ''),
}));

vi.mock('../lib/peer-prefs', () => ({
    loadEnabledPeers: vi.fn(() => new Set()),
}));

const mockIdentity: BeanPoolIdentity = {
    publicKey: 'user-alice-pubkey',
    privateKey: 'user-alice-privkey',
    callsign: 'Alice',
    createdAt: '2026-09-17T00:00:00.000Z',
};

const canvasGetContext = HTMLCanvasElement.prototype.getContext;
const canvasToDataURL = HTMLCanvasElement.prototype.toDataURL;
const origImage = window.Image;

class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    width = 800; height = 600; naturalWidth = 800; naturalHeight = 600;
    set src(_v: string) { setTimeout(() => this.onload?.(), 0); }
}

beforeEach(() => {
    (window as any).Image = FakeImage;
    HTMLCanvasElement.prototype.getContext = (() => ({ drawImage() {} })) as any;
    HTMLCanvasElement.prototype.toDataURL = (() => 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==') as any;
});

afterEach(() => {
    (window as any).Image = origImage;
    HTMLCanvasElement.prototype.getContext = canvasGetContext;
    HTMLCanvasElement.prototype.toDataURL = canvasToDataURL;
});

async function pickPhoto(panel: HTMLElement) {
    const input = panel.querySelector('input[type="file"]') as HTMLInputElement;
    if (input) {
        await act(async () => {
            fireEvent.change(input, { target: { files: [new File(['dummy'], 'photo.jpg', { type: 'image/jpeg' })] } });
        });
        await waitFor(() => expect(within(panel).getByAltText(/photo 1/i)).toBeInTheDocument());
    }
}

/** A category, picked as a member picks one: the field, then its tile (an Offer or a Need starts with none, P6, 23 Dec). */
function pickCategory(panel: HTMLElement, id = 'food') {
    fireEvent.click(within(panel).getByTestId('new-post-category'));
    fireEvent.click(screen.getByTestId('new-post-category-sheet').querySelector(`[data-category="${id}"]`)!);
}
/** Before Post: a category where the form holds none (a forum topic's draft or an idea names none), as the member would pick. */
function pickCategoryIfNone(panel: HTMLElement) {
    if (within(panel).getByTestId('new-post-category').dataset.value === '') pickCategory(panel);
}
/** The chooser, where nothing named a kind: Need, the kind these tests write unless they say another. */
async function needFromChooser(panel: HTMLElement) {
    const line = within(panel).queryByTestId('new-post-type-line-need');
    if (line) await act(async () => { fireEvent.click(line.previousElementSibling!); });
}
/** A kind, picked as a member picks one: on the Offer / Need switch, or back on the chooser. */
function clickKind(panel: HTMLElement, name: string | RegExp) {
    const here = within(panel).queryByRole('button', { name });
    // The header's first button is Back where the form has a way back to the chooser. Drawn at once: callers are inside act.
    if (!here) flushSync(() => { fireEvent.click(panel.querySelector('button')!); });
    fireEvent.click(within(panel).getByRole('button', { name }));
}
/** Back to the chooser from a form, where each kind says what it is. */
async function toChooser(panel: HTMLElement) {
    await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Back' })); });
}
/** The pin step's Confirm, back to the form. */
async function confirmPin() {
    const step = screen.queryByTestId('new-post-pin-step');
    if (step) await act(async () => { fireEvent.click(step.querySelectorAll('button')[1]); });
}

describe('MapPage Enterprise Location Pins (Slice 6, docs/the-commons.md §2.2)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;

        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([]);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({
            enterprises: [
                {
                    publicKey: 'ent-shed-pk',
                    name: 'Mullum Tool Shed',
                    callsign: 'ToolShed',
                    avatar: '🔧',
                    lat: -28.5495,
                    lng: 153.5005,
                    paused: false,
                    status: 'active',
                },
                {
                    publicKey: 'ent-flock-pk',
                    name: 'Community Eggs',
                    callsign: 'CommunityEggs',
                    avatar: '🥚',
                    lat: -28.552,
                    lng: 153.504,
                    paused: true,
                    status: 'paused',
                },
                {
                    publicKey: 'ent-wound-up-pk',
                    name: 'Wound Up Farm',
                    callsign: 'WoundUpFarm',
                    avatar: '🌱',
                    lat: -28.54,
                    lng: 153.51,
                    paused: false,
                    status: 'completed',
                },
            ],
        });
    });

    it('renders active and paused enterprise pins on the map and excludes completed enterprises', async () => {
        const onOpenTreasury = vi.fn();

        await act(async () => {
            render(
                <MapPage
                    identity={mockIdentity}
                    onOpenTreasury={onOpenTreasury}
                />
            );
        });

        await waitFor(() => {
            expect(api.getEnterpriseMapPins).toHaveBeenCalled();
        });

        await waitFor(() => {
            // Check created markers
            const enterpriseMarkers = mockCreatedMarkers.filter(m =>
                m.opts?.className?.includes('custom-enterprise-pin')
            );
            // Should have 2 enterprise pins (shed and flock); wound-up enterprise is excluded
            expect(enterpriseMarkers.length).toBe(2);
        });

        const shedMarker = mockCreatedMarkers.find(m =>
            m.opts?.className?.includes('custom-enterprise-pin') &&
            m.opts?.html?.includes('Mullum Tool Shed')
        );
        expect(shedMarker).toBeDefined();
        expect(shedMarker?.opts?.html).toContain('border-radius: 12px'); // Visually distinct rounded square
        expect(shedMarker?.opts?.html).not.toContain('PAUSED');

        const flockMarker = mockCreatedMarkers.find(m =>
            m.opts?.className?.includes('custom-enterprise-pin') &&
            m.opts?.html?.includes('Community Eggs')
        );
        expect(flockMarker).toBeDefined();
        // Paused enterprise pin explicitly says PAUSED
        expect(flockMarker?.opts?.html).toContain('PAUSED');

        // Completed enterprise has NO pin
        const completedMarker = mockCreatedMarkers.find(m =>
            m.opts?.html?.includes('Wound Up Farm')
        );
        expect(completedMarker).toBeUndefined();
    });

    it('tapping an enterprise pin navigates through to enterprise detail screen', async () => {
        const onOpenTreasury = vi.fn();

        await act(async () => {
            render(
                <MapPage
                    identity={mockIdentity}
                    onOpenTreasury={onOpenTreasury}
                />
            );
        });

        await waitFor(() => {
            const shedMarker = mockCreatedMarkers.find(m =>
                m.opts?.className?.includes('custom-enterprise-pin') &&
                m.opts?.html?.includes('Mullum Tool Shed')
            );
            expect(shedMarker).toBeDefined();
        });

        const shedMarker = mockCreatedMarkers.find(m =>
            m.opts?.className?.includes('custom-enterprise-pin') &&
            m.opts?.html?.includes('Mullum Tool Shed')
        );

        // Click marker
        act(() => {
            shedMarker?.listeners['click']?.();
        });

        expect(onOpenTreasury).toHaveBeenCalledWith('ent-shed-pk');
    });

    it('sets accessible title and alt attributes on enterprise markers', async () => {
        await act(async () => {
            render(
                <MapPage
                    identity={mockIdentity}
                />
            );
        });

        await waitFor(() => {
            const shedMarker = mockCreatedMarkers.find(m =>
                m.opts?.className?.includes('custom-enterprise-pin') &&
                m.opts?.html?.includes('Mullum Tool Shed')
            );
            expect(shedMarker).toBeDefined();
            expect(shedMarker?.opts?.title).toBe('Mullum Tool Shed (Enterprise)');
            expect(shedMarker?.opts?.alt).toBe('Mullum Tool Shed (Enterprise)');

            const flockMarker = mockCreatedMarkers.find(m =>
                m.opts?.className?.includes('custom-enterprise-pin') &&
                m.opts?.html?.includes('Community Eggs')
            );
            expect(flockMarker).toBeDefined();
            expect(flockMarker?.opts?.title).toBe('Community Eggs (Paused Enterprise)');
            expect(flockMarker?.opts?.alt).toBe('Community Eggs (Paused Enterprise)');
        });
    });

    it('escapes enterprise name and avatar to prevent stored XSS and attribute breakout', async () => {
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValueOnce({
            enterprises: [
                {
                    publicKey: 'ent-malicious-pk',
                    name: '<script>alert("xss")</script>" onmouseover="steal()',
                    callsign: 'BadEnt',
                    avatar: '<img src=x onerror=alert(1)>',
                    lat: -28.5495,
                    lng: 153.5005,
                    paused: false,
                    status: 'active',
                },
            ],
        });

        await act(async () => {
            render(
                <MapPage
                    identity={mockIdentity}
                />
            );
        });

        await waitFor(() => {
            const marker = mockCreatedMarkers.find(m =>
                m.opts?.className?.includes('custom-enterprise-pin')
            );
            expect(marker).toBeDefined();
            const html = marker?.opts?.html;
            expect(html).not.toContain('<script>');
            expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
            expect(html).not.toContain('<img src=x');
        });
    });
});

describe('MapPage: guest balance and the pages that open over the map', () => {
    const post = {
        id: 'post-eggs', type: 'offer', category: 'food', title: 'A dozen eggs', description: 'Fresh',
        price_c: 1200, priceType: 'fixed', authorPublicKey: 'author-pk', authorCallsign: 'Bob',
        createdAt: '2026-09-17T00:00:00.000Z', active: true, status: 'active', repeatable: true,
        lat: -28.5495, lng: 153.5005,
    };

    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([post] as any);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    });

    it('never asks for the balance of a guest', async () => {
        await act(async () => {
            render(<MapPage identity={mockIdentity} isMember={false} />);
        });
        await waitFor(() => expect(api.getMarketplacePosts).toHaveBeenCalled());
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(api.getBalance).not.toHaveBeenCalled();
    });

    it('waits for the membership check, then asks once it says member', async () => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => {
            view = render(<MapPage identity={mockIdentity} isMember={null} />);
        });
        await waitFor(() => expect(api.getMarketplacePosts).toHaveBeenCalled());
        expect(api.getBalance).not.toHaveBeenCalled();

        await act(async () => {
            view!.rerender(<MapPage identity={mockIdentity} isMember={true} />);
        });
        await waitFor(() => expect(api.getBalance).toHaveBeenCalledTimes(1));
        expect(api.getBalance).toHaveBeenCalledWith(mockIdentity.publicKey);
    });

    it('hides the preview card and New Post panel while an enterprise or profile page covers the map, and brings them back', async () => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => {
            view = render(<MapPage identity={mockIdentity} openNewPost />);
        });
        await waitFor(() => expect(mockCreatedMarkers.some(m => m.opts?.className?.includes('custom-map-pin'))).toBe(true));
        const postMarker = mockCreatedMarkers.find(m => m.opts?.className?.includes('custom-map-pin'))!;
        act(() => { postMarker.listeners['click']?.(); });

        const preview = await view!.findByTestId('map-preview-card');
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        expect(preview).toBeVisible();
        expect(panel).toBeVisible();

        // Both sit at z-[150] / z-[1000] in the root stacking context, above the z-[110] enterprise page.
        await act(async () => {
            view!.rerender(<MapPage identity={mockIdentity} openNewPost covered />);
        });
        expect(view!.getByTestId('map-preview-card')).not.toBeVisible();
        expect(view!.getByTestId('map-new-post-panel')).not.toBeVisible();

        // Back from the enterprise page: the same preview and the draft panel are still there.
        await act(async () => {
            view!.rerender(<MapPage identity={mockIdentity} openNewPost covered={false} />);
        });
        expect(view!.getByTestId('map-preview-card')).toBeVisible();
        expect(view!.getByTestId('map-preview-card')).toHaveTextContent('A dozen eggs');
        expect(view!.getByTestId('map-new-post-panel')).toBeVisible();
    });

    it('a member\'s copy of a listing: its price at home in words, never "0B", and no author', async () => {
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([{
            ...post, price_c: 0, authorPublicKey: 'hidden', authorCallsign: '', shownCopy: true, shownPrice: '2000 fixed',
            shownFrom: { host: 'mullum.example.org', postId: 'h1', name: 'Mullumbimby', url: 'https://mullum.example.org', door: 'ask' },
        }] as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => {
            view = render(<MapPage identity={mockIdentity} />);
        });
        await waitFor(() => expect(mockCreatedMarkers.some(m => m.opts?.className?.includes('custom-map-pin'))).toBe(true));
        act(() => { mockCreatedMarkers.find(m => m.opts?.className?.includes('custom-map-pin'))!.listeners['click']?.(); });
        const preview = await view!.findByTestId('map-preview-card');
        // The pin card is the Market's list card (M1): the copy's line is the list card's, and there is no price.
        expect(within(preview).getByTestId('listing-copy-line')).toHaveTextContent("20 Beans in Mullumbimby · You can't buy or take this until Mullumbimby welcomes you.");
        expect(within(preview).queryByTestId('listing-list-price')).toBeNull();
        expect(preview.textContent).not.toMatch(/0B/);
    });

    // The panel is fixed to the VIEWPORT, so left-3/right-3 on its own stretched it across a desktop
    // screen and over the w-64 sidebar. jsdom lays nothing out, so the breakpoint classes are the
    // assertion: the phone gutters stay, and md+ gets a left edge past the sidebar and a capped width.
    it('fills the screen on a phone, and is a centred card column from md+ (design §5.1)', async () => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => {
            view = render(<MapPage identity={mockIdentity} openNewPost />);
        });
        const panel = await view!.findByTestId('map-new-post-panel');
        const classes = panel.className.split(/\s+/);
        expect(classes).toEqual(expect.arrayContaining(['w-full', 'h-full', 'md:w-[30rem]', 'md:h-auto']));
        expect(panel.parentElement!.className.split(/\s+/)).toEqual(expect.arrayContaining(['fixed', 'inset-0', 'justify-center', 'items-center']));
    });

    it('caps the map preview card to 28rem on wide screens and leaves phone full width less margins', async () => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => {
            view = render(<MapPage identity={mockIdentity} />);
        });
        await waitFor(() => expect(mockCreatedMarkers.some(m => m.opts?.className?.includes('custom-map-pin'))).toBe(true));
        const postMarker = mockCreatedMarkers.find(m => m.opts?.className?.includes('custom-map-pin'))!;
        act(() => { postMarker.listeners['click']?.(); });

        const previewWrapper = await view!.findByTestId('map-preview-card');
        const wrapperClasses = previewWrapper.className.split(/\s+/);
        // Centered horizontally on wide screens so it leaves the bottom-left controls free
        expect(wrapperClasses).toContain('items-center');
        expect(wrapperClasses).toContain('md:pb-4');
        expect(previewWrapper.style.paddingBottom).toBe('');

        // The card itself is capped at 28rem on wide windows and uses responsive width less margins on phone
        const innerCard = previewWrapper.firstElementChild as HTMLElement;
        const cardClasses = innerCard.className.split(/\s+/);
        expect(cardClasses).toContain('max-w-[28rem]');
        expect(cardClasses).toContain('w-[calc(100%-2rem)]');
    });

    // The pin card is the Market's list card (M1, DESIGN-card-style-box-fable.md §1.2): the price is at the far end of the chip
    // row above the title, as on the Market, and that row keeps room at its end for the ✕, which sits beside the card's tap target.
    it('the member map preview places the price at the end of the chip row and keeps it clear of the close button', async () => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => {
            view = render(<MapPage identity={mockIdentity} />);
        });
        await waitFor(() => expect(mockCreatedMarkers.some(m => m.opts?.className?.includes('custom-map-pin'))).toBe(true));
        const postMarker = mockCreatedMarkers.find(m => m.opts?.className?.includes('custom-map-pin'))!;
        act(() => { postMarker.listeners['click']?.(); });

        const previewWrapper = await view!.findByTestId('map-preview-card');
        expect(within(previewWrapper).getByTestId('listing-list-title')).toHaveTextContent(post.title);
        // The price sits in the chip row (the card's first row), at its end, with the word Beans
        const head = within(previewWrapper).getByTestId('listing-list-head');
        // The figure as every figure is written (formatHundredths: 1200 hundredths read "12"), never the hundredths count.
        expect(within(head).getByTestId('listing-list-price')).toHaveTextContent(new RegExp(`^${formatHundredths(post.price_c)}(?!\\d)`));
        expect(within(head).getByTestId('listing-list-price')).toHaveTextContent(/\bBeans\b/);
        expect(within(head).queryByRole('img', { name: 'Beans' })).not.toBeInTheDocument();
        // That row stops short of the ✕ (the box's room, pe-8), and the ✕ is positioned separately, labelled, and outside the
        // card's tap target
        expect(head.className.split(/\s+/)).toContain('pe-8');
        const closeBtn = previewWrapper.querySelector('button[aria-label="Close preview"]');
        expect(closeBtn).toBeInTheDocument();
        expect(within(previewWrapper).getByTestId('map-preview-tap').contains(closeBtn)).toBe(false);
    });

    it("the New Post panel in the member's language: its title, the reach chooser and the submit button for an Offer, an Event and a Poll", async () => {
        const { bypassing } = await import('../words-xx.test-support');
        setLanguage('xx');
        try {
            let view: ReturnType<typeof render> | undefined;
            await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost />); });
            const panel = await view!.findByTestId('map-new-post-panel');
            await needFromChooser(panel);
            expect(panel.textContent).toContain(pseudoLocalise('New Post'));
            expect(bypassing(panel)).toEqual([]);
            for (const type of ['Event', '🗳️ Poll']) {
                await act(async () => { clickKind(panel, pseudoLocalise(type)); });
                expect(bypassing(panel), type).toEqual([]);
            }
            expect(panel.textContent).toContain(pseudoLocalise('🗳️ Create Poll'));
        } finally {
            setLanguage('en');
        }
    });


    // 1.01 less the node's 1.5% is exactly one Bean: the one price the fee line can write "1 Beans" at.
    it.each([['offer', 'After the 1.5% market fee you get 1 Bean.'], ['need', 'After the 1.5% market fee, the person who helps you gets 1 Bean.']] as const)('the New Post %s form priced 1.01 says one Bean on its fee line', async (kind, line) => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost initialPostType={kind} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { fireEvent.change(within(panel).getByPlaceholderText('Beans'), { target: { value: '1.01' } }); });
        expect(panel.textContent).toContain(line);
        expect(panel.textContent).not.toContain('1 Beans');
    });

    // Commons' Start something → Poll / Event (#2471, deciding review 2): the composer opens on the kind picked, not on Need.
    it.each([['poll', '🗳️ Poll', '🗳️ Create Poll'], ['event', 'Event', null]] as const)('opened for a %s, the composer has that kind pressed', async (kind, button, submit) => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost initialPostType={kind} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await waitFor(() => expect(within(panel).getByRole('button', { name: button })).toHaveAttribute('aria-pressed', 'true'));
        expect(within(panel).queryByRole('button', { name: '🟠 Need' }), 'a poll or an event has no Offer / Need switch').toBeNull();
        if (submit) expect(panel.textContent).toContain(submit);
    });
});

// The way back from New Post (23 Dec sweep, W8; lib/door-return.ts): a composer a door on another tab opened tells App when
// its ✕ closes it, so App takes the member back there; the Map's own + and the calendar's Start an event are the Map's.
describe('MapPage: closing New Post opened by a door goes back where the door was (W8)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([]);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    });
    const close = async (panel: HTMLElement) => { await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Close new post' })); }); };
    const draft = { type: 'offer' as const, title: 'Lemons', description: 'A bag', category: 'food', credits: null, priceType: null, repeatable: false, cashAlsoNeeded: false };

    it.each([
        ['openNewPost (the Market\'s + ADD POST, Home\'s first post)', { openNewPost: true }],
        ['openNewPost on a kind (Commons\' Poll, Home\'s first Need)', { openNewPost: true, initialPostType: 'need' as const }],
        ["a tool's or an idea's draft (openDraft)", { openDraft: draft }],
    ])('%s: ✕ calls back once, after the form has closed', async (_name, props) => {
        const back = vi.fn();
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} {...props} onNewPostClosedBack={back} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        expect(back).not.toHaveBeenCalled();
        await close(panel);
        expect(view!.queryByTestId('map-new-post-panel')).toBeNull();
        expect(back).toHaveBeenCalledTimes(1);
        // The Map's own + afterwards is the Map's: its ✕ calls nothing.
        await act(async () => { fireEvent.click(view!.getByRole('button', { name: 'New Post' })); });
        await close(await view!.findByTestId('map-new-post-panel'));
        expect(back).toHaveBeenCalledTimes(1);
    });

    it("the Map's own +: ✕ calls nothing", async () => {
        const back = vi.fn();
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} onNewPostClosedBack={back} />); });
        await act(async () => { fireEvent.click(await view!.findByRole('button', { name: 'New Post' })); });
        await close(await view!.findByTestId('map-new-post-panel'));
        expect(back).not.toHaveBeenCalled();
    });

    // THE INVARIANT 3 (lib/door-return.ts): the page taking the composer for its own lets any door's way back go in App, so none
    // is left standing behind a composer that is the Map's (a door's gate closed by Set up, then the + : review of #3454 round 3).
    it.each([
        ["the page's +", 'plus'],
        ["the calendar's Start an event", 'calendar'],
    ])('%s lets a door\'s way back go (onNewPostLetGo), and its ✕ calls nothing', async (_name, how) => {
        const back = vi.fn();
        const letGo = vi.fn();
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} onNewPostClosedBack={back} onNewPostLetGo={letGo} />); });
        expect(letGo).not.toHaveBeenCalled();
        if (how === 'plus') {
            await act(async () => { fireEvent.click(await view!.findByRole('button', { name: 'New Post' })); });
        } else {
            await act(async () => { fireEvent.click(await view!.findByTestId('map-calendar-button')); });
            await act(async () => { fireEvent.click(view!.getByTestId('calendar-start-one-link')); });
        }
        expect(letGo).toHaveBeenCalledTimes(1);
        await close(await view!.findByTestId('map-new-post-panel'));
        expect(back).not.toHaveBeenCalled();
        // You go back where you came from (#3454; owed web walk, 25 Dec 2026, Also seen 8): from the calendar, the calendar
        // open again, as an item opened from it comes back; from the +, the Map with no calendar.
        expect(!!view!.queryByTestId('map-calendar'), 'the calendar open after ✕').toBe(how === 'calendar');
    });

    it("the calendar's Start one, for a member with no photo yet: the gate's close comes back to the calendar too", async () => {
        vi.mocked(getProfileStatus).mockResolvedValueOnce({ complete: false, missingName: false, missingAvatar: true } as any);
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local', features: {} } as any);
        resetCommunityInfoOnce();
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
        await act(async () => { fireEvent.click(await view!.findByTestId('map-calendar-button')); });
        await act(async () => { fireEvent.click(view!.getByTestId('calendar-start-one-link')); });
        const gate = await view!.findByRole('dialog');
        expect(view!.queryByTestId('map-calendar')).toBeNull();
        await act(async () => { fireEvent.click(within(gate).getByRole('button', { name: 'Not now' })); });
        expect(view!.getByTestId('map-calendar')).toBeInTheDocument();
    });

    it("a door with no connection: the gate says so, never that a photo is missing, and Close goes back (walk of 28 Dec, row 3)", async () => {
        vi.mocked(getProfileStatus).mockResolvedValueOnce({ complete: false, missingName: false, missingAvatar: false, notRead: true });
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local', features: {} } as any);
        resetCommunityInfoOnce();
        const back = vi.fn();
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost onNewPostClosedBack={back} />); });
        const gate = await view!.findByRole('dialog', { name: NO_ANSWER_WORDS.line });
        expect(gate.textContent).not.toMatch(/photo|Finish your profile|Set up profile/);
        expect(view!.queryByTestId('map-new-post-panel')).toBeNull();
        await act(async () => { fireEvent.click(within(gate).getByRole('button', { name: 'Close' })); });
        expect(back).toHaveBeenCalledTimes(1);
    });

    it("a door whose member has no photo yet: the gate stands in the composer's place, and its close goes back too", async () => {
        vi.mocked(getProfileStatus).mockResolvedValueOnce({ complete: false, missingName: false, missingAvatar: true } as any);
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local', features: {} } as any);
        resetCommunityInfoOnce();
        const back = vi.fn();
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost onNewPostClosedBack={back} />); });
        const gate = await view!.findByRole('dialog');
        expect(view!.queryByTestId('map-new-post-panel')).toBeNull();
        await act(async () => { fireEvent.click(within(gate).getByRole('button', { name: 'Not now' })); });
        expect(back).toHaveBeenCalledTimes(1);
    });
});

// P6 (23 Dec sweep): the web's New Post started on General and never asked; the phone starts with none and asks first.
describe('MapPage: an Offer or a Need asks for its category, as on the phone (P6)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([]);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    });

    it('starts with none picked, Post says so and stays shut, and a pick moves on to what is missing next', async () => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { clickKind(panel, '🟢 Offer'); });
        const select = within(panel).getByTestId('new-post-category');
        expect(select).toHaveAttribute('data-value', '');
        expect(select).toHaveTextContent('📂 Select a category');
        const submit = within(panel).getByRole('button', { name: 'Add a title' });
        expect(submit).toHaveAttribute('aria-disabled', 'true');
        fireEvent.change(within(panel).getByPlaceholderText(/What do you/), { target: { value: 'A ladder' } });
        expect(within(panel).getByRole('button', { name: 'Pick a category' })).toHaveAttribute('aria-disabled', 'true');
        pickCategory(panel, 'tools');
        expect(select).toHaveAttribute('data-value', 'tools');
        expect(within(panel).queryByRole('button', { name: 'Pick a category' })).toBeNull();
        expect(within(panel).getByRole('button', { name: 'Add a description' })).toHaveAttribute('aria-disabled', 'true');
    });
});

describe('MapPage: events (docs/events-on-the-map.md §3, slice 2)', () => {
    const HOUR = 60 * 60 * 1000;
    const inHours = (h: number) => new Date(Date.now() + h * HOUR).toISOString();
    const ev = (id: string, title: string, startInHours: number, extra: Record<string, unknown> = {}) => ({
        id, type: 'event', category: 'community', title, description: '', price_c: 0, priceType: 'fixed',
        authorPublicKey: 'host-pk', authorCallsign: 'Hazel', createdAt: '2026-09-17T00:00:00.000Z', active: true,
        status: 'active', repeatable: false, lat: -28.55, lng: 153.5, eventStartAt: inHours(startInHours),
        eventState: 'scheduled', goingCount: 2, interestedCount: 1, myRsvp: null, ...extra,
    });
    const offer = {
        id: 'post-eggs', type: 'offer', category: 'food', title: 'A dozen eggs', description: 'Fresh',
        price_c: 1200, priceType: 'fixed', authorPublicKey: 'author-pk', authorCallsign: 'Bob',
        createdAt: '2026-09-17T00:00:00.000Z', active: true, status: 'active', repeatable: true,
        lat: -28.5495, lng: 153.5005,
    };
    // A real event carries its day at its place (eventStartLocal); without it the calendar reads the UTC date, which is
    // tomorrow in the hour before midnight UTC (CI at 23:xx, 26 Dec 2026), so the calendar opened on another day.
    const todayAt = (hhmm: string) => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${hhmm}`; };
    // Starts in a quarter of an hour, so it is inside "Next 7 days" whenever the suite runs; its day is today's.
    const soon = ev('ev-soon', 'Repair café', 0.25, { eventStartLocal: todayAt('23:59') });
    const later = ev('ev-later', 'Spring working bee', 24 * 20);
    const cancelled = ev('ev-cancelled', 'Called off', 2, { eventState: 'cancelled' });
    // Over two days ago, so it never shares today's square in the calendar with the Repair café.
    const ended = ev('ev-ended', 'Already over', -50, { eventEndAt: inHours(-48) });

    const eventPins = () => mockCreatedMarkers.filter(m => m.opts?.className?.includes('custom-event-pin'));

    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([offer, soon, later, cancelled, ended] as any);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    });

    // The way back to the Map (23 Dec sweep, W9; lib/door-return.ts): every way the Map opens an item goes through App's
    // onOpenItem, which opens it in the Market with "Back to Map"; the Map keeps its list and its calendar for that way back.
    describe('opening an item from the Map, and the way back (W9)', () => {
        afterEach(() => { cleanup(); resetSavedMapView(); });
        const pinOf = (title: string) => eventPins().find(m => m.opts.title === `Event: ${title}`)!;

        it("a pin's card, a list row and the calendar open the item through onOpenItem, never the bare Market", async () => {
            const onOpenItem = vi.fn();
            const onNavigate = vi.fn();
            let view: ReturnType<typeof render> | undefined;
            await act(async () => { view = render(<MapPage identity={mockIdentity} onNavigate={onNavigate} onOpenItem={onOpenItem} />); });
            await waitFor(() => expect(eventPins().length).toBeGreaterThan(0));
            // The pin's card.
            act(() => { pinOf('Repair café').listeners['click']?.(); });
            const card = await view!.findByTestId('map-preview-card');
            await act(async () => { fireEvent.click(within(card).getByRole('button', { name: /Repair café/ })); });
            expect(onOpenItem).toHaveBeenLastCalledWith('ev-soon');
            // The calendar's row.
            await act(async () => { fireEvent.click(view!.getByTestId('map-calendar-button')); });
            const calendar = view!.getByTestId('map-calendar');
            await act(async () => { fireEvent.click(within(calendar).getByRole('button', { name: /Repair café/ })); });
            expect(onOpenItem).toHaveBeenCalledTimes(2);
            expect(onOpenItem).toHaveBeenLastCalledWith('ev-soon');
            expect(onNavigate).not.toHaveBeenCalledWith('marketplace', expect.anything());
        });

        it('an event opened from the calendar finds the calendar open again on the way back to the Map', async () => {
            const onOpenItem = vi.fn();
            let view: ReturnType<typeof render> | undefined;
            await act(async () => { view = render(<MapPage identity={mockIdentity} onOpenItem={onOpenItem} />); });
            await waitFor(() => expect(eventPins().length).toBeGreaterThan(0));
            await act(async () => { fireEvent.click(view!.getByTestId('map-calendar-button')); });
            await act(async () => { fireEvent.click(within(view!.getByTestId('map-calendar')).getByRole('button', { name: /Repair café/ })); });
            expect(onOpenItem).toHaveBeenCalledWith('ev-soon');
            // App leaves the Map tab (the page goes), and Back brings it back (a new page).
            await act(async () => { view!.unmount(); });
            await act(async () => { view = render(<MapPage identity={mockIdentity} onOpenItem={onOpenItem} />); });
            expect(view!.getByTestId('map-calendar')).toBeInTheDocument();
            // Only once: closed (the calendar's own Close, the first; its day list has one too), a later visit finds the map as it is.
            await act(async () => { fireEvent.click(within(view!.getByTestId('map-calendar')).getAllByRole('button', { name: 'Close' })[0]); });
            expect(view!.queryByTestId('map-calendar')).toBeNull();
            await act(async () => { view!.unmount(); });
            await act(async () => { view = render(<MapPage identity={mockIdentity} onOpenItem={onOpenItem} />); });
            expect(view!.queryByTestId('map-calendar')).toBeNull();
        });
    });

    describe('a tap on a bubble (Marty, 2 Nov)', () => {
        const eggsPin = () => mockCreatedMarkers.find(m => m.opts?.className?.includes('custom-map-pin'))!;
        const pinOf = (title: string) => eventPins().find(m => m.opts.title === `Event: ${title}`)!;
        const clusterGroup = () => (L as any).markerClusterGroup.mock.results[0].value;
        const mapMock = () => (L as any).map.mock.results[0].value;
        /** A bubble of these pins, as the library hands it to the click, parting at `splitsAt`. */
        const bubble = (pins: unknown[], splitsAt: number) => ({
            _zoom: splitsAt - 1, _markers: pins, _childClusters: [],
            getAllChildMarkers: () => pins,
            getBounds: () => ({ getCenter: () => ({ lat: -28.55, lng: 153.5 }) }),
            getLatLng: () => ({ lat: -28.55, lng: 153.5 }),
        });
        const tap = async (layer: unknown, event: Record<string, unknown> = { type: 'clusterclick' }) => {
            const [names, handler] = clusterGroup().on.mock.calls.at(-1);
            expect(names).toBe('clusterclick clusterkeypress');
            await act(async () => { handler({ ...event, layer }); });
        };
        const rowTitles = (list: HTMLElement) => within(list).getAllByRole('listitem').map((li) => li.querySelector('.line-clamp-2')!.textContent);
        const drawMap = async (onNavigate?: (...args: any[]) => void) => {
            await act(async () => { render(<MapPage identity={mockIdentity} onNavigate={onNavigate as any} />); });
            await waitFor(() => expect(eventPins().length).toBeGreaterThan(0));
        };

        /** The map stops with these bubbles on it, the wait runs out. */
        const stop = async (bubbles: Array<ReturnType<typeof bubble>>, zoom: number) => {
            const on = (name: string) => mapMock().on.mock.calls.find((c: any[]) => c[0] === name)?.[1];
            mapMock().getZoom.mockReturnValue(zoom);
            clusterGroup().getVisibleParent.mockImplementation((pin: unknown) => bubbles.find((b) => b._markers.includes(pin)) ?? pin);
            await act(async () => { on('moveend')(); await new Promise((r) => setTimeout(r, STACK_REST_MS + 30)); });
        };
        const listOpen = () => screen.queryByTestId('map-stack-list');
        /** The Events pill: the date chips appear, and only event pins stay (the old markers are dropped, so a tap finds the new ones). */
        const showEvents = async () => {
            mockCreatedMarkers.length = 0;
            await act(async () => { fireEvent.click(screen.getByTestId('map-type-events')); });
            await waitFor(() => expect(eventPins().length).toBeGreaterThan(0));
        };

        it('takes the tap from the library: no zoom of its own, no spiral', async () => {
            await drawMap();
            expect((L as any).markerClusterGroup).toHaveBeenCalledWith(expect.objectContaining({ zoomToBoundsOnClick: false, spiderfyOnMaxZoom: false }));
        });

        it('opens a list in one tap for a bubble that cannot part, soonest event first, and the map does not move', async () => {
            await drawMap();
            mapMock().setView.mockClear();
            await tap(bubble([eggsPin(), pinOf('Spring working bee'), pinOf('Repair café')], 20));
            const list = screen.getByTestId('map-stack-list');
            expect(within(list).getByRole('heading').textContent).toBe('3 at this spot');
            expect(rowTitles(list)).toEqual(['Repair café', 'Spring working bee', 'A dozen eggs']);
            expect(mapMock().setView).not.toHaveBeenCalled();
            expect(document.activeElement).toBe(within(list).getByRole('heading'));
        });

        it('zooms a bubble that can part, and stops at the cap', async () => {
            await drawMap();
            await tap(bubble([eggsPin(), pinOf('Repair café')], 15));
            expect(screen.queryByTestId('map-stack-list')).toBeNull();
            expect(mapMock().setView).toHaveBeenLastCalledWith({ lat: -28.55, lng: 153.5 }, 17);
        });

        it('opens the list for a bubble that parts only past the cap', async () => {
            await drawMap();
            await tap(bubble([eggsPin(), pinOf('Repair café')], 18));
            expect(within(screen.getByTestId('map-stack-list')).getByRole('heading').textContent).toBe('2 at this spot');
        });

        it('answers Enter on a bubble as a tap, and no other key', async () => {
            await drawMap();
            await tap(bubble([eggsPin(), pinOf('Repair café')], 20), { type: 'clusterkeypress', originalEvent: { keyCode: 32 } });
            expect(screen.queryByTestId('map-stack-list')).toBeNull();
            await tap(bubble([eggsPin(), pinOf('Repair café')], 20), { type: 'clusterkeypress', originalEvent: { keyCode: 13 } });
            expect(screen.getByTestId('map-stack-list')).toBeTruthy();
        });

        it('shows what a row is and an event\'s date, with the Close button a 44 px target', async () => {
            await drawMap();
            await tap(bubble([eggsPin(), pinOf('Repair café')], 20));
            const list = screen.getByTestId('map-stack-list');
            const [event, listing] = within(list).getAllByRole('listitem');
            expect(event.textContent).toContain('Repair café');
            expect(event.textContent).toContain('Event');
            expect(event.textContent).toMatch(/\d:\d\d/);
            expect(listing.textContent).toContain('Offer');
            const close = within(list).getByRole('button', { name: 'Close' });
            expect(close.className).toContain('min-h-[44px]');
            expect(close.className).toContain('min-w-[44px]');
        });

        it('opens the post from its row, and the map does not move', async () => {
            const onNavigate = vi.fn();
            await drawMap(onNavigate);
            mapMock().setView.mockClear();
            await tap(bubble([eggsPin(), pinOf('Repair café')], 20));
            const list = screen.getByTestId('map-stack-list');
            fireEvent.click(within(list).getByRole('button', { name: /Repair café/ }));
            expect(onNavigate).toHaveBeenCalledWith('marketplace', 'ev-soon');
            expect(mapMock().setView).not.toHaveBeenCalled();
        });

        it('keeps the list for the way back from a post', async () => {
            const onNavigate = vi.fn();
            let view: ReturnType<typeof render> | undefined;
            await act(async () => { view = render(<MapPage identity={mockIdentity} onNavigate={onNavigate as any} />); });
            await waitFor(() => expect(eventPins().length).toBeGreaterThan(0));
            await tap(bubble([eggsPin(), pinOf('Repair café')], 20));
            fireEvent.click(within(screen.getByTestId('map-stack-list')).getByRole('button', { name: /Repair café/ }));
            await act(async () => { view!.unmount(); });
            await act(async () => { render(<MapPage identity={mockIdentity} onNavigate={onNavigate as any} />); });
            await waitFor(() => expect(screen.getByTestId('map-stack-list')).toBeTruthy());
            expect(rowTitles(screen.getByTestId('map-stack-list'))).toEqual(['Repair café', 'A dozen eggs']);
        });

        it('closes on ✕, on Escape and on a tap on the map', async () => {
            await drawMap();
            const pins = [eggsPin(), pinOf('Repair café')];
            await tap(bubble(pins, 20));
            fireEvent.click(within(screen.getByTestId('map-stack-list')).getByRole('button', { name: 'Close' }));
            expect(screen.queryByTestId('map-stack-list')).toBeNull();
            await tap(bubble(pins, 20));
            fireEvent.keyDown(window, { key: 'Escape' });
            await waitFor(() => expect(screen.queryByTestId('map-stack-list')).toBeNull());
            await tap(bubble(pins, 20));
            const onMapClick = mapMock().on.mock.calls.find((c: any[]) => c[0] === 'click')[1];
            await act(async () => { onMapClick(); });
            expect(screen.queryByTestId('map-stack-list')).toBeNull();
        });

        it('gives way to a pin\'s card', async () => {
            await drawMap();
            await tap(bubble([eggsPin(), pinOf('Repair café')], 20));
            await act(async () => { pinOf('Repair café').listeners.click(); });
            expect(screen.queryByTestId('map-stack-list')).toBeNull();
            expect(screen.getByTestId('map-preview-card')).toBeTruthy();
        });

        it('drops a row the date chips hid', async () => {
            await drawMap();
            await showEvents();
            await tap(bubble([pinOf('Repair café'), pinOf('Spring working bee')], 20));
            expect(rowTitles(screen.getByTestId('map-stack-list'))).toEqual(['Repair café', 'Spring working bee']);
            fireEvent.click(within(screen.getByTestId('event-window-chips')).getByRole('button', { name: 'Next 7 days' }));
            await waitFor(() => expect(rowTitles(screen.getByTestId('map-stack-list'))).toEqual(['Repair café']));
            expect(within(screen.getByTestId('map-stack-list')).getByRole('heading').textContent).toBe('1 at this spot');
        });

        it('closes when the chips hide every row, and does not come back with them', async () => {
            vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([offer, soon, later, ev('ev-later2', 'Harvest supper', 24 * 21)] as any);
            await drawMap();
            await showEvents();
            await waitFor(() => expect(pinOf('Harvest supper')).toBeTruthy());
            await tap(bubble([pinOf('Spring working bee'), pinOf('Harvest supper')], 20));
            const chips = () => within(screen.getByTestId('event-window-chips'));
            fireEvent.click(chips().getByRole('button', { name: 'Next 7 days' }));
            await waitFor(() => expect(screen.queryByTestId('map-stack-list')).toBeNull());
            fireEvent.click(chips().getByRole('button', { name: 'All events' }));
            await waitFor(() => expect(eventPins().length).toBeGreaterThan(3));
            await act(async () => {});
            expect(screen.queryByTestId('map-stack-list')).toBeNull();
        });

        it('a tap on a bubble that zooms closes the list: it does not sit over the new place', async () => {
            await drawMap();
            await tap(bubble([eggsPin(), pinOf('Repair café')], 20));
            expect(listOpen()).toBeTruthy();
            await tap(bubble([pinOf('Spring working bee'), eggsPin()], 15));
            expect(listOpen()).toBeNull();
        });

        it('keeps the list for the way back when an enterprise pin arrives ahead of the posts', async () => {
            vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [{ publicKey: 'ent-pk', name: 'The Co-op', callsign: 'coop', avatar: null, lat: -28.55, lng: 153.5, paused: false, status: 'active' }] } as any);
            let view: ReturnType<typeof render> | undefined;
            const onNavigate = vi.fn();
            await act(async () => { view = render(<MapPage identity={mockIdentity} onNavigate={onNavigate as any} />); });
            await waitFor(() => expect(eventPins().length).toBeGreaterThan(0));
            await tap(bubble([eggsPin(), pinOf('Repair café')], 20));
            fireEvent.click(within(listOpen()!).getByRole('button', { name: /Repair café/ }));
            await act(async () => { view!.unmount(); });
            // With a peer on, the posts wait for the peer's answer, so the enterprise's pin is on the map alone for a while.
            vi.mocked(loadEnabledPeers).mockReturnValue(new Set(['https://peer.example']));
            let answer: (info: unknown) => void = () => {};
            vi.spyOn(api, 'getNodeInfo').mockReturnValue(new Promise((resolve) => { answer = resolve; }) as any);
            mockCreatedMarkers.length = 0;
            await act(async () => { render(<MapPage identity={mockIdentity} onNavigate={onNavigate as any} />); });
            await waitFor(() => expect(mockCreatedMarkers.some(m => m.opts?.className?.includes('custom-enterprise-pin'))).toBe(true));
            expect(eventPins()).toEqual([]);
            await act(async () => {});
            await act(async () => { answer({ peerNodes: [] }); });
            await waitFor(() => expect(listOpen()).toBeTruthy());
            expect(rowTitles(listOpen()!)).toEqual(['Repair café', 'A dozen eggs']);
            vi.mocked(loadEnabledPeers).mockReturnValue(new Set());
        });

        it('lifts a bubble tapped low on the map clear of where the list comes up', async () => {
            await drawMap();
            mapMock().latLngToContainerPoint.mockReturnValue({ x: 160, y: 600 });
            await tap(bubble([eggsPin(), pinOf('Repair café')], 20));
            expect(listOpen()).toBeTruthy();
            expect(mapMock().panBy).toHaveBeenCalledTimes(1);
            const [[, lift]] = mapMock().panBy.mock.calls[0];
            expect(600 - lift).toBeLessThan(640 * (1 - STACK_LIST_SHARE));
            mapMock().latLngToContainerPoint.mockReturnValue({ x: 160, y: 300 });
        });

        describe('the list opening by itself', () => {
            const stackAt = () => bubble([eggsPin(), pinOf('Repair café')], 20);
            // These leave the map at the cap, and the view a map is left at is kept for the next one.
            afterEach(() => { cleanup(); resetSavedMapView(); });

            it('opens with no tap when the map stops at the cap, and leaves focus on the map', async () => {
                await drawMap();
                mapMock().setView.mockClear();
                await stop([stackAt()], MAP_TAP_CAP_ZOOM);
                expect(within(listOpen()!).getByRole('heading').textContent).toBe('2 at this spot');
                expect(document.activeElement).not.toBe(within(listOpen()!).getByRole('heading'));
                expect(screen.getByRole('status').textContent).toBe('2 at this spot');
                expect(mapMock().setView).not.toHaveBeenCalled();
            });

            it('does not open above the cap', async () => {
                await drawMap();
                await stop([stackAt()], MAP_TAP_CAP_ZOOM - 1);
                expect(listOpen()).toBeNull();
            });

            it('never opens mid-gesture: the map moving again cancels the wait', async () => {
                await drawMap();
                const on = (name: string) => mapMock().on.mock.calls.find((c: any[]) => c[0] === name)?.[1];
                mapMock().getZoom.mockReturnValue(MAP_TAP_CAP_ZOOM);
                const b = stackAt();
                clusterGroup().getVisibleParent.mockImplementation((pin: unknown) => (b._markers.includes(pin) ? b : pin));
                await act(async () => {
                    on('moveend')();
                    on('movestart zoomstart')();
                    await new Promise((r) => setTimeout(r, STACK_REST_MS + 30));
                });
                expect(listOpen()).toBeNull();
            });

            it('closes when the map zooms out above the cap', async () => {
                await drawMap();
                await stop([stackAt()], MAP_TAP_CAP_ZOOM);
                expect(listOpen()).toBeTruthy();
                await stop([stackAt()], MAP_TAP_CAP_ZOOM - 1);
                expect(listOpen()).toBeNull();
            });

            it('closes when the stack is panned away', async () => {
                await drawMap();
                await stop([stackAt()], MAP_TAP_CAP_ZOOM);
                mapMock().latLngToContainerPoint.mockReturnValue({ x: 160, y: 900 });
                await stop([stackAt()], MAP_TAP_CAP_ZOOM);
                expect(listOpen()).toBeNull();
                mapMock().latLngToContainerPoint.mockReturnValue({ x: 160, y: 300 });
            });

            it('stays closed after ✕ until the member has left the stack', async () => {
                await drawMap();
                await stop([stackAt()], MAP_TAP_CAP_ZOOM);
                fireEvent.click(within(listOpen()!).getByRole('button', { name: 'Close' }));
                await stop([stackAt()], MAP_TAP_CAP_ZOOM);
                expect(listOpen()).toBeNull();
                await stop([stackAt()], MAP_TAP_CAP_ZOOM - 1);
                await stop([stackAt()], MAP_TAP_CAP_ZOOM);
                expect(listOpen()).toBeTruthy();
            });

            it('does not open over a pin\'s card opened at this spot: the tap\'s own stop leaves the card', async () => {
                await drawMap();
                await act(async () => { pinOf('Repair café').listeners.click(); });
                await stop([stackAt()], MAP_TAP_CAP_ZOOM);
                expect(listOpen()).toBeNull();
                expect(screen.getByTestId('map-preview-card')).toBeTruthy();
            });

            describe('with a card left open from somewhere else (Marty, 2 Nov)', () => {
                /** The card's pin has gone past the top of the view; the bubble is near the middle. */
                const leftBehind = () => mapMock().latLngToContainerPoint.mockImplementation((at: unknown) => (Array.isArray(at) ? { x: 160, y: -400 } : { x: 160, y: 300 }));
                afterEach(() => { mapMock().latLngToContainerPoint.mockImplementation(() => ({ x: 160, y: 300 })); });

                it('the card closes and the list opens', async () => {
                    await drawMap();
                    await act(async () => { pinOf('Repair café').listeners.click(); });
                    expect(screen.getByTestId('map-preview-card')).toBeTruthy();
                    leftBehind();
                    await stop([stackAt()], MAP_TAP_CAP_ZOOM);
                    expect(screen.queryByTestId('map-preview-card')).toBeNull();
                    expect(listOpen()).toBeTruthy();
                });

                it('the card stays while nothing here qualifies', async () => {
                    await drawMap();
                    await act(async () => { pinOf('Repair café').listeners.click(); });
                    leftBehind();
                    await stop([stackAt()], MAP_TAP_CAP_ZOOM - 1);
                    expect(screen.getByTestId('map-preview-card')).toBeTruthy();
                    expect(listOpen()).toBeNull();
                });

                it("a ✕'d stack still wins", async () => {
                    await drawMap();
                    await stop([stackAt()], MAP_TAP_CAP_ZOOM);
                    fireEvent.click(within(listOpen()!).getByRole('button', { name: 'Close' }));
                    await act(async () => { pinOf('Repair café').listeners.click(); });
                    leftBehind();
                    await stop([stackAt()], MAP_TAP_CAP_ZOOM);
                    expect(screen.getByTestId('map-preview-card')).toBeTruthy();
                    expect(listOpen()).toBeNull();
                });
            });

            it('takes the stack nearest the middle when two qualify', async () => {
                await drawMap();
                const far = bubble([pinOf('Spring working bee'), eggsPin()], 20);
                const near = bubble([pinOf('Repair café')], 20);
                (far as any).getLatLng = () => 'far';
                (near as any).getLatLng = () => 'near';
                mapMock().latLngToContainerPoint.mockImplementation((at: unknown) => (at === 'far' ? { x: 120, y: 220 } : { x: 165, y: 310 }));
                await stop([far, near], MAP_TAP_CAP_ZOOM);
                expect(rowTitles(listOpen()!)).toEqual(['Repair café']);
                mapMock().latLngToContainerPoint.mockImplementation(() => ({ x: 160, y: 300 }));
            });
        });

        it('never lists an ended or a cancelled event: they have no pin, so no bubble holds them', async () => {
            await drawMap();
            const titles = eventPins().map(m => m.opts.title);
            expect(titles).not.toContain('Event: Called off');
            expect(titles).not.toContain('Event: Already over');
            await tap(bubble([...eventPins(), eggsPin()], 20));
            expect(rowTitles(screen.getByTestId('map-stack-list'))).toEqual(['Repair café', 'Spring working bee', 'A dozen eggs']);
        });

        it('lists an enterprise in the bubble too, last, and its row opens it', async () => {
            vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [{ publicKey: 'ent-pk', name: 'The Co-op', callsign: 'coop', avatar: null, lat: -28.55, lng: 153.5, paused: false, status: 'active' }] } as any);
            const onNavigate = vi.fn();
            await drawMap(onNavigate);
            const enterprisePin = await waitFor(() => {
                const m = mockCreatedMarkers.find(x => x.opts?.className?.includes('custom-enterprise-pin'));
                expect(m).toBeTruthy();
                return m!;
            });
            await waitFor(() => expect(mockCreatedMarkers.filter(x => x.opts?.className?.includes('custom-enterprise-pin')).length).toBeGreaterThan(0));
            const latest = [...mockCreatedMarkers].reverse().find(x => x.opts?.className?.includes('custom-enterprise-pin'))!;
            await tap(bubble([latest, [...eventPins()].reverse().find(m => m.opts.title === 'Event: Repair café')!], 20));
            const list = screen.getByTestId('map-stack-list');
            expect(rowTitles(list)).toEqual(['Repair café', 'The Co-op']);
            fireEvent.click(within(list).getByRole('button', { name: /The Co-op/ }));
            expect(onNavigate).toHaveBeenCalledWith('enterprise', 'ent-pk');
            expect(enterprisePin).toBeTruthy();
        });
    });

    it('asks the node for events with types=, as old store apps do not', async () => {
        await act(async () => { render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect(api.getMarketplacePosts).toHaveBeenCalledWith({ types: 'offer,need,poll,event' }));
    });

    it('pins open events with the purple calendar pin, never cancelled or ended ones, and keeps them off the offer pins', async () => {
        await act(async () => { render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect(eventPins().length).toBeGreaterThan(0));
        const titles = eventPins().map(m => m.opts.title);
        expect(new Set(titles)).toEqual(new Set(['Event: Repair café', 'Event: Spring working bee']));
        // A drawn calendar with no date on it: the 📅 emoji printed "JUL 17" on Android (events round 2, B7).
        expect(eventPins()[0].opts.html).toContain('data-event-pin-icon');
        expect(eventPins().every(m => !String(m.opts.html).includes('📅'))).toBe(true);
        expect(eventPins()[0].opts.html).toContain('#7c3aed');
        const offerPins = mockCreatedMarkers.filter(m => m.opts?.className?.includes('custom-map-pin'));
        expect(offerPins.length).toBeGreaterThan(0);
        expect(offerPins.every(m => !String(m.opts.html).includes('data-event-pin-icon'))).toBe(true);
    });

    // Marty, 31 Oct: events are part of what the map already has. They go into the same cluster group as the Offers and
    // Needs, so a bubble counts them with the listings; there is no event layer of their own any more (it was B2's).
    it('puts event pins in the listing clusters, with no layer of their own, still drawn above a listing beside them', async () => {
        await act(async () => { render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect(eventPins().length).toBeGreaterThan(0));
        const clusterGroup = (L as any).markerClusterGroup.mock.results[0].value;
        expect((L as any).layerGroup).not.toHaveBeenCalled();
        for (const pin of eventPins()) {
            expect(pin.addTo).toHaveBeenCalledWith(clusterGroup);
            expect(pin.addTo.mock.calls.every((c: any[]) => c[0] === clusterGroup)).toBe(true);
            expect(pin.opts.zIndexOffset).toBeGreaterThan(0);
        }
        // Still only the open events: the cancelled and the ended one are in no cluster and on no layer.
        expect(new Set(eventPins().map(m => m.opts.title))).toEqual(new Set(['Event: Repair café', 'Event: Spring working bee']));
        const offerPins = mockCreatedMarkers.filter(m => m.opts?.className?.includes('custom-map-pin'));
        expect(offerPins.length).toBeGreaterThan(0);
        expect(offerPins.every(m => m.addTo.mock.calls.every((c: any[]) => c[0] === clusterGroup))).toBe(true);
    });

    it('a date chip fits the map to its events, below the chip row (B2)', async () => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
        await act(async () => { fireEvent.click(await view!.findByTestId('map-type-events')); });
        await waitFor(() => expect(view!.getByTestId('event-window-chips')).toBeTruthy());
        const map = (L as any).map.mock.results[0].value;
        map.fitBounds.mockClear();
        await act(async () => { fireEvent.click(view!.getByRole('button', { name: 'All events' })); });
        expect(map.fitBounds).toHaveBeenCalledTimes(1);
        const [points, opts] = map.fitBounds.mock.calls[0];
        expect(points.length).toBe(new Set(eventPins().map(m => m.opts.title)).size);
        // The chips' own bottom edge plus the 48px pin and a margin: the pin's head never sits under them.
        expect(opts.paddingTopLeft[1]).toBeGreaterThanOrEqual(48 + 16);
    });

    it('Events keeps the date chips: All events / Today / This weekend / Next 7 days, in one row, and the calendar button', async () => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
        // Under All there is no date row (the phone's rule): the category chip stands in its place.
        await view!.findByTestId('map-category-chip');
        expect(view!.queryByTestId('event-window-chips')).toBeNull();
        await act(async () => { fireEvent.click(view!.getByTestId('map-type-events')); });
        const chips = await view!.findByTestId('event-window-chips');
        expect(view!.queryByTestId('map-category-chip')).toBeNull();
        expect(chips.className).toContain('flex-nowrap');
        expect(chips.className).toContain('overflow-x-auto');
        const buttons = Array.from(chips.querySelectorAll('button'));
        expect(buttons.map(b => b.textContent)).toEqual(['All events', 'Today', 'This weekend', 'Next 7 days']);
        for (const b of buttons) expect(b.className).toContain('whitespace-nowrap');
        expect(view!.getByTestId('map-calendar-button')).toBeTruthy();

        mockCreatedMarkers.length = 0;
        await act(async () => { fireEvent.click(view!.getByRole('button', { name: 'Next 7 days' })); });
        expect(eventPins().map(m => m.opts.title)).toEqual(['Event: Repair café']);
        // Under Events the date chips are the only filter: no offer pin is drawn.
        expect(mockCreatedMarkers.some(m => m.opts?.className?.includes('custom-map-pin'))).toBe(false);

        mockCreatedMarkers.length = 0;
        await act(async () => { fireEvent.click(view!.getByRole('button', { name: 'All events' })); });
        expect(eventPins().length).toBe(2);
    });

    it('opens the event card when an event pin is tapped', async () => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect(eventPins().length).toBe(2));
        const pin = eventPins().find(m => m.opts.title === 'Event: Spring working bee')!;
        act(() => { pin.listeners['click']?.(); });
        const preview = await view!.findByTestId('map-preview-card');
        expect(within(preview).getByTestId('event-card')).toHaveTextContent('Spring working bee');
        expect(within(preview).getByTestId('event-card')).toHaveTextContent('2 going · 1 interested');
    });

    it('creates an event with a dropped pin rounded by Approximate', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'ev-new' } } as any);
        const onNavigate = vi.fn();
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost onNavigate={onNavigate} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { clickKind(panel, 'Event'); });

        fireEvent.change(within(panel).getByLabelText("What's happening"), { target: { value: 'Working bee' } });
        fireEvent.change(within(panel).getByLabelText('Starts'), { target: { value: '2030-09-28T09:00' } });
        fireEvent.change(within(panel).getByLabelText('Place name'), { target: { value: 'Bindarrabi Hall' } });
        fireEvent.change(within(panel).getByLabelText('Note for people who are going'), { target: { value: 'Gate code 1234' } });
        // A local community (no openMembership): unticked, and the words say everyone Going reads it (the privacy design §2.3).
        expect(within(panel).getByText('Everyone who taps Going sees this.')).toBeInTheDocument();
        expect(within(panel).getByTestId('event-host-lets-in')).not.toBeChecked();
        expect(within(panel).getByTestId('event-location-visibility')).toHaveTextContent("Anyone who opens this node's map will see this spot.");

        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
        const mapResults = vi.mocked(L.map).mock.results;
        const map = mapResults[mapResults.length - 1].value as any;
        const clickHandlers = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
        await act(async () => { clickHandlers.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
        await confirmPin();
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Approximate (~100m)' })); });
        await pickPhoto(panel);
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Create Event' })); });
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
        const body = create.mock.calls[0][0];
        expect(body).toMatchObject({
            type: 'event', category: 'community', price_c: 0, title: 'Working bee', authorPublicKey: mockIdentity.publicKey,
            lat: -28.554, lng: 153.503, eventPlaceName: 'Bindarrabi Hall', eventPrivateNote: 'Gate code 1234',
            // The clock as typed, for the node to resolve in the pin's zone (DESIGN-event-times §2), and this device's
            // instant beside it, which a node from before clocks reads (review of #1952, finding 4).
            eventStartLocal: '2030-09-28T09:00', eventStartAt: new Date('2030-09-28T09:00').toISOString(), audienceScope: 'public',
            eventHostLetsIn: false,
        });
        expect(body).not.toHaveProperty('eventEndAt');
        expect(body).not.toHaveProperty('eventEndLocal');
        expect(body).not.toHaveProperty('eventOnline');
        expect(body).not.toHaveProperty('reach');
        expect(onNavigate).toHaveBeenCalledWith('marketplace', 'ev-new');
    });

    // "Post as -> an enterprise" used to fail with "Signature validation failed": the enterprise went in the
    // body as authorPublicKey, and the node refuses any body field ending in publicKey that is not the
    // signer. It now goes through the enterprise's own route, with the enterprise in the PATH.
    describe('Post as', () => {
        const ENT = 'ent-pubkey-aaaa';
        const openAsKeeper = async () => {
            vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false, keeperOf: [ENT] } as any);
            vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [{ publicKey: ENT, name: 'Bindarrabi Hall' }] } as any);
            let view: ReturnType<typeof render> | undefined;
            await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost />); });
            const panel = await view!.findByTestId('map-new-post-panel');
            await needFromChooser(panel);
            await act(async () => { clickKind(panel, 'Event'); });
            return panel;
        };
        const fillAndCreate = async (panel: HTMLElement, button = 'Create Event') => {
            fireEvent.change(within(panel).getByLabelText("What's happening"), { target: { value: 'Working bee' } });
            fireEvent.change(within(panel).getByLabelText('Starts'), { target: { value: '2030-09-28T09:00' } });
            fireEvent.change(within(panel).getByLabelText('Place name'), { target: { value: 'The hall' } });
            await pickPhoto(panel);
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
            const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
            const clickHandlers = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
            await act(async () => { clickHandlers.forEach((h: any) => h({ latlng: { lat: -28.55, lng: 153.5 } })); });
            await confirmPin();
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: button })); });
        };

        it("an enterprise host goes to the enterprise's own route, with the enterprise never in the body", async () => {
            const entCreate = vi.spyOn(api, 'treasuryPostEvent').mockResolvedValue({ success: true, post: { id: 'ev-ent' } } as any);
            const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'ev-new' } } as any);
            const panel = await openAsKeeper();
            await waitFor(() => expect(within(panel).getByRole('option', { name: 'Bindarrabi Hall' })).toBeInTheDocument());
            fireEvent.change(within(panel).getByLabelText('Post as'), { target: { value: `ent:${ENT}` } });
            await fillAndCreate(panel);

            await waitFor(() => expect(entCreate).toHaveBeenCalledTimes(1));
            expect(create).not.toHaveBeenCalled();
            expect(entCreate.mock.calls[0][0]).toBe(ENT);
            const body = entCreate.mock.calls[0][1];
            expect(body).toMatchObject({
                title: 'Working bee', lat: -28.55, lng: 153.5, eventPlaceName: 'The hall',
                eventStartLocal: '2030-09-28T09:00', eventStartAt: new Date('2030-09-28T09:00').toISOString(), audienceScope: 'public',
            });
            // The node refuses any body field ending in publicKey that is not the signer.
            expect(body).not.toHaveProperty('authorPublicKey');
        });

        it('a "Me" host still goes to the marketplace route, signing as the member', async () => {
            const entCreate = vi.spyOn(api, 'treasuryPostEvent').mockResolvedValue({ success: true, post: { id: 'ev-ent' } } as any);
            const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'ev-new' } } as any);
            const panel = await openAsKeeper();
            await fillAndCreate(panel);

            await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
            expect(entCreate).not.toHaveBeenCalled();
            expect(create.mock.calls[0][0]).toMatchObject({ type: 'event', authorPublicKey: mockIdentity.publicKey });
        });

        // #1054's leftover: an enterprise event aimed at a group was refused by the node, with a message
        // about signatures. The pair can no longer be chosen at all.
        it('an enterprise host clears a group audience, and the row says why its groups are off', async () => {
            vi.spyOn(api, 'getGroups').mockResolvedValue([
                { id: 'grp-1', name: 'Garden Crew', viewerRole: 'convenor', viewerStatus: 'active' },
            ] as any);
            const entCreate = vi.spyOn(api, 'treasuryPostEvent').mockResolvedValue({ success: true, post: { id: 'ev-ent' } } as any);
            const panel = await openAsKeeper();
            const row = await waitFor(() => within(panel).getByLabelText('Who sees it') as HTMLSelectElement);

            // Aim it at the group first, then hand it to the enterprise.
            fireEvent.change(row, { target: { value: 'group:grp-1' } });
            expect(row).toHaveDisplayValue('Garden Crew');

            await waitFor(() => expect(within(panel).getByRole('option', { name: 'Bindarrabi Hall' })).toBeInTheDocument());
            fireEvent.change(within(panel).getByLabelText('Post as'), { target: { value: `ent:${ENT}` } });

            expect(row).toHaveDisplayValue('Everyone');
            expect(within(row).getByRole('option', { name: 'Garden Crew' })).toBeDisabled();
            expect(within(panel).getByTestId('event-enterprise-audience-note').textContent)
                .toBe('Bindarrabi Hall hosts for the whole community, so this event is not group-only.');

            await fillAndCreate(panel);
            await waitFor(() => expect(entCreate).toHaveBeenCalledTimes(1));
            const body = entCreate.mock.calls[0][1] as any;
            expect(body.audienceScope).toBe('public');
            expect(body).not.toHaveProperty('targetGroupId');
        });

        it('a group host still goes to the marketplace route, signing as the convenor', async () => {
            vi.spyOn(api, 'getGroups').mockResolvedValue([
                { id: 'grp-1', name: 'Garden Crew', viewerRole: 'convenor', viewerStatus: 'active' },
            ] as any);
            const entCreate = vi.spyOn(api, 'treasuryPostEvent').mockResolvedValue({ success: true, post: { id: 'ev-ent' } } as any);
            const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'ev-new' } } as any);
            const panel = await openAsKeeper();
            await waitFor(() => expect(within(within(panel).getByLabelText('Post as')).getByRole('option', { name: 'Garden Crew' })).toBeInTheDocument());
            fireEvent.change(within(panel).getByLabelText('Post as'), { target: { value: 'group:grp-1' } });
            expect(within(panel).getByLabelText('Who sees it')).toHaveDisplayValue('Garden Crew');
            await fillAndCreate(panel, 'Post to Garden Crew');

            await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
            expect(entCreate).not.toHaveBeenCalled();
            expect(create.mock.calls[0][0]).toMatchObject({
                type: 'event', authorPublicKey: mockIdentity.publicKey, audienceScope: 'group', targetGroupId: 'grp-1',
            });
        });
    });

    describe('address search in the location section (settings app lookup, reused)', () => {
        const nominatim = [
            { display_name: 'Bindarrabi Hall, 12, Main Street, Mullumbimby, NSW, Australia', name: 'Bindarrabi Hall', lat: '-28.5543712', lon: '153.5026149', type: 'community_centre' },
            { display_name: '12, Main Street, Mullumbimby, NSW, Australia', name: '', lat: '-28.5540', lon: '153.5020', type: 'house' },
        ];
        const openEventForm = async (fetchImpl: (url: string) => Promise<any>) => {
            vi.stubGlobal('fetch', vi.fn().mockImplementation(fetchImpl));
            let view: ReturnType<typeof render> | undefined;
            await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost />); });
            const panel = await view!.findByTestId('map-new-post-panel');
            await needFromChooser(panel);
            await act(async () => { clickKind(panel, 'Event'); });
            return panel;
        };
        const search = async (panel: HTMLElement, text: string) => {
            const box = within(panel).getByLabelText('Find an address');
            fireEvent.change(box, { target: { value: text } });
            // The Search key sends at once instead of waiting out the 1 s pause.
            await act(async () => { fireEvent.keyDown(box, { key: 'Enter' }); });
            await act(async () => { await new Promise(r => setTimeout(r, 0)); });
            return box;
        };

        afterEach(() => { vi.unstubAllGlobals(); });
        // The address matches only: the form's Repeats select has options of its own (DESIGN-event-times §8).
        const addressMatches = (panel: HTMLElement) => Array.from(panel.querySelectorAll<HTMLElement>('[role=listbox][aria-label="Address matches"] [role=option]'));

        it('picking a match places the pin there, fills an empty Place name, and Approximate still rounds it', async () => {
            const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'ev-new' } } as any);
            const panel = await openEventForm(async () => ({ ok: true, json: async () => nominatim }));
            await search(panel, 'bindarrabi hall');
            // Not calls[0]: with no IndexedDB (jsdom has none) the app's own unsigned reads now go out too.
            expect((globalThis.fetch as any).mock.calls.map((c: unknown[]) => c[0])).toContain(
                'https://nominatim.openstreetmap.org/search?format=json&q=bindarrabi%20hall&limit=5');

            const options = addressMatches(panel);
            expect(options).toHaveLength(2);
            expect(options[1]).toHaveTextContent('12 Main Street');
            await act(async () => { fireEvent.click(options[0]); });

            expect((within(panel).getByLabelText('Place name') as HTMLInputElement).value).toBe('Bindarrabi Hall');
            expect(within(panel).getByText(/Location set/)).toBeInTheDocument();
            const preview = mockCreatedMarkers.filter(m => m.opts?.className === 'custom-preview-pin').at(-1)!;
            expect(preview.coords).toEqual([-28.5544, 153.5026]);
            const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
            expect(map.setView).toHaveBeenLastCalledWith([-28.5544, 153.5026], 16, { animate: false });

            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Approximate (~100m)' })); });
            fireEvent.change(within(panel).getByLabelText("What's happening"), { target: { value: 'Working bee' } });
            fireEvent.change(within(panel).getByLabelText('Starts'), { target: { value: '2030-09-28T09:00' } });
            await pickPhoto(panel);
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Create Event' })); });
            await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
            expect(create.mock.calls[0][0]).toMatchObject({ lat: -28.554, lng: 153.503, eventPlaceName: 'Bindarrabi Hall' });
        });

        it('keeps a Place name the member already typed', async () => {
            const panel = await openEventForm(async () => ({ ok: true, json: async () => nominatim }));
            fireEvent.change(within(panel).getByLabelText('Place name'), { target: { value: 'The old bowls club' } });
            await search(panel, '12 main street');
            await act(async () => { fireEvent.click(addressMatches(panel)[1]); });
            expect((within(panel).getByLabelText('Place name') as HTMLInputElement).value).toBe('The old bowls club');
            expect(within(panel).getByText(/Location set/)).toBeInTheDocument();
        });

        it('a failed search says so in one line, and dropping a pin still works', async () => {
            const panel = await openEventForm(async () => { throw new TypeError('Failed to fetch'); });
            await search(panel, 'bindarrabi hall');
            expect(within(panel).getByText(/Address search isn.t working right now/)).toBeInTheDocument();
            expect(addressMatches(panel)).toHaveLength(0);

            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
            const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
            const clickHandlers = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
            await act(async () => { clickHandlers.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
            await confirmPin();
            expect(within(panel).getByText(/Location set/)).toBeInTheDocument();
        });
    });
});

describe("MapPage: the type filter, the phone's All / Offers / Needs / Events (web-map-type-filter)", () => {
    const HOUR = 60 * 60 * 1000;
    const at = (n: number) => ({ lat: -28.5 - n / 100, lng: 153.5 + n / 100 });
    const listing = (id: string, type: 'offer' | 'need', category: string, n: number) => ({
        id, type, category, title: id, description: '', price_c: 500, priceType: 'fixed', authorPublicKey: 'author-pk', authorCallsign: 'Bob',
        createdAt: '2026-09-17T00:00:00.000Z', active: true, status: 'active', repeatable: true, ...at(n),
    });
    const eggs = listing('eggs', 'offer', 'food', 1);
    const ladder = listing('ladder', 'offer', 'tools', 2);
    const lift = listing('lift', 'need', 'food', 3);
    const supper = {
        id: 'supper', type: 'event', category: 'community', title: 'Supper', description: '', price_c: 0, priceType: 'fixed',
        authorPublicKey: 'host-pk', authorCallsign: 'Hazel', createdAt: '2026-09-17T00:00:00.000Z', active: true, status: 'active', repeatable: false,
        eventStartAt: new Date(Date.now() + 2 * HOUR).toISOString(), eventState: 'scheduled', goingCount: 0, interestedCount: 0, myRsvp: null, ...at(4),
    };
    /** What is drawn now, by kind, as the position each marker was made at (n of `at`). */
    const drawn = () => {
        const kind = (cls: string) => mockCreatedMarkers.filter(m => m.opts?.className?.includes(cls)).map(m => Math.round((-28.5 - m.coords[0]) * 100)).sort();
        return { offers: kind('custom-map-pin'), events: kind('custom-event-pin'), enterprises: kind('custom-enterprise-pin') };
    };
    /** Pins as they stand after the next click: the markers of the redraw only. */
    const click = async (testId: string) => {
        mockCreatedMarkers.length = 0;
        await act(async () => { fireEvent.click(screen.getByTestId(testId)); });
    };

    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        resetSavedMapView();
        resetCommunityInfoOnce();
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([eggs, ladder, lift, supper] as any);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({
            enterprises: [{ publicKey: 'ent-pk', name: 'Tool Shed', callsign: 'Shed', avatar: '🔧', ...at(5), paused: false, status: 'active' }],
        } as any);
    });

    const draw = async () => {
        await act(async () => { render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect(drawn().events.length).toBeGreaterThan(0));
        await waitFor(() => expect(drawn().enterprises.length).toBeGreaterThan(0));
    };

    it("has the phone's first row, All · Offers · Needs · Events, with the category chip under it", async () => {
        await draw();
        const pills = screen.getByTestId('map-type-pills');
        expect(within(pills).getAllByRole('button').map(b => b.textContent)).toEqual(['All', 'Offers', 'Needs', 'Events']);
        expect(screen.getByTestId('map-type-all').getAttribute('aria-pressed')).toBe('true');
        expect(screen.getByTestId('map-category-chip').textContent).toBe('🏷️ All Categories ▾');
        expect(screen.queryByTestId('map-filter-clear')).toBeNull();
        expect(screen.getByTestId('map-calendar-button')).toBeTruthy();
        // All draws every kind of pin.
        expect(drawn()).toEqual({ offers: [1, 2, 3], events: [4], enterprises: [5] });
    });

    it('Offers shows offers only: no need, no event, no enterprise', async () => {
        await draw();
        await click('map-type-offers');
        expect(drawn()).toEqual({ offers: [1, 2], events: [], enterprises: [] });
        expect(screen.getByTestId('map-type-offers').getAttribute('aria-pressed')).toBe('true');
    });

    it('Needs shows needs only', async () => {
        await draw();
        await click('map-type-needs');
        expect(drawn()).toEqual({ offers: [3], events: [], enterprises: [] });
    });

    it('Show on map with a filter on turns every filter off, so the listing has its pin under its card', async () => {
        let view!: ReturnType<typeof render>;
        await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect(drawn().events.length).toBeGreaterThan(0));
        await click('map-type-offers');
        expect(drawn().offers).toEqual([1, 2]);
        mockCreatedMarkers.length = 0;
        // The need 'lift' is not drawn under Offers; Show on map opens it.
        await act(async () => { view.rerender(<MapPage identity={mockIdentity} focusPostId="lift" onFocusPostHandled={() => {}} />); });
        await waitFor(() => expect(screen.getByTestId('map-type-all').getAttribute('aria-pressed')).toBe('true'));
        await waitFor(() => expect(drawn().offers).toContain(3));
    });

    it('Events shows event pins only, with the date chips and the calendar button', async () => {
        await draw();
        await click('map-type-events');
        expect(drawn()).toEqual({ offers: [], events: [4], enterprises: [] });
        expect(screen.getByTestId('event-window-chips')).toBeTruthy();
        expect(screen.queryByTestId('map-category-chip')).toBeNull();
        expect(screen.getByTestId('map-calendar-button')).toBeTruthy();
    });

    // The Market's event card has no Going / Interested (cards open, pages act); the map's preview is one card, not a
    // list, and the web's only way to answer from the map, so it asks for them (EventCard rsvpOnCard).
    it('an event pin opens the preview with Going and Interested still on it', async () => {
        await draw();
        const pin = mockCreatedMarkers.find(m => m.opts?.className?.includes('custom-event-pin'))!;
        act(() => { pin.listeners['click']?.(); });
        const preview = await screen.findByTestId('map-preview-card');
        const card = within(preview).getByTestId('event-card');
        expect(within(card).getByTestId('event-rsvp-row')).toBeTruthy();
        expect(within(card).getByRole('button', { name: 'Going' })).toBeTruthy();
        expect(within(card).getByRole('button', { name: 'Interested' })).toBeTruthy();
    });

    it('a category under Offers narrows the offers, and the chip names it', async () => {
        await draw();
        await click('map-type-offers');
        await act(async () => { fireEvent.click(screen.getByTestId('map-category-chip')); });
        const panel = screen.getByTestId('map-category-panel');
        // Every category as a tile, the phone's names: All Categories, then the 17.
        expect(within(panel).getAllByRole('button')).toHaveLength(18);
        expect(within(panel).getByRole('button', { name: /Food/ })).toBeTruthy();
        mockCreatedMarkers.length = 0;
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Tools/ })); });
        expect(drawn()).toEqual({ offers: [2], events: [], enterprises: [] });
        expect(screen.queryByTestId('map-category-panel')).toBeNull();
        expect(screen.getByTestId('map-category-chip').textContent).toBe('🛠️ Tools ▾');
        // Under Needs the same category is a different set: the one need is food, so none is tools.
        await click('map-type-needs');
        expect(drawn().offers).toEqual([]);
    });

    it('a category under All also hides the events and enterprise pins, which have none (an event is filed "community")', async () => {
        await draw();
        await act(async () => { fireEvent.click(screen.getByTestId('map-category-chip')); });
        mockCreatedMarkers.length = 0;
        await act(async () => { fireEvent.click(within(screen.getByTestId('map-category-panel')).getByRole('button', { name: /Food/ })); });
        expect(drawn()).toEqual({ offers: [1, 3], events: [], enterprises: [] });
    });

    it('the category is remembered across Events (which ignores it) and applies again on the way back', async () => {
        await draw();
        await click('map-type-offers');
        await act(async () => { fireEvent.click(screen.getByTestId('map-category-chip')); });
        await act(async () => { fireEvent.click(within(screen.getByTestId('map-category-panel')).getByRole('button', { name: /Tools/ })); });
        await click('map-type-events');
        expect(drawn().events).toEqual([4]);
        await click('map-type-offers');
        expect(drawn().offers).toEqual([2]);
    });

    it('the category panel folds away on Escape, on the chip again, and on a tap of the map', async () => {
        await draw();
        const chip = () => screen.getByTestId('map-category-chip');
        await act(async () => { fireEvent.click(chip()); });
        expect(chip().textContent).toBe('🏷️ All Categories ▴');
        expect(chip().getAttribute('aria-expanded')).toBe('true');
        await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }); });
        expect(screen.queryByTestId('map-category-panel')).toBeNull();
        await act(async () => { fireEvent.click(chip()); });
        await act(async () => { fireEvent.click(chip()); });
        expect(screen.queryByTestId('map-category-panel')).toBeNull();
        await act(async () => { fireEvent.click(chip()); });
        const map = (L as any).map.mock.results[0].value;
        const onMapClick = map.on.mock.calls.find((c: any[]) => c[0] === 'click')![1];
        await act(async () => { onMapClick(); });
        expect(screen.queryByTestId('map-category-panel')).toBeNull();
        // Folding it away changed no filter.
        expect(screen.getByTestId('map-category-chip').textContent).toBe('🏷️ All Categories ▾');
    });

    it("the category panel folds away when a pin's card opens, as the phone's does", async () => {
        await draw();
        await act(async () => { fireEvent.click(screen.getByTestId('map-category-chip')); });
        expect(screen.getByTestId('map-category-panel')).toBeTruthy();
        const pin = mockCreatedMarkers.find(m => m.opts?.className?.includes('custom-map-pin'))!;
        await act(async () => { pin.listeners.click(); });
        expect(screen.queryByTestId('map-category-panel')).toBeNull();
        expect(screen.getByTestId('map-preview-card')).toBeTruthy();
    });

    it('Clear filters (the ✕) returns to All, the first category and the first date chip, and goes away', async () => {
        await draw();
        await click('map-type-offers');
        await act(async () => { fireEvent.click(screen.getByTestId('map-category-chip')); });
        await act(async () => { fireEvent.click(within(screen.getByTestId('map-category-panel')).getByRole('button', { name: /Tools/ })); });
        expect(screen.getByTestId('map-filter-clear').getAttribute('aria-label')).toBe('Clear filters');
        await click('map-type-events');
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Today' })); });
        mockCreatedMarkers.length = 0;
        await act(async () => { fireEvent.click(screen.getByTestId('map-filter-clear')); });
        expect(screen.queryByTestId('map-filter-clear')).toBeNull();
        expect(screen.getByTestId('map-type-all').getAttribute('aria-pressed')).toBe('true');
        expect(screen.getByTestId('map-category-chip').textContent).toBe('🏷️ All Categories ▾');
        expect(drawn()).toEqual({ offers: [1, 2, 3], events: [4], enterprises: [5] });
        // And the date window is back to All events, not still on Today.
        await click('map-type-events');
        expect(screen.getByRole('button', { name: 'All events' }).getAttribute('aria-pressed')).toBe('true');
    });

    it('the bar sits under the header at every width, so it never stands on the sync chip the header draws at md and up', async () => {
        await draw();
        const bar = screen.getByTestId('map-filter-bar');
        expect(bar.className).toContain('top-[4.25rem]');
        expect(bar.className).not.toMatch(/md:top-/);
        // And its rows scroll sideways rather than wrap, so 320 px at 130% text keeps every chip whole.
        expect(screen.getByTestId('map-filter-row').className).toContain('flex-nowrap');
        expect(screen.getByTestId('map-filter-row').className).toContain('overflow-x-auto');
    });

    it('the pills use the central colour roles: offers the commit green, needs the action orange, events violet', async () => {
        await draw();
        await click('map-type-offers');
        expect(screen.getByTestId('map-type-offers').className).toContain('bg-bp-commit-fill');
        await click('map-type-needs');
        expect(screen.getByTestId('map-type-needs').className).toContain('bg-bp-action-fill');
        await click('map-type-events');
        expect(screen.getByTestId('map-type-events').className).toContain('bg-violet-700');
    });
});

describe('Copy to a new date (docs/events-on-the-map.md §3, slice 5)', () => {
    const pastEvent: any = {
        id: 'ev-past', type: 'event', category: 'community', title: 'Working bee at the hall',
        description: 'Clearing the back garden', price_c: 0, priceType: 'fixed',
        authorPublicKey: 'user-alice-pubkey', authorCallsign: 'Alice', createdAt: '2026-09-01T00:00:00.000Z',
        active: true, status: 'active', repeatable: false, lat: -28.55, lng: 153.5,
        eventStartAt: '2026-09-05T23:00:00.000Z', eventEndAt: '2026-09-06T02:00:00.000Z',
        eventPlaceName: 'Bindarrabi Hall', eventPrivateNote: 'Gate code 1234', eventState: 'scheduled',
        audienceScope: 'public',
    };

    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
        // The feed list has no ended event in it; the by-id read is what finds one (§2.2).
        vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) =>
            (filter?.id === 'ev-past' ? [pastEvent] : []) as any);
    });

    it('opens the event form filled from the event, with both dates blank', async () => {
        const onCopyEventHandled = vi.fn();
        let view: ReturnType<typeof render>;
        await act(async () => {
            view = render(
                <MapPage
                    identity={mockIdentity}
                    copyEventPostId="ev-past"
                    onCopyEventHandled={onCopyEventHandled}
                />
            );
        });

        await waitFor(() => expect(view!.getByTestId('map-new-post-panel')).toBeTruthy());
        const panel = view!.getByTestId('map-new-post-panel');
        await needFromChooser(panel);

        expect((within(panel).getByLabelText(/What's happening/i) as HTMLInputElement).value).toBe('Working bee at the hall');
        expect((within(panel).getByLabelText(/^Description/i) as HTMLTextAreaElement).value).toBe('Clearing the back garden');
        expect((within(panel).getByLabelText(/Place name/i) as HTMLInputElement).value).toBe('Bindarrabi Hall');
        expect((within(panel).getByLabelText(/Note for people who are going/i) as HTMLTextAreaElement).value).toBe('Gate code 1234');

        // The two things the host is here to re-pick.
        expect((within(panel).getByLabelText(/^Starts/i) as HTMLInputElement).value).toBe('');
        expect((within(panel).getByLabelText(/^Ends/i) as HTMLInputElement).value).toBe('');

        // The pin came with it, and the form says what did not.
        expect(within(panel).getByTestId('event-copy-hint').textContent).toMatch(/photo is not copied/i);
        expect(api.getMarketplacePosts).toHaveBeenCalledWith(expect.objectContaining({ id: 'ev-past' }));
        expect(onCopyEventHandled).toHaveBeenCalled();
    });

    it('cannot be submitted until a date is picked — the node would refuse a past start anyway', async () => {
        let view: ReturnType<typeof render>;
        await act(async () => {
            view = render(<MapPage identity={mockIdentity} copyEventPostId="ev-past" onCopyEventHandled={vi.fn()} />);
        });
        await waitFor(() => expect(view!.getByTestId('map-new-post-panel')).toBeTruthy());
        const panel = view!.getByTestId('map-new-post-panel');
        await needFromChooser(panel);
        // The pin and the title came across, so the button names the one thing still missing, and a press goes there.
        const post = within(panel).getByRole('button', { name: /Add a title and start time/i }) as HTMLButtonElement;
        expect(post).toHaveAttribute('aria-disabled', 'true');
        const create = vi.spyOn(api, 'createMarketplacePost');
        await act(async () => { fireEvent.click(post); });
        expect(create).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(panel.querySelector('#event-start'));
    });
});

describe('Edit event (events round 2, A1–A3, decision 29)', () => {
    // Local-time start so the datetime-local value is the same on any machine.
    const start = new Date(2030, 8, 28, 9, 0);
    const hosted: any = {
        id: 'ev-open', type: 'event', category: 'community', title: 'Working bee at the hall',
        description: 'Clearing the back garden', price_c: 0, priceType: 'fixed',
        authorPublicKey: 'user-alice-pubkey', authorCallsign: 'Alice', createdAt: '2026-09-01T00:00:00.000Z',
        active: true, status: 'active', repeatable: false, lat: -28.55, lng: 153.5,
        eventStartAt: start.toISOString(), eventEndAt: new Date(start.getTime() + 3 * 3600_000).toISOString(),
        eventPlaceName: 'Bindarrabi Hall', eventPrivateNote: 'Gate code 1234', eventState: 'scheduled',
        audienceScope: 'public', photos: ['https://node/api/marketplace/posts/ev-open/photos/0?v=1'],
        eventRsvps: [{ memberPubkey: 'b', memberCallsign: 'Bo', status: 'going', updatedAt: '' }],
    };

    function setup(byId: any) {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) => (filter?.id === byId.id ? [byId] : []) as any);
        vi.spyOn(api, 'updateMarketplacePost').mockResolvedValue({ success: true, post: byId });
    }

    async function openEdit(post: any, onNavigate = vi.fn(), onEventSaved?: (id: string) => void) {
        let view: ReturnType<typeof render>;
        await act(async () => {
            view = render(<MapPage identity={mockIdentity} editEventPostId={post.id} onEditEventHandled={vi.fn()} onNavigate={onNavigate} onEventSaved={onEventSaved} />);
        });
        return view!;
    }

    // THE INVARIANT 2 (lib/door-return.ts; review of #3454 at 5af21f30, finding 1): an Edit's Save is told apart from any other
    // open of the Market (a bell row, a web push tapped on the Map), so App uses the Edit's way back there and nowhere else.
    it.each([
        ['a change saved', true],
        ['nothing changed (Save closes it as it was)', false],
    ])('an Edit saved goes on through onEventSaved, never the bare Market: %s', async (_name, change) => {
        setup(hosted);
        const onNavigate = vi.fn();
        const onEventSaved = vi.fn();
        const view = await openEdit(hosted, onNavigate, onEventSaved);
        await waitFor(() => expect(view.getByTestId('map-new-post-panel')).toBeTruthy());
        const panel = view.getByTestId('map-new-post-panel');
        await needFromChooser(panel);
        if (change) fireEvent.change(within(panel).getByLabelText(/What's happening/i), { target: { value: 'Working bee and lunch' } });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Save changes' })); });
        await waitFor(() => expect(onEventSaved).toHaveBeenCalledWith('ev-open'));
        expect(onEventSaved).toHaveBeenCalledTimes(1);
        expect(onNavigate).not.toHaveBeenCalledWith('marketplace', expect.anything());
    });

    it('opens the event form titled Edit Event with EVERY field filled, dates included', async () => {
        setup(hosted);
        const view = await openEdit(hosted);
        await waitFor(() => expect(view.getByTestId('map-new-post-panel')).toBeTruthy());
        const panel = view.getByTestId('map-new-post-panel');
        await needFromChooser(panel);
        expect(within(panel).getByText('Edit Event')).toBeTruthy();
        expect((within(panel).getByLabelText(/What's happening/i) as HTMLInputElement).value).toBe('Working bee at the hall');
        expect((within(panel).getByLabelText(/^Starts/i) as HTMLInputElement).value).toBe('2030-09-28T09:00');
        expect((within(panel).getByLabelText(/^Ends/i) as HTMLInputElement).value).toBe('2030-09-28T12:00');
        expect((within(panel).getByLabelText(/Place name/i) as HTMLInputElement).value).toBe('Bindarrabi Hall');
        expect((within(panel).getByLabelText(/^Description/i) as HTMLTextAreaElement).value).toBe('Clearing the back garden');
        expect((within(panel).getByLabelText(/Note for people who are going/i) as HTMLTextAreaElement).value).toBe('Gate code 1234');
        expect(within(panel).getByText('1/5 photos')).toBeTruthy();
        // Type, audience and host are what the event is; the form says so instead of offering them.
        expect(within(panel).queryByRole('button', { name: 'Offer' })).toBeNull();
        expect(within(panel).getByTestId('event-edit-fixed')).toBeTruthy();
        expect(within(panel).getByRole('button', { name: 'Save changes' })).toBeTruthy();
    });

    // Edit Event is the New Post panel under another title, so it must carry the same md+ width cap:
    // without it this form spanned a desktop screen and lay over the sidebar too.
    it('is the same panel, so it keeps the md+ width cap', async () => {
        setup(hosted);
        const view = await openEdit(hosted);
        await waitFor(() => expect(view.getByTestId('map-new-post-panel')).toBeTruthy());
        const classes = view.getByTestId('map-new-post-panel').className.split(/\s+/);
        expect(classes).toContain('md:w-[30rem]');
        expect(classes).toContain('md:max-w-[calc(100vw-2rem)]');
    });

    // Review of #1857, NB2: the panel rides on the offset, which carries the tour bar's height, so a fixed 60vh
    // pushed its title and ✕ off the top at 320 / 130%. It is capped by the room above the offset, under the
    // header; 60vh stays as the cap where a browser has no dvh.
    it('keeps its title and ✕ on screen: they stand above the part that scrolls', async () => {
        setup(hosted);
        const view = await openEdit(hosted);
        await waitFor(() => expect(view.getByTestId('map-new-post-panel')).toBeTruthy());
        const panel = view.getByTestId('map-new-post-panel');
        expect(panel.className.split(/\s+/)).toContain('md:max-h-[90vh]');
        const body = within(panel).getByTestId('new-post-body');
        expect(body.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex-1', 'min-h-0', 'overflow-y-auto']));
        expect(body.contains(within(panel).getByText('Edit Event'))).toBe(false);
        expect(body.contains(within(panel).getByRole('button', { name: 'Close new post' }))).toBe(false);
    });

    // The confirmation of #1993, NB1: a rule the form can't make (every 3 months) is named in a plain line and kept; a title
    // edit saves only the title, and the red ask comes only once the date moves.
    it('a series the form cannot make reads as kept, not as an error, and a title edit keeps it', async () => {
        const quarterly = {
            ...hosted, id: 'ev-q', eventStartLocal: '2030-09-28T09:00', eventEndLocal: '2030-09-28T12:00', eventTz: 'Australia/Sydney',
            eventRepeat: { freq: 'monthly', interval: 3, byMonthDay: 28, time: '09:00', minutes: 180 },
        };
        setup(quarterly);
        const view = await openEdit(quarterly);
        await waitFor(() => expect(view.getByTestId('map-new-post-panel')).toBeTruthy());
        const panel = view.getByTestId('map-new-post-panel');
        await needFromChooser(panel);
        expect(within(panel).getByTestId('event-repeat-kept')).toHaveTextContent('Every 3 months on the 28th — kept unless you choose another');
        expect(within(panel).queryByTestId('event-repeat-problem')).toBeNull();
        expect(within(panel).getByTestId('event-repeat-until')).toBeTruthy();
        fireEvent.change(within(panel).getByLabelText(/What's happening/i), { target: { value: 'Working bee and lunch' } });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Save changes' })); });
        expect(api.updateMarketplacePost).toHaveBeenCalledWith('ev-q', 'user-alice-pubkey', { title: 'Working bee and lunch' });
    });

    it('a series the form cannot make asks for a choice, in red, once its date moves', async () => {
        const quarterly = {
            ...hosted, id: 'ev-q', eventStartLocal: '2030-09-28T09:00', eventEndLocal: '2030-09-28T12:00', eventTz: 'Australia/Sydney',
            eventRepeat: { freq: 'monthly', interval: 3, byMonthDay: 28, time: '09:00', minutes: 180 },
        };
        setup(quarterly);
        const view = await openEdit(quarterly);
        await waitFor(() => expect(view.getByTestId('map-new-post-panel')).toBeTruthy());
        const panel = view.getByTestId('map-new-post-panel');
        await needFromChooser(panel);
        fireEvent.change(within(panel).getByLabelText(/^Starts/i), { target: { value: '2030-10-05T09:00' } });
        expect(within(panel).queryByTestId('event-repeat-kept')).toBeNull();
        expect(within(panel).getByTestId('event-repeat-problem')).toHaveTextContent('Choose how the event repeats from the list');
    });

    it('a title edit saves only the title, with the host\'s own key — silent, so no UPDATED warning', async () => {
        setup(hosted);
        const onNavigate = vi.fn();
        const view = await openEdit(hosted, onNavigate);
        await waitFor(() => expect(view.getByTestId('map-new-post-panel')).toBeTruthy());
        const panel = view.getByTestId('map-new-post-panel');
        await needFromChooser(panel);
        fireEvent.change(within(panel).getByLabelText(/What's happening/i), { target: { value: 'Working bee and lunch' } });
        expect(within(panel).queryByTestId('event-edit-notifies')).toBeNull();
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Save changes' })); });
        expect(api.updateMarketplacePost).toHaveBeenCalledWith('ev-open', 'user-alice-pubkey', { title: 'Working bee and lunch' });
        expect(onNavigate).toHaveBeenCalledWith('marketplace', 'ev-open');
    });

    it('a time change is sent, and the form warns that it will show UPDATED and tell everyone going', async () => {
        setup(hosted);
        const view = await openEdit(hosted);
        await waitFor(() => expect(view.getByTestId('map-new-post-panel')).toBeTruthy());
        const panel = view.getByTestId('map-new-post-panel');
        await needFromChooser(panel);
        fireEvent.change(within(panel).getByLabelText(/^Starts/i), { target: { value: '2030-09-28T10:00' } });
        expect(within(panel).getByTestId('event-edit-notifies').textContent).toMatch(/UPDATED and everyone going will be told/);
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Save changes' })); });
        expect(api.updateMarketplacePost).toHaveBeenCalledWith('ev-open', 'user-alice-pubkey', {
            eventStartAt: new Date(2030, 8, 28, 10, 0).toISOString(),
            eventEndAt: new Date(2030, 8, 28, 12, 0).toISOString(),
        });
    });

    // Marty, 15 Oct (board card privacy-global-calls): a host may untick "Only people I let in"; the form says, before
    // saving, what that opens. Not shown while it stays ticked, nor on a new event.
    it('unticking "Only people I let in" on an edit says everyone going will see the note and the chat so far', async () => {
        const letsIn = { ...hosted, id: 'ev-lets-in', eventHostLetsIn: true };
        setup(letsIn);
        const view = await openEdit(letsIn);
        await waitFor(() => expect(view.getByTestId('map-new-post-panel')).toBeTruthy());
        const panel = view.getByTestId('map-new-post-panel');
        await needFromChooser(panel);
        const box = within(panel).getByTestId('event-host-lets-in') as HTMLInputElement;
        await waitFor(() => expect(box).toBeChecked());
        expect(within(panel).queryByTestId('event-host-lets-in-off')).toBeNull();
        fireEvent.click(box);
        expect(within(panel).getByTestId('event-host-lets-in-off').textContent).toBe('Everyone going will see the note and the chat so far.');
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Save changes' })); });
        expect(api.updateMarketplacePost).toHaveBeenCalledWith('ev-lets-in', 'user-alice-pubkey', { eventHostLetsIn: false });
    });

    it('is refused for an event that has ended, and says so (A3)', async () => {
        const ended = { ...hosted, id: 'ev-ended', eventStartAt: '2020-01-01T09:00:00.000Z', eventEndAt: '2020-01-01T11:00:00.000Z' };
        setup(ended);
        const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
        const view = await openEdit(ended);
        await waitFor(() => expect(alert).toHaveBeenCalledWith('This event has ended, so it can no longer be edited.'));
        expect(view.queryByTestId('map-new-post-panel')).toBeNull();
        alert.mockRestore();
    });

    it('is refused for a cancelled event, and says so (A3)', async () => {
        const cancelled = { ...hosted, id: 'ev-cancelled', status: 'cancelled', eventState: 'cancelled', active: false };
        setup(cancelled);
        const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
        const view = await openEdit(cancelled);
        await waitFor(() => expect(alert).toHaveBeenCalledWith('This event was cancelled, so it can no longer be edited.'));
        expect(view.queryByTestId('map-new-post-panel')).toBeNull();
        alert.mockRestore();
    });

    it('is refused for someone the node does not treat as a host (no RSVP list in their view)', async () => {
        const notMine = { ...hosted, id: 'ev-theirs', eventRsvps: undefined };
        setup(notMine);
        const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
        const view = await openEdit(notMine);
        await waitFor(() => expect(alert).toHaveBeenCalledWith('Only the host can edit this event.'));
        expect(view.queryByTestId('map-new-post-panel')).toBeNull();
        alert.mockRestore();
    });
});

describe('MapPage: where the map opens (no hard-coded town)', () => {
    // Mullumbimby, where the map used to open for every community that had not set its location.
    const MULLUM: [number, number] = [-28.5495, 153.5005];

    function mapInstance(i = 0): any {
        return vi.mocked(L.map).mock.results[i].value;
    }
    function mapOptions(i = 0): any {
        return (vi.mocked(L.map).mock.calls[i] as any[])[1];
    }

    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        resetSavedMapView();
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([]);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    });

    it('is created on the neutral world view, not on Mullumbimby', async () => {
        vi.spyOn(api, 'getNodeConfig').mockReturnValue(new Promise(() => {}) as any);
        await act(async () => { render(<MapPage identity={mockIdentity} />); });
        expect(mapOptions().zoom).toBe(2);
        expect(mapOptions().center).not.toEqual(MULLUM);
    });

    it('location set: frames the service radius as before, and shows no hint', async () => {
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({ serviceRadius: { lat: -37.06, lng: 144.22, radiusKm: 10 } } as any);
        const { queryByTestId } = render(<MapPage identity={mockIdentity} />);
        await waitFor(() => expect(mapInstance().fitBounds).toHaveBeenCalledTimes(1));
        expect(L.circle).toHaveBeenCalledWith([-37.06, 144.22], expect.objectContaining({ radius: 10_000 }));
        // The area is a dashed line and nothing else (Marty, 2 Nov: "no fill as it makes the map look yellow"), and takes no taps.
        const ring = (L.circle as any).mock.calls[0][1];
        expect(ring).toMatchObject({ fill: false, dashArray: '8 5', color: BRAND_COLOURS.map.ring.light, interactive: false });
        expect(ring).not.toHaveProperty('fillColor');
        expect(ring).not.toHaveProperty('fillOpacity');
        expect(mapInstance().fitBounds.mock.calls[0][0]).toEqual({ circleBoundsOf: [-37.06, 144.22], radius: 10_000 });
        await waitFor(() => expect(api.getMarketplacePosts).toHaveBeenCalled());
        await act(async () => {});
        expect(queryByTestId('map-location-hint')).toBeNull();
    });

    it('location set with no radius: centres on the node point', async () => {
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({ serviceRadius: { lat: -37.06, lng: 144.22, radiusKm: 0 } } as any);
        render(<MapPage identity={mockIdentity} />);
        await waitFor(() => expect(mapInstance().setView).toHaveBeenCalledWith([-37.06, 144.22], 13));
        expect(mapInstance().fitBounds).not.toHaveBeenCalled();
    });

    it('no location, but the community has pins: fits the view to its own posts and enterprises, with no hint', async () => {
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([
            { id: 'p1', type: 'offer', category: 'general', title: 'Eggs', authorPublicKey: 'bob', lat: -8.65, lng: 115.21, status: 'active' },
            { id: 'p2', type: 'need', category: 'general', title: 'Ladder', authorPublicKey: 'cat', lat: -8.70, lng: 115.17, status: 'active' },
            { id: 'p3', type: 'offer', category: 'general', title: 'Sold', authorPublicKey: 'dan', lat: 40, lng: 40, status: 'completed' },
        ] as any);
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({
            enterprises: [
                { publicKey: 'e1', name: 'Garden', callsign: 'G', lat: -8.60, lng: 115.25, paused: false, status: 'active' },
                { publicKey: 'e2', name: 'Done', callsign: 'D', lat: 50, lng: 50, paused: false, status: 'completed' },
            ],
        } as any);
        const { queryByTestId } = render(<MapPage identity={mockIdentity} />);
        await waitFor(() => expect(mapInstance().fitBounds).toHaveBeenCalledTimes(1));
        const [points, opts] = mapInstance().fitBounds.mock.calls[0];
        // Only what is live on this community: the sold post and the finished enterprise are left out.
        expect(points).toEqual([[-8.65, 115.21], [-8.70, 115.17], [-8.60, 115.25]]);
        expect(opts).toEqual(expect.objectContaining({ maxZoom: 15 }));
        expect(mapInstance().setView).not.toHaveBeenCalled();
        expect(queryByTestId('map-location-hint')).toBeNull();
    });

    it('no location and nothing pinned: stays on the neutral view with a one-line hint', async () => {
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        const { findByTestId } = render(<MapPage identity={mockIdentity} />);
        const hint = await findByTestId('map-location-hint');
        expect(hint.textContent).toBe("This community hasn't set its location yet");
        // It takes no taps, so it never gets in the way of the map.
        expect(hint.className).toContain('pointer-events-none');
        expect(mapInstance().setView).not.toHaveBeenCalled();
        expect(mapInstance().fitBounds).not.toHaveBeenCalled();
    });

    it('a post with no coordinates gets no pin when the community has no location (it used to land in Mullumbimby)', async () => {
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([
            { id: 'nocoords', type: 'offer', category: 'general', title: 'Somewhere', authorPublicKey: 'bob', status: 'active' },
        ] as any);
        const { findByTestId } = render(<MapPage identity={mockIdentity} />);
        await findByTestId('map-location-hint');
        expect(mockCreatedMarkers).toHaveLength(0);
    });

    it('does not claim the location is missing when the config could not be fetched', async () => {
        vi.spyOn(api, 'getNodeConfig').mockRejectedValue(new Error('offline'));
        const { queryByTestId } = render(<MapPage identity={mockIdentity} />);
        await waitFor(() => expect(api.getMarketplacePosts).toHaveBeenCalled());
        await act(async () => {});
        expect(queryByTestId('map-location-hint')).toBeNull();
    });

    it('centres once: coming back to the tab keeps the view the member left, and does not re-centre', async () => {
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({ serviceRadius: { lat: -37.06, lng: 144.22, radiusKm: 10 } } as any);
        const first = render(<MapPage identity={mockIdentity} />);
        await waitFor(() => expect(mapInstance(0).fitBounds).toHaveBeenCalledTimes(1));
        // The member pans and zooms somewhere else, then leaves the tab (which unmounts the page).
        mapInstance(0).getCenter.mockReturnValue({ lat: -37.5, lng: 144.9 });
        mapInstance(0).getZoom.mockReturnValue(16);
        first.unmount();

        render(<MapPage identity={mockIdentity} />);
        expect(mapOptions(1).center).toEqual([-37.5, 144.9]);
        expect(mapOptions(1).zoom).toBe(16);
        await waitFor(() => expect(L.circle).toHaveBeenCalledTimes(2));
        await act(async () => {});
        // The service radius is still drawn, but the member's view is kept.
        expect(mapInstance(1).fitBounds).not.toHaveBeenCalled();
        expect(mapInstance(1).setView).not.toHaveBeenCalled();
    });

    it('a member who leaves before the node answers is still centred next time', async () => {
        vi.spyOn(api, 'getNodeConfig').mockReturnValueOnce(new Promise(() => {}) as any);
        const first = render(<MapPage identity={mockIdentity} />);
        first.unmount();
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({ serviceRadius: { lat: -37.06, lng: 144.22, radiusKm: 10 } } as any);
        render(<MapPage identity={mockIdentity} />);
        expect(mapOptions(1).zoom).toBe(2);
        await waitFor(() => expect(mapInstance(1).fitBounds).toHaveBeenCalledTimes(1));
    });
});

// A listing the node pushed over /ws, pinned from the payload (lib/live-posts). The live feed itself is mocked
// out in this file, so the change is routed exactly as lib/sync.ts routes it.
describe('MapPage: a listing pushed over the live feed', () => {
    const pushed = {
        id: 'post-lemons', type: 'offer', category: 'food', title: 'Spare lemons', description: 'A bag', price_c: 500,
        priceType: 'fixed', authorPublicKey: 'author-erin', authorCallsign: 'Erin', createdAt: '2026-09-24T01:00:00.000Z',
        updatedAt: '2026-09-24T01:00:00.000Z', active: true, status: 'active', audienceScope: 'public', repeatable: false,
        lat: -28.5495, lng: 153.5005,
    };
    const offerPins = () => mockCreatedMarkers.filter(m => m.opts?.className?.includes('custom-map-pin'));

    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        resetLivePostsForTest();
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([]);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    });

    it('pins a new public offer without asking the node for the list again', async () => {
        await act(async () => { render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect(api.getMarketplacePosts).toHaveBeenCalled());
        await act(async () => {});
        const calls = vi.mocked(api.getMarketplacePosts).mock.calls.length;
        expect(offerPins()).toHaveLength(0);

        await act(async () => {
            expect(routeLivePostChange(livePostChange({ type: 'new_post', post: pushed })!, mockIdentity.publicKey)).toBe(true);
        });

        await waitFor(() => expect(offerPins().length).toBeGreaterThan(0));
        expect(vi.mocked(api.getMarketplacePosts).mock.calls.length).toBe(calls);
    });
});

/*
 * Marty, 3 Nov: "some of the offers are green - some yellow?" The yellow was the Elder glow swapping the whole ring to gold,
 * so an Elder's offer and need looked alike. He chose "Type colour + gold halo": the ring stays the type colour and the
 * phone's gold halo sits outside it (lib/map-pin-style.ts). (Kept ahead of the describes that vi.restoreAllMocks(): after
 * those the leaflet mock draws no pins.)
 */
describe("an Elder's pin keeps its type colour (web-map-pins)", () => {
    const base = {
        category: 'food', description: '', price_c: 0, priceType: 'fixed', authorCallsign: 'Erin', createdAt: '2026-09-24T01:00:00.000Z',
        updatedAt: '2026-09-24T01:00:00.000Z', active: true, status: 'active', audienceScope: 'public', repeatable: false,
        lat: -28.5495, lng: 153.5005,
    };
    const elderOffer = { ...base, id: 'elder-offer', type: 'offer', title: 'Elder eggs', authorPublicKey: 'elder-pk', authorEnergyCycled: 500000 };
    const elderNeed = { ...base, id: 'elder-need', type: 'need', title: 'Elder ladder', authorPublicKey: 'elder-pk', authorEnergyCycled: 500000 };
    const newOffer = { ...base, id: 'new-offer', type: 'offer', title: 'New eggs', authorPublicKey: 'new-pk', authorEnergyCycled: 1000 };
    const offerPins = () => mockCreatedMarkers.filter(m => m.opts?.className?.includes('custom-map-pin'));

    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([elderOffer, elderNeed, newOffer] as any);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    });

    it("an Elder's offer is green and an Elder's need terracotta, each with the gold halo outside; a newer member has none", async () => {
        await act(async () => { render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect(offerPins()).toHaveLength(3));
        const htmls = offerPins().map(m => m.opts.html as string);
        const ringOf = (html: string) => /border: 2\.5px solid (#[0-9a-f]{6})/i.exec(html)![1];
        const haloed = htmls.filter(h => h.includes('data-elder-halo'));
        expect(haloed).toHaveLength(2);
        expect(haloed.map(ringOf).sort()).toEqual(['#10b981', '#d97757']);
        for (const h of htmls) {
            // The ring is never gold: gold is only the halo's own border.
            expect(ringOf(h)).not.toBe('#fbbf24');
            expect(h).not.toContain('box-shadow: 0 0 6px rgba(251,191,36');
        }
        const plain = htmls.filter(h => !h.includes('data-elder-halo'));
        expect(plain).toHaveLength(1);
        expect(plain[0]).not.toContain('#fbbf24');
    });

    it("the bubble is the phone's: blue, sized by the pins inside, and its icon box is centred on the point", async () => {
        await act(async () => { render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect((L as any).markerClusterGroup).toHaveBeenCalled());
        const opts = (L as any).markerClusterGroup.mock.calls[0][0];
        const icon = opts.iconCreateFunction({ getChildCount: () => 12 });
        expect(icon.className).toBe('custom-cluster-icon');
        expect(icon.html).toContain('#2563eb');
        expect(icon.html).toContain('>12<');
        expect(icon.iconSize).toEqual([60, 60]);
        expect(icon.iconAnchor).toEqual([30, 30]);
        expect(opts.iconCreateFunction({ getChildCount: () => 120 }).html).toContain('>99+<');
    });
});

/*
 * G9b (design G9a §7): on a node that shows visitors its listings (the global one), a member's composer says, under
 * the photos, who else will see them; and a visitor to the lobby, with no key, gets the map with nothing to post and
 * a pin card of the listing alone.
 */
describe('the global lobby on the map (G9b)', () => {
    const GLOBAL_INFO = { memberCount: 3, postCount: 1, transactionCount: 0, commonsBalance_c: 0, profile: 'global', features: { openJoin: true, guestListingsOnly: true, beans: false } };
    const guestPost = {
        id: 'post-bread', type: 'offer', category: 'food', title: 'Sourdough loaves', description: 'Swap for eggs',
        price_c: 0, priceType: 'fixed', authorPublicKey: 'hidden', authorCallsign: '', authorEnergyCycled: 500000,
        createdAt: '2026-09-17T00:00:00.000Z', active: true, status: 'active', repeatable: false,
        lat: -28.55, lng: 153.55,
    };

    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        resetSavedMapView();
        resetCommunityInfoOnce();
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([guestPost] as any);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    });

    it("a member on the global node: the composer says visitors can see the listing's photos and rough area", async () => {
        const info = vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(GLOBAL_INFO as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        expect(await within(panel).findByTestId('composer-visitor-note'))
            .toHaveTextContent("Visitors to the global community can see this listing's photos and its rough area before they join.");
        expect(info).toHaveBeenCalledTimes(1);
    });

    it('a local node: no such note, as today', async () => {
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue({ ...GLOBAL_INFO, profile: 'local', features: { openJoin: false, guestListingsOnly: false, beans: true } } as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(within(panel).queryByTestId('composer-visitor-note')).toBeNull();
    });

    it('a visitor with no key: no New Post button, nothing asked about people or enterprises, and a pin card of the title and "near here"', async () => {
        const info = vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(GLOBAL_INFO as any);
        const onNavigate = vi.fn();
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={null} isMember={false} visitor onNavigate={onNavigate} />); });
        await waitFor(() => expect(mockCreatedMarkers.some(m => m.opts?.className?.includes('custom-map-pin'))).toBe(true));

        expect(view!.queryByRole('button', { name: 'New Post' })).toBeNull();
        for (const read of [api.getBalance, api.getReachablePeers, api.getEnterpriseMapPins, api.getEnterpriseStatuses, api.getTreasuries, api.getGroups]) {
            expect(read).not.toHaveBeenCalled();
        }
        expect(info).not.toHaveBeenCalled();

        const pin = mockCreatedMarkers.find(m => m.opts?.className?.includes('custom-map-pin'))!;
        expect(pin.coords).toEqual([-28.55, 153.55]);
        // No badge glow for a visitor, whatever the post says.
        expect(pin.opts.html).not.toContain('#fbbf24');
        act(() => { pin.listeners['click']?.(); });
        const card = await view!.findByTestId('map-preview-card');
        expect(within(card).getByTestId('map-preview-title')).toHaveTextContent('Sourdough loaves');
        expect(within(card).getByTestId('map-preview-near')).toHaveTextContent('near here');
        expect(card).not.toHaveTextContent(/\b0 Beans|Elder|hidden/);
        // No View button (M1): the card is the one door, named by the listing.
        expect(within(card).queryByRole('button', { name: /View/ })).toBeNull();
        fireEvent.click(within(card).getByRole('button', { name: 'Open listing: Sourdough loaves' }));
        expect(onNavigate).toHaveBeenCalledWith('marketplace', 'post-bread');
    });

    it("a visitor's pin card: the ✕ is a 44 px touch target with a focus ring, its circle small inside it (4112421737)", async () => {
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(GLOBAL_INFO as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={null} isMember={false} visitor onNavigate={vi.fn()} />); });
        await waitFor(() => expect(mockCreatedMarkers.some(m => m.opts?.className?.includes('custom-map-pin'))).toBe(true));
        act(() => { mockCreatedMarkers.find(m => m.opts?.className?.includes('custom-map-pin'))!.listeners['click']?.(); });
        const card = await view!.findByTestId('map-preview-card');

        const close = within(card).getByRole('button', { name: 'Close preview' });
        const classes = close.className.split(/\s+/);
        expect(classes).toEqual(expect.arrayContaining(['min-w-[44px]', 'min-h-[44px]', 'focus-visible:ring-2']));
        // Nothing that would hold the hit area under 44 px.
        expect(classes.filter(c => /^(w|h|max-w|max-h)-/.test(c))).toEqual([]);
        // The ✕ itself is still the small circle, drawn inside the larger target.
        expect(within(close).getByText('✕').className).toMatch(/\bw-7\b.*\bh-7\b|\bh-7\b.*\bw-7\b/);

        fireEvent.click(close);
        await waitFor(() => expect(view!.queryByTestId('map-preview-card')).toBeNull());
    });
});

describe("MapPage: the node's refusal in the post form (G11-e, design G11 §6)", () => {
    const LIMIT = 'While your account is new you can make 3 posts in any 24 hours. You can post again in about 5 hours. New accounts have these limits for their first 3 days, and until 3 of their posts have stayed up.';
    const MUTED = "Three of your posts were removed by the community's moderators in the last 30 days, so you can't post or send messages here until a moderator lifts this. You can still read, edit your profile and leave.";
    /** What `request` throws for a refusal: the node's `error` as the message, with its status and code. */
    const refusal = (status: number, code: string, message: string) => Object.assign(new Error(message), { status, code });

    beforeEach(() => {
        vi.restoreAllMocks();
        mockCreatedMarkers.length = 0;
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([]);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
        window.alert = vi.fn();
    });

    async function submitPoll(): Promise<HTMLElement> {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { clickKind(panel, '🗳️ Poll'); });
        fireEvent.change(within(panel).getByPlaceholderText('What should our community decide?'), { target: { value: 'Bigger compost bays?' } });
        fireEvent.change(within(panel).getByPlaceholderText('Option 1'), { target: { value: 'Yes' } });
        fireEvent.change(within(panel).getByPlaceholderText('Option 2'), { target: { value: 'No' } });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: '🗳️ Create Poll' })); });
        return panel;
    }

    it("429 probation_limit: the node's words in the form, word for word, and the new-account card under them", async () => {
        vi.spyOn(api, 'createMarketplacePost').mockRejectedValue(refusal(429, 'probation_limit', LIMIT));
        const me = vi.spyOn(api, 'getCommunityMe').mockResolvedValue({
            publicKey: mockIdentity.publicKey,
            probation: {
                onProbation: true, exemptBecause: null, ageEndsAt: new Date(Date.now() + 50 * 3600_000).toISOString(),
                keptPosts: 0, keptPostsNeeded: 3, endsWhen: { hours: 72, keptPosts: 3 },
                limits: {
                    posts: { limit: 3, used: 3, remaining: 0, resetsAt: new Date(Date.now() + 5 * 3600_000).toISOString() },
                    photos: { limit: 5, used: 0, remaining: 5, resetsAt: null },
                    new_dm_recipients: { limit: 10, used: 0, remaining: 10, resetsAt: null },
                },
            },
            mute: { muted: false, until: null },
        });
        const panel = await submitPoll();
        const said = await within(panel).findByTestId('post-refusal');
        expect(said.textContent).toBe(LIMIT);
        expect(said).toHaveAttribute('role', 'alert');
        expect(window.alert).not.toHaveBeenCalled();
        const card = await within(panel).findByTestId('new-account-card');
        expect(me).toHaveBeenCalled();
        expect(within(card).getByTestId('new-account-limit-posts')).toHaveTextContent('0 of 3 left');
        // Still in the form: what they typed is kept for later.
        expect(within(panel).getByPlaceholderText('What should our community decide?')).toHaveValue('Bigger compost bays?');
    });

    it("403 moderation_muted: the node's words in the form, and no limits card (it isn't a limit)", async () => {
        vi.spyOn(api, 'createMarketplacePost').mockRejectedValue(refusal(403, 'moderation_muted', MUTED));
        const me = vi.spyOn(api, 'getCommunityMe');
        const panel = await submitPoll();
        const said = await within(panel).findByTestId('post-refusal');
        expect(said.textContent).toBe(MUTED);
        expect(within(panel).queryByTestId('new-account-card')).toBeNull();
        expect(me).not.toHaveBeenCalled();
        expect(window.alert).not.toHaveBeenCalled();
    });

    it('any other failure is left as it was (an alert with its message), and closing the form drops a refusal', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockRejectedValueOnce(new Error('Network down'));
        const panel = await submitPoll();
        expect(window.alert).toHaveBeenCalledWith('Network down');
        expect(within(panel).queryByTestId('post-refusal')).toBeNull();

        create.mockRejectedValueOnce(refusal(403, 'moderation_muted', MUTED));
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: '🗳️ Create Poll' })); });
        expect(await within(panel).findByTestId('post-refusal')).toHaveTextContent(MUTED);
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Close new post' })); });
        expect(document.querySelector('[data-testid="post-refusal"]')).toBeNull();
    });
});

// A poll has no place: on a community that syncs by area it takes its author's area, and an author with none is told
// members nearby won't see it in their list, only by searching (design DESIGN-global-sync-by-area §3.4, slice S4).
describe("the poll form's note for a placeless listing (S4)", () => {
    const BY_AREA = { memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'global', features: { openJoin: true, nearbyListings: { radiusKm: 250, max: 500 } } };
    beforeEach(() => {
        vi.restoreAllMocks();
        resetCommunityInfoOnce();
        mockCreatedMarkers.length = 0;
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([]);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    });
    afterEach(() => resetCommunityInfoOnce());

    async function openPoll(info: unknown, area: unknown) {
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info as any);
        const me = vi.spyOn(api, 'request').mockImplementation((async (method: string, path: string) => {
            if (method === 'GET' && path === '/api/community/me') {
                if (area instanceof Error) throw area;
                return { publicKey: mockIdentity.publicKey, area };
            }
            return {};
        }) as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { clickKind(panel, '🗳️ Poll'); });
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        return { panel, me };
    }

    // A typed Other (@beanpool/core poll-other): new app, old node.
    it('a node that does not say it can: no tick, and a poll sent with no Other', async () => {
        const { panel } = await openPoll({ ...BY_AREA, profile: 'local', features: { openJoin: false } }, null);
        await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
        expect(within(panel).queryByTestId('poll-other')).toBeNull();
    });

    it('a node that says it can: the tick is there, off', async () => {
        const { panel } = await openPoll({ ...BY_AREA, pollOther: true }, null);
        const tick = await within(panel).findByTestId('poll-other') as HTMLInputElement;
        expect(tick.checked).toBe(false);
    });

    it('ticked, the poll asks for Other', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ id: 'p' } as any);
        const { panel } = await openPoll({ ...BY_AREA, pollOther: true }, null);
        const tick = await within(panel).findByTestId('poll-other');
        fireEvent.change(within(panel).getByPlaceholderText('What should our community decide?'), { target: { value: 'What is missing?' } });
        fireEvent.change(within(panel).getByPlaceholderText('Option 1'), { target: { value: 'Buses' } });
        fireEvent.change(within(panel).getByPlaceholderText('Option 2'), { target: { value: 'Beans' } });
        await act(async () => { fireEvent.click(tick); });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: '🗳️ Create Poll' })); });
        await waitFor(() => expect(create).toHaveBeenCalled());
        expect(create.mock.calls[0]![0]).toMatchObject({ pollOther: true });
    });

    it('by area, no area set: the note says so', async () => {
        const { panel } = await openPoll(BY_AREA, null);
        await waitFor(() => expect(within(panel).getByTestId('poll-placeless-note').textContent).toBe(
            "📍 You haven't set your area, so members nearby won't see this poll in their list; they can still find it by searching. Set it in Settings → Your area to show it near you."));
    });

    it('by area with an area: the note says the poll is shown at that area (review B1)', async () => {
        const { panel } = await openPoll(BY_AREA, { lat: -28.6, lng: 153.6 });
        await waitFor(() => expect(within(panel).getByTestId('poll-placeless-note').textContent).toBe(
            '📍 This poll is shown at your area (about 10 km around it) to everyone who can read it.'));
    });

    it('by area, a node that cannot be asked: no note', async () => {
        const { panel } = await openPoll(BY_AREA, new Error('offline'));
        await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
        expect(within(panel).queryByTestId('poll-placeless-note')).toBeNull();
    });

    it('a local community: no note, and the member is never asked for an area', async () => {
        const { panel, me } = await openPoll({ ...BY_AREA, profile: 'local', features: { openJoin: false } }, null);
        await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
        expect(within(panel).queryByTestId('poll-placeless-note')).toBeNull();
        expect(me).not.toHaveBeenCalledWith('GET', '/api/community/me');
    });
});

// A member starts one community poll a week (apps/server engine/poll-week.ts; @beanpool/core poll-week): the composer asks the node
// when the Poll choice is open, and a member who can't start one yet reads the day in place of the fields and the Create button
// while the audience is Everyone. A poll for one of their groups is not held to the week: the notice says so, and picking the
// group in Who sees it gives the form back.
describe("the poll form when the node says the next poll can't start yet", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        resetCommunityInfoOnce();
        mockCreatedMarkers.length = 0;
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([]);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local', features: { openJoin: false } } as any);
        vi.spyOn(api, 'request').mockImplementation((async () => ({})) as any);
    });
    afterEach(() => { resetCommunityInfoOnce(); setLanguage('en'); });

    const DAY = 86_400_000;
    const SENTENCE = 'You can start one community poll a week. Your next one can start on';
    const GROUP_NOTE = 'You can still start a poll for one of your groups. Pick the group above.';
    const withGroups = () => vi.spyOn(api, 'getGroups').mockResolvedValue([
        { id: 'grp-1', name: 'Garden Crew', viewerRole: 'member', viewerStatus: 'active' },
    ] as any);
    async function openPoll(nextAt: number | null) {
        const asked = vi.spyOn(api, 'getPollNextStart').mockResolvedValue(nextAt);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { clickKind(panel, '🗳️ Poll'); });
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        return { panel, asked };
    }

    it('shows the day in place of the fields and the Create button', async () => {
        const at = Date.now() + 5 * DAY;
        const { panel } = await openPoll(at);
        const notice = within(panel).getByTestId('poll-week-notice');
        expect(notice.textContent).toContain(`${SENTENCE} ${formatDate(new Date(at), 'weekday-day-month')}.`);
        expect(within(panel).queryByPlaceholderText('What should our community decide?')).toBeNull();
        expect(within(panel).queryByPlaceholderText('Option 1')).toBeNull();
        expect(within(panel).queryByRole('button', { name: '🗳️ Create Poll' })).toBeNull();
        expect(notice.getAttribute('role')).toBe('status');
    });

    // The role's variables change with the look, so one class is every look's (pollColours.test.tsx works the contrast).
    it('wears the poll plum from the library, and wraps at 320 wide', async () => {
        const { panel } = await openPoll(Date.now() + 2 * DAY);
        const notice = within(panel).getByTestId('poll-week-notice');
        expect(notice.className).toMatch(/\btext-bp-ink-poll\b/);
        expect(notice.className).toMatch(/\bbg-bp-chip-poll-tint\b/);
        expect(notice.style.overflowWrap).toBe('anywhere');
    });

    it("opens the form as it always did when the node has nothing to wait for, is an older one, or can't be asked", async () => {
        const { panel } = await openPoll(null);
        expect(within(panel).queryByTestId('poll-week-notice')).toBeNull();
        expect(within(panel).getByPlaceholderText('What should our community decide?')).toBeTruthy();
        expect(within(panel).getByRole('button', { name: '🗳️ Create Poll' })).toBeTruthy();
    });

    it('is asked each time the Poll choice opens, and not for an Offer', async () => {
        const { panel, asked } = await openPoll(Date.now() + DAY);
        expect(asked).toHaveBeenCalledTimes(1);
        await act(async () => { clickKind(panel, /Offer/); });
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        expect(within(panel).queryByTestId('poll-week-notice')).toBeNull();
        expect(asked).toHaveBeenCalledTimes(1);
        asked.mockResolvedValue(null);
        await act(async () => { clickKind(panel, '🗳️ Poll'); });
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        expect(asked).toHaveBeenCalledTimes(2);
        expect(within(panel).queryByTestId('poll-week-notice')).toBeNull();
        expect(within(panel).getByPlaceholderText('What should our community decide?')).toBeTruthy();
    });

    it('in French, the sentence and the day are French', async () => {
        const fr = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../packages/beanpool-core/words/fr.json'), 'utf8'));
        setLanguage('fr', [fr]);
        const at = Date.now() + 3 * DAY;
        const { panel } = await openPoll(at);
        const text = within(panel).getByTestId('poll-week-notice').textContent ?? '';
        expect(text).toContain(formatDate(new Date(at), 'weekday-day-month'));
        expect(text).not.toContain('You can start one community poll a week');
    });

    it('says a group poll is still open when the member has a group, and nothing about groups when they have none', async () => {
        const none = await openPoll(Date.now() + 5 * DAY);
        expect(within(none.panel).getByTestId('poll-week-notice').textContent).not.toContain(GROUP_NOTE);
        expect(within(none.panel).queryByTestId('poll-week-group-note')).toBeNull();
        cleanup();
        withGroups();
        const some = await openPoll(Date.now() + 5 * DAY);
        await waitFor(() => expect(within(some.panel).getByTestId('poll-week-group-note').textContent).toBe(GROUP_NOTE));
        expect(within(some.panel).getByTestId('poll-week-notice').textContent).toContain(SENTENCE);
    });

    it('gives the form back for a group, and takes it away again for Everyone: the week is for the whole community', async () => {
        withGroups();
        const at = Date.now() + 5 * DAY;
        const { panel } = await openPoll(at);
        const row = await waitFor(() => within(panel).getByLabelText('Who sees it'));
        await act(async () => { fireEvent.change(row, { target: { value: 'group:grp-1' } }); });
        expect(within(panel).queryByTestId('poll-week-notice')).toBeNull();
        expect(within(panel).getByPlaceholderText('What should our community decide?')).toBeTruthy();
        expect(within(panel).getByRole('button', { name: 'Post to Garden Crew' })).toBe(within(panel).getByTestId('new-post-submit'));
        await act(async () => { fireEvent.change(row, { target: { value: 'everyone' } }); });
        expect(within(panel).getByTestId('poll-week-notice').textContent).toContain(`${SENTENCE} ${formatDate(new Date(at), 'weekday-day-month')}.`);
        expect(within(panel).queryByRole('button', { name: '🗳️ Create Poll' })).toBeNull();
    });
});

// How long a poll may run (Damo's ask, Marty's yes, 12 Nov 2026; @beanpool/core poll-length, the node's half is engine/posts.ts):
// every member chooses 3, 7 or 14 days, and an owner or an admin also 30 or 90. The form reads the signer's role the way the other
// owner controls do (myNodeRoleOnce) and offers only what the node would take; the node still checks at Create.
describe("the poll form's lengths, by the signer's role", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        resetCommunityInfoOnce();
        mockCreatedMarkers.length = 0;
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([]);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local', features: { openJoin: false } } as any);
        vi.spyOn(api, 'request').mockImplementation((async () => ({})) as any);
        vi.spyOn(api, 'getPollNextStart').mockResolvedValue(null);
    });
    afterEach(() => resetCommunityInfoOnce());

    async function openPoll(role: string | null | undefined) {
        const asked = vi.spyOn(api, 'myNodeRoleOnce').mockResolvedValue(role);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { clickKind(panel, '🗳️ Poll'); });
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        return { panel, asked };
    }
    /** The lengths on the picker's buttons, in the order they are drawn. */
    const lengths = (panel: HTMLElement) => within(panel).getAllByRole('button', { name: /^\d+ Days$/ }).map((b) => b.textContent);

    it.each([['no role', null], ['a moderator', 'moderator'], ['a role the node has not said', undefined]] as const)('%s: 3, 7 and 14 days, and no 30 or 90', async (_who, role) => {
        const { panel } = await openPoll(role);
        expect(lengths(panel)).toEqual(['3 Days', '7 Days', '14 Days']);
        expect(within(panel).queryByRole('button', { name: '30 Days' })).toBeNull();
        expect(within(panel).queryByRole('button', { name: '90 Days' })).toBeNull();
    });

    it.each([['an admin', 'admin'], ['an owner', 'owner']] as const)('%s: 30 and 90 days after the short ones', async (_who, role) => {
        const { panel } = await openPoll(role);
        await waitFor(() => expect(lengths(panel)).toEqual(['3 Days', '7 Days', '14 Days', '30 Days', '90 Days']));
    });

    it('starts on 7 days for everyone, and an admin who picks 90 sends 90', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ id: 'p' } as any);
        const { panel } = await openPoll('admin');
        await waitFor(() => expect(within(panel).getByRole('button', { name: '90 Days' })).toBeTruthy());
        expect(within(panel).getByRole('button', { name: '7 Days' }).getAttribute('aria-pressed')).toBe('true');
        expect(within(panel).getByRole('button', { name: '90 Days' }).getAttribute('aria-pressed')).toBe('false');
        fireEvent.change(within(panel).getByPlaceholderText('What should our community decide?'), { target: { value: 'Which month?' } });
        fireEvent.change(within(panel).getByPlaceholderText('Option 1'), { target: { value: 'March' } });
        fireEvent.change(within(panel).getByPlaceholderText('Option 2'), { target: { value: 'June' } });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: '90 Days' })); });
        expect(within(panel).getByRole('button', { name: '90 Days' }).getAttribute('aria-pressed')).toBe('true');
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: '🗳️ Create Poll' })); });
        await waitFor(() => expect(create).toHaveBeenCalled());
        expect(create.mock.calls[0]![0]).toMatchObject({ type: 'poll', durationDays: 90 });
    });

    it('a member sends 7 days when they change nothing', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ id: 'p' } as any);
        const { panel } = await openPoll(null);
        fireEvent.change(within(panel).getByPlaceholderText('What should our community decide?'), { target: { value: 'Which month?' } });
        fireEvent.change(within(panel).getByPlaceholderText('Option 1'), { target: { value: 'March' } });
        fireEvent.change(within(panel).getByPlaceholderText('Option 2'), { target: { value: 'June' } });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: '🗳️ Create Poll' })); });
        await waitFor(() => expect(create).toHaveBeenCalled());
        expect(create.mock.calls[0]![0]).toMatchObject({ type: 'poll', durationDays: 7 });
    });

    it('the node refusing a long poll is shown to the member in the node\'s words', async () => {
        const said = 'Polls that run 30 or 90 days are for owners and admins. Choose 3, 7, or 14 days';
        const create = vi.spyOn(api, 'createMarketplacePost').mockRejectedValue(new Error(said));
        const alerted = vi.spyOn(window, 'alert').mockImplementation(() => {});
        const { panel } = await openPoll(null);
        fireEvent.change(within(panel).getByPlaceholderText('What should our community decide?'), { target: { value: 'Which month?' } });
        fireEvent.change(within(panel).getByPlaceholderText('Option 1'), { target: { value: 'March' } });
        fireEvent.change(within(panel).getByPlaceholderText('Option 2'), { target: { value: 'June' } });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: '🗳️ Create Poll' })); });
        await waitFor(() => expect(create).toHaveBeenCalled());
        await waitFor(() => expect(alerted).toHaveBeenCalledWith(said));
    });

    it('is asked when the Poll choice opens, and not for an Offer', async () => {
        const { panel, asked } = await openPoll('owner');
        expect(asked).toHaveBeenCalledTimes(1);
        await act(async () => { clickKind(panel, /Offer/); });
        await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
        expect(within(panel).queryByRole('button', { name: '30 Days' })).toBeNull();
    });

    it('wraps, so five lengths hold at 320 wide and 130% text; the buttons keep a tap height and may shrink below their words', async () => {
        const { panel } = await openPoll('owner');
        await waitFor(() => expect(lengths(panel)).toHaveLength(5));
        const row = within(panel).getByRole('button', { name: '30 Days' }).parentElement!;
        expect(row.className).toMatch(/\bflex-wrap\b/);
        for (const b of within(row).getAllByRole('button')) {
            expect(b.className).toMatch(/min-h-\[44px\]/);
            expect(b.className).toMatch(/\bmin-w-0\b/);
            expect(b.className).toMatch(/basis-\[28%\]/);
            // `flex-1` also sets a basis (0%); which of the two Tailwind writes last would win, so only `grow` is used beside 28%.
            expect(b.className).toMatch(/\bgrow\b/);
            expect(b.className).not.toMatch(/\bflex-1\b/);
            expect(b.className).toMatch(/dark:bg-nature-800|bg-bp-poll-fill/);
        }
    });
});

// The web Map on a node that reads by area (DESIGN-global-sync-by-area §5, S5): the nearest 200 within the Market's
// distance setting, else within the node's radius of the member's stored area; a local node reads as before.
describe('MapPage: where the pins are read from (S5)', () => {
    const post = {
        id: 'post-eggs', type: 'offer', category: 'food', title: 'A dozen eggs', description: 'Fresh',
        price_c: 1200, priceType: 'fixed', authorPublicKey: 'author-pk', authorCallsign: 'Bob',
        createdAt: '2026-09-17T00:00:00.000Z', active: true, status: 'active', repeatable: true,
        lat: -28.5495, lng: 153.5005,
    };
    const NEARBY = { radiusKm: 250, max: 500 };
    const TYPES = 'offer,need,poll,event';
    // A read for online events (online=1) is the Market's, never the map's (review of #1952, finding 8): `onlineReads` is empty.
    const listReads = () => vi.mocked(api.getMarketplacePosts).mock.calls.map(([f]) => f).filter(f => !f?.author && !f?.id && !f?.online);
    const onlineReads = () => vi.mocked(api.getMarketplacePosts).mock.calls.map(([f]) => f).filter(f => !!f?.online);
    const ownReads = () => vi.mocked(api.getMarketplacePosts).mock.calls.map(([f]) => f).filter(f => !!f?.author);

    beforeEach(async () => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        resetCommunityInfoOnce();
        const geo = await import('../lib/geo');
        vi.mocked(geo.loadRadiusSettings).mockReturnValue(null);
        vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (f) => (f?.author ? [] : [post]) as any);
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue({ profile: 'global', features: { nearbyListings: NEARBY } } as any);
        vi.spyOn(api, 'getCommunityMe').mockResolvedValue({ publicKey: mockIdentity.publicKey, area: { lat: -28.5, lng: 153.5 } } as any);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    });

    it('on a by-area node, reads the nearest 200 within the node\'s radius of the member\'s area, once, and the viewer\'s own anywhere', async () => {
        await act(async () => { render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect(listReads().length).toBe(1));
        expect(listReads()).toEqual([{ types: TYPES, lat: -28.5, lng: 153.5, radiusKm: 250, sort: 'distance', limit: 200 }]);
        expect(ownReads()).toEqual([{ types: TYPES, author: mockIdentity.publicKey, limit: 200 }]);
        // The map draws pins, and an online event has none: it reads none (the Market reads them beside its radius read).
        expect(onlineReads()).toEqual([]);
    });

    it('the Market\'s distance setting wins over the area', async () => {
        const geo = await import('../lib/geo');
        vi.mocked(geo.loadRadiusSettings).mockReturnValue({ lat: -37.1, lng: 144.2, radiusKm: 30, label: 'Castlemaine' });
        await act(async () => { render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect(listReads().length).toBe(1));
        // The node is asked for a tenth more than the setting (lib/listings-near nearRead).
        expect(listReads()).toEqual([{ types: TYPES, lat: -37.1, lng: 144.2, radiusKm: 33, sort: 'distance', limit: 200 }]);
    });

    it('a member with no area reads as before', async () => {
        vi.mocked(api.getCommunityMe).mockResolvedValue({ publicKey: mockIdentity.publicKey, area: null } as any);
        await act(async () => { render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect(listReads().length).toBe(1));
        expect(listReads()).toEqual([{ types: TYPES }]);
        expect(ownReads()).toEqual([]);
    });

    it('a local node reads exactly as before and asks for no area', async () => {
        vi.mocked(api.getCommunityInfo).mockResolvedValue({ profile: 'local', features: { beans: true } } as any);
        const geo = await import('../lib/geo');
        vi.mocked(geo.loadRadiusSettings).mockReturnValue({ lat: -37.1, lng: 144.2, radiusKm: 30, label: 'Castlemaine' });
        await act(async () => { render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect(listReads().length).toBe(1));
        expect(listReads()).toEqual([{ types: TYPES }]);
        expect(ownReads()).toEqual([]);
        expect(api.getCommunityMe).not.toHaveBeenCalled();
        expect(onlineReads()).toEqual([]);
    });

    it('nothing near the area is never a dead end: Show everywhere reads the newest', async () => {
        vi.mocked(api.getMarketplacePosts).mockImplementation(async (f) => (f?.lat != null || f?.author || f?.online ? [] : [post]) as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
        const note = await view!.findByTestId('map-near-empty');
        expect(note).toHaveTextContent('Nothing within 250 km of your area yet.');
        fireEvent.click(within(note).getByRole('button', { name: 'Show everywhere' }));
        await waitFor(() => expect(listReads().at(-1)).toEqual({ types: TYPES }));
        await waitFor(() => expect(view!.queryByTestId('map-near-empty')).toBeNull());
    });

    it('a far pin stays off the map: Nothing near and Show everywhere still show (pinning design §2.2)', async () => {
        // The node hands a pin to the near read from anywhere, for the Market. The map is the circle it was read for.
        const farPin = { ...post, id: 'far-pin', title: 'Pinned far away', lat: 51.5, lng: -0.12 };
        vi.mocked(api.getMarketplacePosts).mockImplementation(async (f) => (f?.lat != null ? [farPin] : []) as any);
        const geo = await import('../lib/geo');
        vi.mocked(geo.haversineDistance).mockImplementation((_lat, _lng, lat) => (lat === farPin.lat ? 16_000 : 0));
        try {
            let view: ReturnType<typeof render> | undefined;
            await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
            const note = await view!.findByTestId('map-near-empty');
            expect(note).toHaveTextContent('Nothing within 250 km of your area yet.');
            expect(within(note).getByRole('button', { name: 'Show everywhere' })).toBeInTheDocument();
        } finally {
            vi.mocked(geo.haversineDistance).mockImplementation(() => 0);
        }
    });

    it('after Show everywhere, Near your area reads from the area again', async () => {
        vi.mocked(api.getMarketplacePosts).mockImplementation(async (f) => (f?.lat != null || f?.author || f?.online ? [] : [post]) as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
        const note = await view!.findByTestId('map-near-empty');
        fireEvent.click(within(note).getByRole('button', { name: 'Show everywhere' }));
        await waitFor(() => expect(listReads().at(-1)).toEqual({ types: TYPES }));
        const back = await view!.findByTestId('map-near-again');
        fireEvent.click(within(back).getByRole('button', { name: 'Near your area' }));
        await waitFor(() => expect(listReads().at(-1)).toMatchObject({ types: TYPES, radiusKm: 250, sort: 'distance', limit: 200 }));
        await waitFor(() => expect(view!.queryByTestId('map-near-again')).toBeNull());
    });

    // #1770: the event chips sat over the note (same spot, same layer, later in the page), so Near your area could not be
    // tapped whenever the newest from everywhere held an upcoming event. jsdom has no layout; e2e/market-near-check.mjs
    // makes the real tap.
    it('online events never pin: with only those (the viewer\'s own) and nothing near, no event chips and the map says nothing is near', async () => {
        const online = {
            ...post, id: 'ev-online', type: 'event', category: 'community', title: 'Vibe coding', price_c: 0, repeatable: false, lat: undefined, lng: undefined,
            eventStartAt: new Date(Date.now() + 48 * 3600_000).toISOString(), eventState: 'scheduled', eventOnline: true,
        };
        vi.mocked(api.getMarketplacePosts).mockImplementation(async (f) => (f?.author ? [online] : []) as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect(ownReads().length).toBe(1));
        expect(await view!.findByTestId('map-near-empty')).toHaveTextContent('Nothing within 250 km of your area yet.');
        // Under All there is no date row; under Events it shows (the phone's rule) with no event to pin (review of #1952, finding 8).
        expect(view!.queryByTestId('event-window-chips')).toBeNull();
        fireEvent.click(view!.getByTestId('map-type-events'));
        expect(await view!.findByTestId('event-window-chips')).toBeTruthy();
        expect(mockCreatedMarkers.filter(m => m.opts?.className?.includes('custom-event-pin'))).toEqual([]);
        expect(onlineReads()).toEqual([]);
    });

    it('a local node: an online event in the plain read draws no pin and no event chips', async () => {
        vi.mocked(api.getCommunityInfo).mockResolvedValue({ profile: 'local', features: { beans: true } } as any);
        const online = {
            ...post, id: 'ev-online', type: 'event', category: 'community', title: 'Vibe coding', price_c: 0, repeatable: false, lat: undefined, lng: undefined,
            eventStartAt: new Date(Date.now() + 48 * 3600_000).toISOString(), eventState: 'scheduled', eventOnline: true,
        };
        vi.mocked(api.getMarketplacePosts).mockImplementation(async (f) => (f?.author ? [] : [post, online]) as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect(listReads().length).toBe(1));
        // Let the read land and the page draw from it.
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        expect(view!.queryByTestId('event-window-chips')).toBeNull();
        expect(mockCreatedMarkers.filter(m => m.opts?.className?.includes('custom-event-pin'))).toEqual([]);
    });

    it('after Show everywhere, the note sits under the filter bar, at every width', async () => {
        const event = {
            ...post, id: 'ev-seed', type: 'event', category: 'community', title: 'Seed swap', price_c: 0, repeatable: false,
            eventStartAt: new Date(Date.now() + 48 * 3600_000).toISOString(), eventState: 'scheduled', goingCount: 0, interestedCount: 0, myRsvp: null,
        };
        vi.mocked(api.getMarketplacePosts).mockImplementation(async (f) => (f?.lat != null || f?.author || f?.online ? [] : [post, event]) as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
        const note = await view!.findByTestId('map-near-empty');
        // Under the filter bar, which sits under the header at every width: its measured height, then a gap (jsdom measures none).
        expect(note.className).toContain('top-[calc(4.25rem+var(--map-filter-h,0px)+0.25rem)]');
        expect(note.className).not.toContain('md:top-3');
        expect(note.style.getPropertyValue('--map-filter-h')).toBe('0px');
        fireEvent.click(within(note).getByRole('button', { name: 'Show everywhere' }));
        await view!.findByTestId('map-filter-bar');
        const back = await view!.findByTestId('map-near-again');
        expect(back.className).toContain('top-[calc(4.25rem+var(--map-filter-h,0px)+0.25rem)]');
        expect(back.className).not.toContain('md:top-');
    });

    it('a failed read of the member\'s area says so on the Map, with Try again, as the Market does', async () => {
        vi.mocked(api.getCommunityMe).mockRejectedValueOnce(new Error('503'));
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
        const note = await view!.findByTestId('map-area-failed');
        expect(note).toHaveTextContent("Couldn't check your area just now, so this is the newest from everywhere.");
        expect(listReads()).toEqual([{ types: TYPES }]);
        fireEvent.click(within(note).getByRole('button', { name: 'Try again' }));
        await waitFor(() => expect(api.getCommunityMe).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(listReads().at(-1)).toEqual({ types: TYPES, lat: -28.5, lng: 153.5, radiusKm: 250, sort: 'distance', limit: 200 }));
        await waitFor(() => expect(view!.queryByTestId('map-area-failed')).toBeNull());
    });

    it('when the area check meets private_preview, the note shows the node sentence, never "Couldn\'t check your area"', async () => {
        const previewRefusal = Object.assign(new Error('This community is in a private preview. Ask its owner for an invite.'), {
            status: 403,
            code: 'private_preview',
        });
        vi.mocked(api.getCommunityMe).mockRejectedValueOnce(previewRefusal);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
        const note = await view!.findByTestId('map-area-failed');
        expect(note).toHaveTextContent('This community is in a private preview. Ask its owner for an invite.');
        expect(note).not.toHaveTextContent("Couldn't check your area");
        expect(within(note).queryByRole('button', { name: 'Try again' })).toBeNull();
    });

    it('when the area check meets account_closed, the note shows closed sentence, never "Couldn\'t check your area"', async () => {
        const closedRefusal = Object.assign(new Error('Closed'), {
            status: 403,
            code: 'account_closed',
        });
        vi.mocked(api.getCommunityMe).mockRejectedValueOnce(closedRefusal);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
        const note = await view!.findByTestId('map-area-failed');
        expect(note).toHaveTextContent('Your account in this community was closed.');
        expect(note).not.toHaveTextContent("Couldn't check your area");
        expect(within(note).queryByRole('button', { name: 'Try again' })).toBeNull();
    });

    it('a failed read of the area says nothing when the Market\'s distance setting picks the place anyway', async () => {
        const geo = await import('../lib/geo');
        vi.mocked(geo.loadRadiusSettings).mockReturnValue({ lat: -37.1, lng: 144.2, radiusKm: 30, label: 'Castlemaine' });
        vi.mocked(api.getCommunityMe).mockRejectedValueOnce(new Error('503'));
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
        await waitFor(() => expect(listReads().length).toBe(1));
        expect(listReads()).toEqual([{ types: TYPES, lat: -37.1, lng: 144.2, radiusKm: 33, sort: 'distance', limit: 200 }]);
        expect(view!.queryByTestId('map-area-failed')).toBeNull();
    });

    describe('a precise distance centre goes to the node only as precisely as its radius needs (N5)', () => {
        // From the exact centre: 5.20 km (past the 5 km edge, inside the 5.5 km the node was asked for), and an event at
        // 2.07 km that the node, measuring from the rounded centre, put at a deliberately unlike 9.9 km. (No test here looks
        // at the drawn pins: the vi.restoreAllMocks of earlier describes leaves the leaflet mock with no cluster layer.)
        const ring = { ...post, id: 'post-ring', title: 'Ring', lat: -28.612345, lng: 153.652, distanceKm: 4.9 };
        const event = {
            ...post, id: 'ev-near', type: 'event', category: 'community', title: 'Seed swap', price_c: 0, repeatable: false,
            lat: -28.612345, lng: 153.62, distanceKm: 9.9, eventStartAt: new Date(Date.now() + 15 * 60_000).toISOString(),
            eventState: 'scheduled', goingCount: 0, interestedCount: 0, myRsvp: null,
        };
        beforeEach(async () => {
            const geo = await import('../lib/geo');
            const real = await vi.importActual<typeof import('../lib/geo')>('../lib/geo');
            vi.mocked(geo.haversineDistance).mockImplementation(real.haversineDistance);
            vi.mocked(geo.loadRadiusSettings).mockReturnValue({ lat: -28.612345, lng: 153.598765, radiusKm: 5, label: '5km radius' });
        });
        afterEach(async () => {
            const geo = await import('../lib/geo');
            vi.mocked(geo.haversineDistance).mockImplementation(() => 0);
        });

        it('the read is rounded and widened, and what it brought in past the exact edge is cut: nothing near', async () => {
            vi.mocked(api.getMarketplacePosts).mockImplementation(async (f) => (f?.author ? [] : [ring]) as any);
            let view: ReturnType<typeof render> | undefined;
            await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
            await waitFor(() => expect(listReads().length).toBe(1));
            expect(listReads()).toEqual([{ types: TYPES, lat: -28.612, lng: 153.599, radiusKm: 5.5, sort: 'distance', limit: 200 }]);
            expect(await view!.findByTestId('map-near-empty')).toHaveTextContent('Nothing within 5.0 km of the place you picked yet.');
        });

        it('an event\'s card measures from the exact centre, not the node\'s number', async () => {
            vi.mocked(api.getMarketplacePosts).mockImplementation(async (f) => (f?.author ? [] : [ring, event]) as any);
            let view: ReturnType<typeof render> | undefined;
            await act(async () => { view = render(<MapPage identity={mockIdentity} focusPostId="ev-near" />); });
            const card = within(await view!.findByTestId('map-preview-card')).getByTestId('event-card');
            expect(card).toHaveTextContent('2.1 km');
            expect(card).not.toHaveTextContent('9.9 km');
            expect(view!.queryByTestId('map-near-empty')).toBeNull();
        });

        it('a listing pushed over the live feed joins only inside the exact circle, not the wider one the node was asked for', async () => {
            resetLivePostsForTest();
            vi.mocked(api.getMarketplacePosts).mockImplementation(async () => [] as any);
            let view: ReturnType<typeof render> | undefined;
            await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
            await view!.findByTestId('map-near-empty');
            const push = (id: string, lng: number) => act(async () => {
                const change = livePostChange({ type: 'new_post', post: { ...ring, id, lng, updatedAt: '2026-09-24T01:00:00.000Z', audienceScope: 'public' } })!;
                expect(routeLivePostChange(change, mockIdentity.publicKey)).toBe(true);
            });
            await push('pushed-ring', 153.652);
            expect(view!.queryByTestId('map-near-empty')).not.toBeNull();
            await push('pushed-inside', 153.61);
            await waitFor(() => expect(view!.queryByTestId('map-near-empty')).toBeNull());
        });
    });

    // The deciding review's board (#2363): a 10 km setting at -28.6149, 153.5951 goes to the node as -28.61, 153.6 and
    // 11 km, 0.73 km to the north-east. A listing 9.8 km out on the far side is inside the circle but 10.5 km from the
    // rounded centre; one 10.3 km out on the near side is outside it but 9.6 km from the rounded centre, so the node
    // answers it first. The map already asks for the node's cap (200), so a full page the cut left short reads the next.
    describe('no pin inside the circle is lost when the node\'s page fills with ones past its edge (review of #2363)', () => {
        const CENTRE = { lat: -28.6149, lng: 153.5951 };
        const toRad = (deg: number) => (deg * Math.PI) / 180;
        const toDeg = (rad: number) => (rad * 180) / Math.PI;
        /** The point `km` from CENTRE on `bearing` (degrees from north), on lib/geo's 6371 km sphere. */
        const point = (bearing: number, km: number) => {
            const [φ1, λ1, θ, δ] = [toRad(CENTRE.lat), toRad(CENTRE.lng), toRad(bearing), km / 6371];
            const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
            const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
            return { lat: toDeg(φ2), lng: toDeg(λ2) };
        };
        /** Which way the centre moved when it was rounded. */
        const shift = (() => {
            const [φ1, φ2, Δλ] = [toRad(CENTRE.lat), toRad(-28.61), toRad(153.6 - CENTRE.lng)];
            return toDeg(Math.atan2(Math.sin(Δλ) * Math.cos(φ2), Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ)));
        })();
        /** `inside` listings 9.8 km out on the far side, and `ring` 10.3 km out on the near side. */
        const board = (inside: number, ring: number) => [
            ...Array.from({ length: inside }, (_, i) => ({ ...post, id: `in-${i}`, title: `Inside ${i}`, ...point(shift + 180 + (i - inside / 2) * 0.8, 9.8) })),
            ...Array.from({ length: ring }, (_, i) => ({ ...post, id: `ring-${i}`, title: `Ring ${i}`, ...point(shift + (i - ring / 2) * 0.1, 10.3) })),
        ];
        const READ = { types: TYPES, lat: -28.61, lng: 153.6, radiusKm: 11, sort: 'distance', limit: 200 };
        let km: (lat1: number, lng1: number, lat2: number, lng2: number) => number;
        /** A node that answers a read by radius as the posts route does: nearest first, then by id, `limit` from `offset`. */
        const pagingNode = (rows: ReturnType<typeof board>) => async (f: Parameters<typeof api.getMarketplacePosts>[0]) => {
            if (f?.author || f?.lat == null || f.lng == null || f.radiusKm == null) return [] as any;
            const from = (p: { lat: number; lng: number }) => km(f.lat!, f.lng!, p.lat, p.lng);
            const offset = f.offset ?? 0;
            return rows.filter(p => from(p) <= f.radiusKm!).sort((a, b) => from(a) - from(b) || a.id.localeCompare(b.id))
                .slice(offset, offset + (f.limit ?? 50)).map(p => ({ ...p, distanceKm: from(p) })) as any;
        };
        beforeEach(async () => {
            const geo = await import('../lib/geo');
            const real = await vi.importActual<typeof import('../lib/geo')>('../lib/geo');
            km = real.haversineDistance;
            vi.mocked(geo.haversineDistance).mockImplementation(real.haversineDistance);
            vi.mocked(geo.loadRadiusSettings).mockReturnValue({ ...CENTRE, radiusKm: 10, label: '10km radius' });
        });
        afterEach(async () => {
            const geo = await import('../lib/geo');
            vi.mocked(geo.haversineDistance).mockImplementation(() => 0);
        });

        it('a page of 200 that the cut left short: the next page is read, and the inside listing furthest from the rounded centre is on the map', async () => {
            const rows = board(45, 160);
            // The one the node answers last: 40 of the 45 fit in the first page, behind the 160 past the edge.
            const last = rows.slice(0, 45).reduce((a, b) => (km(-28.61, 153.6, a.lat, a.lng) > km(-28.61, 153.6, b.lat, b.lng) ? a : b));
            vi.mocked(api.getMarketplacePosts).mockImplementation(pagingNode(rows));
            let view: ReturnType<typeof render> | undefined;
            await act(async () => { view = render(<MapPage identity={mockIdentity} focusPostId={last.id} />); });
            expect(await view!.findByTestId('map-preview-card')).toHaveTextContent(last.title);
            expect(listReads()).toEqual([READ, { ...READ, offset: 200 }]);
            expect(view!.queryByTestId('map-near-empty')).toBeNull();
        });

        it('a first page of only listings past the edge is not "nothing near": the next page holds the 45', async () => {
            vi.mocked(api.getMarketplacePosts).mockImplementation(pagingNode(board(45, 200)));
            let view: ReturnType<typeof render> | undefined;
            await act(async () => { view = render(<MapPage identity={mockIdentity} focusPostId="in-0" />); });
            expect(await view!.findByTestId('map-preview-card')).toHaveTextContent('Inside 0');
            expect(listReads()).toEqual([READ, { ...READ, offset: 200 }]);
            expect(view!.queryByTestId('map-near-empty')).toBeNull();
        });

        it('reads at most three pages', async () => {
            vi.mocked(api.getMarketplacePosts).mockImplementation(pagingNode(board(0, 1000)));
            let view: ReturnType<typeof render> | undefined;
            await act(async () => { view = render(<MapPage identity={mockIdentity} />); });
            await view!.findByTestId('map-near-empty');
            expect(listReads()).toEqual([READ, { ...READ, offset: 200 }, { ...READ, offset: 400 }]);
        });
    });
});

/*
 * A newcomer's first post where Beans are off (rehearsal 2026-10-14 B4; global review M2): no "Contributions First"
 * notice, no "List an Offer first" button. The old "Offer first" block went everywhere (D1, Marty 5 Dec 2026): a local
 * community draws neither either, even when an older node still says the member is blocked; the node decides a Need, and
 * its refusal opens the gift's sheet. The photo rule stays (D5).
 */
describe('a Need where Beans are off (B4/M2)', () => {
    const info = (beans: boolean) => ({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: beans ? 'local' : 'global', features: { openJoin: !beans, guestListingsOnly: !beans, beans } });

    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        resetSavedMapView();
        resetCommunityInfoOnce();
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([] as any);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        // As a node from before this change answers: blocked until an Offer is listed.
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: true } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    });

    async function openNeed(beans: boolean) {
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(beans) as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        await act(async () => { clickKind(panel, '🟠 Need'); });
        return panel;
    }

    it('Beans off (the global node): no Contributions First notice, no "List an Offer first", and a photo is required', async () => {
        const panel = await openNeed(false);
        expect(within(panel).queryByText(/Contributions First/)).toBeNull();
        expect(within(panel).queryByText(/ask an Elder/)).toBeNull();
        expect(within(panel).queryByText(/List an Offer first/)).toBeNull();
        expect(within(panel).getByText(/0\/5 photos/)).toHaveTextContent('(at least 1 required)');
    });

    it('Beans on (a local community): no notice and no "List an Offer first" (D1); the photo rule stays (D5)', async () => {
        const panel = await openNeed(true);
        expect(within(panel).queryByText(/Contributions First/)).toBeNull();
        expect(within(panel).queryByText(/List an Offer first/)).toBeNull();
        expect(within(panel).getByText(/0\/5 photos/)).toHaveTextContent('(at least 1 required)');
    });
});

/**
 * Community Pricing Guide in the new-listing form (web-pricing-in-form):
 * Under the price row, "Not sure what to charge? View the Community Pricing Guide"
 * opens PricingGuideModal wherever a price is shown (same rule as priceMarked: not
 * where Beans are off). Choosing an item fills the form's price and keeps everything
 * else the member typed (e.g. title), and the form stays open.
 */
describe('Community Pricing Guide in the new-listing form', () => {
    const info = (beans: boolean) => ({
        memberCount: 3,
        postCount: 0,
        transactionCount: 0,
        commonsBalance: 0,
        profile: beans ? 'local' : 'global',
        features: beans ? { beans: true } : { openJoin: true, guestListingsOnly: true, beans: false, showcase: true },
    });

    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        resetSavedMapView();
        resetCommunityInfoOnce();
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([] as any);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 10000, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getPricingGuideApi').mockResolvedValue({ items: [], config: {} } as any);
    });

    it('the line opens the guide, a choice fills the price and keeps the title', async () => {
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(true) as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { await new Promise(r => setTimeout(r, 30)); });

        // Switch to Offer
        await act(async () => { clickKind(panel, '🟢 Offer'); });

        // Member types a title first
        const titleInput = within(panel).getByPlaceholderText('What do you need/offer?');
        await act(async () => {
            fireEvent.change(titleInput, { target: { value: 'Fresh sourdough bread' } });
        });
        expect(titleInput).toHaveValue('Fresh sourdough bread');

        // The line is present under the price row
        const guideLine = within(panel).getByRole('button', {
            name: /Not sure what to charge\? View the Community Pricing Guide/i,
        });
        expect(guideLine).toBeInTheDocument();

        // Clicking the line opens the Pricing Guide modal
        await act(async () => { fireEvent.click(guideLine); });

        const dialog = screen.getByRole('dialog');
        expect(dialog).toBeInTheDocument();
        expect(within(dialog).getByText('Community Pricing Guide')).toBeInTheDocument();

        // A choice from the guide: click Artisan Sourdough Loaf (8 Beans)
        // The guide opens on the categories: the loaf is behind Food.
        await act(async () => { fireEvent.click(dialog.querySelector('button[data-category="food"]')!); });
        const selectBtn = within(dialog).getByRole('button', { name: /Select Artisan Sourdough Loaf for offer at 8 Beans/i });
        await act(async () => { fireEvent.click(selectBtn); });

        // Modal closed
        expect(screen.queryByRole('dialog')).toBeNull();

        // The form stays open
        expect(panel).toBeVisible();

        // Price is filled with the item's price (8)
        const priceInput = within(panel).getByPlaceholderText('Beans');
        expect(priceInput).toHaveValue('8');

        // Title that member typed is kept!
        expect(titleInput).toHaveValue('Fresh sourdough bread');
    });

    it('no line where Beans are off', async () => {
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(false) as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { await new Promise(r => setTimeout(r, 30)); });

        // The Pricing Guide banner is NOT rendered when Beans are off
        expect(within(panel).queryByRole('button', {
            name: /Not sure what to charge\? View the Community Pricing Guide/i,
        })).toBeNull();
        expect(within(panel).queryByText(/Not sure what to charge\? View the Community Pricing Guide/i)).toBeNull();
    });
});

/*
 * Sending a Need from the global node's real form (review #1936 N2/N3): `showcase` marks Beans, so there is no price box,
 * and a Need with no photo goes up free, even from a member an older node still calls blocked. A local community keeps
 * Offer first and the photo. The button's rule is lib/offer-need-submit (#1933): a call that left out `photoRequired`
 * would ask for the photo on global again.
 */
describe('sending a Need where Beans are off (review #1936 N3)', () => {
    const info = (beans: boolean) => ({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: beans ? 'local' : 'global', features: beans ? { beans } : { openJoin: true, guestListingsOnly: true, beans, showcase: true } });

    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        resetSavedMapView();
        resetCommunityInfoOnce();
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([] as any);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    });

    /** A Need with a title, a description and a pin, and no photo; the price too where there is a box. */
    async function fillNeed(beans: boolean, blocked: boolean) {
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(beans) as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: blocked } as any);
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'n1' } } as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { await new Promise(r => setTimeout(r, 30)); });
        await act(async () => { clickKind(panel, '🟠 Need'); });
        pickCategory(panel);
        fireEvent.change(within(panel).getByPlaceholderText('What do you need/offer?'), { target: { value: 'Help moving a couch' } });
        fireEvent.change(within(panel).getByPlaceholderText('Describe what you need/offer...'), { target: { value: 'Saturday morning' } });
        if (beans) fireEvent.change(within(panel).getByPlaceholderText('Beans'), { target: { value: '5' } });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
        const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
        const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
        await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
        await confirmPin();
        const approx = within(panel).queryByRole('button', { name: 'Approximate (~100m)' });
        if (approx) await act(async () => { fireEvent.click(approx); });
        return { panel, create };
    }

    it('Beans off (global, no price box): a Need with no photo asks for a photo, and with one goes up free', async () => {
        const { panel, create } = await fillNeed(false, true);
        expect(within(panel).queryByPlaceholderText('Beans')).toBeNull();
        const send = within(panel).getByRole('button', { name: 'Add a photo' });
        expect(send).toHaveAttribute('aria-disabled', 'true');
        await act(async () => { fireEvent.click(send); });
        expect(create).not.toHaveBeenCalled();

        await pickPhoto(panel);
        const postButton = within(panel).getByRole('button', { name: 'Post Need' });
        expect(postButton).toBeEnabled();
        await act(async () => { fireEvent.click(postButton); });
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
        const body = create.mock.calls[0][0] as any;
        expect(body.type).toBe('need');
        expect(body.price_c).toBe(0);
        expect(body.photos).toHaveLength(1);
    });

    // Forum slice F9, Make this a Need (DESIGN-forums-fable.md §10.2): the Need form opened from a topic, posted as any Need,
    // then linked to the topic, and the member is back on it; a Need posted any other way links nothing.
    it('Make this a Need: the Need posts as any Need, is linked to its topic, and the member lands back on the topic', async () => {
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(false) as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'n1' } } as any);
        const calls: unknown[][] = [];
        forumLinks.link = async (...a) => { calls.push(a); return {}; };
        const navigate = vi.fn();
        const draft = { type: 'need' as const, title: 'Seed swap ideas', description: 'Who has beans to swap?', category: null, credits: null, priceType: null, repeatable: false, cashAlsoNeeded: false, forumTopicId: 'ft-7' };
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={draft} onNavigate={navigate} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { await new Promise(r => setTimeout(r, 30)); });
        expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('Seed swap ideas');
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
        const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
        const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
        await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
        await confirmPin();
        const approx = within(panel).queryByRole('button', { name: 'Approximate (~100m)' });
        if (approx) await act(async () => { fireEvent.click(approx); });
        await pickPhoto(panel);
        pickCategoryIfNone(panel);
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Need' })); });
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
        expect((create.mock.calls[0][0] as any).type).toBe('need');
        await waitFor(() => expect(calls).toEqual([['ft-7', 'listing', 'n1']]));
        await waitFor(() => expect(navigate).toHaveBeenCalledWith('forum-topic', 'ft-7'));
        expect(navigate).not.toHaveBeenCalledWith('marketplace', 'deals_active');
    });

    // Self-check (F9 part 2): a refused link went to the composer's refusal row, which closes with the composer: said nowhere.
    it('Make this a Need whose link the node refuses: the Need stays posted, the member is told so, and lands on the Market', async () => {
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(false) as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'n1' } } as any);
        forumLinks.link = async () => { throw Object.assign(new Error('A topic can link at most 3 things. Take one off first.'), { status: 409, code: 'topic_links' }); };
        const said = vi.fn();
        window.alert = said;
        const navigate = vi.fn();
        const draft = { type: 'need' as const, title: 'Seed swap ideas', description: 'Who has beans to swap?', category: null, credits: null, priceType: null, repeatable: false, cashAlsoNeeded: false, forumTopicId: 'ft-7' };
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={draft} onNavigate={navigate} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { await new Promise(r => setTimeout(r, 30)); });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
        const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
        const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
        await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
        await confirmPin();
        const approx = within(panel).queryByRole('button', { name: 'Approximate (~100m)' });
        if (approx) await act(async () => { fireEvent.click(approx); });
        await pickPhoto(panel);
        pickCategoryIfNone(panel);
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Need' })); });
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(said).toHaveBeenCalledWith('Your Need is posted, but it couldn’t be linked to the topic.'));
        await waitFor(() => expect(navigate).toHaveBeenCalledWith('marketplace', 'deals_active'));
        expect(navigate).not.toHaveBeenCalledWith('forum-topic', 'ft-7');
        expect(view!.queryByTestId('map-new-post-panel')).toBeNull();
    });

    it('a Need posted the usual way after a topic\'s form was closed unposted links nothing', async () => {
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(false) as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'n2' } } as any);
        const calls: unknown[][] = [];
        forumLinks.link = async (...a) => { calls.push(a); return {}; };
        const navigate = vi.fn();
        const draft = { type: 'need' as const, title: 'Seed swap ideas', description: 'Who has beans?', category: null, credits: null, priceType: null, repeatable: false, cashAlsoNeeded: false, forumTopicId: 'ft-7' };
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={draft} onNavigate={navigate} />); });
        let panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        // Closed without posting: the topic is let go of.
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Close new post' })); });
        await act(async () => { view!.rerender(<MapPage identity={mockIdentity} openNewPost onNavigate={navigate} />); });
        panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { await new Promise(r => setTimeout(r, 30)); });
        await act(async () => { clickKind(panel, '🟠 Need'); });
        fireEvent.change(within(panel).getByPlaceholderText('What do you need/offer?'), { target: { value: 'Help moving a couch' } });
        fireEvent.change(within(panel).getByPlaceholderText('Describe what you need/offer...'), { target: { value: 'Saturday morning' } });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
        const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
        const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
        await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
        await confirmPin();
        const approx = within(panel).queryByRole('button', { name: 'Approximate (~100m)' });
        if (approx) await act(async () => { fireEvent.click(approx); });
        await pickPhoto(panel);
        pickCategoryIfNone(panel);
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Need' })); });
        await waitFor(() => expect(navigate).toHaveBeenCalledWith('marketplace', 'deals_active'));
        expect(calls).toEqual([]);
    });

    // Round 2 (#3252 finding 1): Make this a Need is a one-shot door. A table over the paths out of the topic's draft -> what
    // the next listing posted from + is linked to. Every way the composer closes lets go of the topic; only the draft's own
    // Need, posted from the composer that never closed, is linked.
    describe('Make this a Need is one-shot: the paths out of the topic\'s draft x the next Offer from +', () => {
        const draft = { type: 'need' as const, title: 'Seed swap ideas', description: 'Who has beans?', category: null, credits: null, priceType: null, repeatable: false, cashAlsoNeeded: false, forumTopicId: 'ft-7' };
        async function pinAndPhoto(panel: HTMLElement) {
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
            const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
            const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
            await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
            await confirmPin();
            const approx = within(panel).queryByRole('button', { name: 'Approximate (~100m)' });
            if (approx) await act(async () => { fireEvent.click(approx); });
            await pickPhoto(panel);
        }
        type Path = { name: string; out: (panel: HTMLElement) => Promise<void>; linksDraft: boolean };
        const PATHS: Path[] = [
            { name: 'closed with ✕ (cancelled)', linksDraft: false, out: async (panel) => { await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Close new post' })); }); } },
            {
                name: 'posted as a Poll', linksDraft: false, out: async (panel) => {
                    await act(async () => { clickKind(panel, '🗳️ Poll'); });
                    fireEvent.change(within(panel).getByPlaceholderText('What should our community decide?'), { target: { value: 'Bigger compost bays?' } });
                    fireEvent.change(within(panel).getByPlaceholderText('Option 1'), { target: { value: 'Yes' } });
                    fireEvent.change(within(panel).getByPlaceholderText('Option 2'), { target: { value: 'No' } });
                    await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: '🗳️ Create Poll' })); });
                },
            },
            {
                name: 'posted as an Event', linksDraft: false, out: async (panel) => {
                    await act(async () => { clickKind(panel, 'Event'); });
                    fireEvent.change(within(panel).getByLabelText("What's happening"), { target: { value: 'Working bee' } });
                    fireEvent.change(within(panel).getByLabelText('Starts'), { target: { value: '2030-09-28T09:00' } });
                    fireEvent.change(within(panel).getByLabelText('Place name'), { target: { value: 'The hall' } });
                    await pinAndPhoto(panel);
                    await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Create Event' })); });
                },
            },
            {
                // Back and forth inside the open composer: still the topic's draft, so its Need is linked; the next one is not.
                name: 'switched to Poll and back, then posted as the Need', linksDraft: true, out: async (panel) => {
                    await act(async () => { clickKind(panel, '🗳️ Poll'); });
                    await act(async () => { clickKind(panel, '🟠 Need'); });
                    await pinAndPhoto(panel);
                    pickCategoryIfNone(panel);
                    await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Need' })); });
                },
            },
        ];
        it.each(PATHS.map((p) => [p.name, p] as const))('%s', async (_name, path) => {
            vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(false) as any);
            vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
            let made = 0;
            const create = vi.spyOn(api, 'createMarketplacePost').mockImplementation(async () => ({ success: true, post: { id: `p${++made}` } }) as any);
            const calls: unknown[][] = [];
            forumLinks.link = async (...a) => { calls.push(a); return {}; };
            window.alert = vi.fn();
            const navigate = vi.fn();
            let view: ReturnType<typeof render> | undefined;
            await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={draft} onNavigate={navigate} />); });
            let panel = await view!.findByTestId('map-new-post-panel');
            await needFromChooser(panel);
            await act(async () => { await new Promise(r => setTimeout(r, 30)); });
            await path.out(panel);
            await waitFor(() => expect(view!.queryByTestId('map-new-post-panel')).toBeNull());
            expect(calls).toEqual(path.linksDraft ? [['ft-7', 'listing', 'p1']] : []);
            const before = create.mock.calls.length;
            // Then the page's own + (tryOpenComposer; another tab's openNewPost lets go of the topic on its own): an Offer.
            await act(async () => { fireEvent.click(view!.getByRole('button', { name: 'New Post' })); });
            panel = await view!.findByTestId('map-new-post-panel');
            await needFromChooser(panel);
            await act(async () => { await new Promise(r => setTimeout(r, 30)); });
            await act(async () => { clickKind(panel, '🟢 Offer'); });
            pickCategory(panel);
            fireEvent.change(within(panel).getByPlaceholderText('What do you need/offer?'), { target: { value: 'Spare jars' } });
            fireEvent.change(within(panel).getByPlaceholderText('Describe what you need/offer...'), { target: { value: 'A box of them' } });
            await pinAndPhoto(panel);
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /^Post Offer/ })); });
            await waitFor(() => expect(create.mock.calls.length).toBe(before + 1));
            await waitFor(() => expect(view!.queryByTestId('map-new-post-panel')).toBeNull());
            expect((create.mock.calls.at(-1)![0] as any).type).toBe('offer');
            // The Offer is linked to nothing, and nobody is taken to the topic for it.
            expect(calls).toEqual(path.linksDraft ? [['ft-7', 'listing', 'p1']] : []);
            expect(navigate.mock.calls.filter((c) => c[0] === 'forum-topic')).toHaveLength(path.linksDraft ? 1 : 0);
        });
    });

    it('Beans on: an older node\'s blocked flag holds nothing back (D1); the node decides, and its OFFER_FIRST opens the gift\'s sheet', async () => {
        // The old "Offer first" block went everywhere (DESIGN-credit-unlock-offer-fable.md D1, Marty 5 Dec 2026): the screen
        // no longer guesses from the balance answer. The photo rule still holds the button (D5); with the photo the Need goes
        // to the node, and a refusal for the gift is the one sheet, never a browser alert. The composer stays open behind it.
        showGiftMoment(null);
        const { panel, create } = await fillNeed(true, true);
        expect(within(panel).queryByText(/List an Offer first/)).toBeNull();
        expect(within(panel).getByRole('button', { name: 'Add a photo' })).toHaveAttribute('aria-disabled', 'true');
        create.mockRejectedValueOnce(Object.assign(new Error('Share one thing you could offer first. Then ask for anything.'), { code: 'OFFER_FIRST' }));
        window.alert = vi.fn();
        await pickPhoto(panel);
        pickCategoryIfNone(panel);
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Need' })); });
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(peekGiftMoment()).toEqual(expect.objectContaining({ kind: 'spend' })));
        expect(window.alert).not.toHaveBeenCalled();
        expect(screen.getByTestId('map-new-post-panel')).toBeInTheDocument();
        showGiftMoment(null);
    });

    /*
     * Round 2 of #3431, item 3 (§2.7, "What they typed is kept"; the phone's FO3 the same): at the Need door, "Post my Offer"
     * and an idea (or "Something else") write the Offer in the same composer, on the member's pin, with the Need set aside;
     * once the Offer posts the member is back on their Need with its words. App's part is the wrapper: the host's idea sets
     * the composer's draft (openComposerFromTool), "Something else" opens it on an Offer (navigateToTab 'map-post-offer').
     */
    describe('the Need door keeps the Need while an Offer is written in its place', () => {
        const COMMUNITY_GIFT = { held_c: 5000, open: false, from: [], people: 0, community: true };
        afterEach(() => { showGiftMoment(null); vi.unstubAllGlobals(); });

        /** `byPlus`: the composer is the Map's own (its +), not a door's; `back` and `letGo` are App's (lib/door-return.ts). */
        async function needRefusedForTheGift(opts: { byPlus?: boolean; back?: () => void; letGo?: () => void } = {}) {
            // Nothing here reaches a node: the host's own reads (the price guide) get a plain "not found".
            vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}), text: async () => '' })));
            vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(true) as any);
            vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
            const create = vi.spyOn(api, 'createMarketplacePost');
            const navigate = vi.fn();
            function AppLike() {
                const [draft, setDraft] = React.useState<ComposerDraft | null>(null);
                const [open, setOpen] = React.useState<{ type?: 'offer' } | null>(opts.byPlus ? null : {});
                const go = (tab: string, id?: string) => { navigate(tab, id); if (tab === 'map-post-offer') setOpen({ type: 'offer' }); };
                return (
                    <>
                        <MapPage identity={mockIdentity} openNewPost={!!open} initialPostType={open?.type} onOpenNewPostHandled={() => setOpen(null)}
                            openDraft={draft} onDraftOpened={() => setDraft(null)} onNavigate={go}
                            onNewPostClosedBack={opts.back} onNewPostLetGo={opts.letGo} />
                        <GiftMomentHost community="Riverside" me="Alice" beans onComposer={setDraft} onNavigate={go} />
                    </>
                );
            }
            await act(async () => { render(<AppLike />); });
            if (opts.byPlus) await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'New Post' })); });
            const panel = await screen.findByTestId('map-new-post-panel');
            await needFromChooser(panel);
            await act(async () => { await new Promise(r => setTimeout(r, 30)); });
            await act(async () => { clickKind(panel, '🟠 Need'); });
            fireEvent.change(within(panel).getByPlaceholderText('What do you need/offer?'), { target: { value: 'Help moving a couch' } });
            fireEvent.change(within(panel).getByPlaceholderText('Describe what you need/offer...'), { target: { value: 'Saturday morning' } });
            fireEvent.change(within(panel).getByPlaceholderText('Beans'), { target: { value: '5' } });
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
            const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
            const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
            await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
            await confirmPin();
            const approx = within(panel).queryByRole('button', { name: 'Approximate (~100m)' });
            if (approx) await act(async () => { fireEvent.click(approx); });
            await pickPhoto(panel);
            create.mockRejectedValueOnce(Object.assign(new Error('GIFT_WAITING: Your 50 Beans from Riverside are waiting.'), { code: 'GIFT_WAITING', gift: COMMUNITY_GIFT }));
            pickCategoryIfNone(panel);
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Need' })); });
            const sheet = await screen.findByRole('dialog', { name: 'Your 50 Beans from Riverside are waiting' });
            await act(async () => { fireEvent.click(within(sheet).getByText('Post my Offer')); });
            return { panel, create, navigate, needAt: create.mock.calls[0][0] as any };
        }

        /** The Need is back in the open composer, as it was typed: its words, price, photo and pin. */
        async function backOnTheNeed(panel: HTMLElement, create: { mock: { calls: any[][] }; mockResolvedValueOnce: (v: any) => unknown }, needAt: any) {
            expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('Help moving a couch');
            expect(within(panel).getByPlaceholderText('Describe what you need/offer...')).toHaveValue('Saturday morning');
            expect(within(panel).getByPlaceholderText('Beans')).toHaveValue('5');
            expect(within(panel).getByAltText(/photo 1/i)).toBeInTheDocument();
            create.mockResolvedValueOnce({ success: true, post: { id: 'n1' } });
            pickCategoryIfNone(panel);
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Need' })); });
            await waitFor(() => expect(create.mock.calls).toHaveLength(3));
            const again = create.mock.calls[2][0];
            expect(again).toEqual(expect.objectContaining({ type: 'need', title: 'Help moving a couch', description: 'Saturday morning', price_c: 500, lat: needAt.lat, lng: needAt.lng }));
            expect(again.photos).toHaveLength(1);
        }

        it('an idea: the Offer on the same pin, then back on the Need with its words; See my Offer opens that Offer, the Need kept', async () => {
            const { panel, create, navigate, needAt } = await needRefusedForTheGift();
            await act(async () => { fireEvent.click(within(screen.getByRole('dialog', { name: 'What could you offer?' })).getByText('An hour in the garden')); });
            expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('An hour in the garden');
            expect(within(panel).queryByDisplayValue('Help moving a couch')).toBeNull();
            await pickPhoto(panel);
            create.mockResolvedValueOnce({ success: true, post: { id: 'o1' }, giftOpened: { amount_c: 5000, from: [], community: true } } as any);
            // No new pin asked for: the member's place stays.
            pickCategoryIfNone(panel);
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Offer' })); });
            await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
            expect(create.mock.calls[1][0]).toEqual(expect.objectContaining({ type: 'offer', title: 'An hour in the garden', lat: needAt.lat, lng: needAt.lng }));
            // Not sent off to Your deals: the thank-you, over the Need.
            expect(navigate).not.toHaveBeenCalledWith('marketplace', 'deals_active');
            const thanks = await screen.findByRole('dialog', { name: 'Thank you, Alice' });
            // The follow-up the FO3 and FO4 reviews named: "See my Offer" opens the Offer just posted, by the id the node gave it
            // (it used to close onto the Need). The Need, back in the composer, is kept in this browser as it was put back
            // (lib/composer-draft.ts), so leaving the Map for the Offer loses nothing: it is there to post on the way back.
            await act(async () => { await new Promise(r => setTimeout(r, 350)); });
            expect(JSON.parse(localStorage.getItem('beanpool_composer_draft')!).post).toEqual(expect.objectContaining({ type: 'need', title: 'Help moving a couch', description: 'Saturday morning', credits: '5' }));
            await act(async () => { fireEvent.click(within(thanks).getByText('See my Offer')); });
            expect(screen.queryByRole('dialog')).toBeNull();
            expect(navigate).toHaveBeenCalledWith('marketplace', 'o1');
            await backOnTheNeed(panel, create, needAt);
            // The Need posted the usual way: on to Your deals.
            await waitFor(() => expect(navigate).toHaveBeenCalledWith('marketplace', 'deals_active'));
        });

        // Review of #3435, item 2: "See my Offer" leaves the Map, and App draws the Map only while its tab is open (App.tsx), so
        // the page goes. A Need made from a forum topic (Make this a Need) came back from the kept post without its topic, and
        // posted unlinked. The topic is kept with the post now.
        // Round 2 (the reviewer's measured variant): back on the Map by a door that opens the composer itself (openNewPost, as
        // the Market's + ADD POST and Home's first post bring it, `map-post`; Home's first Need, `map-post-need`), the door's
        // effect wiped the topic the kept post had just put back. Every way back keeps it now.
        const WAYS_BACK: Array<[string, { kind?: 'need' } | null]> = [
            ["the Map's own New Post (+)", null],
            ["map-post: the Market's + ADD POST (MarketplacePage.tsx:5135, :5023), Home's first post", {}],
            ["map-post-need: Home's first Need", { kind: 'need' }],
        ];
        it.each(WAYS_BACK)('a Need from a forum topic: See my Offer leaves the Map; back by %s, the kept Need is still linked to its topic once it posts', async (_way, door) => {
            vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}), text: async () => '' })));
            vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(true) as any);
            vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
            const create = vi.spyOn(api, 'createMarketplacePost');
            const links: unknown[][] = [];
            forumLinks.link = async (...a) => { links.push(a); return {}; };
            const navigate = vi.fn();
            const fromTopic: ComposerDraft = { type: 'need', title: 'Help moving a couch', description: 'Saturday morning', category: null, credits: null, priceType: null, repeatable: false, cashAlsoNeeded: false, forumTopicId: 'ft-7' };
            let backToMap = () => {};
            function AppWithTabs() {
                const [tab, setTab] = React.useState('map');
                const [draft, setDraft] = React.useState<ComposerDraft | null>(fromTopic);
                // As App.tsx navigateToTab does for `map-post` / `map-post-need`: the Map tab, with openNewPost and its kind.
                const [open, setOpen] = React.useState<{ kind?: 'need' } | null>(null);
                backToMap = () => { setOpen(door); setTab('map'); };
                const go = (to: string, id?: string) => { navigate(to, id); if (to === 'marketplace') setTab('marketplace'); };
                return (
                    <>
                        {tab === 'map' && <MapPage identity={mockIdentity} openDraft={draft} onDraftOpened={() => setDraft(null)} onNavigate={go}
                            openNewPost={!!open} initialPostType={open?.kind} onOpenNewPostHandled={() => setOpen(null)} />}
                        <GiftMomentHost community="Riverside" me="Alice" beans onComposer={setDraft} onNavigate={go} />
                    </>
                );
            }
            const dropAPin = async (panel: HTMLElement) => {
                await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
                const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
                const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
                await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
                await confirmPin();
                const approx = within(panel).queryByRole('button', { name: 'Approximate (~100m)' });
                if (approx) await act(async () => { fireEvent.click(approx); });
            };
            await act(async () => { render(<AppWithTabs />); });
            const panel = await screen.findByTestId('map-new-post-panel');
            await needFromChooser(panel);
            await act(async () => { await new Promise(r => setTimeout(r, 30)); });
            expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('Help moving a couch');
            fireEvent.change(within(panel).getByPlaceholderText('Beans'), { target: { value: '5' } });
            await dropAPin(panel);
            await pickPhoto(panel);
            create.mockRejectedValueOnce(Object.assign(new Error('GIFT_WAITING: Your 50 Beans from Riverside are waiting.'), { code: 'GIFT_WAITING', gift: COMMUNITY_GIFT }));
            pickCategoryIfNone(panel);
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Need' })); });
            const sheet = await screen.findByRole('dialog', { name: 'Your 50 Beans from Riverside are waiting' });
            await act(async () => { fireEvent.click(within(sheet).getByText('Post my Offer')); });
            await act(async () => { fireEvent.click(within(screen.getByRole('dialog', { name: 'What could you offer?' })).getByText('An hour in the garden')); });
            expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('An hour in the garden');
            await pickPhoto(panel);
            create.mockResolvedValueOnce({ success: true, post: { id: 'o1' }, giftOpened: { amount_c: 5000, from: [], community: true } } as any);
            pickCategoryIfNone(panel);
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Offer' })); });
            await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
            // The Offer is never linked to the topic; the Need is back in the composer, the thank-you over it.
            expect(links).toEqual([]);
            expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('Help moving a couch');
            const thanks = await screen.findByRole('dialog', { name: 'Thank you, Alice' });
            await act(async () => { fireEvent.click(within(thanks).getByText('See my Offer')); });
            expect(navigate).toHaveBeenCalledWith('marketplace', 'o1');
            expect(screen.queryByTestId('map-new-post-panel'), 'the Map is gone').toBeNull();
            // Back on the Map (a new page), the composer opened by its + or by the door itself: the Need, under "Unfinished post".
            const markersBefore = mockCreatedMarkers.length;
            await act(async () => { backToMap(); });
            await act(async () => { await new Promise(r => setTimeout(r, 30)); });
            if (!door) await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'New Post' })); });
            const again = await screen.findByTestId('map-new-post-panel');
            await needFromChooser(again);
            await act(async () => { await new Promise(r => setTimeout(r, 30)); });
            expect(within(again).getByTestId('composer-resumed')).toHaveTextContent('Unfinished post');
            expect(within(again).getByPlaceholderText('What do you need/offer?')).toHaveValue('Help moving a couch');
            // Its pin came back with it (the walk of 6 Dec 2026: it used to ask for "My location" again): no pin dropped here,
            // and the Need goes on the spot it was first sent with, drawn on the map again as the composer opened.
            expect(within(again).getByText('✓ Location set')).toBeInTheDocument();
            const needAt = create.mock.calls[0][0] as any;
            expect(mockCreatedMarkers.slice(markersBefore).some(m => m.coords[0] === needAt.lat && m.coords[1] === needAt.lng && m.opts?.className === 'custom-preview-pin'),
                'the kept pin is drawn on the map').toBe(true);
            create.mockResolvedValueOnce({ success: true, post: { id: 'n1' } } as any);
            pickCategoryIfNone(again);
            await act(async () => { fireEvent.click(within(again).getByRole('button', { name: 'Post Need' })); });
            await waitFor(() => expect(create).toHaveBeenCalledTimes(3));
            expect(create.mock.calls[2][0]).toEqual(expect.objectContaining({ type: 'need', title: 'Help moving a couch', price_c: 500, lat: needAt.lat, lng: needAt.lng }));
            await waitFor(() => expect(links).toEqual([['ft-7', 'listing', 'n1']]));
            await waitFor(() => expect(navigate).toHaveBeenCalledWith('forum-topic', 'ft-7'));
            expect(navigate).not.toHaveBeenCalledWith('marketplace', 'deals_active');
            forumLinks.link = null;
        });

        /*
         * THE INVARIANT 4 (lib/door-return.ts; review of #3454 at 5af21f30, finding 2): the gift sheet's Something else and its
         * ideas are raised over the composer that is open, and leave it as it was: a door's stays the door's, so its ✕ still
         * takes the member back where the door was (App), and the Map's own + stays the Map's, its ✕ calling nothing.
         */
        it.each([
            ["a door's composer (Home's first Need, the Market's + ADD POST)", 'Something else', false],
            ["a door's composer (Home's first Need, the Market's + ADD POST)", 'An hour in the garden', false],
            ["the Map's own +", 'Something else', true],
            ["the Map's own +", 'An hour in the garden', true],
        ])('%s, then the gift sheet\'s "%s" over it: the composer stays whose it was', async (_name, pick, byPlus) => {
            const back = vi.fn();
            const letGo = vi.fn();
            const { panel } = await needRefusedForTheGift({ byPlus, back, letGo });
            // The Map's + let any door's way back go as it took the composer (THE INVARIANT 3); a door's composer let nothing go.
            expect(letGo).toHaveBeenCalledTimes(byPlus ? 1 : 0);
            await act(async () => { fireEvent.click(within(screen.getByRole('dialog', { name: 'What could you offer?' })).getByText(pick)); });
            expect(screen.getByTestId('map-new-post-panel')).toBe(panel);
            expect(back).not.toHaveBeenCalled();
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Close new post' })); });
            expect(back).toHaveBeenCalledTimes(byPlus ? 0 : 1);
            expect(letGo).toHaveBeenCalledTimes(byPlus ? 1 : 0);
        });

        it('Something else: a blank Offer on the same pin, then back on the Need', async () => {
            const { panel, create, needAt } = await needRefusedForTheGift();
            await act(async () => { fireEvent.click(within(screen.getByRole('dialog', { name: 'What could you offer?' })).getByText('Something else')); });
            await act(async () => { await new Promise(r => setTimeout(r, 30)); });
            // No "Unfinished post" question over the blank Offer: its Start fresh would throw the Need set aside away.
            expect(within(panel).queryByTestId('composer-kind-ask')).toBeNull();
            expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('');
            expect(within(panel).getByPlaceholderText('Describe what you need/offer...')).toHaveValue('');
            expect(within(panel).queryByAltText(/photo 1/i)).toBeNull();
            fireEvent.change(within(panel).getByPlaceholderText('What do you need/offer?'), { target: { value: 'Mending' } });
            fireEvent.change(within(panel).getByPlaceholderText('Describe what you need/offer...'), { target: { value: 'Hems and buttons' } });
            fireEvent.change(within(panel).getByPlaceholderText('Beans'), { target: { value: '10' } });
            await pickPhoto(panel);
            create.mockResolvedValueOnce({ success: true, post: { id: 'o2' } } as any);
            pickCategoryIfNone(panel);
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Offer' })); });
            await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
            expect(create.mock.calls[1][0]).toEqual(expect.objectContaining({ type: 'offer', title: 'Mending', lat: needAt.lat, lng: needAt.lng }));
            await backOnTheNeed(panel, create, needAt);
        });

        it('Cancel, then the composer closed: nothing is held, and a later Offer brings no Need back', async () => {
            const { panel, create, navigate } = await needRefusedForTheGift();
            await act(async () => { fireEvent.click(within(screen.getByRole('dialog', { name: 'What could you offer?' })).getByText('Cancel')); });
            // The composer behind still holds the Need as typed.
            expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('Help moving a couch');
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Close new post' })); });
            expect(screen.queryByTestId('map-new-post-panel')).toBeNull();
            // An idea opened later, after the composer closed: an Offer like any other, and on to Your deals once posted.
            await act(async () => { showGiftMoment({ kind: 'ideas', gift: COMMUNITY_GIFT }); });
            await act(async () => { fireEvent.click(within(screen.getByRole('dialog', { name: 'What could you offer?' })).getByText('An hour in the garden')); });
            const again = await screen.findByTestId('map-new-post-panel');
            await needFromChooser(again);
            await act(async () => { await new Promise(r => setTimeout(r, 30)); });
            // The Need typed and left is the member's unfinished post: the idea asks before it takes its place, as the phone's does.
            expect(within(again).getByPlaceholderText('What do you need/offer?')).toHaveValue('Help moving a couch');
            await act(async () => { fireEvent.click(within(again).getByRole('button', { name: 'Go on' })); });
            expect(within(again).getByPlaceholderText('What do you need/offer?')).toHaveValue('An hour in the garden');
            await act(async () => { fireEvent.click(within(again).getByRole('button', { name: /Drop a pin/ })); });
            const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
            const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
            await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
            await confirmPin();
            await pickPhoto(again);
            create.mockResolvedValueOnce({ success: true, post: { id: 'o3' } } as any);
            pickCategoryIfNone(again);
            await act(async () => { fireEvent.click(within(again).getByRole('button', { name: 'Post Offer' })); });
            await waitFor(() => expect(navigate).toHaveBeenCalledWith('marketplace', 'deals_active'));
            expect(screen.queryByTestId('map-new-post-panel')).toBeNull();
        });
    });

    /*
     * The wider kept draft (DESIGN-credit-unlock-offer-fable.md §2.6; FO4 left it out; the phone keeps one): leaving the Map
     * tab unmounts this page, and what was typed in the composer used to go with it.
     */
    describe('an unfinished Offer or Need is kept when the member leaves the Map, and offered back', () => {
        async function startAnOffer() {
            vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(true) as any);
            vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0 } as any);
            const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'k1' } } as any);
            const view = render(<MapPage identity={mockIdentity} openNewPost onNavigate={vi.fn()} />);
            const panel = await view.findByTestId('map-new-post-panel');
            await needFromChooser(panel);
            await act(async () => { await new Promise(r => setTimeout(r, 30)); });
            await act(async () => { clickKind(panel, '🟢 Offer'); });
            pickCategory(panel);
            fireEvent.change(within(panel).getByPlaceholderText('What do you need/offer?'), { target: { value: 'Spare jars' } });
            fireEvent.change(within(panel).getByPlaceholderText('Describe what you need/offer...'), { target: { value: 'A box of them' } });
            fireEvent.change(within(panel).getByPlaceholderText('Beans'), { target: { value: '3' } });
            await pickPhoto(panel);
            expect(within(panel).queryByTestId('composer-resumed'), 'a post begun now is not an unfinished one').toBeNull();
            return { view, create };
        }
        /** Back on the Map (a new page), and the composer opened by its + . */
        async function comeBack(identity = mockIdentity) {
            const again = render(<MapPage identity={identity} onNavigate={vi.fn()} />);
            await act(async () => { await new Promise(r => setTimeout(r, 30)); });
            await act(async () => { fireEvent.click(again.getByRole('button', { name: 'New Post' })); });
            const panel = await again.findByTestId('map-new-post-panel');
            await needFromChooser(panel);
            await act(async () => { await new Promise(r => setTimeout(r, 30)); });
            return { again, panel };
        }

        it('left at once (the page unmounts mid-word): the words, price and photo are in the composer again, under "Unfinished post"', async () => {
            const { view } = await startAnOffer();
            view.unmount();
            const { panel } = await comeBack();
            expect(within(panel).getByTestId('composer-resumed')).toHaveTextContent('Unfinished post');
            expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('Spare jars');
            expect(within(panel).getByPlaceholderText('Describe what you need/offer...')).toHaveValue('A box of them');
            expect(within(panel).getByPlaceholderText('Beans')).toHaveValue('3');
            expect(within(panel).getByAltText(/photo 1/i)).toBeInTheDocument();
            expect(within(panel).getByRole('button', { name: /Post Offer|Drop a pin/ })).toBeInTheDocument();
        });

        it('Start fresh empties the composer and lets the kept post go', async () => {
            const { view } = await startAnOffer();
            view.unmount();
            const { again, panel } = await comeBack();
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Start fresh' })); });
            expect(within(panel).queryByTestId('composer-resumed')).toBeNull();
            expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('');
            expect(within(panel).queryByAltText(/photo 1/i)).toBeNull();
            expect(localStorage.getItem('beanpool_composer_draft')).toBeNull();
            again.unmount();
            const { panel: third } = await comeBack();
            expect(within(third).queryByTestId('composer-resumed')).toBeNull();
            expect(within(third).getByPlaceholderText('What do you need/offer?')).toHaveValue('');
        });

        it('once it is posted nothing is kept; another account in this browser never sees it', async () => {
            const { view, create } = await startAnOffer();
            await act(async () => { await new Promise(r => setTimeout(r, 350)); });
            expect(localStorage.getItem('beanpool_composer_draft')).not.toBeNull();
            view.unmount();
            const other = { ...mockIdentity, publicKey: 'f'.repeat(64) };
            const { again: theirs, panel: theirPanel } = await comeBack(other as typeof mockIdentity);
            expect(within(theirPanel).queryByTestId('composer-resumed')).toBeNull();
            expect(within(theirPanel).getByPlaceholderText('What do you need/offer?')).toHaveValue('');
            theirs.unmount();
            const { panel } = await comeBack();
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
            const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
            const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
            await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
            await confirmPin();
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /^Post Offer/ })); });
            await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
            expect(create.mock.calls[0][0]).toEqual(expect.objectContaining({ type: 'offer', title: 'Spare jars', description: 'A box of them', price_c: 300 }));
            await act(async () => { await new Promise(r => setTimeout(r, 350)); });
            expect(localStorage.getItem('beanpool_composer_draft')).toBeNull();
        });

        // Review of #3435, item 2: the topic a Need was made from (Make this a Need) is kept with it, held as the page holds it:
        // from that draft to its post. Left with the composer open, it comes back with its topic; the composer closed (✕) or
        // Start fresh lets the topic go, as on the same page (draftTopicRef is one-shot), and the post goes up unlinked.
        it('a Need made from a forum topic keeps its topic while it waits: left open it is linked once it posts; closed or started fresh it is not', async () => {
            vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(false) as any);
            vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
            const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'n1' } } as any);
            const links: unknown[][] = [];
            forumLinks.link = async (...a) => { links.push(a); return {}; };
            const draft: ComposerDraft = { type: 'need', title: 'Seed swap ideas', description: 'Who has beans to swap?', category: null, credits: null, priceType: null, repeatable: false, cashAlsoNeeded: false, forumTopicId: 'ft-7' };
            for (const way of ['left open', 'closed', 'start fresh'] as const) {
                links.length = 0;
                create.mockClear();
                localStorage.removeItem('beanpool_composer_draft');
                let view: ReturnType<typeof render> | undefined;
                await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={draft} onNavigate={vi.fn()} />); });
                const first = await view!.findByTestId('map-new-post-panel');
                await needFromChooser(first);
                await act(async () => { await new Promise(r => setTimeout(r, 30)); });
                expect(within(first).getByPlaceholderText('What do you need/offer?'), way).toHaveValue('Seed swap ideas');
                if (way === 'closed') await act(async () => { fireEvent.click(within(first).getByRole('button', { name: 'Close new post' })); });
                view!.unmount();
                const navigate = vi.fn();
                const again = render(<MapPage identity={mockIdentity} onNavigate={navigate} />);
                await act(async () => { await new Promise(r => setTimeout(r, 30)); });
                await act(async () => { fireEvent.click(again.getByRole('button', { name: 'New Post' })); });
                const panel = await again.findByTestId('map-new-post-panel');
                await needFromChooser(panel);
                await act(async () => { await new Promise(r => setTimeout(r, 30)); });
                expect(within(panel).getByTestId('composer-resumed'), way).toHaveTextContent('Unfinished post');
                if (way === 'start fresh') {
                    await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Start fresh' })); });
                    fireEvent.change(within(panel).getByPlaceholderText('What do you need/offer?'), { target: { value: 'A ladder for Sunday' } });
                    fireEvent.change(within(panel).getByPlaceholderText('Describe what you need/offer...'), { target: { value: 'Two metres is plenty' } });
                }
                await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
                const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
                const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
                await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
                await confirmPin();
                const approx = within(panel).queryByRole('button', { name: 'Approximate (~100m)' });
                if (approx) await act(async () => { fireEvent.click(approx); });
                await pickPhoto(panel);
                pickCategoryIfNone(panel);
                await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Need' })); });
                await waitFor(() => expect(create, way).toHaveBeenCalledTimes(1));
                if (way === 'left open') {
                    await waitFor(() => expect(links, way).toEqual([['ft-7', 'listing', 'n1']]));
                    await waitFor(() => expect(navigate, way).toHaveBeenCalledWith('forum-topic', 'ft-7'));
                } else {
                    await waitFor(() => expect(navigate, way).toHaveBeenCalledWith('marketplace', 'deals_active'));
                    expect(links, way).toEqual([]);
                }
                again.unmount();
            }
            forumLinks.link = null;
        });

        it('every word and photo taken out: nothing is kept, and nothing comes back', async () => {
            const { view } = await startAnOffer();
            const panel = view.getByTestId('map-new-post-panel');
            await needFromChooser(panel);
            await act(async () => { await new Promise(r => setTimeout(r, 350)); });
            expect(localStorage.getItem('beanpool_composer_draft')).not.toBeNull();
            fireEvent.change(within(panel).getByPlaceholderText('What do you need/offer?'), { target: { value: '' } });
            fireEvent.change(within(panel).getByPlaceholderText('Describe what you need/offer...'), { target: { value: '' } });
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Remove photo' })); });
            expect(localStorage.getItem('beanpool_composer_draft')).toBeNull();
            view.unmount();
            const { panel: back } = await comeBack();
            expect(within(back).queryByTestId('composer-resumed')).toBeNull();
            expect(within(back).getByPlaceholderText('What do you need/offer?')).toHaveValue('');
        });

        // The phone's doors ask before a tool's or an idea's draft takes the place of an unfinished post (apps/native/tools/
        // doors.ts replaceUnfinishedPost), and an idea's draft the member has not changed gives way without asking.
        it('a door\'s draft over the kept post asks first: Cancel keeps the post, Go on puts the draft in; a draft left as it came gives way to the next', async () => {
            const { view } = await startAnOffer();
            view.unmount();
            const idea = (title: string) => ({ type: 'offer' as const, title, description: 'An idea', category: null, credits: null, priceType: null, repeatable: false, cashAlsoNeeded: false });
            const open = async (title: string) => {
                let v: ReturnType<typeof render> | undefined;
                await act(async () => { v = render(<MapPage identity={mockIdentity} openDraft={idea(title)} onNavigate={vi.fn()} />); });
                const panel = await v!.findByTestId('map-new-post-panel');
                await needFromChooser(panel);
                await act(async () => { await new Promise(r => setTimeout(r, 30)); });
                return { v: v!, panel };
            };
            // Cancel: the member's own post stays, as it was, under "Unfinished post".
            let { v, panel } = await open('A lift into town');
            expect(within(panel).getByTestId('composer-replace-ask')).toHaveTextContent('Replace your unfinished post?');
            expect(within(panel).getByTestId('composer-replace-ask')).toHaveTextContent('You have an unfinished post on the map. Going on replaces it.');
            expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('Spare jars');
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Cancel' })); });
            expect(within(panel).queryByTestId('composer-replace-ask')).toBeNull();
            expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('Spare jars');
            expect(within(panel).getByTestId('composer-resumed')).toBeInTheDocument();
            v.unmount();
            // Go on: the idea's draft in its place, kept now as the door put it.
            ({ v, panel } = await open('A lift into town'));
            await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Go on' })); });
            await act(async () => { await new Promise(r => setTimeout(r, 350)); });
            expect(within(panel).queryByTestId('composer-replace-ask')).toBeNull();
            expect(within(panel).queryByTestId('composer-resumed')).toBeNull();
            expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('A lift into town');
            expect(JSON.parse(localStorage.getItem('beanpool_composer_draft')!).post).toMatchObject({ title: 'A lift into town', door: true });
            v.unmount();
            // Untouched, it gives way to the next idea without asking.
            ({ v, panel } = await open('Help with the garden'));
            expect(within(panel).queryByTestId('composer-replace-ask')).toBeNull();
            expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('Help with the garden');
            // Once the member changes it, it is theirs: the next door asks again.
            fireEvent.change(within(panel).getByPlaceholderText('Describe what you need/offer...'), { target: { value: 'Weeding, Saturdays' } });
            await act(async () => { await new Promise(r => setTimeout(r, 350)); });
            expect(JSON.parse(localStorage.getItem('beanpool_composer_draft')!).post).toMatchObject({ title: 'Help with the garden', door: false });
            v.unmount();
            ({ panel } = await open('A lift into town'));
            expect(within(panel).getByTestId('composer-replace-ask')).toBeInTheDocument();
            expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('Help with the garden');
        });

        /*
         * Review of #3435, round 2 (both findings, one class): the kept post x every door that opens the composer (MapPage's
         * "THE KEPT POST AND THE DOORS"). Each door as App.tsx navigateToTab hands it to the page (:531-543: openNewPost with
         * its kind or group, cleared once handled), each kind of kept post.
         *  A. A door that asks for no kind or the kept post's own kind, and no group, puts it in the form, under "Unfinished
         *     post". Any other leaves it out of the form, kept as it was, and the next plain + brings it back. An event or a
         *     poll never takes its words.
         *  B. A Need from a forum topic is linked there once it posts, whichever door it came back by.
         * (C, the Offer from the ideas never linked: the Need door's forum-topic test above.)
         *  D (round 3, the director's call on phone-web parity): a door that asks for the other of Offer and Need asks as the
         *     phone does ("Unfinished post"): the form holds the kept post under the question; Continue keeps it.
         * Round 3's review: an event's Copy, its Edit and the calendar's Start an event are doors too. A Copy closed unused
         * left the event's words in the form, so the next + kept the kept post out and a Need or an Offer wrote them over it.
         */
        describe('the kept post x every door that opens the composer', () => {
            const KEY = 'beanpool_composer_draft';
            const base = { category: 'general', tags: [] as string[], freeTags: [] as string[], priceType: 'fixed', repeatable: false, cashAlsoNeeded: false, photos: [] as string[], focus: null, door: false, pin: null, audience: { scope: 'public' as const, groupId: '' } };
            const KEPT: Record<string, KeptPost | null> = {
                'an Offer': { ...base, type: 'offer', title: 'Spare jars', description: 'A box of them', credits: '3', topic: null },
                'a Need': { ...base, type: 'need', title: 'Help moving a couch', description: 'Saturday morning', credits: '5', topic: null },
                'a Need from a forum topic': { ...base, type: 'need', title: 'Seed swap ideas', description: 'Who has beans to swap?', credits: '', topic: 'ft-7' },
                'nothing': null,
            };
            type Door = { name: string; tab?: string; kind?: 'offer' | 'need' | 'event' | 'poll'; group?: string; copy?: true; edit?: true; calendar?: true };
            // The event a Copy or an Edit opens: the host's view (its going list), ending in 2030, so it can still be edited.
            const eventStart = new Date(2030, 8, 28, 9, 0);
            const EVENT: any = {
                id: 'ev-door', type: 'event', category: 'community', title: 'Working bee at the hall', description: 'Clearing the back garden',
                price_c: 0, priceType: 'fixed', authorPublicKey: mockIdentity.publicKey, authorCallsign: 'Me', createdAt: '2026-09-01T00:00:00.000Z',
                active: true, status: 'active', repeatable: false, lat: -28.55, lng: 153.5, eventStartAt: eventStart.toISOString(),
                eventEndAt: new Date(eventStart.getTime() + 3 * 3600_000).toISOString(), eventPlaceName: 'The hall', eventPrivateNote: 'Side gate',
                eventState: 'scheduled', audienceScope: 'public', eventRsvps: [],
            };
            const DOORS: Door[] = [
                { name: "the Map's own New Post (+)" },
                { name: "map-post (the Market's + ADD POST, Home's first post and first Offer)", tab: 'map-post' },
                { name: "map-post-need (Home's first Need)", tab: 'map-post-need', kind: 'need' },
                { name: "map-post-offer (the ideas' Something else)", tab: 'map-post-offer', kind: 'offer' },
                { name: "map-post-event (the Market's New event)", tab: 'map-post-event', kind: 'event' },
                { name: "map-post-poll (the Market's New poll)", tab: 'map-post-poll', kind: 'poll' },
                // MarketplacePage's onPostOffer: closeDeals, then map-post-offer; the same props reach the page.
                { name: "a bill's Post an Offer (map-post-offer)", tab: 'map-post-offer', kind: 'offer' },
                { name: "a group's post here (map-post with the group)", tab: 'map-post', group: 'g1' },
                { name: "an event's Copy to a new date", kind: 'event', copy: true },
                { name: "an event's Edit", kind: 'event', edit: true },
                { name: "the calendar's Start an event", kind: 'event', calendar: true },
            ];
            const TYPE_BUTTON = { offer: '🟢 Offer', need: '🟠 Need', poll: '🗳️ Poll', event: 'Event' } as const;
            function AppDoor({ door, onNavigate }: { door: Door; onNavigate: (tab: string, id?: string) => void }) {
                const [open, setOpen] = React.useState(!!door.tab);
                return (
                    <MapPage identity={mockIdentity} onNavigate={onNavigate} openNewPost={open} initialPostType={open ? door.kind : undefined}
                        initialGroupId={open ? door.group : undefined} onOpenNewPostHandled={() => setOpen(false)}
                        copyEventPostId={door.copy ? EVENT.id : undefined} onCopyEventHandled={() => {}}
                        editEventPostId={door.edit ? EVENT.id : undefined} onEditEventHandled={() => {}} />
                );
            }
            /** The door, as the member meets it: App's tab, a Copy or an Edit as the page mounts, the calendar's link, or the +. */
            async function throughDoor(door: Door, navigate: (tab: string, id?: string) => void) {
                vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) => (filter?.id === EVENT.id ? [EVENT] : []) as any);
                let view: ReturnType<typeof render> | undefined;
                await act(async () => { view = render(<AppDoor door={door} onNavigate={navigate} />); });
                await act(async () => { await new Promise(r => setTimeout(r, 30)); });
                if (door.calendar) {
                    await act(async () => { fireEvent.click(view!.getByTestId('map-calendar-button')); });
                    await act(async () => { fireEvent.click(view!.getByTestId('calendar-start-one-link')); });
                } else if (!door.tab && !door.copy && !door.edit) {
                    await act(async () => { fireEvent.click(view!.getByRole('button', { name: 'New Post' })); });
                }
                const panel = await view!.findByTestId('map-new-post-panel');
                await needFromChooser(panel);
                await act(async () => { await new Promise(r => setTimeout(r, 30)); });
                if (door.copy || door.edit) expect(within(panel).getByLabelText(/What's happening/i), 'the event is in the form').toHaveValue(EVENT.title);
                return { view: view!, panel };
            }
            const ASKS = (door: Door, kept: KeptPost | null): boolean =>
                !!kept && !door.group && (door.kind === 'offer' || door.kind === 'need') && door.kind !== kept.type;
            const keptNow = () => { const raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw).post : null; };
            const CASES = DOORS.flatMap((door) => Object.entries(KEPT).map(([keptName, kept]) => [door.name, keptName, door, kept] as const));
            it.each(CASES)('%s x kept: %s', async (_door, _kept, door, kept) => {
                vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(false) as any);
                vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
                const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'n1' } } as any);
                const links: unknown[][] = [];
                forumLinks.link = async (...a) => { links.push(a); return {}; };
                if (kept) keepComposerPost(mockIdentity.publicKey, kept);
                const before = keptNow();
                const navigate = vi.fn();
                const { view, panel } = await throughDoor(door, navigate);
                const asks = ASKS(door, kept);
                const takes = !!kept && !door.group && (!door.kind || door.kind === kept.type);
                if (door.kind && !asks && !door.edit) expect(within(panel).getByRole('button', { name: TYPE_BUTTON[door.kind] }), "the door's own kind").toHaveAttribute('aria-pressed', 'true');
                if (asks) {
                    // D: the phone's question, over the kept post on its own kind; Continue keeps it as it is.
                    const ask = within(panel).getByTestId('composer-kind-ask');
                    expect(ask).toHaveTextContent('Unfinished post');
                    expect(ask).toHaveTextContent('You started a post earlier. Continue it, or start fresh?');
                    expect(within(panel).getByRole('button', { name: TYPE_BUTTON[kept!.type] })).toHaveAttribute('aria-pressed', 'true');
                    expect(within(panel).getByRole('button', { name: TYPE_BUTTON[door.kind!] })).toHaveAttribute('aria-pressed', 'false');
                    expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue(kept!.title);
                    expect(within(panel).queryByTestId('composer-resumed'), 'one question at a time').toBeNull();
                    await act(async () => { fireEvent.click(within(ask).getByRole('button', { name: 'Continue' })); });
                } else {
                    expect(within(panel).queryByTestId('composer-kind-ask'), 'no question here').toBeNull();
                }
                if (takes || asks) {
                    expect(within(panel).getByRole('button', { name: TYPE_BUTTON[kept!.type] })).toHaveAttribute('aria-pressed', 'true');
                    expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue(kept!.title);
                    expect(within(panel).getByPlaceholderText('Describe what you need/offer...')).toHaveValue(kept!.description);
                    expect(within(panel).getByTestId('composer-resumed')).toHaveTextContent('Unfinished post');
                } else {
                    expect(within(panel).queryByTestId('composer-resumed')).toBeNull();
                    if (kept) {
                        expect(within(panel).queryByDisplayValue(kept.title), 'its words stay out of the form').toBeNull();
                        expect(within(panel).queryByDisplayValue(kept.description), 'its words stay out of the form').toBeNull();
                    }
                }
                // The kept post afterwards: as it was where the door left it out; written again as it stands where it went in.
                await act(async () => { await new Promise(r => setTimeout(r, 350)); });
                if (!kept) expect(keptNow()).toBeNull();
                else if (!takes && !asks) expect(keptNow(), 'left out: unchanged').toEqual(before);
                else expect(keptNow()).toEqual(expect.objectContaining({ type: kept.type, title: kept.title, description: kept.description, credits: kept.credits, topic: kept.topic }));
                let form = panel;
                if (kept && !takes && !asks) {
                    // Closed unused, it is still as it was (its topic too); the next plain + brings it back.
                    await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Close new post' })); });
                    expect(keptNow(), 'closed unused: unchanged').toEqual(before);
                    await act(async () => { fireEvent.click(view!.getByRole('button', { name: 'New Post' })); });
                    form = await view!.findByTestId('map-new-post-panel');
                    await needFromChooser(form);
                    await act(async () => { await new Promise(r => setTimeout(r, 30)); });
                    expect(within(form).getByTestId('composer-resumed')).toHaveTextContent('Unfinished post');
                    expect(within(form).getByRole('button', { name: TYPE_BUTTON[kept.type] })).toHaveAttribute('aria-pressed', 'true');
                    expect(within(form).getByPlaceholderText('What do you need/offer?')).toHaveValue(kept.title);
                    expect(within(form).getByPlaceholderText('Describe what you need/offer...')).toHaveValue(kept.description);
                    // And nothing of the door's (a Copy's or an Edit's event) is written over it.
                    await act(async () => { await new Promise(r => setTimeout(r, 350)); });
                    expect(keptNow()).toEqual(expect.objectContaining({ type: kept.type, title: kept.title, description: kept.description, topic: kept.topic }));
                }
                if (kept?.topic) {
                    // B: the Need from the topic, posted, is linked there and the member is back on the topic.
                    await act(async () => { fireEvent.click(within(form).getByRole('button', { name: /Drop a pin/ })); });
                    const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
                    const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
                    await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
                    await confirmPin();
                    const approx = within(form).queryByRole('button', { name: 'Approximate (~100m)' });
                    if (approx) await act(async () => { fireEvent.click(approx); });
                    await pickPhoto(form);
                    await act(async () => { fireEvent.click(within(form).getByRole('button', { name: 'Post Need' })); });
                    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
                    expect(create.mock.calls[0][0]).toEqual(expect.objectContaining({ type: 'need', title: kept.title }));
                    await waitFor(() => expect(links).toEqual([['ft-7', 'listing', 'n1']]));
                    await waitFor(() => expect(navigate).toHaveBeenCalledWith('forum-topic', 'ft-7'));
                }
                forumLinks.link = null;
            });

            // Over a kept post, a group's post is never the kept one: typing (and posting) in a group's form leaves the kept Need as
            // it was.
            it("a group's post typed over a kept Need leaves the Need kept", async () => {
                vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(false) as any);
                vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
                keepComposerPost(mockIdentity.publicKey, KEPT['a Need']!);
                const before = keptNow();
                const group = DOORS.find(d => d.group)!;
                const { panel } = await throughDoor(group, vi.fn());
                fireEvent.change(within(panel).getByPlaceholderText('What do you need/offer?'), { target: { value: 'Jars for the group' } });
                await act(async () => { await new Promise(r => setTimeout(r, 350)); });
                expect(keptNow(), 'the group post is not kept over the Need').toEqual(before);
                // Closed, the Need is still the kept post (the group's words were the member's own, for the group only).
                await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Close new post' })); });
                await act(async () => { await new Promise(r => setTimeout(r, 350)); });
                expect(keptNow(), 'closed: the Need still kept').toEqual(before);
            });

            // The same rule on a page already open (a door can fire with the Map up: the ideas' Something else is map-post-offer).
            it('on a page already open: left out by an event, a kept Offer is asked about at a Need door (closed unanswered, it waits as it was) and comes back for an Offer door', async () => {
                vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(false) as any);
                vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
                keepComposerPost(mockIdentity.publicKey, KEPT['an Offer']!);
                const before = keptNow();
                let openDoor: (kind: 'offer' | 'need' | 'event') => void = () => {};
                function OpenPage() {
                    const [kind, setKind] = React.useState<'offer' | 'need' | 'event' | null>('event');
                    openDoor = setKind;
                    return <MapPage identity={mockIdentity} onNavigate={vi.fn()} openNewPost={!!kind} initialPostType={kind ?? undefined} onOpenNewPostHandled={() => setKind(null)} />;
                }
                let view: ReturnType<typeof render> | undefined;
                await act(async () => { view = render(<OpenPage />); });
                const through = async (kind: 'offer' | 'need' | null) => {
                    if (kind) await act(async () => { openDoor(kind); });
                    const panel = await view!.findByTestId('map-new-post-panel');
                    await needFromChooser(panel);
                    await act(async () => { await new Promise(r => setTimeout(r, 30)); });
                    return panel;
                };
                let panel = await through(null);
                expect(within(panel).getByRole('button', { name: 'Event' })).toHaveAttribute('aria-pressed', 'true');
                expect(within(panel).queryByDisplayValue('Spare jars')).toBeNull();
                await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Close new post' })); });
                expect(keptNow(), 'left out: unchanged').toEqual(before);
                // D (round 3): the Need door asks, the Offer in the form under the question, as the phone's "Unfinished post".
                panel = await through('need');
                expect(within(panel).getByTestId('composer-kind-ask')).toHaveTextContent('You started a post earlier. Continue it, or start fresh?');
                expect(within(panel).getByRole('button', { name: '🟢 Offer' })).toHaveAttribute('aria-pressed', 'true');
                expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('Spare jars');
                expect(within(panel).queryByTestId('composer-resumed')).toBeNull();
                await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Close new post' })); });
                await act(async () => { await new Promise(r => setTimeout(r, 350)); });
                expect(keptNow(), 'asked and closed unanswered: still the Offer').toEqual(expect.objectContaining({ type: 'offer', title: 'Spare jars', description: 'A box of them', credits: '3', topic: null }));
                panel = await through('offer');
                expect(within(panel).getByRole('button', { name: '🟢 Offer' })).toHaveAttribute('aria-pressed', 'true');
                expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('Spare jars');
                expect(within(panel).getByTestId('composer-resumed')).toHaveTextContent('Unfinished post');
            });

            /*
             * D, the other answers (round 3, the director's call): each door that asks for a kind x a kept post of the other
             * kind (Continue is in the table above). Start fresh honours the door's kind, and only then does the kept post go.
             * Typed into before a choice, it is still the kept post (its kind, its topic); closed with the question open, it
             * waits as it was typed, and the next + brings it back. Nothing the member didn't choose drops it.
             */
            const ASK_CASES = DOORS.flatMap((door) => Object.entries(KEPT).flatMap(([keptName, kept]) => (ASKS(door, kept)
                ? (['Start fresh', 'typed into first, then closed'] as const).map((answer) => [door.name, keptName, answer, door, kept as KeptPost] as const)
                : [])));
            it.each(ASK_CASES)('%s x kept: %s, %s', async (_door, _kept, answer, door, kept) => {
                vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(false) as any);
                vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
                keepComposerPost(mockIdentity.publicKey, kept);
                const { view, panel } = await throughDoor(door, vi.fn());
                const ask = within(panel).getByTestId('composer-kind-ask');
                const title = () => within(panel).getByPlaceholderText('What do you need/offer?');
                const words = () => within(panel).getByPlaceholderText('Describe what you need/offer...');
                await act(async () => { await new Promise(r => setTimeout(r, 350)); });
                expect(keptNow(), 'asked: still kept').toEqual(expect.objectContaining({ type: kept.type, title: kept.title, description: kept.description, topic: kept.topic }));
                if (answer === 'Start fresh') {
                    await act(async () => { fireEvent.click(within(ask).getByRole('button', { name: 'Start fresh' })); });
                    expect(within(panel).queryByTestId('composer-kind-ask')).toBeNull();
                    expect(within(panel).queryByTestId('composer-resumed')).toBeNull();
                    expect(within(panel).getByRole('button', { name: TYPE_BUTTON[door.kind!] }), "the door's kind").toHaveAttribute('aria-pressed', 'true');
                    expect(title()).toHaveValue('');
                    expect(words()).toHaveValue('');
                    expect(keptNow(), 'only now does it go').toBeNull();
                    // What they write now is the one kept post, of the door's kind, linked to no topic.
                    fireEvent.change(title(), { target: { value: 'Fresh words' } });
                    await act(async () => { await new Promise(r => setTimeout(r, 350)); });
                    expect(keptNow()).toEqual(expect.objectContaining({ type: door.kind, title: 'Fresh words', topic: null }));
                } else {
                    const typed = `${kept.description}, and more`;
                    fireEvent.change(words(), { target: { value: typed } });
                    await act(async () => { await new Promise(r => setTimeout(r, 350)); });
                    expect(keptNow(), 'typed into before a choice: still the kept post').toEqual(expect.objectContaining({ type: kept.type, title: kept.title, description: typed, topic: kept.topic }));
                    expect(within(panel).getByTestId('composer-kind-ask'), 'the question waits for an answer').toBeInTheDocument();
                    await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Close new post' })); });
                    await act(async () => { await new Promise(r => setTimeout(r, 350)); });
                    expect(keptNow(), 'closed unanswered: as it was typed').toEqual(expect.objectContaining({ type: kept.type, title: kept.title, description: typed, topic: kept.topic }));
                    await act(async () => { fireEvent.click(view.getByRole('button', { name: 'New Post' })); });
                    const form = await view.findByTestId('map-new-post-panel');
                    await needFromChooser(form);
                    await act(async () => { await new Promise(r => setTimeout(r, 30)); });
                    expect(within(form).getByTestId('composer-resumed')).toHaveTextContent('Unfinished post');
                    expect(within(form).queryByTestId('composer-kind-ask')).toBeNull();
                    expect(within(form).getByRole('button', { name: TYPE_BUTTON[kept.type] })).toHaveAttribute('aria-pressed', 'true');
                    expect(within(form).getByPlaceholderText('Describe what you need/offer...')).toHaveValue(typed);
                    await act(async () => { await new Promise(r => setTimeout(r, 350)); });
                    expect(keptNow()).toEqual(expect.objectContaining({ type: kept.type, description: typed, topic: kept.topic }));
                }
            });

            // Review of #3438 (the deciding review, MapPage.tsx:555): Start fresh lets the kept post's pin go with its words, as the
            // ✕ takes the pin off and the phone's Start fresh does (new-listing resetNewPost). Each Start fresh: the resumed banner's
            // (the Map's own +, kept a Need) and the door question's (Home's first Need, kept an Offer). The Need door's blank Offer
            // keeps the pin (the Need door test above): there it is the member's place.
            const KEPT_PIN = { lat: -28.554, lng: 153.503, approximate: true };
            const previewPins = () => mockCreatedMarkers.filter((m) => m.opts?.className === 'custom-preview-pin');
            it.each([
                ["the resumed banner's Start fresh", DOORS[0], 'a Need', 'composer-resumed'],
                ["the door question's Start fresh", DOORS.find((d) => d.tab === 'map-post-need')!, 'an Offer', 'composer-kind-ask'],
            ] as const)("%s takes the kept post's pin off with it", async (_name, door, keptName, where) => {
                vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(false) as any);
                vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
                keepComposerPost(mockIdentity.publicKey, { ...KEPT[keptName]!, pin: KEPT_PIN });
                const { panel } = await throughDoor(door, vi.fn());
                // The kept post came back with its pin: in the form and drawn on the map.
                expect(within(panel).getByText('✓ Location set')).toBeInTheDocument();
                const drawn = previewPins().filter((m) => m.coords[0] === KEPT_PIN.lat && m.coords[1] === KEPT_PIN.lng);
                expect(drawn.length, 'the kept pin is drawn on the map').toBeGreaterThan(0);
                await act(async () => { fireEvent.click(within(within(panel).getByTestId(where)).getByRole('button', { name: 'Start fresh' })); });
                expect(within(panel).queryByText('✓ Location set'), 'no pin in the form').toBeNull();
                expect(within(panel).getAllByRole('button', { name: /Drop a pin/ }).length, 'it asks for a pin again').toBeGreaterThan(0);
                expect(previewPins().filter((m) => !(m as any).remove.mock.calls.length), 'no preview pin left on the map').toEqual([]);
                // What they write now is kept with no pin.
                fireEvent.change(within(panel).getByPlaceholderText('What do you need/offer?'), { target: { value: 'Fresh words' } });
                await act(async () => { await new Promise(r => setTimeout(r, 350)); });
                expect(keptNow()).toEqual(expect.objectContaining({ title: 'Fresh words', pin: null }));
                expect(within(panel).queryByText('✓ Location set')).toBeNull();
                expect(previewPins().filter((m) => !(m as any).remove.mock.calls.length), 'none drawn again').toEqual([]);
            });
            // The same class: a door that leaves the kept post out of the form (A: an event, a poll, a group, the calendar) leaves
            // its words out. A poll or a group's post leaves its pin out too (the phone's poll never inherits a pin, compose-options
            // composeCarriesPin); an event door keeps the pin in the form and drawn, as the phone's event opens on the saved draft's
            // pin (new-listing resolveDroppedPin) and the form's own Event tab does (review of #3438 round 2, MapPage.tsx:590).
            // The kept post waits with its pin, and the next + brings both back. (A Copy or an Edit puts its event's own pin in.)
            it.each(DOORS.filter((d) => (d.group || d.kind === 'event' || d.kind === 'poll') && !d.copy && !d.edit).map((d) => [d.name, d] as const))(
                "%s x a pinned kept Offer: its words stay out; its pin goes with an event and stays out of a poll or group", async (_name, door) => {
                    vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(false) as any);
                    vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
                    keepComposerPost(mockIdentity.publicKey, { ...KEPT['an Offer']!, pin: KEPT_PIN });
                    const before = keptNow();
                    const { view, panel } = await throughDoor(door, vi.fn());
                    expect(within(panel).queryByDisplayValue('Spare jars'), 'its words stay out').toBeNull();
                    if (door.kind === 'event' && !door.group) {
                        expect(within(panel).getByText('✓ Location set'), 'an event keeps the kept pin').toBeInTheDocument();
                        expect(previewPins().some((m) => m.coords[0] === KEPT_PIN.lat && m.coords[1] === KEPT_PIN.lng && !(m as any).remove.mock.calls.length),
                            'drawn on the map').toBe(true);
                    } else {
                        expect(within(panel).queryByText('✓ Location set'), 'its pin stays out').toBeNull();
                        expect(previewPins().filter((m) => !(m as any).remove.mock.calls.length), 'no pin on the map').toEqual([]);
                    }
                    await act(async () => { await new Promise(r => setTimeout(r, 350)); });
                    expect(keptNow(), 'left out: unchanged, its pin too').toEqual(before);
                    await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Close new post' })); });
                    await act(async () => { fireEvent.click(view.getByRole('button', { name: 'New Post' })); });
                    const form = await view.findByTestId('map-new-post-panel');
                    await needFromChooser(form);
                    await act(async () => { await new Promise(r => setTimeout(r, 30)); });
                    expect(within(form).getByPlaceholderText('What do you need/offer?')).toHaveValue('Spare jars');
                    expect(within(form).getByText('✓ Location set'), 'back with its pin').toBeInTheDocument();
                    expect(previewPins().some((m) => m.coords[0] === KEPT_PIN.lat && m.coords[1] === KEPT_PIN.lng && !(m as any).remove.mock.calls.length),
                        'drawn on the map again').toBe(true);
                });

            // A Copy or an Edit brings its event's own place, or none: an online event (no pin) never shows the kept post's pin.
            it.each(DOORS.filter((d) => d.copy || d.edit).map((d) => [d.name, d] as const))(
                '%s of an event with no place x a pinned kept Offer: no pin in the form or on the map', async (_name, door) => {
                    vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(false) as any);
                    vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
                    keepComposerPost(mockIdentity.publicKey, { ...KEPT['an Offer']!, pin: KEPT_PIN });
                    const before = keptNow();
                    const { lat, lng } = EVENT; EVENT.lat = null; EVENT.lng = null;
                    try {
                        const { panel } = await throughDoor(door, vi.fn());
                        expect(within(panel).queryByText('✓ Location set'), 'no place in the form').toBeNull();
                        expect(previewPins().filter((m) => !(m as any).remove.mock.calls.length), 'no pin left on the map').toEqual([]);
                        await act(async () => { await new Promise(r => setTimeout(r, 350)); });
                        expect(keptNow(), 'the kept Offer waits with its pin').toEqual(before);
                    } finally { EVENT.lat = lat; EVENT.lng = lng; }
                });

            // D for the form's own Offer and Need buttons, over a blank form a door left the kept post out of: they are doors
            // that ask for a kind. A Copy's words are the event's, not the member's: they never keep the kept post out.
            const eventDoor = DOORS.find((d) => d.tab === 'map-post-event')!;
            const copyDoor = DOORS.find((d) => d.copy)!;
            it.each([
                ['an event door, kept an Offer, then Need: asks over the Offer', eventDoor, 'an Offer', 'need'],
                ['an event door, kept a Need, then Need: the Need comes back', eventDoor, 'a Need', 'need'],
                ["a Copy, kept a Need from a forum topic, then Need: the Need comes back, not the event's words", copyDoor, 'a Need from a forum topic', 'need'],
                ['a Copy, kept a Need, then Offer: asks over the Need', copyDoor, 'a Need', 'offer'],
            ] as const)('%s', async (_name, door, keptName, pick) => {
                vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(false) as any);
                vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
                const kept = KEPT[keptName]!;
                keepComposerPost(mockIdentity.publicKey, kept);
                const { panel } = await throughDoor(door, vi.fn());
                expect(within(panel).queryByDisplayValue(kept.title)).toBeNull();
                await act(async () => { clickKind(panel, TYPE_BUTTON[pick]); });
                await act(async () => { await new Promise(r => setTimeout(r, 30)); });
                expect(within(panel).getByRole('button', { name: TYPE_BUTTON[kept.type] })).toHaveAttribute('aria-pressed', 'true');
                expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue(kept.title);
                expect(within(panel).getByPlaceholderText('Describe what you need/offer...')).toHaveValue(kept.description);
                if (pick !== kept.type) {
                    expect(within(panel).getByTestId('composer-kind-ask')).toHaveTextContent('Unfinished post');
                    expect(within(panel).queryByTestId('composer-resumed')).toBeNull();
                } else {
                    expect(within(panel).queryByTestId('composer-kind-ask')).toBeNull();
                    expect(within(panel).getByTestId('composer-resumed')).toHaveTextContent('Unfinished post');
                }
                await act(async () => { await new Promise(r => setTimeout(r, 350)); });
                expect(keptNow()).toEqual(expect.objectContaining({ type: kept.type, title: kept.title, description: kept.description, topic: kept.topic }));
            });
        });
    });

    it('Beans on: a Need with a price and no photo stays disabled until a photo is added', async () => {
        const { panel, create } = await fillNeed(true, false);
        expect(within(panel).getByText(/0\/5 photos/)).toHaveTextContent('(at least 1 required)');
        const send = within(panel).getByRole('button', { name: 'Add a photo' });
        expect(send).toHaveAttribute('aria-disabled', 'true');
        await act(async () => { fireEvent.click(send); });
        expect(create).not.toHaveBeenCalled();

        await pickPhoto(panel);
        const postButton = within(panel).getByRole('button', { name: 'Post Need' });
        expect(postButton).toBeEnabled();
        await act(async () => { fireEvent.click(postButton); });
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    });
});

/*
 * The post form opened from another tab (review #1936 N1): the Market's "+", Home's first steps or a group's "post
 * here" mount the map with openNewPost, and App clears it at once. The photo rule must come from the node's info, which
 * has not reached this first render yet; a member with no photo on the global node gets the form, not the photo gate.
 */
describe('the post form opened from another tab (review #1936 N1)', () => {
    const info = (beans: boolean) => ({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: beans ? 'local' : 'global', features: beans ? { beans } : { openJoin: true, guestListingsOnly: true, beans, showcase: true } });
    const gate = /likes to know who they're dealing with/;

    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        resetSavedMapView();
        resetCommunityInfoOnce();
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([] as any);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    });

    /** As App mounts it from another tab: openNewPost, cleared as soon as the map says it has it. A member with no photo. */
    async function openFromAnotherTab(beans: boolean) {
        vi.mocked(getProfileStatus).mockResolvedValueOnce({ complete: false, missingName: false, missingAvatar: true });
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info(beans) as any);
        function Host() {
            const [open, setOpen] = React.useState(true);
            return <MapPage identity={mockIdentity} openNewPost={open} onOpenNewPostHandled={() => setOpen(false)} />;
        }
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<Host />); });
        return view!;
    }

    it('Beans off (global): the form opens for a member with no photo, with no photo gate', async () => {
        const view = await openFromAnotherTab(false);
        expect(await view.findByTestId('map-new-post-panel')).toBeInTheDocument();
        expect(view.queryByText(gate)).toBeNull();
    });

    it('Beans on: the same member is asked for a photo first, and the form stays shut', async () => {
        const view = await openFromAnotherTab(true);
        expect(await view.findByText(gate)).toBeInTheDocument();
        expect(view.queryByTestId('map-new-post-panel')).toBeNull();
    });
});

// Where anyone can join in a minute (features.openMembership, the global node), a new pin starts Approximate, rounded to
// about 100 m, and the member can still choose the exact spot (DESIGN-global-member-privacy-fable.md, director amendment 1
// item 3; #1965). A local node: as before, the spot itself.
describe('MapPage: a new pin starts Approximate where anyone can join', () => {
    const OPEN_INFO = { memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'global', features: { openJoin: true, guestListingsOnly: true, beans: false, openMembership: true } };
    const LOCAL_INFO = { memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local', features: { openJoin: false, guestListingsOnly: false, beans: true } };
    const TAP = { lat: -28.55437, lng: 153.50261 };

    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        resetSavedMapView();
        resetCommunityInfoOnce();
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([] as any);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    });
    afterEach(() => resetCommunityInfoOnce());

    const open = async (info: unknown) => {
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost onNavigate={vi.fn()} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        return panel;
    };
    const tapPin = async (panel: HTMLElement) => {
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
        const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
        const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
        await act(async () => { clicks.forEach((h: any) => h({ latlng: TAP })); });
        await confirmPin();
    };
    const fillNeed = async (panel: HTMLElement) => {
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Need$/ })); });
        pickCategory(panel);
        fireEvent.change(within(panel).getByPlaceholderText('What do you need/offer?'), { target: { value: 'A ladder for a day' } });
        fireEvent.change(within(panel).getByPlaceholderText('Describe what you need/offer...'), { target: { value: 'To clear the gutters' } });
        // The price field, where this render shows one (the node's Beans switch arrives with its info).
        const price = within(panel).queryByPlaceholderText('Beans');
        if (price) fireEvent.change(price, { target: { value: '5' } });
        await pickPhoto(panel);
    };

    it('a listing: the pin is sent to about 100 m, and the member can choose the exact spot', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'need-new' } } as any);
        const panel = await open(OPEN_INFO);
        await fillNeed(panel);
        await tapPin(panel);
        const precision = within(panel).getByTestId('listing-pin-precision');
        expect(precision).toHaveTextContent('Saved to about 100 m. Other members see about 1 km.');
        await act(async () => { fireEvent.click(within(precision).getByRole('button', { name: 'Use the exact spot' })); });
        expect(precision).toHaveTextContent('Saved at the exact spot. Other members see about 1 km.');
        await act(async () => { fireEvent.click(within(precision).getByRole('button', { name: 'Approximate (~100m)' })); });
        expect(precision).toHaveTextContent('Saved to about 100 m.');
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Need' })); });
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
        expect(create.mock.calls[0][0]).toMatchObject({ type: 'need', lat: -28.554, lng: 153.503 });
    });

    it('a listing posted at the exact spot when the member chooses it', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'need-new' } } as any);
        const panel = await open(OPEN_INFO);
        await fillNeed(panel);
        await tapPin(panel);
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Use the exact spot' })); });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Need' })); });
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
        expect(create.mock.calls[0][0]).toMatchObject({ lat: -28.5544, lng: 153.5026 });
    });

    it('an event: Approximate is on from the first tap, and Use the exact spot takes it back', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'ev-new' } } as any);
        const panel = await open(OPEN_INFO);
        await act(async () => { clickKind(panel, 'Event'); });
        fireEvent.change(within(panel).getByLabelText("What's happening"), { target: { value: 'Working bee' } });
        fireEvent.change(within(panel).getByLabelText('Starts'), { target: { value: '2030-09-28T09:00' } });
        fireEvent.change(within(panel).getByLabelText('Place name'), { target: { value: 'Bindarrabi Hall' } });
        await pickPhoto(panel);
        await tapPin(panel);
        expect(within(panel).getByRole('button', { name: 'Approximate (~100m)' })).toHaveAttribute('aria-pressed', 'true');
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Use the exact spot' })); });
        expect(within(panel).getByRole('button', { name: 'Approximate (~100m)' })).toHaveAttribute('aria-pressed', 'false');
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Approximate (~100m)' })); });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Create Event' })); });
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
        expect(create.mock.calls[0][0]).toMatchObject({ type: 'event', lat: -28.554, lng: 153.503 });
    });

    // The walk of 6 Dec 2026: a Need that came back from the kept post asked for "My location" again. The kept post keeps the
    // pin now, as the phone's draft keeps postLat and postLng, at the precision the member chose: rounded where they left it
    // Approximate, and never the exact spot behind it.
    it('the post kept in this browser holds its pin at the precision the member chose, never the exact spot behind it', async () => {
        const panel = await open(OPEN_INFO);
        await fillNeed(panel);
        await tapPin(panel);
        const kept = async () => {
            await act(async () => { await new Promise(r => setTimeout(r, 350)); });
            return JSON.parse(localStorage.getItem('beanpool_composer_draft')!).post;
        };
        const rounded = await kept();
        expect(rounded.pin).toEqual({ lat: -28.554, lng: 153.503, approximate: true });
        expect(JSON.stringify(rounded), 'the exact spot is nowhere in the kept post').not.toMatch(/28\.5544|153\.5026/);
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Use the exact spot' })); });
        expect((await kept()).pin).toEqual({ lat: -28.5544, lng: 153.5026, approximate: false });
        // Closed with its ✕, the words stay kept, and their pin with them as it was chosen (it went with the ✕ until 29 Dec 2026).
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Close new post' })); });
        const closed = JSON.parse(localStorage.getItem('beanpool_composer_draft')!).post;
        expect(closed).toMatchObject({ type: 'need', title: 'A ladder for a day', pin: { lat: -28.5544, lng: 153.5026, approximate: false } });
    });

    it('a local node: the pin is the spot, with no new control, as before', async () => {
        const panel = await open(LOCAL_INFO);
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Offer$/ })); });
        await tapPin(panel);
        expect(within(panel).queryByTestId('listing-pin-precision')).toBeNull();
        expect(within(panel).queryByRole('button', { name: 'Use the exact spot' })).toBeNull();
        await act(async () => { clickKind(panel, 'Event'); });
        await tapPin(panel);
        expect(within(panel).getByRole('button', { name: 'Approximate (~100m)' })).toHaveAttribute('aria-pressed', 'false');
    });
});

describe('Event times in the form (DESIGN-event-times §3, slice 2)', () => {
    const savedTz = process.env.TZ;
    const LAGOS = { tz: 'Africa/Lagos', label: 'Lagos time', offsetMinutes: 60 };
    const ACCRA = { tz: 'Africa/Accra', label: 'Accra time', offsetMinutes: 0 };
    const SYDNEY = { tz: 'Australia/Sydney', label: 'Sydney time', offsetMinutes: 660 };

    beforeEach(() => {
        // The host's device is in Sydney.
        process.env.TZ = 'Australia/Sydney';
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([] as any);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getEventZones').mockResolvedValue({ zones: [SYDNEY, LAGOS, ACCRA] });
        // A node that carries online events (features.onlineEvents, review of #1952 finding 5).
        resetCommunityInfoOnce();
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue({ profile: 'local', features: { beans: true, onlineEvents: true } } as any);
    });
    afterEach(() => { if (savedTz === undefined) delete process.env.TZ; else process.env.TZ = savedTz; });

    async function openEventForm() {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost onNavigate={vi.fn()} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { clickKind(panel, 'Event'); });
        fireEvent.change(within(panel).getByLabelText("What's happening"), { target: { value: 'Working bee' } });
        fireEvent.change(within(panel).getByLabelText('Starts'), { target: { value: '2030-10-19T20:50' } });
        await pickPhoto(panel);
        return panel;
    }

    async function dropPin(panel: HTMLElement, lat: number, lng: number) {
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
        const mapResults = vi.mocked(L.map).mock.results;
        const map = mapResults[mapResults.length - 1].value as any;
        const clickHandlers = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
        await act(async () => { clickHandlers.forEach((h: any) => h({ latlng: { lat, lng } })); });
        await confirmPin();
    }

    it('in person, a pin in another zone: the line names it, and the typed clock goes with that zone', async () => {
        const zoneOf = vi.spyOn(api, 'getEventZone').mockResolvedValue(LAGOS);
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'ev-new' } } as any);
        const panel = await openEventForm();
        expect(within(panel).queryByTestId('event-zone-line')).toBeNull();
        await dropPin(panel, 6.5244, 3.3792);
        await waitFor(() => expect(zoneOf).toHaveBeenCalledWith(6.5244, 3.3792));
        await waitFor(() => expect(within(panel).getByTestId('event-zone-line').textContent).toBe('Times are Lagos time (where the pin is) · Change'));

        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Create Event' })); });
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
        const body = create.mock.calls[0][0];
        expect(body).toMatchObject({ lat: 6.5244, lng: 3.3792, eventStartLocal: '2030-10-19T20:50', eventTz: 'Africa/Lagos' });
        // This device's reading beside it (a node from before clocks reads only that); a node with clocks reads the clock.
        expect(body).toHaveProperty('eventStartAt', new Date('2030-10-19T20:50').toISOString());
        expect(body).not.toHaveProperty('eventOnline');
    });

    it("in person, a pin in this device's zone: nothing new on the form", async () => {
        vi.spyOn(api, 'getEventZone').mockResolvedValue(SYDNEY);
        const panel = await openEventForm();
        await dropPin(panel, -33.86, 151.2);
        await waitFor(() => expect(api.getEventZone).toHaveBeenCalled());
        await act(async () => { await Promise.resolve(); });
        expect(within(panel).queryByTestId('event-zone-line')).toBeNull();
    });

    it('online: no pin and no place; a link only Going sees; the zone is the device\'s and says so', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'ev-new' } } as any);
        const panel = await openEventForm();
        const where = within(panel).getByTestId('event-where');
        expect(within(where).getByRole('radio', { name: /At a place/ }).getAttribute('aria-checked')).toBe('true');
        await act(async () => { fireEvent.click(within(where).getByRole('radio', { name: /Online/ })); });
        expect(within(where).getByRole('radio', { name: /Online/ }).getAttribute('aria-checked')).toBe('true');

        expect(within(panel).queryByLabelText('Place name')).toBeNull();
        expect(within(panel).queryByRole('button', { name: /Drop a pin/ })).toBeNull();
        expect(within(panel).queryByTestId('event-location-visibility')).toBeNull();
        expect(within(panel).getByText('Only people who tap Going see it.')).toBeInTheDocument();
        expect(within(panel).getByTestId('event-zone-line').textContent).toBe('Times are Sydney time (your device) · Change');

        fireEvent.change(within(panel).getByLabelText('Link to join'), { target: { value: ' https://meet.example/abc ' } });
        const button = within(panel).getByRole('button', { name: 'Create Event' }) as HTMLButtonElement;
        expect(button.disabled).toBe(false);
        await act(async () => { fireEvent.click(button); });
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
        const body = create.mock.calls[0][0];
        expect(body).toMatchObject({
            eventOnline: true, eventLink: 'https://meet.example/abc', eventStartLocal: '2030-10-19T20:50', eventTz: 'Australia/Sydney',
        });
        for (const key of ['lat', 'lng', 'eventPlaceName']) expect(body).not.toHaveProperty(key);
        expect(body).toHaveProperty('eventStartAt', new Date('2030-10-19T20:50').toISOString());
    });

    it('offers Online only where the node carries online events (features.onlineEvents)', async () => {
        const panel = await openEventForm();
        await waitFor(() => expect(within(panel).getByTestId('event-where')).toBeInTheDocument());
        cleanup();
        resetCommunityInfoOnce();
        // A node from before online events says nothing of them: no Where choice, an in-person event as before.
        vi.mocked(api.getCommunityInfo).mockResolvedValue({ profile: 'local', features: { beans: true } } as any);
        const older = await openEventForm();
        await act(async () => { await Promise.resolve(); });
        expect(within(older).queryByTestId('event-where')).toBeNull();
        expect(within(older).queryByRole('radio', { name: /Online/ })).toBeNull();
        expect(within(older).getByLabelText('Place name')).toBeInTheDocument();
    });

    it('refuses a link that is not http(s), in words, before sending', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'ev-new' } } as any);
        const panel = await openEventForm();
        await act(async () => { fireEvent.click(within(panel).getByRole('radio', { name: /Online/ })); });
        fireEvent.change(within(panel).getByLabelText('Link to join'), { target: { value: 'javascript:alert(1)' } });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Create Event' })); });
        expect(create).not.toHaveBeenCalled();
        expect(within(panel).getByText('The link to join must start with https:// or http://')).toBeInTheDocument();
    });

    it("Change opens the node's list, \"Lagos (UTC+1)\"; a picked zone is shown and sent", async () => {
        vi.spyOn(api, 'getEventZone').mockResolvedValue(LAGOS);
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'ev-new' } } as any);
        const panel = await openEventForm();
        await dropPin(panel, 6.5244, 3.3792);
        await waitFor(() => expect(within(panel).getByTestId('event-zone-line')).toBeInTheDocument());
        await act(async () => { fireEvent.click(within(panel).getByTestId('event-zone-change')); });
        const select = await within(panel).findByTestId('event-zone-select') as HTMLSelectElement;
        expect(Array.from(select.options).map(o => o.textContent)).toEqual(['Accra (UTC)', 'Lagos (UTC+1)', 'Sydney (UTC+11)']);
        await act(async () => { fireEvent.change(select, { target: { value: 'Africa/Accra' } }); });
        expect(within(panel).getByTestId('event-zone-line').textContent).toBe('Times are Accra time · Change');

        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Create Event' })); });
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
        expect(create.mock.calls[0][0]).toMatchObject({ eventStartLocal: '2030-10-19T20:50', eventTz: 'Africa/Accra' });
    });

    it('says what the node did with a clock in a DST gap, once the event is saved', async () => {
        vi.spyOn(api, 'getEventZone').mockResolvedValue(SYDNEY);
        vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({
            success: true,
            post: { id: 'ev-new', eventTz: 'Australia/Sydney', eventStartLocal: '2030-10-06T03:30', eventStartAt: '2030-10-05T16:30:00.000Z' },
            eventTimeAdjusted: { start: { kind: 'gap', asked: '2030-10-06T02:30', saved: '2030-10-06T03:30' }, end: null },
        } as any);
        const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
        const panel = await openEventForm();
        fireEvent.change(within(panel).getByLabelText('Starts'), { target: { value: '2030-10-06T02:30' } });
        await dropPin(panel, -33.86, 151.2);
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Create Event' })); });
        await waitFor(() => expect(alert).toHaveBeenCalledWith('2:30 does not exist on 6 Oct in Sydney (clocks go forward). It was saved as 3:30.'));
        alert.mockRestore();
    });

    it('editing an event that is already online keeps the Where choice, even on a node that does not say onlineEvents', async () => {
        resetCommunityInfoOnce();
        vi.mocked(api.getCommunityInfo).mockResolvedValue({ profile: 'local', features: { beans: true } } as any);
        const hosted: any = {
            id: 'ev-online', type: 'event', category: 'community', title: 'Vibe coding', description: '', price_c: 0, priceType: 'fixed',
            authorPublicKey: mockIdentity.publicKey, authorCallsign: 'Alice', createdAt: '2026-09-01T00:00:00.000Z', active: true,
            status: 'active', repeatable: false, eventState: 'scheduled', eventOnline: true, eventLink: 'https://meet.example/a',
            eventStartAt: '2030-10-19T09:50:00.000Z', eventEndAt: '2030-10-19T11:50:00.000Z',
            eventStartLocal: '2030-10-19T20:50', eventEndLocal: '2030-10-19T22:50', eventTz: 'Australia/Sydney',
            audienceScope: 'public', photos: [], eventRsvps: [],
        };
        vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) => (filter?.id === hosted.id ? [hosted] : []) as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => {
            view = render(<MapPage identity={mockIdentity} editEventPostId={hosted.id} onEditEventHandled={vi.fn()} onNavigate={vi.fn()} />);
        });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        expect(within(panel).getByRole('radio', { name: /Online/ }).getAttribute('aria-checked')).toBe('true');
        expect((within(panel).getByLabelText('Link to join') as HTMLInputElement).value).toBe('https://meet.example/a');
    });

    it("editing an event with a stored clock shows the place's clock and sends the clock, not an instant", async () => {
        const hosted: any = {
            id: 'ev-lagos', type: 'event', category: 'community', title: 'Working bee', description: '', price_c: 0, priceType: 'fixed',
            authorPublicKey: mockIdentity.publicKey, authorCallsign: 'Alice', createdAt: '2026-09-01T00:00:00.000Z', active: true,
            status: 'active', repeatable: false, lat: 6.5244, lng: 3.3792, eventPlaceName: 'The hall', eventState: 'scheduled',
            eventStartAt: '2030-10-19T19:50:00.000Z', eventEndAt: '2030-10-19T21:50:00.000Z',
            eventStartLocal: '2030-10-19T20:50', eventEndLocal: '2030-10-19T22:50', eventTz: 'Africa/Lagos', eventOnline: false,
            audienceScope: 'public', photos: [], eventRsvps: [],
        };
        vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) => (filter?.id === hosted.id ? [hosted] : []) as any);
        vi.spyOn(api, 'getEventZone').mockResolvedValue(LAGOS);
        const update = vi.spyOn(api, 'updateMarketplacePost').mockResolvedValue({ success: true, post: hosted });
        let view: ReturnType<typeof render> | undefined;
        await act(async () => {
            view = render(<MapPage identity={mockIdentity} editEventPostId={hosted.id} onEditEventHandled={vi.fn()} onNavigate={vi.fn()} />);
        });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        expect((within(panel).getByLabelText(/^Starts/i) as HTMLInputElement).value).toBe('2030-10-19T20:50');
        expect((within(panel).getByLabelText(/^Ends/i) as HTMLInputElement).value).toBe('2030-10-19T22:50');
        expect(within(panel).getByTestId('event-zone-line').textContent).toBe('Times are Lagos time · Change');
        // The form opened on the event's own pin: its stored zone is not looked up again.
        expect(api.getEventZone).not.toHaveBeenCalled();

        fireEvent.change(within(panel).getByLabelText(/^Starts/i), { target: { value: '2030-10-19T21:00' } });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Save changes' })); });
        expect(update).toHaveBeenCalledWith('ev-lagos', mockIdentity.publicKey, { eventStartLocal: '2030-10-19T21:00', eventEndLocal: '2030-10-19T22:50' });
    });

    it("in the member's language: the line names the zone in it, and the picker names each place with no word for time", async () => {
        // An event in Kolkata, a zone the node's list (Sydney, Lagos, Accra) leaves out: its entry is the one this form named.
        const hosted: any = {
            id: 'ev-kolkata', type: 'event', category: 'community', title: 'Working bee', description: '', price_c: 0, priceType: 'fixed',
            authorPublicKey: mockIdentity.publicKey, authorCallsign: 'Alice', createdAt: '2026-09-01T00:00:00.000Z', active: true,
            status: 'active', repeatable: false, lat: 22.57, lng: 88.36, eventPlaceName: 'The hall', eventState: 'scheduled',
            eventStartAt: '2030-10-19T15:20:00.000Z', eventEndAt: '2030-10-19T17:20:00.000Z',
            eventStartLocal: '2030-10-19T20:50', eventEndLocal: '2030-10-19T22:50', eventTz: 'Asia/Kolkata', eventOnline: false,
            audienceScope: 'public', photos: [], eventRsvps: [],
        };
        vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) => (filter?.id === hosted.id ? [hosted] : []) as any);
        setLanguage('xx');
        try {
            let view: ReturnType<typeof render> | undefined;
            await act(async () => {
                view = render(<MapPage identity={mockIdentity} editEventPostId={hosted.id} onEditEventHandled={vi.fn()} onNavigate={vi.fn()} />);
            });
            const panel = await view!.findByTestId('map-new-post-panel');
            await needFromChooser(panel);
            expect(within(panel).getByTestId('event-zone-line').querySelector('strong')?.textContent).toBe(zoneLabelFor('Asia/Kolkata', 330));
            await act(async () => { fireEvent.click(within(panel).getByTestId('event-zone-change')); });
            const select = await within(panel).findByTestId('event-zone-select') as HTMLSelectElement;
            const entry = (place: string, offset: string) => pseudoLocalise('{place} ({offset})').replace('{place}', place).replace('{offset}', offset);
            expect(Array.from(select.options).map(o => o.textContent)).toEqual([
                entry('Accra', 'UTC'), entry('Kolkata', 'UTC+5:30'), entry('Lagos', 'UTC+1'), entry('Sydney', 'UTC+11'),
            ]);
        } finally {
            setLanguage('en');
        }
    });
});

describe("a tool's draft in the composer (openDraft, DESIGN-tool-template-fable.md §1.4, slice T0.3)", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        mockCreatedMarkers.length = 0;
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([]);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
        window.alert = vi.fn();
    });

    const draft = {
        type: 'offer' as const, title: 'Ladder to lend', description: 'Three metres, aluminium.', category: 'tools', credits: 5,
        priceType: 'daily' as const, repeatable: true, cashAlsoNeeded: false,
    };

    it('opens the composer with every field of the draft in it, takes the draft once, and posts nothing by itself', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost');
        const taken = vi.fn();
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={draft} onDraftOpened={taken} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        expect(taken).toHaveBeenCalledTimes(1);
        expect(within(panel).getByRole('button', { name: '🟢 Offer' })).toHaveAttribute('aria-pressed', 'true');
        expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('Ladder to lend');
        expect(within(panel).getByPlaceholderText('Describe what you need/offer...')).toHaveValue('Three metres, aluminium.');
        expect(within(panel).getByPlaceholderText('Beans')).toHaveValue('5');
        expect(within(panel).getByDisplayValue('/ Dy')).toBeInTheDocument();
        expect(within(panel).getByTestId('new-post-category')).toHaveAttribute('data-value', 'tools');
        await act(async () => { await new Promise(r => setTimeout(r, 30)); });
        expect(create).not.toHaveBeenCalled();
    });

    it("a tool's photos come into the composer with its draft (the Tool shed's List, T1.3); a draft without any opens with none", async () => {
        const photo = 'data:image/jpeg;base64,/9j/AAAA';
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={{ ...draft, photos: [photo] }} />); });
        let panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        expect(within(panel).getByAltText('photo 1')).toHaveAttribute('src', photo);
        view!.unmount();
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={draft} />); });
        panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        expect(within(panel).queryByAltText('photo 1')).toBeNull();
    });

    it('a Need draft opens the composer as a Need, with no price carried', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost');
        let view: ReturnType<typeof render> | undefined;
        await act(async () => {
            view = render(<MapPage identity={mockIdentity} openDraft={{ ...draft, type: 'need', title: 'Tomato seed', credits: null, priceType: null, repeatable: false }} />);
        });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        expect(within(panel).getByRole('button', { name: '🟠 Need' })).toHaveAttribute('aria-pressed', 'true');
        expect(within(panel).getByPlaceholderText('What do you need/offer?')).toHaveValue('Tomato seed');
        expect(create).not.toHaveBeenCalled();
    });

    // Review of #2274: a composer left open on a group, with a pin, a category and a price, carried them all into the
    // tool's post, so a tool's offer could go to a private group or to an old spot.
    it('nothing of a composer left open carries into the draft: the audience, the pin, a category or a price it does not say', async () => {
        vi.spyOn(api, 'getGroups').mockResolvedValue([
            { id: 'grp-1', name: 'Garden Crew', viewerRole: 'member', viewerStatus: 'active' },
        ] as any);
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'n1' } } as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost />); });
        let panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { clickKind(panel, '🟢 Offer'); });
        const row = () => within(panel).getByLabelText('Who sees it');
        await waitFor(() => expect(row()).toBeInTheDocument());
        await act(async () => { fireEvent.change(row(), { target: { value: 'group:grp-1' } }); });
        expect(row()).toHaveDisplayValue('Garden Crew');
        pickCategory(panel, 'housing');
        fireEvent.change(within(panel).getByDisplayValue('Total'), { target: { value: 'weekly' } });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
        const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
        const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
        await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
        await confirmPin();
        expect(within(panel).getByText('✓ Location set')).toBeInTheDocument();

        // The tool's door, while that composer is still open: a Need with no category and no price.
        const need = { ...draft, type: 'need' as const, title: 'Tomato seed', category: null, credits: null, priceType: null, repeatable: false };
        await act(async () => { view!.rerender(<MapPage identity={mockIdentity} openNewPost openDraft={need} />); });
        panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        expect(within(panel).getByRole('button', { name: '🟠 Need' })).toHaveAttribute('aria-pressed', 'true');
        expect(row()).toHaveDisplayValue('Everyone');
        expect(within(row()).getByRole<HTMLOptionElement>('option', { name: 'Garden Crew' }).selected).toBe(false);
        // A draft that names no category starts with none, as the phone's does (draft.category ?? ''): it was General (P6).
        expect(within(panel).getByTestId('new-post-category')).toHaveAttribute('data-value', '');
        expect(within(panel).getByTestId('new-post-category')).toHaveAttribute('data-value', '');
        expect(within(panel).queryByDisplayValue('🏠 Housing')).toBeNull();
        expect(within(panel).getByDisplayValue('Total')).toBeInTheDocument();
        expect(within(panel).queryByDisplayValue('/ Wk')).toBeNull();
        expect(within(panel).queryByText('✓ Location set')).toBeNull();
        expect(create).not.toHaveBeenCalled();
    });

    it('a tag picked for one post never rides into a tool\'s draft: the draft starts with none, as on the phone', async () => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost openDraft={draft} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        fireEvent.click(within(panel).getByRole('button', { name: '+ Add tag' }));
        fireEvent.change(await view!.findByRole('textbox', { name: 'Search tags...' }), { target: { value: 'lemon' } });
        fireEvent.click(await view!.findByRole('button', { name: 'Lemon' }));
        fireEvent.click(view!.getByRole('button', { name: 'Done' }));
        expect(await within(panel).findByRole('button', { name: 'Remove Lemon' })).toBeInTheDocument();

        await act(async () => { view!.rerender(<MapPage identity={mockIdentity} openNewPost openDraft={{ ...draft, title: 'Tomato seed' }} />); });
        const next = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(next);
        // The tag made the first draft the member's own: the next door asks before it takes its place, as the phone's does.
        await act(async () => { fireEvent.click(within(next).getByRole('button', { name: 'Go on' })); });
        expect(within(next).getByPlaceholderText('What do you need/offer?')).toHaveValue('Tomato seed');
        expect(within(next).queryByRole('button', { name: 'Remove Lemon' })).toBeNull();
    });

    it("the profile check still holds: a member with no photo is asked for one, and the composer doesn't open", async () => {
        vi.mocked(getProfileStatus).mockResolvedValueOnce({ complete: false, missingName: false, missingAvatar: true } as any);
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local', features: {} } as any);
        resetCommunityInfoOnce();
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={draft} />); });
        await act(async () => { await new Promise(r => setTimeout(r, 30)); });
        expect(view!.queryByTestId('map-new-post-panel')).toBeNull();
    });

    // Deciding review on 32d23da1, finding A: App clears openDraft in onDraftOpened; the shop read (slower than that) still lands.
    it('rendered as App renders it (the draft cleared once opened), the slow shop read still shows "Put this in your shop"', async () => {
        const SHOP = { id: 'shop-alice', name: "Alice's Workshop", ownerName: 'Alice', ownerPublicKey: mockIdentity.publicKey, category: 'tools',
            counts: { things: 1, available: 1, toBorrow: 0, toBuy: 1, out: 0, newThisWeek: 0 }, paused: false, backOn: null, photoUrl: null };
        vi.stubGlobal('fetch', async (url: string) => {
            const path = url.replace(/^https?:\/\/[^/]+/, '');
            if (path === '/api/shops/mine') {
                await new Promise(r => setTimeout(r, 40));
                return { ok: true, status: 200, json: async () => ({ shop: SHOP }) };
            }
            return { ok: false, status: 404, json: async () => ({}) };
        });
        function AsApp() {
            const [d, setD] = React.useState<any>({ ...draft, shop: true });
            return <MapPage identity={mockIdentity} openDraft={d} onDraftOpened={() => setD(null)} />;
        }
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<AsApp />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        const shopToggle = await within(panel).findByTestId('composer-shop-toggle', {}, { timeout: 3000 });
        expect(shopToggle).toHaveAttribute('aria-checked', 'true');
    });

    // Finding B: a refused post never closes "the shop" (it could be one the member opened elsewhere): no rollback, as the phone.
    it('a refused post with a shop it just opened sends no close', async () => {
        vi.spyOn(api, 'createMarketplacePost').mockRejectedValue(new Error('refused'));
        const calls: string[] = [];
        const SHOP = { id: 'shop-new', name: 'Alice', ownerName: 'Alice', ownerPublicKey: mockIdentity.publicKey, category: 'tools',
            counts: { things: 0, available: 0, toBorrow: 0, toBuy: 0, out: 0, newThisWeek: 0 }, paused: false, backOn: null, photoUrl: null };
        vi.stubGlobal('fetch', async (url: string, init?: { method?: string }) => {
            const path = url.replace(/^https?:\/\/[^/]+/, '');
            calls.push(`${init?.method || 'GET'} ${path}`);
            if (path === '/api/shops/mine' && (init?.method || 'GET') === 'GET') return { ok: true, status: 200, json: async () => ({ shop: null }) };
            if (path === '/api/shops/mine') return { ok: true, status: 200, json: async () => ({ shop: SHOP, paused: 0, resumed: 0 }) };
            return { ok: true, status: 200, json: async () => ({ cleared: 0, ended: 0, resumed: 0 }) };
        });
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={{ ...draft, shop: true, photos: ['data:image/jpeg;base64,xyz'] }} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        const toggle = await within(panel).findByTestId('composer-shop-toggle', {}, { timeout: 3000 });
        if (toggle.getAttribute('aria-checked') !== 'true') await act(async () => { fireEvent.click(toggle); });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
        const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
        const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
        await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
        await confirmPin();
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Offer' })); });
        await act(async () => { await new Promise(r => setTimeout(r, 30)); });
        expect(calls.some(c => c.startsWith('PUT /api/shops/mine'))).toBe(true);
        expect(calls.filter(c => c.includes('/api/shops/mine/close'))).toEqual([]);
    });

    // Slice O2 (#2894 review): Home's starter Offer says shop: false. For a member with no shop, a draft that says nothing ticks
    // "Put this in your shop" ("Your shop opens with it."), so a newcomer's first Offer would open a shop; this one never does.
    it('a draft that says shop: false opens with "Put this in your shop" unticked for a member with no shop; one that says nothing is ticked', async () => {
        vi.stubGlobal('fetch', async (url: string) => {
            const path = url.replace(/^https?:\/\/[^/]+/, '');
            if (path === '/api/shops/mine') return { ok: true, status: 200, json: async () => ({ shop: null }) };
            return { ok: false, status: 404, json: async () => ({}) };
        });
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={{ ...draft, shop: false }} />); });
        let panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        expect(await within(panel).findByTestId('composer-shop-toggle', {}, { timeout: 3000 })).toHaveAttribute('aria-checked', 'false');
        view!.unmount();
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={draft} />); });
        panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        expect(await within(panel).findByTestId('composer-shop-toggle', {}, { timeout: 3000 })).toHaveAttribute('aria-checked', 'true');
    });

    it('the composer opened from a tool gets "Put this in your shop" tick, ticked by default when the member has a shop, and submits with shopId', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'p-new' } as any });
        vi.stubGlobal('fetch', async (url: string) => {
            const path = url.replace(/^https?:\/\/[^/]+/, '');
            if (path === '/api/shops/mine') {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        shop: {
                            id: 'shop-alice',
                            name: "Alice's Workshop",
                            ownerName: 'Alice',
                            ownerPublicKey: mockIdentity.publicKey,
                            category: 'tools',
                            counts: { things: 1, available: 1, toBorrow: 0, toBuy: 1, out: 0, newThisWeek: 0 },
                            paused: false,
                            backOn: null,
                            photoUrl: null,
                        },
                    }),
                };
            }
            return { ok: false, status: 404, json: async () => ({}) };
        });

        let view: ReturnType<typeof render> | undefined;
        await act(async () => {
            view = render(<MapPage identity={mockIdentity} openDraft={{ ...draft, shop: true, photos: ['data:image/jpeg;base64,xyz'] }} />);
        });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);

        // Check for ShopToggle button
        const shopToggle = await within(panel).findByTestId('composer-shop-toggle');
        expect(shopToggle).toBeInTheDocument();
        expect(shopToggle).toHaveAttribute('aria-checked', 'true');

        // Set location for offer
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
        const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
        const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
        await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
        await confirmPin();

        // Submit the post
        const submitBtn = within(panel).getByRole('button', { name: 'Post Offer' });
        await act(async () => {
            fireEvent.click(submitBtn);
        });

        expect(create).toHaveBeenCalledTimes(1);
        expect(create.mock.calls[0][0]).toMatchObject({
            type: 'offer',
            title: 'Ladder to lend',
            shopId: 'shop-alice',
        });
    });

    it('the composer opened from a tool with shop: false is unticked by default and submits without shopId', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'p-new' } as any });
        vi.stubGlobal('fetch', async (url: string) => {
            const path = url.replace(/^https?:\/\/[^/]+/, '');
            if (path === '/api/shops/mine') {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        shop: {
                            id: 'shop-alice',
                            name: "Alice's Workshop",
                            ownerName: 'Alice',
                            ownerPublicKey: mockIdentity.publicKey,
                            category: 'tools',
                            counts: { things: 1, available: 1, toBorrow: 0, toBuy: 1, out: 0, newThisWeek: 0 },
                            paused: false,
                            backOn: null,
                            photoUrl: null,
                        },
                    }),
                };
            }
            return { ok: false, status: 404, json: async () => ({}) };
        });

        let view: ReturnType<typeof render> | undefined;
        await act(async () => {
            view = render(<MapPage identity={mockIdentity} openDraft={{ ...draft, shop: false, photos: ['data:image/jpeg;base64,xyz'] }} />);
        });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);

        const shopToggle = await within(panel).findByTestId('composer-shop-toggle');
        expect(shopToggle).toBeInTheDocument();
        expect(shopToggle).toHaveAttribute('aria-checked', 'false');

        // Set location for offer
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
        const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
        const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
        await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
        await confirmPin();

        // Submit the post
        const submitBtn = within(panel).getByRole('button', { name: 'Post Offer' });
        await act(async () => {
            fireEvent.click(submitBtn);
        });

        expect(create).toHaveBeenCalledTimes(1);
        expect(create.mock.calls[0][0].shopId).toBeUndefined();
    });

    it('the composer opened from a tool when member has no shop opens a new shop on submit', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'p-new' } as any });
        vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
            const path = url.replace(/^https?:\/\/[^/]+/, '');
            if (path === '/api/shops/mine' && (!init?.method || init.method === 'GET')) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({ shop: null }),
                };
            }
            if (path === '/api/shops/mine' && init?.method === 'PUT') {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        shop: {
                            id: 'shop-created',
                            name: null,
                            ownerName: 'Alice',
                            ownerPublicKey: mockIdentity.publicKey,
                            category: null,
                            counts: { things: 0, available: 0, toBorrow: 0, toBuy: 0, out: 0, newThisWeek: 0 },
                            paused: false,
                            backOn: null,
                            photoUrl: null,
                        },
                        paused: 0,
                        resumed: 0,
                    }),
                };
            }
            return { ok: false, status: 404, json: async () => ({}) };
        });

        let view: ReturnType<typeof render> | undefined;
        await act(async () => {
            view = render(<MapPage identity={mockIdentity} openDraft={{ ...draft, shop: true, photos: ['data:image/jpeg;base64,xyz'] }} />);
        });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);

        const shopToggle = await within(panel).findByTestId('composer-shop-toggle');
        expect(shopToggle).toBeInTheDocument();
        expect(shopToggle).toHaveAttribute('aria-checked', 'true');
        expect(within(panel).getByTestId('composer-shop-toggle-opens')).toHaveTextContent('Your shop opens with it.');

        // Set location for offer
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
        const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
        const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
        await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
        await confirmPin();

        // Submit the post
        const submitBtn = within(panel).getByRole('button', { name: 'Post Offer' });
        await act(async () => {
            fireEvent.click(submitBtn);
        });

        expect(create).toHaveBeenCalledTimes(1);
        expect(create.mock.calls[0][0]).toMatchObject({
            type: 'offer',
            shopId: 'shop-created',
        });
    });

    it('cancels pending readMyShop resolution if composer is dismissed before fetch resolves, avoiding shop toggle state leak', async () => {
        let resolveMine!: (val: any) => void;
        const minePromise = new Promise((resolve) => {
            resolveMine = resolve;
        });

        vi.stubGlobal('fetch', async (url: string) => {
            const path = url.replace(/^https?:\/\/[^/]+/, '');
            if (path === '/api/shops/mine') {
                await minePromise;
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        shop: {
                            id: 'shop-alice',
                            name: "Alice's Workshop",
                            ownerName: 'Alice',
                            ownerPublicKey: mockIdentity.publicKey,
                            category: 'tools',
                            counts: { things: 1, available: 1, toBorrow: 0, toBuy: 1, out: 0, newThisWeek: 0 },
                            paused: false,
                            backOn: null,
                            photoUrl: null,
                        },
                    }),
                };
            }
            return { ok: false, status: 404, json: async () => ({}) };
        });

        let view: ReturnType<typeof render> | undefined;
        await act(async () => {
            view = render(<MapPage identity={mockIdentity} openDraft={{ ...draft, shop: true }} />);
        });

        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        // While readMyShop is pending, shop toggle is not yet resolved
        expect(within(panel).queryByTestId('composer-shop-toggle')).toBeNull();

        // Member dismisses composer by clicking "✕"
        const closeBtn = within(panel).getByText('✕');
        await act(async () => {
            fireEvent.click(closeBtn);
        });
        expect(view!.queryByTestId('map-new-post-panel')).toBeNull();

        // Now resolve the in-flight readMyShop
        await act(async () => {
            resolveMine(undefined);
            await new Promise(r => setTimeout(r, 10));
        });

        // Open composer manually via the "+" FAB button
        const fab = view!.getByLabelText('New Post');
        await act(async () => {
            fireEvent.click(fab);
        });

        const newPanel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(newPanel);
        // The manually opened composer must NOT have the shop toggle leaked into it
        expect(within(newPanel).queryByTestId('composer-shop-toggle')).toBeNull();
    });

    describe('MapCalendar integration in MapPage (PR #2762 fixes)', () => {
        // The month reads today: a day that has gone is shut, so these dates need a today of their own.
        beforeEach(() => {
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(new Date('2026-11-03T10:00:00'));
        });
        afterEach(() => { vi.useRealTimers(); });

        const allowedEvent: MarketplacePost = {
            id: 'ev-allowed',
            type: 'event',
            title: 'Allowed Working Bee',
            description: 'Community gardening',
            createdAt: '2026-11-01T00:00:00.000Z',
            category: 'general',
            authorPublicKey: 'author-allowed',
            authorCallsign: 'alice',
            eventStartLocal: '2026-11-15T10:00',
            eventEndLocal: '2026-11-15T12:00',
            eventStartAt: '2026-11-15T10:00:00.000Z',
            status: 'active',
            active: true,
            repeatable: false,
            price_c: 0,
            priceType: 'fixed',
            lat: -28.5,
            lng: 153.5,
        };

        const blockedEvent: MarketplacePost = {
            id: 'ev-blocked',
            type: 'event',
            title: 'Blocked Member Gathering',
            description: 'Private gathering',
            createdAt: '2026-11-01T00:00:00.000Z',
            category: 'general',
            authorPublicKey: 'author-blocked',
            authorCallsign: 'mallory',
            eventStartLocal: '2026-11-15T14:00',
            eventEndLocal: '2026-11-15T16:00',
            eventStartAt: '2026-11-15T14:00:00.000Z',
            status: 'active',
            active: true,
            repeatable: false,
            price_c: 0,
            priceType: 'fixed',
            lat: -28.5,
            lng: 153.5,
        };

        it('filters blocked authors and inactive enterprises before passing posts to MapCalendar', async () => {
            const { getBlockedUsers } = await import('../lib/blocklist');
            (getBlockedUsers as any).mockReturnValue(['author-blocked']);
            vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([allowedEvent, blockedEvent] as any);

            let view: ReturnType<typeof render> | undefined;
            await act(async () => {
                view = render(<MapPage identity={mockIdentity} />);
            });

            const calBtn = await view!.findByTestId('map-calendar-button');
            await act(async () => {
                fireEvent.click(calBtn);
            });

            // MapCalendar should be open
            expect(view!.getByTestId('map-calendar')).toBeInTheDocument();
            // Allowed event appears in the calendar day list
            expect(view!.getByText('Allowed Working Bee')).toBeInTheDocument();
            // Blocked event must NOT appear anywhere in the calendar
            expect(view!.queryByText('Blocked Member Gathering')).toBeNull();
        });

        it('dismisses calendarOpen when starting an event so the map is interactive for pin dropping', async () => {
            const { getBlockedUsers } = await import('../lib/blocklist');
            (getBlockedUsers as any).mockReturnValue([]);
            // Provide no events so empty state is displayed with Start one link
            vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([]);

            let view: ReturnType<typeof render> | undefined;
            await act(async () => {
                view = render(<MapPage identity={mockIdentity} />);
            });

            const calBtn = await view!.findByTestId('map-calendar-button');
            await act(async () => {
                fireEvent.click(calBtn);
            });

            expect(view!.getByTestId('map-calendar')).toBeInTheDocument();

            // Click "Start one ›" link
            const startLink = view!.getByTestId('calendar-start-one-link');
            await act(async () => {
                fireEvent.click(startLink);
            });

            // MapCalendar must be dismissed
            expect(view!.queryByTestId('map-calendar')).toBeNull();
            // Composer modal must open
            expect(await view!.findByTestId('map-new-post-panel')).toBeInTheDocument();
        });

        it('calendar-s4: opens calendar when openCalendar prop is true and calls onOpenCalendarHandled', async () => {
            const onOpenCalendarHandled = vi.fn();
            let view: ReturnType<typeof render> | undefined;
            await act(async () => {
                view = render(
                    <MapPage
                        identity={mockIdentity}
                        openCalendar={true}
                        onOpenCalendarHandled={onOpenCalendarHandled}
                    />
                );
            });
            expect(view!.getByTestId('map-calendar')).toBeInTheDocument();
            expect(onOpenCalendarHandled).toHaveBeenCalled();
        });

        it('calendar-s4: ✕ and Esc on a calendar a door opened take the member back; one the map\'s own button opened do not', async () => {
            const onCalendarClosedBack = vi.fn();
            let view: ReturnType<typeof render> | undefined;
            await act(async () => {
                view = render(<MapPage identity={mockIdentity} openCalendar={true} onCalendarClosedBack={onCalendarClosedBack} />);
            });
            // ✕
            await act(async () => { fireEvent.click(within(view!.getByTestId('map-calendar')).getByRole('button', { name: 'Close' })); });
            expect(view!.queryByTestId('map-calendar')).toBeNull();
            expect(onCalendarClosedBack).toHaveBeenCalledTimes(1);

            // The map's own button, then ✕: the member is already on the Map.
            await act(async () => { fireEvent.click(view!.getByTestId('map-calendar-button')); });
            expect(view!.getByTestId('map-calendar')).toBeInTheDocument();
            await act(async () => { fireEvent.click(within(view!.getByTestId('map-calendar')).getByRole('button', { name: 'Close' })); });
            expect(onCalendarClosedBack).toHaveBeenCalledTimes(1);

            // A door again, then Esc.
            view!.rerender(<MapPage identity={mockIdentity} openCalendar={false} onCalendarClosedBack={onCalendarClosedBack} />);
            await act(async () => {
                view!.rerender(<MapPage identity={mockIdentity} openCalendar={true} onCalendarClosedBack={onCalendarClosedBack} />);
            });
            expect(view!.getByTestId('map-calendar')).toBeInTheDocument();
            await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }); });
            expect(view!.queryByTestId('map-calendar')).toBeNull();
            expect(onCalendarClosedBack).toHaveBeenCalledTimes(2);
        });
    });
});

describe("the New Post form's choices each say what they are (core post-type-lines.ts; Marty, 9 Nov: \"should it have been a need or an offer?\")", () => {
    const draft = { type: 'need' as const, title: 'Harvest help', description: 'Pick with us.', category: 'food', credits: 0, priceType: 'fixed' as const, repeatable: false, cashAlsoNeeded: false };
    beforeEach(() => {
        vi.restoreAllMocks();
        mockCreatedMarkers.length = 0;
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([]);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
        window.alert = vi.fn();
    });

    it('one short line under each of Offer, Need, Poll and Event, the Offer and Need ones as the phone says them', async () => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={draft} onDraftOpened={() => {}} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await toChooser(panel);
        const line = (kind: string) => within(panel).getByTestId(`new-post-type-line-${kind}`).textContent;
        expect(line('offer')).toBe("Something you'll give or do for others");
        expect(line('need')).toBe("Something you're looking for");
        expect(line('poll')).toBe('Ask a question with 2–4 options in the feed');
        expect(line('event')).toBe('A gathering with a time and a place');
    });

    it("where Learn is on, a fifth button, Local knowledge, with its line; it hands over to Learn's form and holds no form of its own (K4)", async () => {
        resetCommunityInfoOnce();
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local', features: { knowledge: true } } as any);
        const onNavigate = vi.fn();
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={draft} onDraftOpened={() => {}} onNavigate={onNavigate} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await toChooser(panel);
        const button = await within(panel).findByRole('button', { name: '📖 Local knowledge' });
        expect(button).toHaveAccessibleDescription('Something worth knowing about this place');
        fireEvent.click(button);
        expect(onNavigate).toHaveBeenCalledWith('learn-suggest');
        resetCommunityInfoOnce();
    });

    it('no fifth button where the node says nothing of Learn (off)', async () => {
        resetCommunityInfoOnce();
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local', features: { openJoin: false } } as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={draft} onDraftOpened={() => {}} onNavigate={vi.fn()} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await toChooser(panel);
        await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
        expect(within(panel).queryByTestId('new-post-type-knowledge')).toBeNull();
        resetCommunityInfoOnce();
    });

    it("a button's name stays its title and its line is its description, so a screen reader says both", async () => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={draft} onDraftOpened={() => {}} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await toChooser(panel);
        for (const [name, kind] of [['🟢 Offer', 'offer'], ['🟠 Need', 'need'], ['🗳️ Poll', 'poll'], ['Event', 'event']] as const) {
            const button = within(panel).getByRole('button', { name });
            expect(button).toHaveAccessibleDescription(within(panel).getByTestId(`new-post-type-line-${kind}`).textContent!);
        }
        expect(within(panel).getByRole('button', { name: '🟠 Need' })).toHaveAttribute('aria-pressed', 'true');
    });

    it('two columns, so each line has room at 320 px with 1.3x text; the line wraps whole and takes the central ink tokens in light and dark', async () => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={draft} onDraftOpened={() => {}} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await toChooser(panel);
        const hint = within(panel).getByTestId('new-post-type-line-offer');
        expect(hint.parentElement!.parentElement!.className).toContain('grid-cols-2');
        expect(hint.parentElement!.parentElement!.className).not.toContain('grid-cols-4');
        expect(hint.className).toEqual(expect.stringContaining('text-nature-600'));
        expect(hint.className).toEqual(expect.stringContaining('dark:text-nature-300'));
        expect(hint.className).toEqual(expect.stringContaining('break-words'));
        expect(hint.className).not.toMatch(/truncate|line-clamp|whitespace-nowrap/);
    });
});

// Marty, 14 Nov 2026: one flag (cash_also_needed) draws the cash box on Offers and Needs, and on a Need the poster is the one who
// would PAY. So on a Need only, the box and its note read the other way round, in the phone's words; an Offer's are as they were.
describe("the New Post form's cash box reads the post's type (Marty, 14 Nov: on a Need the poster pays)", () => {
    const draft = { type: 'need' as const, title: 'Lift to Lismore', description: 'Tuesday morning.', category: 'transport', credits: 0, priceType: 'fixed' as const, repeatable: false, cashAlsoNeeded: true };
    beforeEach(() => {
        vi.restoreAllMocks();
        mockCreatedMarkers.length = 0;
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([]);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
        window.alert = vi.fn();
    });

    it("a Need: \"I'll pay cash too\" and the helper's note; switched to an Offer, the Offer's words as they were", async () => {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openDraft={draft} onDraftOpened={() => {}} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        const box = within(panel).getByRole('checkbox', { name: "💸 I'll pay cash too — for fuel or materials" });
        expect(box).toBeChecked();
        expect(panel.textContent).toContain('Cash covers fuel or materials the helper buys — at cost, not their time or tools.');
        expect(panel.textContent).not.toContain('Cash also needed');
        expect(panel.textContent).not.toContain('you paid for');

        await act(async () => { clickKind(panel, '🟢 Offer'); });
        expect(within(panel).getByRole('checkbox', { name: '💸 Cash also needed — for fuel or materials' })).toBeChecked();
        expect(panel.textContent).toContain('Cash is for fuel and consumables you paid for — not your time, not your tools. At cost, no markup.');
        expect(panel.textContent).not.toContain("I'll pay cash too");
        expect(panel.textContent).not.toContain('the helper buys');
    });
});

// A price for each one (DESIGN-per-item-price-fable.md §2.4, slice P4): the web's create form offers the unit Each on an Offer once
// the node says it takes them up, with the count, the optional price for all of them and their live line, and sends the unit, the
// count and { price_c } as the node takes them. Each names the change that turns it red.
describe('MapPage: the seller\'s fields for a price for each one (P4)', () => {
    const LOCAL = { memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local', features: { openJoin: false, guestListingsOnly: false, beans: true } };
    const WITH_EACH = { ...LOCAL, features: { ...LOCAL.features, perItem: true } };
    const TAP = { lat: -28.55437, lng: 153.50261 };

    beforeEach(() => {
        vi.clearAllMocks();
        mockCreatedMarkers.length = 0;
        resetSavedMapView();
        resetCommunityInfoOnce();
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([] as any);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
    });
    afterEach(() => resetCommunityInfoOnce());

    const open = async (info: unknown) => {
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue(info as any);
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} openNewPost onNavigate={vi.fn()} />); });
        const panel = await view!.findByTestId('map-new-post-panel');
        await needFromChooser(panel);
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Offer$/ })); });
        return panel;
    };
    const tapPin = async (panel: HTMLElement) => {
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Drop a pin/ })); });
        const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
        const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
        await act(async () => { clicks.forEach((h: any) => h({ latlng: TAP })); });
        await confirmPin();
    };
    const unit = (panel: HTMLElement) => within(panel).getByDisplayValue('Total') as HTMLSelectElement;
    const typeInto = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
    const fillOffer = async (panel: HTMLElement) => {
        pickCategory(panel);
        typeInto(within(panel).getByPlaceholderText('What do you need/offer?'), 'Solar panels');
        typeInto(within(panel).getByPlaceholderText('Describe what you need/offer...'), 'Second-hand, tested');
        await pickPhoto(panel);
        await tapPin(panel);
    };
    const post = async (panel: HTMLElement) => { await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: 'Post Offer' })); }); };

    it('the node does not say perItem: the five units it always had, no Each (red if Each shows early)', async () => {
        const panel = await open(LOCAL);
        expect(Array.from(unit(panel).options).map(o => o.value)).toEqual(['fixed', 'hourly', 'daily', 'weekly', 'monthly']);
    });

    it('the node says perItem: Each is right after Total, on an Offer only (red if a Need can pick it)', async () => {
        const panel = await open(WITH_EACH);
        expect(Array.from(unit(panel).options).map(o => o.value)).toEqual(['fixed', 'each', 'hourly', 'daily', 'weekly', 'monthly']);
        await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Need$/ })); });
        expect(within(panel).queryByRole('option', { name: 'Each' })).toBeNull();
    });

    it('Each: PRICE FOR ONE, HOW MANY DO YOU HAVE?, OR ALL OF THEM FOR (OPTIONAL), and no Repeatable tick (red if the tick stays)', async () => {
        const panel = await open(WITH_EACH);
        expect(within(panel).getByText(/Repeatable/)).toBeInTheDocument();
        await act(async () => { fireEvent.change(unit(panel), { target: { value: 'each' } }); });
        expect(within(panel).getByText(/PRICE FOR ONE/)).toBeInTheDocument();
        expect(within(panel).getByText(/HOW MANY DO YOU HAVE\?/)).toBeInTheDocument();
        expect(within(panel).getByText('OR ALL OF THEM FOR (OPTIONAL)')).toBeInTheDocument();
        expect(within(panel).queryByText(/Repeatable/)).toBeNull();
        expect(within(panel).getByTestId('per-item-hint')).toHaveTextContent('Leave this empty to sell them one by one only.');
    });

    it("Damo's way in: 5500 typed as the Total moves to the price for all, the price for one is empty and focused (red if it stays in the price box)", async () => {
        const panel = await open(WITH_EACH);
        typeInto(within(panel).getByPlaceholderText('Beans'), '5500');
        await act(async () => { fireEvent.change(unit(panel), { target: { value: 'each' } }); });
        await act(async () => { await new Promise(r => setTimeout(r, 10)); });
        const price = within(panel).getByPlaceholderText('Beans') as HTMLInputElement;
        expect(price.value).toBe('');
        expect(within(panel).getByTestId('per-item-lot')).toHaveValue('5500');
        expect(document.activeElement).toBe(price);
    });

    it('the live line and the fee line follow the boxes: good, the same as one by one (good), then more (red if the compare or the sums drift)', async () => {
        const panel = await open(WITH_EACH);
        await act(async () => { fireEvent.change(unit(panel), { target: { value: 'each' } }); });
        typeInto(within(panel).getByPlaceholderText('Beans'), '300');
        typeInto(within(panel).getByTestId('per-item-count'), '20');
        typeInto(within(panel).getByTestId('per-item-lot'), '5500');
        expect(within(panel).getByTestId('per-item-hint')).toHaveTextContent('All 20 for 5,500 Beans. One by one they come to 6,000.');
        expect(within(panel).getByText(/you get 295\.50 Beans for each one, or 5,417\.50 Beans for all of them\./)).toBeInTheDocument();
        // The same as one by one is allowed (Marty 16 Nov: "10 each or 10 for 100 should be okay").
        typeInto(within(panel).getByTestId('per-item-lot'), '6000');
        expect(within(panel).getByTestId('per-item-hint')).toHaveTextContent('All 20 for 6,000 Beans. One by one they come to 6,000.');
        expect(within(panel).getByText(/you get 295\.50 Beans for each one, or 5,910 Beans for all of them\./)).toBeInTheDocument();
        typeInto(within(panel).getByTestId('per-item-lot'), '6001');
        expect(within(panel).getByTestId('per-item-hint')).toHaveTextContent("One by one, 20 come to 6,000 Beans. A price for all of them can't be more than that.");
    });

    it('10 each, all 10 for 100 (the same as one by one) is posted (red if the form still refuses an equal price for all)', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'offer-new' } } as any);
        const panel = await open(WITH_EACH);
        await fillOffer(panel);
        await act(async () => { fireEvent.change(unit(panel), { target: { value: 'each' } }); });
        typeInto(within(panel).getByPlaceholderText('Beans'), '10');
        typeInto(within(panel).getByTestId('per-item-count'), '10');
        typeInto(within(panel).getByTestId('per-item-lot'), '100');
        await post(panel);
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
        expect(create.mock.calls[0][0]).toMatchObject({ priceType: 'each', price_c: 1000, unitsLeft: 10, lot: { price_c: 10000 } });
        expect(within(panel).queryByTestId('per-item-refusal')).toBeNull();
    });

    it('Free: no price-for-all box at all (red if the box stays for a free listing)', async () => {
        const panel = await open(WITH_EACH);
        await act(async () => { fireEvent.change(unit(panel), { target: { value: 'each' } }); });
        typeInto(within(panel).getByPlaceholderText('Beans'), '0');
        expect(within(panel).queryByTestId('per-item-lot')).toBeNull();
        expect(within(panel).getByTestId('per-item-count')).toBeInTheDocument();
    });

    it('posts the unit, the count and { price_c } for all, never Repeatable (red if the body loses a field or sends text for the count)', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'offer-new' } } as any);
        const panel = await open(WITH_EACH);
        await fillOffer(panel);
        await act(async () => { fireEvent.click(within(panel).getByLabelText(/Repeatable/)); });
        await act(async () => { fireEvent.change(unit(panel), { target: { value: 'each' } }); });
        typeInto(within(panel).getByPlaceholderText('Beans'), '300');
        typeInto(within(panel).getByTestId('per-item-count'), '20');
        typeInto(within(panel).getByTestId('per-item-lot'), '5500');
        await post(panel);
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
        expect(create.mock.calls[0][0]).toMatchObject({ type: 'offer', priceType: 'each', price_c: 30000, unitsLeft: 20, lot: { price_c: 550000 }, repeatable: false });
    });

    it('no price for all: no lot key at all (red if null or 0 is sent)', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'offer-new' } } as any);
        const panel = await open(WITH_EACH);
        await fillOffer(panel);
        await act(async () => { fireEvent.change(unit(panel), { target: { value: 'each' } }); });
        typeInto(within(panel).getByPlaceholderText('Beans'), '300');
        typeInto(within(panel).getByTestId('per-item-count'), '20');
        await post(panel);
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
        expect(create.mock.calls[0][0]).toMatchObject({ priceType: 'each', unitsLeft: 20 });
        expect(create.mock.calls[0][0]).not.toHaveProperty('lot');
    });

    it('what the node would refuse is refused first, in its words, and nothing is sent (red if a bad count or lot is posted)', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'offer-new' } } as any);
        const panel = await open(WITH_EACH);
        await fillOffer(panel);
        await act(async () => { fireEvent.change(unit(panel), { target: { value: 'each' } }); });
        typeInto(within(panel).getByPlaceholderText('Beans'), '300');
        await post(panel);
        expect(await within(panel).findByTestId('per-item-refusal')).toHaveTextContent('Say how many you have: a whole number from 1 to 9,999.');
        typeInto(within(panel).getByTestId('per-item-count'), '1');
        typeInto(within(panel).getByTestId('per-item-lot'), '200');
        await post(panel);
        expect(await within(panel).findByTestId('per-item-refusal')).toHaveTextContent('A price for all of them needs 2 or more.');
        typeInto(within(panel).getByTestId('per-item-count'), '20');
        typeInto(within(panel).getByTestId('per-item-lot'), '6000.50');
        await post(panel);
        expect(await within(panel).findByTestId('per-item-refusal')).toHaveTextContent("One by one, 20 come to 6,000 Beans. A price for all of them can't be more than that.");
        // Said once, in red, not again as the live line under it.
        expect(within(panel).queryByTestId('per-item-hint')).toBeNull();
        expect(create).not.toHaveBeenCalled();
    });

    it('a Total listing is posted as it always was: no unitsLeft, no lot (red if the new fields leak into other units)', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true, post: { id: 'offer-new' } } as any);
        const panel = await open(WITH_EACH);
        await fillOffer(panel);
        typeInto(within(panel).getByPlaceholderText('Beans'), '300');
        await post(panel);
        await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
        expect(create.mock.calls[0][0]).toMatchObject({ priceType: 'fixed', price_c: 30000 });
        expect(create.mock.calls[0][0]).not.toHaveProperty('unitsLeft');
        expect(create.mock.calls[0][0]).not.toHaveProperty('lot');
    });
});

// Web New Post at phone widths (DESIGN-market-small-screens-2612 §5, slice SM4).
describe('MapPage: New Post is a chooser, then a full-screen form (SM4)', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        localStorage.clear();
        mockCreatedMarkers.length = 0;
        vi.mocked(L.map).mockClear();
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([]);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false } as any);
        vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers: [] });
        vi.spyOn(api, 'getEnterpriseMapPins').mockResolvedValue({ enterprises: [] });
        window.alert = vi.fn();
    });

    async function byPlus(onNavigate = vi.fn()) {
        let view: ReturnType<typeof render> | undefined;
        await act(async () => { view = render(<MapPage identity={mockIdentity} onNavigate={onNavigate} />); });
        await act(async () => { fireEvent.click(await view!.findByRole('button', { name: 'New Post' })); });
        return { view: view!, panel: await view!.findByTestId('map-new-post-panel'), onNavigate };
    }
    const press = async (el: HTMLElement) => { await act(async () => { fireEvent.click(el); }); };
    const type = (panel: HTMLElement, placeholder: string, value: string) =>
        fireEvent.change(within(panel).getByPlaceholderText(placeholder), { target: { value } });
    const tapMap = async () => {
        const map = vi.mocked(L.map).mock.results.at(-1)!.value as any;
        const clicks = map.on.mock.calls.filter((c: any[]) => c[0] === 'click').map((c: any[]) => c[1]);
        await act(async () => { clicks.forEach((h: any) => h({ latlng: { lat: -28.55437, lng: 153.50261 } })); });
    };

    it('preselects nothing: the chooser first, and Cancel puts it away', async () => {
        const { view, panel } = await byPlus();
        expect(within(panel).queryByPlaceholderText('What do you need/offer?')).toBeNull();
        expect(panel.querySelector('[aria-pressed="true"]')).toBeNull();
        expect(within(panel).queryByTestId('new-post-submit')).toBeNull();
        await press(within(panel).getByRole('button', { name: 'Cancel' }));
        expect(view.queryByTestId('map-new-post-panel')).toBeNull();
    });

    it("lays an Offer out in the phone's order, with Back to the chooser", async () => {
        vi.spyOn(api, 'getGroups').mockResolvedValue([{ id: 'grp-1', name: 'Garden Crew', viewerRole: 'member', viewerStatus: 'active' }] as any);
        const { panel } = await byPlus();
        await press(within(panel).getByRole('button', { name: '🟢 Offer' }));
        expect([...panel.querySelectorAll('[data-field]')].map(el => el.getAttribute('data-field')))
            .toEqual(['title', 'category', 'description', 'photos', 'location', 'price', 'audience']);
        await press(within(panel).getByRole('button', { name: 'Back' }));
        expect(within(panel).getByTestId('new-post-type-line-offer')).toBeTruthy();
    });

    it('the button takes the member to the first thing missing, and posts nothing', async () => {
        const create = vi.spyOn(api, 'createMarketplacePost').mockResolvedValue({ success: true } as any);
        const { panel } = await byPlus();
        await press(within(panel).getByRole('button', { name: '🟠 Need' }));
        await press(within(panel).getByRole('button', { name: 'Add a title' }));
        expect(document.activeElement).toBe(within(panel).getByPlaceholderText('What do you need/offer?'));
        type(panel, 'What do you need/offer?', 'A ladder');
        expect(screen.queryByTestId('new-post-category-sheet')).toBeNull();
        await press(within(panel).getByRole('button', { name: 'Pick a category' }));
        const sheet = screen.getByTestId('new-post-category-sheet');
        expect(sheet.querySelectorAll('[data-category]')).toHaveLength(17);
        expect(sheet.querySelector('[data-category="all"]')).toBeNull();
        expect(create).not.toHaveBeenCalled();
    });

    it('FREE is a price of 0, and a second tap empties the box', async () => {
        const { panel } = await byPlus();
        await press(within(panel).getByRole('button', { name: '🟢 Offer' }));
        const box = within(panel).getByPlaceholderText('Beans') as HTMLInputElement;
        await press(within(panel).getByRole('button', { name: 'FREE' }));
        expect(box.value).toBe('0');
        await press(within(panel).getByRole('button', { name: 'FREE' }));
        expect(box.value).toBe('');
    });

    it('Drop a pin is its own step: the form away, Confirm brings it back, Cancel keeps the pin as it was', async () => {
        const { panel } = await byPlus();
        await press(within(panel).getByRole('button', { name: '🟢 Offer' }));
        await press(within(panel).getByRole('button', { name: /Drop a pin/ }));
        expect(panel).not.toBeVisible();
        const step = screen.getByTestId('new-post-pin-step');
        expect(within(step).getByRole('button', { name: 'Confirm' })).toBeDisabled();
        await tapMap();
        await press(within(step).getByRole('button', { name: 'Confirm' }));
        expect(panel).toBeVisible();
        expect(within(panel).getByText('✓ Location set')).toBeTruthy();
        await press(within(panel).getByRole('button', { name: /Drop a pin/ }));
        await press(within(screen.getByTestId('new-post-pin-step')).getByRole('button', { name: 'Cancel' }));
        expect(within(panel).getByText('✓ Location set')).toBeTruthy();
    });

    it("brings the node's refusal into view: the button is held below the part that scrolls", async () => {
        const seen = vi.fn();
        Element.prototype.scrollIntoView = function (this: Element) { seen(this.getAttribute('data-testid')); };
        vi.spyOn(api, 'createMarketplacePost').mockRejectedValue(Object.assign(new Error('Muted until Friday'), { status: 403, code: 'moderation_muted' }));
        const { panel } = await byPlus();
        await press(within(panel).getByRole('button', { name: '🗳️ Poll' }));
        fireEvent.change(panel.querySelector('textarea, input:not([type="checkbox"])')!, { target: { value: 'Which day?' } });
        const boxes = within(panel).getAllByPlaceholderText(/Option/);
        fireEvent.change(boxes[0], { target: { value: 'Saturday' } });
        fireEvent.change(boxes[1], { target: { value: 'Sunday' } });
        await press(within(panel).getByRole('button', { name: '🗳️ Create Poll' }));
        await waitFor(() => expect(within(panel).getByTestId('post-refusal')).toBeTruthy());
        expect(seen).toHaveBeenCalledWith('post-refusal');
        delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    });

    it('a reload keeps the words typed a moment before it', async () => {
        const { panel } = await byPlus();
        await press(within(panel).getByRole('button', { name: '🟢 Offer' }));
        type(panel, 'What do you need/offer?', 'Lemons');
        act(() => { window.dispatchEvent(new Event('pagehide')); });
        expect(localStorage.getItem('beanpool_composer_draft') ?? JSON.stringify(localStorage)).toContain('Lemons');
    });

    it.each([['lands', true, 'Close new post'], ['fails', false, 'Close new post'], ['lands', true, 'Back']] as const)('left while it is sending, a send that %s opens, asks and loses nothing (%#)', async (_name, lands, way) => {
        let answer!: () => void;
        vi.spyOn(api, 'createMarketplacePost').mockImplementation(() => new Promise((resolve, reject) => {
            answer = () => (lands ? resolve({ success: true, post: { id: 'p1' } } as any) : reject(new Error('offline')));
        }));
        const { view, panel, onNavigate } = await byPlus();
        await press(within(panel).getByRole('button', { name: '🟢 Offer' }));
        type(panel, 'What do you need/offer?', 'Lemons');
        pickCategory(panel);
        type(panel, 'Describe what you need/offer...', 'From my tree');
        await pickPhoto(panel);
        await press(within(panel).getByRole('button', { name: /Drop a pin/ }));
        await tapMap();
        await confirmPin();
        type(panel, 'Beans', '2');
        await press(within(panel).getByRole('button', { name: 'Post Offer' }));
        await press(within(panel).getByRole('button', { name: way }));
        expect(view.queryByTestId('map-new-post-panel')).toBeNull();
        await act(async () => { answer(); });
        expect(onNavigate).not.toHaveBeenCalled();
        expect(window.alert).not.toHaveBeenCalled();
        expect(view.queryByTestId('map-new-post-panel')).toBeNull();
        // Landed: the post is not offered back. Failed: it is, as it was.
        await press(view.getByRole('button', { name: 'New Post' }));
        const again = await view.findByTestId('map-new-post-panel');
        expect(within(again).queryByDisplayValue('Lemons') === null).toBe(lands);
    });
});
