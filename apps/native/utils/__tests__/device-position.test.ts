/**
 * "My location" on a phone without Google Play services (walk, 27 Nov 2026: an AOSP emulator with every mock provider set
 * said "Could not get your location"). expo-location reads every position on Android through Google's fused provider, so
 * there it fails; utils/device-position.ts then asks the phone's own providers (modules/plain-location).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POSITION_TIME_LIMIT_MS, readDevicePosition, readPhoneOwnPosition } from '../device-position';
import { FRESH_ENOUGH_MS, PLAIN_LOCATION_MODULE, plainFixOf, readPlainLocation } from '../../modules/plain-location';

const NOW = Date.UTC(2026, 10, 30, 1, 0, 0);
const HERE = { latitude: -28.6474, longitude: 153.602 };
const ELSEWHERE = { latitude: -37.065, longitude: 144.217 };

type Plain = { lastKnown: ReturnType<typeof vi.fn>; current: ReturnType<typeof vi.fn> };
let plain: Plain | null = null;

function installPlain(p: Plain | null) {
    plain = p;
    (globalThis as any).expo = p ? { modules: { [PLAIN_LOCATION_MODULE]: p } } : undefined;
}

/** What expo-location answers on a phone without Play services: every reading refused, nothing last known. */
const noPlay = () => ({
    getCurrentPositionAsync: vi.fn(async () => { throw new Error('Location provider is unavailable. Make sure that location services are enabled.'); }),
    getLastKnownPositionAsync: vi.fn(async () => null),
});

beforeEach(() => { vi.useRealTimers(); });
afterEach(() => { installPlain(null); vi.useRealTimers(); });

describe('readDevicePosition: where the phone is, for a tap that asked', () => {
    it('takes expo-location\'s fresh reading when there is one, and asks nothing else', async () => {
        installPlain({ lastKnown: vi.fn(async () => ({ ...ELSEWHERE, time: NOW })), current: vi.fn() });
        const location = { getCurrentPositionAsync: vi.fn(async () => ({ coords: HERE })), getLastKnownPositionAsync: vi.fn() };
        expect(await readDevicePosition(location)).toEqual(HERE);
        expect(location.getCurrentPositionAsync).toHaveBeenCalledWith({});
        expect(location.getLastKnownPositionAsync).not.toHaveBeenCalled();
        expect(plain!.lastKnown).not.toHaveBeenCalled();
    });

    it('passes the accuracy a screen asks for', async () => {
        const location = { getCurrentPositionAsync: vi.fn(async () => ({ coords: HERE })) };
        await readDevicePosition(location, { accuracy: 3 });
        expect(location.getCurrentPositionAsync).toHaveBeenCalledWith({ accuracy: 3 });
    });

    it('without Google Play services, finds the phone through its own providers', async () => {
        installPlain({ lastKnown: vi.fn(async () => null), current: vi.fn(async () => ({ ...HERE, accuracy: 20, time: NOW })) });
        const location = noPlay();
        expect(await readDevicePosition(location)).toEqual(HERE);
        expect(location.getLastKnownPositionAsync).toHaveBeenCalled();
        expect(plain!.current).toHaveBeenCalledWith(POSITION_TIME_LIMIT_MS);
    });

    it('takes expo-location\'s last-known position before the phone\'s own providers', async () => {
        installPlain({ lastKnown: vi.fn(), current: vi.fn() });
        const location = { ...noPlay(), getLastKnownPositionAsync: vi.fn(async () => ({ coords: HERE })) };
        expect(await readDevicePosition(location)).toEqual(HERE);
        expect(plain!.lastKnown).not.toHaveBeenCalled();
    });

    it('a reading that never answers is dropped at the time limit, and the next try is asked', async () => {
        vi.useFakeTimers();
        installPlain({ lastKnown: vi.fn(async () => ({ ...HERE, time: Date.now() })), current: vi.fn() });
        const location = { getCurrentPositionAsync: vi.fn(() => new Promise(() => {})), getLastKnownPositionAsync: vi.fn(() => new Promise(() => {})) };
        const reading = readDevicePosition(location, { timeLimitMs: 1_000 });
        await vi.advanceTimersByTimeAsync(1_000);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(await reading).toEqual(HERE);
    });

    it('answers null, never throws, when nothing gives a place (an iPhone or the web build has no such module)', async () => {
        expect(await readDevicePosition(noPlay())).toBeNull();
        installPlain({ lastKnown: vi.fn(async () => { throw new Error('SecurityException'); }), current: vi.fn(async () => { throw new Error('boom'); }) });
        expect(await readDevicePosition(noPlay())).toBeNull();
        expect(await readDevicePosition({})).toBeNull();
    });

    it('never asks for a permission: the screen asked at the tap, before this', async () => {
        const location = { ...noPlay(), requestForegroundPermissionsAsync: vi.fn(), getForegroundPermissionsAsync: vi.fn() };
        await readDevicePosition(location);
        expect(location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
        expect(location.getForegroundPermissionsAsync).not.toHaveBeenCalled();
    });
});

describe('readPlainLocation: the phone\'s own providers', () => {
    it('takes a last-known position under five minutes old at once', async () => {
        installPlain({ lastKnown: vi.fn(async () => ({ ...HERE, time: NOW - FRESH_ENOUGH_MS + 1 })), current: vi.fn() });
        expect(await readPlainLocation(5_000, () => NOW)).toEqual(HERE);
        expect(plain!.current).not.toHaveBeenCalled();
    });

    it('asks a fresh reading over an older one, and falls back to the older one only when none comes', async () => {
        installPlain({ lastKnown: vi.fn(async () => ({ ...ELSEWHERE, time: NOW - FRESH_ENOUGH_MS - 1 })), current: vi.fn(async () => ({ ...HERE, time: NOW })) });
        expect(await readPlainLocation(5_000, () => NOW)).toEqual(HERE);
        expect(plain!.current).toHaveBeenCalledWith(5_000);
        installPlain({ lastKnown: vi.fn(async () => ({ ...ELSEWHERE, time: NOW - 3_600_000 })), current: vi.fn(async () => null) });
        expect(await readPlainLocation(5_000, () => NOW)).toEqual(ELSEWHERE);
    });

    it('reads only places: numbers on the globe', () => {
        expect(plainFixOf({ latitude: 1, longitude: 2 })).toEqual({ latitude: 1, longitude: 2 });
        for (const bad of [null, undefined, {}, { latitude: '1', longitude: 2 }, { latitude: NaN, longitude: 2 }, { latitude: 91, longitude: 0 }, { latitude: 0, longitude: 181 }]) {
            expect(plainFixOf(bad)).toBeNull();
        }
    });

    it('readPhoneOwnPosition is null where the build has no module', async () => {
        expect(await readPhoneOwnPosition(1_000)).toBeNull();
    });
});

describe('every tap that asks where the phone is goes past Google\'s provider', () => {
    const root = join(__dirname, '..', '..');
    const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
    // The taps that read a fresh position: each goes through readDevicePosition, or keeps its own reading and then asks the
    // phone's own providers (readPhoneOwnPosition). map.tsx is protected (its "locate me" is the map's own, left as it is).
    const THROUGH_HELPER = ['components/ListingFormFields.tsx', 'app/new-listing.tsx', 'components/NewEventModal.tsx', 'components/RadiusPickerModal.tsx'];
    const OWN_READING_THEN_PHONE = ['components/AreaPicker.tsx', 'app/find-community.tsx'];

    it.each(THROUGH_HELPER)('%s reads through readDevicePosition, never getCurrentPositionAsync alone', (rel) => {
        const src = read(rel);
        expect(src).toContain('readDevicePosition(Location');
        expect(src).not.toMatch(/Location\.getCurrentPositionAsync\(/);
    });

    it.each(OWN_READING_THEN_PHONE)('%s asks the phone\'s own providers when its reading fails', (rel) => {
        expect(read(rel)).toContain('readPhoneOwnPosition(');
    });

    it('no other phone screen reads a fresh position from expo-location alone', () => {
        const { execSync } = require('node:child_process') as typeof import('node:child_process');
        const hits = execSync(`grep -rl "getCurrentPositionAsync(" app components utils tools --include=*.ts --include=*.tsx || true`, { cwd: root, encoding: 'utf8' })
            .split('\n').filter(Boolean).filter(f => !f.includes('__tests__') && f !== 'utils/device-position.ts');
        expect(hits.sort()).toEqual(['app/(tabs)/map.tsx', ...OWN_READING_THEN_PHONE].sort());
    });
});
