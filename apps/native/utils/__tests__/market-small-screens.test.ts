/**
 * The phone Market on a small screen (DESIGN-market-small-screens-2612, slice SM2): what is remembered, and where the round
 * "+" sits. The rows and More's contents are held in market-filters.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ map: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: async (k: string) => store.map.get(k) ?? null,
        setItem: async (k: string, v: string) => { store.map.set(k, v); },
    },
}));

import { fabBottomDp, fabClearanceDp, fabStepsAside, FAB_BOTTOM_DP } from '../fab-band';
import { parseMarketRemembered, readMarketRemembered, rememberMarket } from '../market-remember';
import { isSmallScreen } from '../small-screen';
import { MARKET_REMEMBERED_STORE_KEY } from '../storage-keys';

beforeEach(() => store.map.clear());

describe('what the Market remembers', () => {
    it('keeps the view, the distance and Beans only, each written over only its own', async () => {
        await rememberMarket({ view: 'grid' });
        void rememberMarket({ beansOnly: true });
        await rememberMarket({ distance: { radiusKm: 5, lat: 1, lng: 2 } });
        expect(await readMarketRemembered()).toEqual({ view: 'grid', beansOnly: true, distance: { radiusKm: 5, lat: 1, lng: 2 } });
        await rememberMarket({ distance: null });
        expect(await readMarketRemembered()).toEqual({ view: 'grid', beansOnly: true, distance: null });
    });

    it('a new phone, or anything unreadable, remembers nothing', async () => {
        expect(await readMarketRemembered()).toEqual({});
        store.map.set(MARKET_REMEMBERED_STORE_KEY, 'not json');
        expect(await readMarketRemembered()).toEqual({});
        expect(parseMarketRemembered('{"view":"wall","distance":{"radiusKm":-1,"lat":0,"lng":0},"beansOnly":"yes"}')).toEqual({});
    });
});

describe('the round + on the oldest phone', () => {
    it('is small at 320 dp with 1.3x text and at 360 dp with 1.3x; not at 360 with normal text', () => {
        expect(isSmallScreen(320, 1.3)).toBe(true);
        expect(isSmallScreen(360, 1.3)).toBe(true);
        expect(isSmallScreen(360, 1)).toBe(false);
    });

    it('sits whole above Android\'s bar, and stays at 32 dp where there is none', () => {
        expect(fabBottomDp(48)).toBeGreaterThan(48);
        expect(fabBottomDp(0)).toBe(FAB_BOTTOM_DP);
    });

    it('lists keep the extra room, and the band it steps aside for moves up with it', () => {
        const lift = fabBottomDp(48) - FAB_BOTTOM_DP;
        expect(fabClearanceDp(1.3, 48)).toBe(fabClearanceDp(1.3) + lift);
        // Actions just above the old band are under the button once it has moved up.
        const at = { top: 430, bottom: 460, scrollY: 0 };
        expect(fabStepsAside(at, 0, 569)).toBe(false);
        expect(fabStepsAside(at, 0, 569, 48)).toBe(true);
    });
});
