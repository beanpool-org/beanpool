import { describe, it, expect, vi, beforeEach } from 'vitest';

// A friend removal sticks (bug + UX sweep 23 Dec, bundle B6, finding S8). The invariant, for every way a friend leaves:
//   the community removes them first and this phone's list follows; a removal that didn't go through throws and leaves
//   them listed; and no sync brings back a friend the community's list no longer has. Only an add this phone made while
//   it couldn't reach the community outlives that list, and it is sent again (utils/friends-mirror.ts).
// Before: People's ✕ and "✓ Added" and a profile's "✓ Friend" took the row off here and told the node fire-and-forget
// (removeFriendLocal), and every sync sent each friend the community's list lacked back to it as an add, so a removal made
// offline, on the web, or while a sync was reading came back (and they were told "added you" again).
//
// The phone's real schema over an in-memory SQLite (node:sqlite). Nothing here contacts a node: fetch is a stub that
// plays one community.

const h = vi.hoisted(() => ({ store: new Map<string, string>([['beanpool_anchor_url', 'https://community.example']]) }));

vi.mock('expo-sqlite', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const sql = new DatabaseSync(':memory:');
    (globalThis as any).__phoneSql = sql;
    const params = (p: unknown) => (p === undefined ? [] : Array.isArray(p) ? p : [p]) as any[];
    const adapter = {
        runAsync: vi.fn(async (q: string, p?: unknown) => {
            const r = sql.prepare(q).run(...params(p));
            return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
        }),
        execAsync: vi.fn(async (q: string) => { sql.exec(q); }),
        getAllAsync: vi.fn(async (q: string, p?: unknown) => sql.prepare(q).all(...params(p))),
        getFirstAsync: vi.fn(async (q: string, p?: unknown) => sql.prepare(q).get(...params(p)) ?? null),
        closeAsync: vi.fn(async () => {}),
        withTransactionAsync: vi.fn(async (cb: () => Promise<void>) => { await cb(); }),
    };
    return { openDatabaseAsync: vi.fn(async () => adapter) };
});
vi.mock('expo-file-system/legacy', () => ({ cacheDirectory: '/tmp/cache/' }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => h.store.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => { h.store.set(k, String(v)); }),
        removeItem: vi.fn(async (k: string) => { h.store.delete(k); }),
        getAllKeys: vi.fn(async () => [...h.store.keys()]),
        multiRemove: vi.fn(async (ks: string[]) => { for (const k of ks) h.store.delete(k); }),
    },
}));
vi.mock('expo-crypto', async () => ({ randomUUID: (await import('node:crypto')).randomUUID, getRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('expo-constants', () => ({ default: { expoConfig: undefined } }));
vi.mock('../identity', () => ({ loadIdentity: vi.fn(async () => ({ publicKey: 'me-pub', privateKey: 'me-priv', callsign: 'Me' })) }));
vi.mock('../nodes', () => ({ getDatabaseFilenameForNode: vi.fn().mockReturnValue('beanpool_community.example.db'), addSavedNode: vi.fn(async () => {}) }));
vi.mock('../canonical-profile', () => ({ getCanonicalProfile: vi.fn(async () => null), saveCanonicalProfile: vi.fn(async () => {}) }));
vi.mock('../crypto', async (orig) => ({
    ...(await orig<any>()),
    buildSignedHeaders: vi.fn(async (method: string, url: string) => ({ 'X-Signed': `${method} ${url}` })),
}));
/** What the screens were told (utils/app-events.ts emitAppEvent). */
const told = vi.hoisted(() => [] as string[]);
vi.mock('../app-events', async (orig) => ({ ...(await orig<any>()), emitAppEvent: vi.fn((name: string) => { told.push(name); }) }));

import { getDb, addFriendLocal, removeFriendOnNode, applyDelta, fetchFriendsFromServer, getRefusedFriendAdds, dismissRefusedFriendAdd } from '../db';
import { friendsAfterNodeList, friendAddRefusedFor, FRIEND_ADDS_REFUSED_EVENT } from '../friends-mirror';
import { refusedFriendAddLine } from '../../components/friend-add-refused-lines';

const sql = (globalThis as any).__phoneSql as import('node:sqlite').DatabaseSync;
const ME = 'me-pub';
/** A removal whose answer was lost: the community may have taken it (core LOST_ANSWER_WORDS.friendRemoval). */
const LOST = 'Your community’s server didn’t answer, so they may have been removed from your friends. Remove them again to find out.';
/** POST /api/friends/remove's answer for a pair it holds no friendship for (apps/server/src/routes/community.ts). */
const NONE_THERE = 'Failed to remove friend — friend relationship not found';

/** `blocked` and `not-member`: the add's two refusals the community marks final (its `code`); `day-limit`: one it doesn't. */
type Answer = 'took' | 'none-there' | 'refused' | 'unreachable' | 'blocked' | 'not-member' | 'day-limit' | 'took-lost' | 'gateway';
/** One community: its friends list for ME, and how it answers each kind of send. */
const node = {
    friends: new Set<string>(),
    remove: 'took' as Answer,
    add: 'took' as Answer,
    /** Every add and remove sent, as `add:<key>` / `remove:<key>`. */
    sent: [] as string[],
    /** The friends list read fails. */
    listFails: false as false | 'status' | 'network',
};
const reply = (status: number, body: any) =>
    ({ ok: status >= 200 && status < 300, status, headers: new Headers(), json: async () => body, text: async () => JSON.stringify(body) });

const fetchMock = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const path = new URL(String(url)).pathname;
    if (path === '/api/friends/add' || path === '/api/friends/remove') {
        const kind = path.endsWith('/add') ? 'add' : 'remove';
        const { friendPubkey } = JSON.parse(String(init?.body ?? '{}'));
        node.sent.push(`${kind}:${friendPubkey}`);
        const answer = node[kind];
        if (answer === 'unreachable') throw new TypeError('Network request failed');
        // A gateway's page in the node's place: it may have passed the ask on (here it didn't).
        if (answer === 'gateway') return { ok: false, status: 502, headers: new Headers(), json: async () => { throw new SyntaxError('Unexpected token <'); }, text: async () => '<html>Bad Gateway</html>' };
        // The node took it, and the answer was lost on the way back.
        if (answer === 'took-lost') { node.friends.delete(friendPubkey); throw new TypeError('Network request failed'); }
        if (answer === 'refused') return reply(400, { error: kind === 'add' ? 'You have blocked them. Unblock them first to add them.' : 'The community is busy. Try again soon.' });
        // POST /api/friends/add's own refusals (apps/server/src/routes/community.ts), each with its code.
        if (answer === 'blocked') return reply(400, { error: 'You have blocked them. Unblock them first to add them.', code: 'blocked' });
        if (answer === 'not-member') return reply(400, { error: 'Failed — both must be registered members', code: 'not_member' });
        if (answer === 'day-limit') return reply(429, { error: 'You can add 100 people in any 24 hours. You can add someone again in about 5 hours.', code: 'friend_adds_per_day', resetsAt: '2026-12-26T00:00:00.000Z' });
        if (kind === 'remove') {
            if (answer === 'none-there' || !node.friends.has(friendPubkey)) return reply(400, { error: NONE_THERE });
            node.friends.delete(friendPubkey);
            return reply(200, { success: true });
        }
        node.friends.add(friendPubkey);
        return reply(200, { success: true, friend: { publicKey: friendPubkey } });
    }
    if (path === `/api/friends/${ME}`) {
        if (node.listFails === 'network') throw new TypeError('Network request failed');
        if (node.listFails === 'status') return reply(500, { error: 'busy' });
        return reply(200, [...node.friends].map(k => ({ publicKey: k, callsign: k, addedAt: '2026-12-01T00:00:00.000Z' })));
    }
    throw new Error(`unexpected request ${path}`);
});

const here = () => (sql.prepare('SELECT friend_pubkey AS k FROM friends WHERE owner_pubkey = ? ORDER BY friend_pubkey').all(ME) as any[]).map(r => r.k);
const unsent = () => (sql.prepare('SELECT friend_pubkey AS k FROM friend_adds_unsent WHERE owner_pubkey = ? ORDER BY friend_pubkey').all(ME) as any[]).map(r => r.k);
const holdHere = (keys: string[]) => { for (const k of keys) sql.prepare('INSERT INTO friends (owner_pubkey, friend_pubkey) VALUES (?, ?)').run(ME, k); };
const holdUnsent = (keys: string[]) => { for (const k of keys) sql.prepare('INSERT INTO friend_adds_unsent (owner_pubkey, friend_pubkey) VALUES (?, ?)').run(ME, k); };
/** One sync's friends step, as services/pillar-sync.ts runs it: read the community's list, then apply it. */
async function sync(list?: string[]) {
    const friends = list ? list.map(k => ({ publicKey: k, addedAt: '2026-12-01T00:00:00.000Z' })) : await fetchFriendsFromServer(ME);
    if (Array.isArray(friends)) await applyDelta({ friends });
}

beforeEach(async () => {
    await getDb();
    sql.exec('DELETE FROM friends; DELETE FROM friend_adds_unsent; DELETE FROM friend_adds_refused; DELETE FROM members;');
    told.length = 0;
    node.friends = new Set();
    node.remove = 'took';
    node.add = 'took';
    node.sent = [];
    node.listFails = false;
    fetchMock.mockClear();
    (globalThis as any).fetch = fetchMock;
});

describe('a friend removal, for every answer the community gives, then the next sync', () => {
    // [answer, throws (the words), listed here after, listed here after the next sync]
    const ROWS: Array<[Answer, string | null, boolean, boolean]> = [
        ['took', null, false, false],
        ['none-there', null, false, false],
        ['refused', 'The community is busy. Try again soon.', true, true],
        // A lost answer, whether the node took it or not: never "still your friend". Listed here until the community's
        // list says (the next sync), as the removal it may have taken.
        ['unreachable', LOST, true, true],
        ['gateway', LOST, true, true],
        ['took-lost', LOST, true, false],
    ];
    it.each(ROWS)('the community %s: throws %s, listed %s, listed after the next sync %s', async (answer, words, listedAfter, listedAfterSync) => {
        node.friends = new Set(['bo', 'cy']);
        holdHere(['bo', 'cy']);
        node.remove = answer;
        if (answer === 'none-there') node.friends.delete('bo');
        const err = await removeFriendOnNode(ME, 'bo').then(() => null, (e: Error) => e);
        expect(err?.message ?? null).toBe(words);
        expect(here().includes('bo')).toBe(listedAfter);
        expect(node.sent).toEqual(['remove:bo']);
        await sync();
        expect(here().includes('bo')).toBe(listedAfterSync);
        expect(here().includes('cy')).toBe(true);
        // The community's list is never sent an add of them: the old sync's heal did that.
        expect(node.sent.filter(s => s.startsWith('add:'))).toEqual([]);
        expect(node.friends.has('bo')).toBe(listedAfterSync);
    });

    it('a removal whose answer was lost: Remove again finds out (the community answers "not found", read as done)', async () => {
        node.friends = new Set(['bo']);
        holdHere(['bo']);
        node.remove = 'took-lost';
        await expect(removeFriendOnNode(ME, 'bo')).rejects.toThrow(LOST);
        node.remove = 'took';
        await removeFriendOnNode(ME, 'bo');
        expect(here()).toEqual([]);
        expect(node.sent).toEqual(['remove:bo', 'remove:bo']);
    });

    it('a sync that read the list before the removal landed brings them back for one sync only, and never re-adds them', async () => {
        node.friends = new Set(['bo']);
        holdHere(['bo']);
        const stale = [...node.friends];
        await removeFriendOnNode(ME, 'bo');
        await sync(stale);
        expect(here()).toEqual(['bo']);
        await sync();
        expect(here()).toEqual([]);
        expect(node.friends.has('bo')).toBe(false);
        expect(node.sent).toEqual(['remove:bo']);
    });

    it('removing a friend added off-grid takes its unsent mark too', async () => {
        node.add = 'unreachable';
        await addFriendLocal(ME, 'dee');
        expect(unsent()).toEqual(['dee']);
        node.remove = 'none-there';
        await removeFriendOnNode(ME, 'dee');
        expect(here()).toEqual([]);
        expect(unsent()).toEqual([]);
        await sync();
        expect(here()).toEqual([]);
    });
});

describe("the phone's list against the community's at a sync (applyDelta)", () => {
    // [case, here before, community's list, unsent before, how the community answers an add,
    //  here after, unsent after, adds sent]
    const ROWS: Array<[string, string[], string[], string[], Answer, string[], string[], string[]]> = [
        ['removed on the web', ['ana', 'bo'], ['ana'], [], 'took', ['ana'], [], []],
        ['added on the web', ['ana'], ['ana', 'bo'], [], 'took', ['ana', 'bo'], [], []],
        ['the community has none any more', ['ana', 'bo'], [], [], 'took', [], [], []],
        ['an off-grid add the community takes now', ['ana', 'cy'], ['ana'], ['cy'], 'took', ['ana', 'cy'], [], ['add:cy']],
        ['an off-grid add the community still refuses: kept and unsent, as before', ['ana', 'cy'], ['ana'], ['cy'], 'refused', ['ana', 'cy'], ['cy'], ['add:cy']],
        ['an off-grid add while the community is still out of reach', ['cy'], [], ['cy'], 'unreachable', ['cy'], ['cy'], ['add:cy']],
        ['an off-grid add the community already has', ['ana', 'cy'], ['ana', 'cy'], ['cy'], 'took', ['ana', 'cy'], [], []],
        ['an off-grid add after a re-sync dropped the copy', [], ['ana'], ['cy'], 'took', ['ana', 'cy'], [], ['add:cy']],
    ];
    it.each(ROWS)('%s', async (_name, before, list, marks, addAnswer, after, marksAfter, sent) => {
        holdHere(before);
        holdUnsent(marks);
        node.friends = new Set(list);
        node.add = addAnswer;
        await sync();
        expect(here()).toEqual(after);
        expect(unsent()).toEqual(marksAfter);
        expect(node.sent).toEqual(sent);
    });

    it.each(['status', 'network'] as const)('a friends list that could not be read (%s) is no list: nothing is taken off', async (how) => {
        holdHere(['ana', 'bo']);
        node.listFails = how;
        expect(await fetchFriendsFromServer(ME)).toBeNull();
        await sync();
        expect(here()).toEqual(['ana', 'bo']);
        expect(node.sent).toEqual([]);
    });
});

describe('adding a friend marks only an add the community never heard', () => {
    it.each([
        ['took', ['ann'], []],
        ['unreachable', ['ann'], ['ann']],
    ] as const)('the community %s: listed %j, unsent %j', async (answer, listed, marks) => {
        node.add = answer;
        await addFriendLocal(ME, 'ann');
        expect(here()).toEqual(listed);
        expect(unsent()).toEqual(marks);
    });
});

describe('friendsAfterNodeList, the rule itself', () => {
    it('writes what the community has, drops what it lacks, keeps and resends what this phone added off-grid', () => {
        expect(friendsAfterNodeList(['a', 'b', 'u'], ['a', 'c'], ['u', 'v'])).toEqual({
            write: ['c', 'v'], drop: ['b'], resend: ['u', 'v'], settled: [],
        });
        expect(friendsAfterNodeList(['a', 'u'], ['a', 'u'], ['u'])).toEqual({ write: [], drop: [], resend: [], settled: ['u'] });
        expect(friendsAfterNodeList(['a', 'a'], ['b', 'b'], [])).toEqual({ write: ['b'], drop: ['a'], resend: [], settled: [] });
    });
});

describe('an off-grid add the community refuses for good is never sent again, and is said once (follow-up 2512)', () => {
    const refusedHere = () => sql.prepare('SELECT friend_pubkey AS k, name, code FROM friend_adds_refused WHERE owner_pubkey = ? ORDER BY friend_pubkey').all(ME) as any[];
    const named = (k: string, name: string) => sql.prepare('INSERT INTO members (public_key, callsign) VALUES (?, ?)').run(k, name);

    // [the community's answer to the add, here after, unsent after, refused after, adds sent over two syncs, screens told]
    const ROWS: Array<[Answer, string[], string[], Array<{ k: string; name: string; code: string }>, string[], boolean]> = [
        ['blocked', ['ana'], [], [{ k: 'cy', name: 'Cy', code: 'blocked' }], ['add:cy'], true],
        ['not-member', ['ana'], [], [{ k: 'cy', name: 'Cy', code: 'not_member' }], ['add:cy'], true],
        // Refused, but not for good: sent again at the next sync, as before.
        ['day-limit', ['ana', 'cy'], ['cy'], [], ['add:cy', 'add:cy'], false],
        ['refused', ['ana', 'cy'], ['cy'], [], ['add:cy', 'add:cy'], false],
        // No answer at all: sent again.
        ['unreachable', ['ana', 'cy'], ['cy'], [], ['add:cy', 'add:cy'], false],
    ];
    it.each(ROWS)('the community answers %s: here %j, unsent %j, refused %j, sent %j', async (answer, after, marksAfter, refused, sent, toldScreens) => {
        named('cy', 'Cy');
        holdHere(['ana', 'cy']);
        holdUnsent(['cy']);
        node.friends = new Set(['ana']);
        node.add = answer;
        await sync();
        await sync();
        expect(here()).toEqual(after);
        expect(unsent()).toEqual(marksAfter);
        expect(refusedHere()).toEqual(refused);
        expect(node.sent).toEqual(sent);
        // Told once, on the sync that settled it: the list reads again, and the Friends view's line.
        expect(told.filter(e => e === FRIEND_ADDS_REFUSED_EVENT).length).toBe(toldScreens ? 1 : 0);
        expect(told.includes('sync_data_updated')).toBe(toldScreens);
    });

    it('the line stays until OK, then goes for good; a later sync sends nothing', async () => {
        named('cy', 'Cy');
        holdHere(['cy']);
        holdUnsent(['cy']);
        node.add = 'blocked';
        await sync();
        expect(await getRefusedFriendAdds(ME)).toEqual([{ friendPubkey: 'cy', name: 'Cy', code: 'blocked' }]);
        expect(await getRefusedFriendAdds(ME)).toHaveLength(1);
        await dismissRefusedFriendAdd(ME, 'cy');
        expect(await getRefusedFriendAdds(ME)).toEqual([]);
        await sync();
        expect(node.sent).toEqual(['add:cy']);
        expect(here()).toEqual([]);
    });

    it('a phone stopped part way (the refusal written, the mark still there) is refused again and keeps the one line', async () => {
        named('cy', 'Cy');
        holdHere(['cy']);
        holdUnsent(['cy']);
        sql.prepare("INSERT INTO friend_adds_refused (owner_pubkey, friend_pubkey, name, code) VALUES (?, 'cy', 'Cy', 'blocked')").run(ME);
        node.add = 'blocked';
        await sync();
        expect(refusedHere()).toEqual([{ k: 'cy', name: 'Cy', code: 'blocked' }]);
        expect(unsent()).toEqual([]);
        expect(here()).toEqual([]);
    });

    it('one this phone holds no name for still reads; adding them again takes the line away', async () => {
        holdHere(['dee']);
        holdUnsent(['dee']);
        node.add = 'not-member';
        await sync();
        expect(await getRefusedFriendAdds(ME)).toEqual([{ friendPubkey: 'dee', name: null, code: 'not_member' }]);
        node.add = 'took';
        await addFriendLocal(ME, 'dee');
        expect(await getRefusedFriendAdds(ME)).toEqual([]);
        expect(here()).toEqual(['dee']);
    });

    it('only the two final codes, from the community itself, count as final', () => {
        expect(friendAddRefusedFor({ nodeAnswered: true, code: 'blocked' })).toBe('blocked');
        expect(friendAddRefusedFor({ nodeAnswered: true, code: 'not_member' })).toBe('not_member');
        expect(friendAddRefusedFor({ nodeAnswered: true, code: 'friend_adds_per_day' })).toBeNull();
        expect(friendAddRefusedFor({ nodeAnswered: false, code: 'blocked' })).toBeNull();
        expect(friendAddRefusedFor({ nodeAnswered: true })).toBeNull();
        expect(friendAddRefusedFor(new TypeError('Network request failed'))).toBeNull();
        expect(friendAddRefusedFor(null)).toBeNull();
    });

    it('the line says who and why, in plain words', () => {
        expect(refusedFriendAddLine('blocked', 'Cy')).toBe('Cy wasn’t added as your friend: you have blocked them.');
        expect(refusedFriendAddLine('not_member', 'Cy')).toBe('Cy wasn’t added as your friend: they aren’t a member of this community.');
        expect(refusedFriendAddLine('blocked', null)).toBe('Someone you added while offline wasn’t added as your friend: you have blocked them.');
        expect(refusedFriendAddLine('not_member', null)).toBe('Someone you added while offline wasn’t added as your friend: they aren’t a member of this community.');
    });
});
