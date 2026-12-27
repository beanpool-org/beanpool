/**
 * What the Market remembers on this phone (DESIGN-market-small-screens-2612 §3.1): the view, the distance and Beans only,
 * each written when the member picks it. New members and the group choice are not remembered. It is the account's: a wipe or
 * another account clears it (utils/identity.ts wipeIdentityScopedStorage), as the distance holds where they searched from.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MARKET_REMEMBERED_STORE_KEY } from './storage-keys';

export type MarketView = 'list' | 'grid' | 'compact';

export interface MarketRemembered {
    view?: MarketView;
    /** The Distance chip's circle: null is "no distance". */
    distance?: { radiusKm: number; lat: number; lng: number } | null;
    beansOnly?: boolean;
}

/** Read tolerantly: anything that isn't one of these is left out, and the Market starts as it does on a new phone. */
export function parseMarketRemembered(raw: string | null | undefined): MarketRemembered {
    const out: MarketRemembered = {};
    let v: any;
    try { v = JSON.parse(raw ?? ''); } catch { return out; }
    if (v?.view === 'list' || v?.view === 'grid' || v?.view === 'compact') out.view = v.view;
    const d = v?.distance;
    if (d && Number.isFinite(d.radiusKm) && d.radiusKm > 0 && Number.isFinite(d.lat) && Number.isFinite(d.lng)) {
        out.distance = { radiusKm: d.radiusKm, lat: d.lat, lng: d.lng };
    } else if (d === null) {
        out.distance = null;
    }
    if (typeof v?.beansOnly === 'boolean') out.beansOnly = v.beansOnly;
    return out;
}

export async function readMarketRemembered(): Promise<MarketRemembered> {
    try {
        return parseMarketRemembered(await AsyncStorage.getItem(MARKET_REMEMBERED_STORE_KEY));
    } catch {
        return {};
    }
}

// One write after another, so two quick picks never write over each other.
let writing: Promise<void> = Promise.resolve();

export function rememberMarket(change: MarketRemembered): Promise<void> {
    writing = writing.then(async () => {
        const next = { ...await readMarketRemembered(), ...change };
        await AsyncStorage.setItem(MARKET_REMEMBERED_STORE_KEY, JSON.stringify(next));
    }).catch(() => {});
    return writing;
}
