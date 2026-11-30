/**
 * The phone's position from Android's own LocationManager (android/.../PlainLocationModule.kt says why): what a phone without
 * Google Play services can still give, where expo-location's every reading goes through Google's fused provider.
 * utils/device-position.ts asks it only after expo-location has failed or answered nothing.
 *
 * null where there is no such module (iOS and the web build, which need none; a phone app built before it was added), when
 * the module answers nothing or throws, or when what it answers isn't a place.
 *
 * Read off globalThis.expo.modules, as modules/boot-clock/index.ts is and for its reason: expo-modules-core does not load in
 * the node test runner, and the post forms' tests load this.
 */
export const PLAIN_LOCATION_MODULE = 'BeanPoolPlainLocation';

export type PlainFix = { latitude: number; longitude: number };

/** A last-known position younger than this is taken at once; an older one only when no fresh reading comes. */
export const FRESH_ENOUGH_MS = 5 * 60_000;

type PlainLocation = {
    lastKnown(): Promise<unknown>;
    current(timeoutMs: number): Promise<unknown>;
};

function plainLocation(): PlainLocation | null {
    return (globalThis as { expo?: { modules?: Record<string, PlainLocation | undefined> } }).expo?.modules?.[PLAIN_LOCATION_MODULE] ?? null;
}

/** A reading as a place, or null: both numbers finite and on the globe. */
export function plainFixOf(raw: unknown): PlainFix | null {
    const r = raw as { latitude?: unknown; longitude?: unknown } | null | undefined;
    const lat = r?.latitude, lng = r?.longitude;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { latitude: lat, longitude: lng };
}

/** How old a reading is, in ms (its `time` is the phone's wall clock when it was taken); Infinity when it says no time. */
function ageOf(raw: unknown, now: number): number {
    const time = (raw as { time?: unknown } | null | undefined)?.time;
    return typeof time === 'number' && Number.isFinite(time) ? Math.max(0, now - time) : Infinity;
}

/** Whether this build carries the module (an Android phone app built with it). */
export function hasPlainLocation(): boolean {
    return plainLocation() !== null;
}

/**
 * Where the phone is, from its own providers: a last-known position under FRESH_ENOUGH_MS old at once, else one fresh
 * reading within `timeoutMs`, else the older last-known one; null if none of them gives a place.
 */
export async function readPlainLocation(timeoutMs: number, now: () => number = Date.now): Promise<PlainFix | null> {
    const mod = plainLocation();
    if (!mod) return null;
    let last: unknown = null;
    try {
        last = await mod.lastKnown();
    } catch { last = null; }
    const lastFix = plainFixOf(last);
    if (lastFix && ageOf(last, now()) <= FRESH_ENOUGH_MS) return lastFix;
    try {
        const fresh = plainFixOf(await mod.current(timeoutMs));
        if (fresh) return fresh;
    } catch { /* the older one, if any */ }
    return lastFix;
}
