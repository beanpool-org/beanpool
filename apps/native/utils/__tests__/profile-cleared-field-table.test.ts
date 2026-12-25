import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import Module from 'node:module';
import { DatabaseSync } from 'node:sqlite';

/**
 * A cleared profile field stays cleared, and the phone never publishes its old copy over the community's value (walk 25 Dec
 * 2026, row F: Settings → Profile → clear Bio → Save → relaunch, and the old bio was back in the editor; the node had cleared
 * it, and the phone's copy could later be sent back over it).
 *
 * The invariant (utils/own-profile-fields.ts), for the bio and the contact, the profile fields the editor shows that no
 * member sync carried:
 *   1. a field changes only by the member's own Save or by what the community says it holds;
 *   2. "not sent" is never "cleared": a field left out keeps what it holds, an emptied one is written empty;
 *   3. a publish carries only what the member changed there and the community has not taken yet, never the row's copy;
 *   4. what waits to be sent stands over the community's answer until the community takes it.
 *
 * One table walks the ways a bio or contact changes on the phone: a Save online, a Save offline and its retry, and a change
 * made on the web that the next sync brings. Each row runs the phone's real code (db.ts updateMemberProfile,
 * pushProfileToServer and applyDelta through pillar-sync's performSync, pending-profile-sync.ts) on a SQLite copy per
 * community, against a stub community that keeps the member's profile as it takes it, lists it in its member directory with
 * the time it last changed, and answers the member's own GET /api/profile/<key> as the server does (routes/community.ts).
 */

const HERE = 'https://riverside.example.org';
const ME = 'ab'.repeat(32);

const files = new Map<string, DatabaseSync>();
const params = (p: unknown) => (p === undefined ? [] : Array.isArray(p) ? p : [p]) as any[];
function adapterFor(name: string) {
    let sql = files.get(name);
    if (!sql) {
        sql = new DatabaseSync(':memory:');
        files.set(name, sql);
    }
    const file = sql;
    return {
        runAsync: async (q: string, p?: unknown) => {
            const r = file.prepare(q).run(...params(p));
            return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
        },
        execAsync: async (q: string) => { file.exec(q); },
        getAllAsync: async (q: string, p?: unknown) => file.prepare(q).all(...params(p)),
        getFirstAsync: async (q: string, p?: unknown) => file.prepare(q).get(...params(p)) ?? null,
        closeAsync: async () => {},
        withTransactionAsync: async (cb: () => Promise<void>) => { await cb(); },
    };
}

const store = new Map<string, string>();
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn(async (name: string) => adapterFor(name)) }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => store.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => { store.set(k, String(v)); }),
        removeItem: vi.fn(async (k: string) => { store.delete(k); }),
        getAllKeys: vi.fn(async () => [...store.keys()]),
        multiRemove: vi.fn(async (ks: string[]) => { for (const k of ks) store.delete(k); }),
    },
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'test-uuid', getRandomBytes: () => new Uint8Array(16) }));
vi.mock('expo-file-system/legacy', () => ({
    cacheDirectory: '/tmp/cache/',
    getInfoAsync: vi.fn().mockResolvedValue({ exists: false }),
    makeDirectoryAsync: vi.fn().mockResolvedValue(undefined),
    writeAsStringAsync: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('expo-constants', () => ({ default: { expoConfig: undefined } }));
vi.mock('../identity', () => ({ loadIdentity: vi.fn(async () => ({ publicKey: ME, privateKey: 'aa', callsign: 'Marty' })) }));
vi.mock('../nodes', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../nodes')>()),
    getDatabaseFilenameForNode: vi.fn((url: string | null) => (url ? `beanpool_${new URL(url).hostname}.db` : 'beanpool_none.db')),
}));
vi.mock('../canonical-profile', () => ({ getCanonicalProfile: vi.fn(async () => null), saveCanonicalProfile: vi.fn(async () => {}) }));
vi.mock('../crypto', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../crypto')>()),
    buildSignedHeaders: vi.fn(async () => ({ 'x-test-signature': 'signed' })),
}));

const realLoad = (Module as any)._load;
(Module as any)._load = function (request: string, ...rest: any[]) {
    if (request === 'react-native') return { DeviceEventEmitter: { emit: () => {} } };
    return realLoad.call(this, request, ...rest);
};
afterAll(() => { (Module as any)._load = realLoad; });

import { closeDB, getDb, updateMemberProfile } from '../db';
import { performSync, resetSyncFingerprints } from '../../services/pillar-sync';
import { keepPendingProfileChange, pendingProfileChange } from '../pending-profile-sync';
import { retireParkedPickAfterPublish } from '../avatar-value';

type Contact = { value: string; visibility: string } | null;
/**
 * The community: the member's profile as it holds it (the server's MemberProfile: bio '' when empty, contact null when
 * empty), when it last changed (the directory's profileUpdatedAt), every profile update it was sent, and whether it
 * takes updates ('ok') or is busy (503 to an update; it still answers reads).
 */
const node = {
    held: { callsign: 'Marty', bio: '', contact: null as Contact },
    stamp: '2026-12-01T00:00:00.000Z',
    updates: [] as any[],
    mode: 'ok' as 'ok' | 'busy',
};

function answer(status: number, body: unknown) {
    const text = JSON.stringify(body);
    return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, text: async () => text, json: async () => JSON.parse(text) };
}
const fetchMock = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const { pathname } = new URL(url);
    if (pathname === '/api/profile/update' && init?.method === 'POST') {
        const body = JSON.parse(init.body ?? '{}');
        node.updates.push(body);
        if (node.mode === 'busy') return answer(503, { error: 'busy' });
        // As the server's updateProfile: a field sent is written (an empty one clears it), a field left out is kept.
        if (typeof body.callsign === 'string') node.held.callsign = body.callsign;
        if (body.bio !== undefined) node.held.bio = body.bio ?? '';
        if (body.contact !== undefined) node.held.contact = body.contact?.value ? body.contact : null;
        node.stamp = new Date(Date.parse(node.stamp) + 60_000).toISOString();
        return answer(200, { success: true, profile: { publicKey: ME, avatar: null, ...node.held } });
    }
    if (pathname === `/api/profile/${ME}`) return answer(200, { publicKey: ME, avatar: null, status: 'active', archetype: null, ...node.held });
    if (pathname === '/api/marketplace/posts') return answer(200, []);
    if (pathname === '/api/members') return answer(200, [{ publicKey: ME, callsign: node.held.callsign, avatarUrl: null, profileUpdatedAt: node.stamp }]);
    return answer(404, {});
});

/** The community changes the member's profile itself (an edit made on the web): its directory names the member as changed. */
function changedOnTheWeb(change: { bio?: string; contact?: Contact }) {
    Object.assign(node.held, change);
    node.stamp = new Date(Date.parse(node.stamp) + 3_600_000).toISOString();
}

/** The member's row on this phone, after the app is closed and opened again (the copy read afresh). */
async function rowAfterRelaunch() {
    await closeDB();
    await getDb();
    return (await getDb()).getFirstAsync<{ bio: string | null; contact_value: string | null; contact_visibility: string | null }>(
        'SELECT bio, contact_value, contact_visibility FROM members WHERE public_key = ?', [ME]);
}

/** The phone and the community in step: both hold `bio` and `contact`, as a sync after the last Save leaves them. */
async function inStep(bio: string, contact: Contact) {
    node.held = { callsign: 'Marty', bio, contact };
    await updateMemberProfile(ME, { callsign: 'Marty', bio, contact_value: contact?.value ?? '', contact_visibility: contact?.visibility ?? 'hidden' });
    await performSync();
    node.updates = [];
}

/** Settings' Save as the screen does it: the fields the member touched, '' and null when emptied (settings.tsx). */
async function saveOnline(change: { bio?: string; contact?: Contact }) {
    await fetchMock(`${HERE}/api/profile/update`, { method: 'POST', body: JSON.stringify({ publicKey: ME, ...change }) });
    await updateMemberProfile(ME, {
        callsign: 'Marty',
        ...(change.bio !== undefined ? { bio: change.bio } : {}),
        ...(change.contact !== undefined ? { contact_value: change.contact?.value ?? '', contact_visibility: change.contact?.visibility ?? 'hidden' } : {}),
    });
}

/** Settings' Save with no network: the row is written, and the change waits for this community (settings.tsx offline branch). */
async function saveOffline(change: { callsign?: string; bio?: string; contact?: Contact }) {
    await updateMemberProfile(ME, {
        callsign: change.callsign ?? 'Marty',
        ...(change.bio !== undefined ? { bio: change.bio } : {}),
        ...(change.contact !== undefined ? { contact_value: change.contact?.value ?? '', contact_visibility: change.contact?.visibility ?? 'hidden' } : {}),
    });
    await keepPendingProfileChange(HERE, ME, change);
}

const OLD_CONTACT = { value: 'old@riverside.example', visibility: 'friends' };
const PHOTO = 'data:image/jpeg;base64,/9j/UElDSw==';
const WEB_CONTACT = { value: 'new@riverside.example', visibility: 'community' };

type Row = { bio: string | null; contact_value: string | null; contact_visibility: string | null };
interface Case {
    name: string;
    /** What the member, the phone and the community do. */
    run: () => Promise<void>;
    /** The member's row on the phone after a relaunch. */
    row: Partial<Row>;
    /** What the community holds at the end. */
    held: { bio: string; contact: Contact };
    /** Each profile update the community was sent, as its bio and contact (a field left out is absent). */
    sent?: Array<Record<string, unknown>>;
}

const CASES: Case[] = [
    {
        name: 'bio emptied by an online Save: empty on the phone after a relaunch, and the contact it left out stays',
        run: async () => { await saveOnline({ bio: '' }); },
        row: { bio: '', contact_value: OLD_CONTACT.value, contact_visibility: 'friends' },
        held: { bio: '', contact: OLD_CONTACT },
        sent: [{ bio: '' }],
    },
    {
        name: 'contact emptied by an online Save: empty on the phone after a relaunch, and the bio it left out stays',
        run: async () => { await saveOnline({ contact: null }); },
        row: { bio: 'Grows beans', contact_value: '', contact_visibility: 'hidden' },
        held: { bio: 'Grows beans', contact: null },
        sent: [{ contact: null }],
    },
    {
        name: 'bio emptied offline: the retry sends it emptied, the community clears it, and the phone stays empty',
        run: async () => { await saveOffline({ bio: '' }); await performSync(); },
        row: { bio: '' },
        held: { bio: '', contact: OLD_CONTACT },
        sent: [{ bio: '' }],
    },
    {
        name: 'contact emptied offline: the retry sends null, and the community clears it',
        run: async () => { await saveOffline({ contact: null }); await performSync(); },
        row: { contact_value: '', contact_visibility: 'hidden' },
        held: { bio: 'Grows beans', contact: null },
        sent: [{ contact: null }],
    },
    {
        name: 'an offline rename while the bio changed on the web: the retry sends the name and no bio, and the web\'s bio stands on both',
        run: async () => {
            changedOnTheWeb({ bio: 'Written on the web' });
            await saveOffline({ callsign: 'Marty Renamed' });
            await performSync();
        },
        row: { bio: 'Written on the web', contact_value: OLD_CONTACT.value },
        held: { bio: 'Written on the web', contact: OLD_CONTACT },
        sent: [{}],
    },
    {
        name: 'a bio changed on the web reaches the phone at the next sync',
        run: async () => { changedOnTheWeb({ bio: 'Written on the web' }); await performSync(); },
        row: { bio: 'Written on the web', contact_value: OLD_CONTACT.value },
        held: { bio: 'Written on the web', contact: OLD_CONTACT },
        sent: [],
    },
    {
        name: 'a bio emptied on the web is empty on the phone after the next sync',
        run: async () => { changedOnTheWeb({ bio: '' }); await performSync(); },
        row: { bio: '' },
        held: { bio: '', contact: OLD_CONTACT },
        sent: [],
    },
    {
        name: 'a contact emptied on the web is empty on the phone after the next sync',
        run: async () => { changedOnTheWeb({ contact: null }); await performSync(); },
        row: { bio: 'Grows beans', contact_value: '', contact_visibility: 'hidden' },
        held: { bio: 'Grows beans', contact: null },
        sent: [],
    },
    {
        name: 'a bio saved offline stands over the community\'s older one while it waits, the web\'s new contact still arrives, and then the bio goes',
        run: async () => {
            node.mode = 'busy';
            await saveOffline({ bio: 'Saved on the train' });
            changedOnTheWeb({ contact: WEB_CONTACT });
            await performSync();
            const waiting = await rowAfterRelaunch();
            expect(waiting?.bio, 'still waiting: the member\'s bio, not the community\'s older one').toBe('Saved on the train');
            expect(waiting?.contact_value, 'the contact changed on the web arrived meanwhile').toBe(WEB_CONTACT.value);
            node.mode = 'ok';
            await performSync();
        },
        row: { bio: 'Saved on the train', contact_value: WEB_CONTACT.value, contact_visibility: 'community' },
        held: { bio: 'Saved on the train', contact: WEB_CONTACT },
        sent: [{ bio: 'Saved on the train' }, { bio: 'Saved on the train' }],
    },
    {
        name: 'a bio waiting from an offline Save outlives a photo the wizard then publishes online: the retry still sends the bio',
        run: async () => {
            await saveOffline({ bio: 'Saved offline' });
            await keepPendingProfileChange(HERE, ME, { avatar: PHOTO });
            // Re-run Setup's publish (profile-setup.tsx): the name and the photo, then the parked photo retires.
            await fetchMock(`${HERE}/api/profile/update`, { method: 'POST', body: JSON.stringify({ publicKey: ME, callsign: 'Marty', avatar: PHOTO }) });
            await retireParkedPickAfterPublish({ avatar: PHOTO, clearsParkedPick: true }, HERE);
            await performSync();
        },
        row: { bio: 'Saved offline' },
        held: { bio: 'Saved offline', contact: OLD_CONTACT },
        sent: [{}, { bio: 'Saved offline' }],
    },
];

beforeEach(async () => {
    await closeDB();
    files.clear();
    store.clear();
    node.held = { callsign: 'Marty', bio: '', contact: null };
    node.stamp = '2026-12-01T00:00:00.000Z';
    node.updates = [];
    node.mode = 'ok';
    fetchMock.mockClear();
    (globalThis as any).fetch = fetchMock;
    store.set('beanpool_anchor_url', HERE);
    store.set('beanpool_node_profiles', JSON.stringify({ [HERE]: { profile: 'local', features: {}, checkedAt: new Date().toISOString() } }));
    resetSyncFingerprints();
    await getDb();
});

describe('a bio or contact the member clears stays cleared, and nothing stale is published (walk 25 Dec, row F)', () => {
    it.each(CASES.map(c => [c.name, c] as const))('%s', async (_name, c) => {
        await inStep('Grows beans', OLD_CONTACT);

        await c.run();

        const row = await rowAfterRelaunch();
        expect(row).toMatchObject(c.row);
        expect({ bio: node.held.bio, contact: node.held.contact }).toEqual(c.held);
        if (c.sent) {
            const bioAndContact = node.updates.map(u => Object.fromEntries(Object.entries(u).filter(([k]) => k === 'bio' || k === 'contact')));
            expect(bioAndContact).toEqual(c.sent);
        }
        // Whatever waited has gone once the community took it.
        if (node.mode === 'ok') expect((await pendingProfileChange(HERE, ME))?.bio).toBeUndefined();
    });
});
