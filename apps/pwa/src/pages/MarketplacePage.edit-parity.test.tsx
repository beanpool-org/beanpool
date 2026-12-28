/**
 * Web create-vs-edit field parity (feat/edit-parity):
 *
 * 1. Table guard: extracts every listing payload key sent by the web Offer/Need create form
 *    (`pages/MapPage.tsx` `createMarketplacePost({...})`) and asserts every single one is covered
 *    in `WEB_CREATE_FIELDS` AND handled by the edit form (`pages/MarketplacePage.tsx`) and
 *    `lib/api.ts` `updateMarketplacePost` (either editable or shown read-only with a reason for
 *    node-immutable fields). Adding a field to `MapPage.tsx` without adding it to edit turns this red.
 * 2. Real render checks of `MarketplacePage` in edit mode: cash-also-needed (Offer & Need wording +
 *    nudge + round-trip), location controls (`My location` + `Drop a pin`), reach chooser, read-only
 *    type and audience scope, read-only price when a non-standing deal is open, and Beans-off hiding.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { StrictMode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MarketplacePage } from './MarketplacePage';
import { ListingLocationField } from '../components/ListingLocationField';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';
import { resetCommunityInfoOnce } from '../lib/visitor-lobby-gate';
import { setLanguage } from '@beanpool/core';

const leafletSpies = vi.hoisted(() => ({
    markerCalls: [] as Array<{ pos: unknown; opts: any }>,
    divIconCalls: [] as any[],
    // The last handler each pin map and marker was given, so a test can tap the map and drag the pin.
    mapOn: {} as Record<string, (e: any) => void>,
    markerOn: {} as Record<string, (e: any) => void>,
}));
vi.mock('leaflet', () => {
    const mapInstance = {
        setView() { return this; },
        on(ev: string, fn: (e: any) => void) { leafletSpies.mapOn[ev] = fn; return this; },
        remove() {},
        getZoom() { return 13; },
    };
    const L = {
        map: () => mapInstance,
        control: { zoom: () => ({ addTo() { return this; } }) },
        tileLayer: () => ({ addTo() { return this; } }),
        divIcon: (opts: any) => {
            leafletSpies.divIconCalls.push(opts);
            return { __isDivIcon: true, opts };
        },
        marker: (pos: unknown, opts: any) => {
            leafletSpies.markerCalls.push({ pos, opts });
            return { addTo() { return this; }, on(ev: string, fn: (e: any) => void) { leafletSpies.markerOn[ev] = fn; return this; }, setLatLng() { return this; } };
        },
    };
    return { default: L, ...L };
});
vi.mock('leaflet/dist/leaflet.css', () => ({}));

vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../lib/blocklist', () => ({ getBlockedUsers: vi.fn(() => []), onBlocklistUpdated: vi.fn(() => () => {}) }));
vi.mock('../lib/geo', () => ({
    loadRadiusSettings: vi.fn(() => null), saveRadiusSettings: vi.fn(), clearRadiusSettings: vi.fn(), haversineDistance: vi.fn(() => 0),
}));
vi.mock('../lib/peer-prefs', () => ({ loadEnabledPeers: vi.fn(() => new Set()), togglePeer: vi.fn() }));
vi.mock('../lib/profile-status', async (orig) => ({
    ...(await orig<typeof import('../lib/profile-status')>()),
    getProfileStatus: vi.fn(async () => ({ complete: true, missingName: false, missingAvatar: false })),
}));
vi.mock('../components/MarketplaceCard', () => ({ MarketplaceCard: ({ post }: { post: { title: string } }) => <div data-testid="card-stub">{post.title}</div> }));
vi.mock('../components/PollCard', () => ({ PollCard: () => null }));
vi.mock('../components/EventCard', () => ({ EventCard: () => null, EventDetail: () => null }));
vi.mock('../components/YourEvents', () => ({ YourEvents: () => null }));
vi.mock('../components/CategoryPickerModal', () => ({ CategoryPickerModal: () => null }));
vi.mock('../components/MyDealsModal', () => ({ MyDealsModal: () => null }));
vi.mock('../components/PricingGuideModal', () => ({ PricingGuideModal: () => null }));
vi.mock('../components/ActivityWaterfall', () => ({ ActivityWaterfall: () => null }));
vi.mock('../components/ExampleListings', () => ({ ExampleListings: () => null }));
vi.mock('../components/ImageLightbox', () => ({ ImageLightbox: () => null }));

let info: Record<string, unknown> = { features: { beans: true, escrow: true, perItem: true } };
vi.mock('../lib/visitor-lobby-gate', async (orig) => ({
    ...(await orig<typeof import('../lib/visitor-lobby-gate')>()),
    communityInfoOnce: vi.fn(async () => info),
    joinInFlight: vi.fn(async () => false),
}));

const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, rel), 'utf-8');

// ── 1. Table test: every field offered on web Create must exist on web Edit ──────────────────────────────────
interface WebFieldRule {
    field: string;
    createPattern: RegExp;
    editPattern: RegExp;
    apiUpdatePattern?: RegExp;
    mode: 'editable' | 'readonly-immutable' | 'detail-row';
}

const WEB_CREATE_FIELDS: readonly WebFieldRule[] = [
    { field: 'type', createPattern: /setNewPostType\(/, editPattern: /data-testid="edit-type-readonly"/, mode: 'readonly-immutable' },
    { field: 'audienceScope', createPattern: /\{renderAudience\(\)\}[\s\S]*\.\.\.audienceSent\(audience\)|\.\.\.audienceSent\(audience\)[\s\S]*\{renderAudience\(\)\}/, editPattern: /data-testid="edit-audience-readonly"/, mode: 'readonly-immutable' },
    { field: 'targetGroupId', createPattern: /chooseAudience\(e\.target\.value === 'everyone' \? EVERYONE : audienceOfGroup\(/, editPattern: /data-testid="edit-audience-readonly"/, mode: 'readonly-immutable' },
    { field: 'category', createPattern: /setNewPostCategory\(/, editPattern: /value=\{editCategory\}/, apiUpdatePattern: /category\?:\s*string/, mode: 'editable' },
    { field: 'tags', createPattern: /<TagPicker/, editPattern: /<TagPicker/, apiUpdatePattern: /tags\?:\s*string\[\]/, mode: 'editable' },
    { field: 'freeTags', createPattern: /freeTags=\{newPostFreeTags\}/, editPattern: /freeTags=\{editFreeTags\}/, apiUpdatePattern: /freeTags\?:\s*string\[\]/, mode: 'editable' },
    { field: 'lat', createPattern: /renderLocationPicker\(\)/, editPattern: /<ListingLocationField/, apiUpdatePattern: /lat\?:\s*number/, mode: 'editable' },
    { field: 'lng', createPattern: /renderLocationPicker\(\)/, editPattern: /<ListingLocationField/, apiUpdatePattern: /lng\?:\s*number/, mode: 'editable' },
    { field: 'title', createPattern: /value=\{newPostTitle\}/, editPattern: /value=\{editTitle\}/, apiUpdatePattern: /title\?:\s*string/, mode: 'editable' },
    { field: 'price_c', createPattern: /value=\{newPostCredits\}/, editPattern: /value=\{editCredits\}/, apiUpdatePattern: /price_c\?:\s*number/, mode: 'editable' },
    { field: 'priceType', createPattern: /priceUnitsOffered\(/, editPattern: /priceUnitsOffered\(/, apiUpdatePattern: /priceType\?:/, mode: 'editable' },
    { field: 'unitsLeft', createPattern: /<PerItemFields/, editPattern: /<PerItemFields/, apiUpdatePattern: /unitsLeft\?:\s*number/, mode: 'editable' },
    { field: 'lot', createPattern: /<PerItemFields/, editPattern: /<PerItemFields/, apiUpdatePattern: /lot\?:/, mode: 'editable' },
    { field: 'repeatable', createPattern: /<RepeatableField/, editPattern: /<RepeatableField/, apiUpdatePattern: /repeatable\?:\s*boolean/, mode: 'editable' },
    { field: 'cashAlsoNeeded', createPattern: /<CashAlsoNeededField/, editPattern: /<CashAlsoNeededField/, apiUpdatePattern: /cashAlsoNeeded\?:\s*boolean/, mode: 'editable' },
    { field: 'shopId', createPattern: /<ShopToggle/, editPattern: /<ShopToggle/, apiUpdatePattern: /shopId\?:\s*string \| null/, mode: 'editable' },
    { field: 'reach', createPattern: /<ListingReachField/, editPattern: /<ListingReachField/, apiUpdatePattern: /reach\?:\s*PostReach/, mode: 'editable' },
    { field: 'reachPeers', createPattern: /reachPeers=\{newPostReachPeers\}/, editPattern: /reachPeers=\{editReachPeers\}/, apiUpdatePattern: /reachPeers\?:\s*string\[\]/, mode: 'editable' },
    { field: 'description', createPattern: /value=\{newPostDescription\}/, editPattern: /value=\{editDescription\}/, apiUpdatePattern: /description\?:\s*string/, mode: 'editable' },
    { field: 'photos', createPattern: /renderPhotoPicker\(/, editPattern: /setEditPhotos\(/, apiUpdatePattern: /photos\?:\s*string\[\]/, mode: 'editable' },
    { field: 'alsoOnGlobal', createPattern: /<ShowOnGlobalTick/, editPattern: /<ShowOnGlobalHostRow/, mode: 'detail-row' },
];

const WEB_CREATE_ONLY_META = new Set(['authorPublicKey']);

describe('web create-vs-edit field parity table', () => {
    const createSrc = read('./MapPage.tsx');
    const editSrc = read('./MarketplacePage.tsx');
    const apiSrc = read('../lib/api.ts');
    const updateApiBlock = apiSrc.slice(apiSrc.indexOf('export async function updateMarketplacePost('), apiSrc.indexOf('export interface EventNextDate'));

    it('every payload key sent by Offer/Need createMarketplacePost({...}) in MapPage.tsx is in WEB_CREATE_FIELDS (fails if a new create field is added without edit parity)', () => {
        const start = createSrc.indexOf('const made = await createMarketplacePost({');
        expect(start).toBeGreaterThan(0);
        const end = createSrc.indexOf('});', start);
        const body = createSrc.slice(start, end);
        const foundKeys = new Set<string>();
        for (const m of body.matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g)) {
            const k = m[1];
            if (WEB_CREATE_ONLY_META.has(k) || k === 'fields') continue;
            foundKeys.add(k);
        }
        // Shorthand properties inside the object literal (`audienceScope,`, `shopId }`)
        if (/\baudienceScope\b/.test(body)) foundKeys.add('audienceScope');
        if (/\bshopId\b/.test(body)) foundKeys.add('shopId');
        if (/\btargetGroupId\b/.test(body)) foundKeys.add('targetGroupId');
        const tableKeys = new Set(WEB_CREATE_FIELDS.map((r) => r.field));
        const missing = [...foundKeys].filter((k) => !tableKeys.has(k));
        expect(missing, `New field(s) in MapPage.tsx createMarketplacePost body missing from edit parity table: ${missing.join(', ')}`).toEqual([]);
    });

    it.each(WEB_CREATE_FIELDS)('field "$field" ($mode) is present on web create and covered on web edit', ({ field, createPattern, editPattern, apiUpdatePattern, mode }) => {
        expect(createSrc, `MapPage create missing ${field}`).toMatch(createPattern);
        expect(editSrc, `MarketplacePage edit missing ${field}`).toMatch(editPattern);
        if (mode === 'editable' && apiUpdatePattern) {
            expect(updateApiBlock, `api.ts updateMarketplacePost missing ${field}`).toMatch(apiUpdatePattern);
        }
    });
});

// ── 2. Render checks of web Edit Post form ───────────────────────────────────────────────────────────────────
const ME = 'me-pk';
const identity: BeanPoolIdentity = { publicKey: ME, privateKey: 'k', callsign: 'Marty', createdAt: '2026-09-17T00:00:00.000Z' };
const TODAY = new Date().toISOString();
const PHOTO = '/api/marketplace/posts/p-1/photos/0?k=abc';

const basePost = (over: Record<string, unknown> = {}) => ({
    id: 'p-1', type: 'offer', category: 'tools', title: 'Trailer hire', description: 'Needs fuel money',
    price_c: 2000, priceType: 'fixed', status: 'active', active: true, repeatable: false, cashAlsoNeeded: true,
    lat: -28.55, lng: 153.50, reach: 'local', reachPeers: [],
    authorPublicKey: ME, authorCallsign: 'Marty', createdAt: TODAY, photos: [PHOTO], audienceScope: 'public',
    ...over,
});

function stubNode(listing: Record<string, unknown>, peers: api.ReachablePeer[] = []) {
    vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (f?: any) => (f?.id && f.id !== listing.id ? [] : f?.author ? [] : [listing]) as any);
    vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
    vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
    vi.spyOn(api, 'getTreasury').mockResolvedValue(null);
    vi.spyOn(api, 'getMembers').mockResolvedValue([]);
    vi.spyOn(api, 'getNodeInfo').mockResolvedValue({ peerNodes: [] } as any);
    vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
    vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 10000, isBlockedFromTrading: false, keeperOf: [] } as any);
    vi.spyOn(api, 'getGroups').mockResolvedValue([]);
    vi.spyOn(api, 'getCommissionCapacity').mockResolvedValue({ links: [] });
    vi.spyOn(api, 'getCommunityMe').mockResolvedValue({ publicKey: ME } as any);
    vi.spyOn(api, 'getMemberProfile').mockResolvedValue({ avatar: null, bio: '' } as any);
    vi.spyOn(api, 'getMemberRatings').mockResolvedValue({ ratings: [], average: 0, count: 0 } as any);
    vi.spyOn(api, 'getRatingsGiven').mockResolvedValue({ ratings: [] });
    vi.spyOn(api, 'getMyMarketplaceTransactions').mockResolvedValue([]);
    vi.spyOn(api, 'getReachablePeers').mockResolvedValue({ peers });
}

async function settle() {
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
}

async function openEdit(listing: Record<string, unknown>, opts: { peers?: api.ReachablePeer[]; deals?: unknown[] } = {}) {
    stubNode(listing, opts.peers ?? []);
    render(<MarketplacePage identity={identity} isMember={true} openPostId={String(listing.id)} onPostOpened={() => {}} transactions={(opts.deals ?? []) as any} onRefreshTransactions={vi.fn()} />);
    await screen.findByRole('heading', { name: new RegExp(String(listing.title)) });
    await settle();
    await waitFor(() => expect(screen.getByText('✏️ Edit Post')).toBeInTheDocument());
    await act(async () => { fireEvent.click(screen.getByText('✏️ Edit Post')); });
    await settle();
}

beforeEach(() => {
    vi.restoreAllMocks();
    leafletSpies.markerCalls.length = 0;
    leafletSpies.divIconCalls.length = 0;
    leafletSpies.mapOn = {};
    leafletSpies.markerOn = {};
    localStorage.clear();
    resetCommunityInfoOnce();
    info = { features: { beans: true, escrow: true, perItem: true } };
});
afterEach(() => { cleanup(); setLanguage('en'); });

describe('web Edit Post form behaviour', () => {
    it('shows cash-also-needed ticked with Offer wording & nudge, unticking + changing reach + location saves all fields', async () => {
        const listing = basePost();
        const update = vi.spyOn(api, 'updateMarketplacePost').mockResolvedValue({ success: true, post: listing as any });
        Object.defineProperty(navigator, 'geolocation', {
            configurable: true,
            value: {
                getCurrentPosition: (ok: (pos: any) => void) => ok({ coords: { latitude: -28.61234, longitude: 153.61234 } }),
            },
        });

        await openEdit(listing, { peers: [{ peerId: 'peer-riverside', callsign: 'Riverside' } as any] });

        // Read-only type & audience scope
        expect(screen.getByTestId('edit-type-readonly')).toHaveTextContent('Listing type stays as posted');
        expect(screen.getByTestId('edit-audience-readonly')).toHaveTextContent('Who can see it stays as it is');

        // Cash box starts checked with Offer wording and nudge
        const cashLabel = screen.getByTestId('edit-cash-also-needed');
        const cashInput = cashLabel.querySelector('input[type="checkbox"]') as HTMLInputElement;
        expect(cashInput.checked).toBe(true);
        expect(cashLabel).toHaveTextContent('Cash also needed — for fuel or materials');
        expect(screen.getByTestId('edit-cash-also-needed-nudge')).toHaveTextContent('not your time, not your tools');

        // Untick cash, use My location, change reach to Everywhere, Save
        fireEvent.click(cashInput);
        expect(cashInput.checked).toBe(false);
        expect(screen.queryByTestId('edit-cash-also-needed-nudge')).toBeNull();

        fireEvent.click(screen.getByTestId('edit-location-my-location'));
        fireEvent.click(screen.getByTestId('edit-reach-everywhere'));

        await act(async () => { fireEvent.click(screen.getByText('💾 Save')); });
        await waitFor(() => expect(update).toHaveBeenCalled());
        const sent = update.mock.calls[0][2] as Record<string, unknown>;
        expect(sent).toMatchObject({
            cashAlsoNeeded: false,
            lat: -28.6123,
            lng: 153.6123,
            reach: 'everywhere',
        });
    });

    it('uses Need wording & Need nudge for cash-also-needed on a Need and saves cashAlsoNeeded: true', async () => {
        const need = basePost({ type: 'need', cashAlsoNeeded: false });
        const update = vi.spyOn(api, 'updateMarketplacePost').mockResolvedValue({ success: true, post: need as any });
        await openEdit(need);

        const cashLabel = screen.getByTestId('edit-cash-also-needed');
        const cashInput = cashLabel.querySelector('input[type="checkbox"]') as HTMLInputElement;
        expect(cashLabel).toHaveTextContent("I'll pay cash too — for fuel or materials");
        expect(cashInput.checked).toBe(false);

        fireEvent.click(cashInput);
        expect(screen.getByTestId('edit-cash-also-needed-nudge')).toHaveTextContent('Cash covers fuel or materials the helper buys');

        await act(async () => { fireEvent.click(screen.getByText('💾 Save')); });
        await waitFor(() => expect(update).toHaveBeenCalled());
        expect((update.mock.calls[0][2] as Record<string, unknown>).cashAlsoNeeded).toBe(true);
    });

    it('locks price & unit read-only with reason while a non-standing deal is open', async () => {
        const need = basePost({ type: 'need', cashAlsoNeeded: false });
        const openReq = {
            id: 'tx-1', postId: 'p-1', status: 'requested', buyerPublicKey: ME, sellerPublicKey: 'helper-pk',
            sellerCallsign: 'Helper', amount_c: 2000, createdAt: TODAY,
        };
        await openEdit(need, { deals: [openReq] });

        expect(screen.getByTestId('edit-price-frozen-reason')).toHaveTextContent('This post has a deal in progress');
        expect((screen.getByLabelText('Price') as HTMLInputElement).disabled).toBe(true);
        expect((screen.getByLabelText('Price unit') as HTMLSelectElement).disabled).toBe(true);
    });

    it('omits reach and reachPeers when untouched on a peers listing whose reachPeers were absent', async () => {
        const listing = basePost({ reach: 'peers', reachPeers: undefined });
        const update = vi.spyOn(api, 'updateMarketplacePost').mockResolvedValue({ success: true, post: listing as any });
        await openEdit(listing, { peers: [{ peerId: 'peer-riverside', callsign: 'Riverside' } as any] });

        await act(async () => { fireEvent.click(screen.getByText('💾 Save')); });
        await waitFor(() => expect(update).toHaveBeenCalled());
        const sent = update.mock.calls[0][2] as Record<string, unknown>;
        expect(sent).not.toHaveProperty('reach');
        expect(sent).not.toHaveProperty('reachPeers');
    });

    it('does not let a late reachPeers refetch clobber peer edits made before it resolves', async () => {
        const listing = basePost({ reach: 'peers', reachPeers: undefined });
        const update = vi.spyOn(api, 'updateMarketplacePost').mockResolvedValue({ success: true, post: listing as any });
        let resolveLateFetch!: (rows: any[]) => void;
        let byIdCalls = 0;
        stubNode(listing, [
            { peerId: 'peer-a', callsign: 'Alpha' } as any,
            { peerId: 'peer-b', callsign: 'Beta' } as any,
        ]);
        vi.spyOn(api, 'getMarketplacePosts').mockImplementation(((f?: any) => {
            if (f?.id) {
                byIdCalls += 1;
                if (byIdCalls === 1) return Promise.resolve([listing]);
                return new Promise((resolve) => { resolveLateFetch = resolve; });
            }
            return Promise.resolve(f?.author ? [] : [listing]);
        }) as any);

        render(<MarketplacePage identity={identity} isMember={true} openPostId={String(listing.id)} onPostOpened={() => {}} transactions={[]} onRefreshTransactions={vi.fn()} />);
        await screen.findByRole('heading', { name: new RegExp(String(listing.title)) });
        await settle();
        await waitFor(() => expect(screen.getByText('✏️ Edit Post')).toBeInTheDocument());
        await act(async () => { fireEvent.click(screen.getByText('✏️ Edit Post')); });
        await settle();

        // User chooses Beta before the fallback fetch returns Alpha
        fireEvent.click(screen.getByRole('button', { name: 'Beta' }));
        await act(async () => {
            resolveLateFetch?.([{ ...listing, reachPeers: ['peer-a'] }]);
        });
        await settle();

        await act(async () => { fireEvent.click(screen.getByText('💾 Save')); });
        await waitFor(() => expect(update).toHaveBeenCalled());
        expect(update.mock.calls[0][2]).toMatchObject({ reach: 'peers', reachPeers: ['peer-b'] });
    });

    it('renders the inline Drop a pin map container with relative z-0 stacking context', async () => {
        const listing = basePost();
        await openEdit(listing);
        fireEvent.click(screen.getByTestId('edit-location-drop-pin'));
        const mapEl = screen.getByTestId('edit-location-map');
        expect(mapEl.className).toContain('relative');
        expect(mapEl.className).toContain('z-0');
    });

    it('ListingLocationField respects updated openMembership in async geolocation and ignores results after unmount', () => {
        let onSuccess!: (pos: any) => void;
        Object.defineProperty(navigator, 'geolocation', {
            configurable: true,
            value: {
                getCurrentPosition: (ok: (pos: any) => void) => { onSuccess = ok; },
            },
        });
        const onChange = vi.fn();
        const { rerender, unmount } = render(
            <ListingLocationField lat={null} lng={null} onChange={onChange} openMembership={false} />,
        );
        // Trigger geolocation before communityInfo settles openMembership=true
        fireEvent.click(screen.getByTestId('edit-location-my-location'));
        rerender(<ListingLocationField lat={null} lng={null} onChange={onChange} openMembership={true} />);
        act(() => {
            onSuccess({ coords: { latitude: -28.61234, longitude: 153.61234 } });
        });
        expect(onChange).toHaveBeenCalledTimes(1);
        const [savedLat, savedLng] = onChange.mock.calls[0];
        // ~100m approximation rounds away from the 4-decimal exact coordinate
        expect(savedLat === -28.6123 && savedLng === 153.6123).toBe(false);

        // Unmount while geolocation is in flight must not call onChange
        onChange.mockClear();
        fireEvent.click(screen.getByTestId('edit-location-my-location'));
        unmount();
        act(() => {
            onSuccess({ coords: { latitude: -28.70001, longitude: 153.70001 } });
        });
        expect(onChange).not.toHaveBeenCalled();
    });

    it('ListingLocationField works under React StrictMode, shows loading aria-busy state, and marks geolocation errors with role="alert"', () => {
        let onSuccess!: (pos: any) => void;
        let onError!: () => void;
        Object.defineProperty(navigator, 'geolocation', {
            configurable: true,
            value: {
                getCurrentPosition: (ok: (pos: any) => void, err: () => void) => {
                    onSuccess = ok;
                    onError = err;
                },
            },
        });
        const onChange = vi.fn();
        render(
            <StrictMode>
                <ListingLocationField lat={-28.55} lng={153.50} onChange={onChange} />
            </StrictMode>,
        );
        const btn = screen.getByTestId('edit-location-my-location') as HTMLButtonElement;
        expect(btn.disabled).toBe(false);
        expect(btn.getAttribute('aria-busy')).toBe('false');
        expect(btn.className).toContain('disabled:opacity-60');
        expect(btn.className).toContain('disabled:cursor-wait');

        fireEvent.click(btn);
        expect(btn.disabled).toBe(true);
        expect(btn.getAttribute('aria-busy')).toBe('true');
        expect(btn.textContent).toContain('⏳');

        act(() => {
            onSuccess({ coords: { latitude: -28.61234, longitude: 153.61234 } });
        });
        expect(onChange).toHaveBeenCalledWith(-28.6123, 153.6123);
        expect(btn.disabled).toBe(false);
        expect(btn.getAttribute('aria-busy')).toBe('false');
        expect(btn.textContent).toContain('📍');

        fireEvent.click(btn);
        act(() => { onError(); });
        expect(btn.disabled).toBe(false);
        const alert = screen.getByRole('alert');
        expect(alert.textContent).toContain("Could not get your location");
    });

    it('ListingLocationField passes an explicit L.divIcon to Leaflet markers instead of L.Icon.Default', async () => {
        const onChange = vi.fn();
        render(<ListingLocationField lat={-28.55} lng={153.50} onChange={onChange} />);
        fireEvent.click(screen.getByTestId('edit-location-drop-pin'));
        await waitFor(() => expect(leafletSpies.markerCalls.length).toBeGreaterThanOrEqual(1));
        expect(leafletSpies.divIconCalls.length).toBeGreaterThanOrEqual(1);
        expect(leafletSpies.markerCalls[0].opts.draggable).toBe(true);
        expect(leafletSpies.markerCalls[0].opts.icon?.__isDivIcon).toBe(true);
    });
});

// ── 3. The button that set the pin is the one lit, as on the phone's edit form (ListingLocationRow) ───────────
describe('web Edit Post: which location button is lit', () => {
    let locate: { found: () => void; failed: () => void };
    beforeEach(() => {
        Object.defineProperty(navigator, 'geolocation', {
            configurable: true,
            value: {
                getCurrentPosition: (ok: (pos: any) => void, err: () => void) => {
                    locate = { found: () => ok({ coords: { latitude: -28.61234, longitude: 153.61234 } }), failed: err };
                },
            },
        });
    });

    type At = { lat: number; lng: number } | null;
    const SAVED: At = { lat: -28.55, lng: 153.5 };
    function Field({ start, arrives }: { start: At; arrives?: At }) {
        const [at, setAt] = useState(start);
        return (
            <>
                <ListingLocationField lat={at?.lat ?? null} lng={at?.lng ?? null} onChange={(lat, lng) => setAt({ lat, lng })} openMembership />
                {arrives && <button type="button" onClick={() => setAt(arrives)}>arrives</button>}
            </>
        );
    }
    const mineButton = () => screen.getByTestId('edit-location-my-location');
    const pinButton = () => screen.getByTestId('edit-location-drop-pin');
    const lit = () => [mineButton(), pinButton()].map((b) => b.className.includes('ring-1'));
    const pressed = () => [mineButton(), pinButton()].map((b) => b.getAttribute('aria-pressed') === 'true');

    const press = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
    const mapReady = () => waitFor(() => expect(leafletSpies.mapOn.click).toBeTypeOf('function'));
    const STEPS = {
        openMap: async () => { await press(pinButton()); await mapReady(); },
        closeMap: async () => { await press(pinButton()); leafletSpies.mapOn = {}; },
        tapMap: () => act(async () => { leafletSpies.mapOn.click({ latlng: { lat: -28.7, lng: 153.4 } }); }),
        dragPin: () => act(async () => { leafletSpies.markerOn.dragend({ target: { getLatLng: () => ({ lat: -28.71, lng: 153.41 }) } }); }),
        found: async () => { await press(mineButton()); await act(async () => { locate.found(); }); },
        failed: async () => { await press(mineButton()); await act(async () => { locate.failed(); }); },
        approximate: () => press(screen.getByRole('button', { name: 'Approximate (~100m)' })),
        exact: () => press(screen.getByRole('button', { name: 'Use the exact spot' })),
    };
    const NEITHER = [false, false];
    const MINE = [true, false];
    const PIN = [false, true];

    it.each<[string, At, (keyof typeof STEPS)[], boolean[]]>([
        ['a saved location, nothing pressed', SAVED, [], NEITHER],
        ['no location', null, [], NEITHER],
        ['the pin map open', SAVED, ['openMap'], PIN],
        ['the pin map opened and closed untouched', SAVED, ['openMap', 'closeMap'], NEITHER],
        ['the map tapped', SAVED, ['openMap', 'tapMap'], PIN],
        ['the map tapped, then closed', SAVED, ['openMap', 'tapMap', 'closeMap'], PIN],
        ['the saved pin dragged, then closed', SAVED, ['openMap', 'dragPin', 'closeMap'], PIN],
        ['My location', SAVED, ['found'], MINE],
        ['My location, then the map open', SAVED, ['found', 'openMap'], PIN],
        ['My location, then the map opened and closed untouched', SAVED, ['found', 'openMap', 'closeMap'], MINE],
        ['My location, then the map tapped and closed', SAVED, ['found', 'openMap', 'tapMap', 'closeMap'], PIN],
        ['the map tapped, then My location', SAVED, ['openMap', 'tapMap', 'found'], MINE],
        ['My location failed, which opens the map', SAVED, ['failed'], PIN],
        ['My location failed, map closed', SAVED, ['failed', 'closeMap'], NEITHER],
        ['My location, then the exact spot, then Approximate', SAVED, ['found', 'exact', 'approximate'], MINE],
    ])('%s', async (_name, start, steps, expected) => {
        render(<Field start={start} />);
        for (const step of steps) await STEPS[step]();
        expect(lit()).toEqual(expected);
        expect(pressed()).toEqual(expected);
    });

    it('a pin drawn after the map opened lights Drop a pin when dragged', async () => {
        render(<Field start={null} arrives={SAVED} />);
        await STEPS.openMap();
        expect(leafletSpies.markerCalls).toHaveLength(0);
        await press(screen.getByRole('button', { name: 'arrives' }));
        await STEPS.dragPin();
        await STEPS.closeMap();
        expect(lit()).toEqual(PIN);
    });

    it('in the Edit Post form: neither on opening a saved listing, Drop a pin after a tap and close', async () => {
        await openEdit(basePost());
        expect(lit()).toEqual(NEITHER);
        await STEPS.openMap();
        await STEPS.tapMap();
        await STEPS.closeMap();
        expect(lit()).toEqual(PIN);
    });
});
