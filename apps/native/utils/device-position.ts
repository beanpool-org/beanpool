/**
 * Where the phone is, for a tap that asked for it ("My location" on a post, an event or the community's radius), once the
 * permission is granted. The caller asks for the permission at that tap and never before (Marty, 26 Oct: permissions only
 * when asked); this reads, and asks for nothing.
 *
 * Three tries, each with a time limit, so a phone without Google Play services still gets a place (walk, 27 Nov 2026: an
 * AOSP emulator with every mock provider set said "Could not get your location"):
 *  1. expo-location's fresh reading. On Android it goes through Google's fused provider, which a phone without Play services
 *     (GrapheneOS without sandboxed Play) does not have, so there it fails; and it takes no time limit of its own.
 *  2. expo-location's last-known position (the same Google provider on Android; on iOS, Core Location's).
 *  3. Android's own providers (GPS, network, the phone's own fused one) through modules/plain-location, which needs no Play
 *     services. Absent on iOS, on the web and in a phone app built before it: then this try gives nothing.
 */
import { readPlainLocation } from '../modules/plain-location';

/** How long each try may take: a reading with no answer by then is dropped and the next try asked. */
export const POSITION_TIME_LIMIT_MS = 15_000;

export type DevicePosition = { latitude: number; longitude: number };

/** The parts of expo-location this reads: passed in, so a screen that imports it either way (and its tests' mock) is used. */
export type PositionSource = {
    getCurrentPositionAsync?(options?: { accuracy?: number }): Promise<unknown>;
    getLastKnownPositionAsync?(): Promise<unknown>;
};

function positionOf(reading: unknown): DevicePosition | null {
    const c = (reading as { coords?: { latitude?: unknown; longitude?: unknown } } | null | undefined)?.coords;
    const lat = c?.latitude, lng = c?.longitude;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { latitude: lat, longitude: lng };
}

/** `work`, or null once `ms` have passed or it fails. The work itself goes on; its answer is dropped. */
async function within<T>(work: () => Promise<T>, ms: number): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            work(),
            new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); }),
        ]);
    } catch {
        return null;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

/** The phone's position by the three tries above, or null when none of them gives one. */
export async function readDevicePosition(
    location: PositionSource,
    opts: { accuracy?: number; timeLimitMs?: number } = {},
): Promise<DevicePosition | null> {
    const limit = opts.timeLimitMs ?? POSITION_TIME_LIMIT_MS;
    if (typeof location.getCurrentPositionAsync === 'function') {
        const options = opts.accuracy != null ? { accuracy: opts.accuracy } : {};
        const fresh = positionOf(await within(() => location.getCurrentPositionAsync!(options), limit));
        if (fresh) return fresh;
    }
    if (typeof location.getLastKnownPositionAsync === 'function') {
        const last = positionOf(await within(() => location.getLastKnownPositionAsync!(), limit));
        if (last) return last;
    }
    return readPhoneOwnPosition(limit);
}

/**
 * Try 3 alone, for a screen that keeps its own expo-location reading and time limit (AreaPicker, find-community) and only
 * needs the phone's own providers once that reading has failed. null on iOS, the web and an older build.
 */
export function readPhoneOwnPosition(limitMs: number = POSITION_TIME_LIMIT_MS): Promise<DevicePosition | null> {
    // The module keeps its own limit on a fresh reading; the extra second covers its last-known look before it.
    return within(() => readPlainLocation(limitMs), limitMs + 1_000);
}
