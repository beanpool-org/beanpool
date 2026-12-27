/**
 * One answer to "what gets this account back, and where" (utils/way-back-answer.ts; reviews of #3537): Settings' row, card and
 * screen, Ways back, Home's card and First steps, the bell's line and the sign-out sheet all read it, and none asks a keeper, or
 * the member's own word, by itself. The rows here are the glance Home and the bell take of it; Settings' and the sheet's are
 * settings-words-render.test.ts and sign-out-facts.test.ts, on the real screens.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const HERE = 'https://riverside.example';
const AWAY = 'https://castle.example';
const store = vi.hoisted(() => ({ map: new Map<string, string>() }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-secure-store', () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6, getItemAsync: async () => null, setItemAsync: async () => undefined, deleteItemAsync: async () => undefined }));
vi.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: async (k: string) => store.map.get(k) ?? null,
        setItem: async (k: string, v: string) => { store.map.set(k, v); },
        removeItem: async (k: string) => { store.map.delete(k); },
    },
}));
/** What each keeper says (null: no answer), and who was asked, in order. */
const says = vi.hoisted(() => ({
    said: false as boolean | null, here: [] as string[] | null, away: [] as string[] | null,
    vault: [] as string[] | null, vaultNoted: false, inUse: 'https://riverside.example' as string | null, asked: [] as string[],
    /** A community's refusal of the copies' status (its real answer, read by the real utils/vault-move.ts); null: it answers. */
    refuses: null as { status: number; code?: string } | null,
}));
vi.mock('../node-post', () => ({
    anchorUrl: async () => says.inUse,
    signedGet: async () => {
        says.asked.push('home');
        if (says.said === null) throw new Error('offline');
        const me = { standing: 'member', joinedAt: '2026-11-01T00:00:00Z', wayBack: 'words', wordsKept: says.said };
        return new Response(JSON.stringify({ generatedAt: '', profile: 'local', features: {}, cards: {}, layout: null, me }), { status: 200 });
    },
    signedPost: async (url: string) => {
        if (!says.refuses || url !== 'https://castle.example') throw new Error('offline');
        return new Response(JSON.stringify({ error: 'No.', code: says.refuses.code }), { status: says.refuses.status });
    },
}));
vi.mock('../vault', () => ({
    hasVault: () => true,
    vaultCopyKnowledge: async () => 'unknown',
    vaultSignInCopyKnown: async () => says.vaultNoted,
    vaultStatus: async () => { says.asked.push('vault'); if (!says.vault) throw new Error('no answer'); return { providers: says.vault }; },
}));
vi.mock('../vault-move', async (real) => ({
    communityCopyStatus: async (who: never, url: string, options?: never) => {
        says.asked.push(url);
        if (says.refuses && url === 'https://castle.example') return (await real<typeof import('../vault-move')>()).communityCopyStatus(who, url, options);
        const kept = url === 'https://riverside.example' ? says.here : says.away;
        return kept && { providers: kept, generation: 1 };
    },
    pendingCommunityRemovals: async () => [],
}));

import { ONE_WAY_BACK_ASK_EVERY_MS } from '../one-way-back';
import { oneWayBackStoreKey, wordsWrittenDownStoreKey } from '../storage-keys';
import { readWayBack, resetWayBackAnswersForTests, type HeardAtHome, type WayBackAnswer } from '../way-back-answer';

const KEY = 'ef'.repeat(32);
const ME = { publicKey: KEY, privateKey: 'not-a-key', callsign: 'Ana', mnemonic: 'one two three' } as never;
const about = (url: string, done?: 'linked' | 'checked') =>
    store.map.set(oneWayBackStoreKey(KEY), JSON.stringify({ url, joinedAt: 1, ...(done ? { done } : {}) }));
const tick = (v: '1' | '0') => store.map.set(wordsWrittenDownStoreKey(KEY), v);
const glance = async (heard?: HeardAtHome | null) => (await readWayBack(ME, 'glance', heard)).kind;
const home = (over: Partial<HeardAtHome> = {}): HeardAtHome => ({ url: HERE, saidKept: false, signIn: false, ...over });

beforeEach(() => {
    store.map.clear();
    resetWayBackAnswersForTests();
    Object.assign(says, { said: false, here: [], away: [], vault: [], vaultNoted: false, inUse: HERE, asked: [], refuses: null });
});

describe('a glance (Home, the bell) says what Settings and the sheet say', () => {
    const LISTS = [[], ['google'], null] as const;
    const ROWS = [true, false, null].flatMap((said) => LISTS.flatMap((vault) => LISTS.flatMap((here) => LISTS.flatMap((away) =>
        ([null, HERE, AWAY] as const).flatMap((record) => (['none', '1', '0'] as const).map((note) => ({ said, vault, here, away, record, note })))))));

    it(`every pair of answers, each keeper silent too: ${ROWS.length} rows`, async () => {
        for (const row of ROWS) {
            store.map.clear();
            resetWayBackAnswersForTests();
            Object.assign(says, { said: row.said, vault: row.vault, here: row.here, away: row.away });
            if (row.record) about(row.record);
            if (row.note !== 'none') tick(row.note);
            const away = row.record === AWAY ? row.away : [];
            const saidKept = row.note === '0' ? false : row.note === '1' || row.said;
            const lists = [row.vault, row.here, away];
            const kept = saidKept === true || lists.some((l) => !!l?.length);
            const expected = kept ? 'kept' : saidKept === false && lists.every((l) => l) ? 'nothing' : 'unknown';
            expect(await glance(), JSON.stringify(row)).toBe(expected);
            for (const how of ['settings', 'sign-out'] as const) expect((await readWayBack(ME, how)).kind, `${how} ${JSON.stringify(row)}`).toBe(expected);
        }
    });
});

describe('what a glance asks', () => {
    it('nobody, where the member said so on this phone, or the phone notes a sign-in at the key vault', async () => {
        tick('1');
        expect(await glance(home())).toBe('kept');
        tick('0');
        says.vaultNoted = true;
        expect(await glance(home())).toBe('kept');
        expect(says.asked).toEqual([]);
    });

    it("nothing Home's own answer already says: a sign-in at the community in use, or none, is taken from it", async () => {
        expect(await glance(home({ signIn: true }))).toBe('kept');
        expect(says.asked).toEqual([]);
        expect(await glance(home())).toBe('nothing');
        expect(says.asked).toEqual(['vault']);
    });

    it("Home's answer about a community that is not the one in use says nothing here: everyone is asked", async () => {
        says.here = ['google'];
        expect(await glance(home({ url: AWAY }))).toBe('kept');
        expect(says.asked).toEqual(expect.arrayContaining(['home', HERE]));
    });

    it('each keeper once in half an hour, silent ones included, however often Home is landed on; Settings and the sheet ask anew', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 28) });
        try {
            about(AWAY);
            says.away = null;
            for (let i = 0; i < 14; i++) {
                expect(await glance(home())).toBe('unknown');
                vi.setSystemTime(Date.now() + 2 * 60_000);
            }
            expect([...says.asked].sort()).toEqual([AWAY, 'vault']);
            // Settings asks everyone, now; what it heard is what the next glance goes by.
            says.away = ['google'];
            expect((await readWayBack(ME, 'settings')).kind).toBe('kept');
            says.asked = [];
            expect(await glance(home())).toBe('kept');
            expect(says.asked).toEqual([]);
            vi.setSystemTime(Date.now() + ONE_WAY_BACK_ASK_EVERY_MS);
            says.away = [];
            expect(await glance(home())).toBe('nothing');
            expect([...says.asked].sort()).toEqual([AWAY, 'vault']);
        } finally {
            vi.useRealTimers();
        }
    });

    it('a sign-in added since is asked about at once, not after the half hour: "Add a sign-in" marks the record', async () => {
        about(AWAY);
        expect(await glance(home())).toBe('nothing');
        says.away = ['google'];
        about(AWAY, 'linked');
        expect(await glance(home())).toBe('kept');
    });

    it('a mark alone counts for nothing: marked linked, no copy anywhere', async () => {
        about(AWAY, 'linked');
        expect(await glance(home())).toBe('nothing');
        says.away = null;
        resetWayBackAnswersForTests();
        expect(await glance(home())).toBe('unknown');
    });

    // Review of #3537, round 3: an account deleted at the reminder's community was read as "no answer", so nobody warned again.
    it.each([
        ['the account there was deleted or removed', 403, 'account_closed', 'nothing'],
        ['the account there moved to a new key', 403, 'key_invalidated', 'nothing'],
        ['only a visitor there', 403, 'not_a_member', 'nothing'],
        ['a refusal that says nothing of the account', 403, undefined, 'unknown'],
        ['another refusal', 403, 'members_only', 'unknown'],
        ["a request it couldn't check", 401, 'account_closed', 'unknown'],
        ["copies it can't open now", 503, undefined, 'unknown'],
        ['asked too often', 429, 'rate_limited', 'unknown'],
    ] as const)('the reminder\'s community answers: %s (%i %s) is %s', async (_what, status, code, expected) => {
        about(AWAY);
        says.refuses = { status, code };
        expect(await glance(home())).toBe(expected);
        for (const how of ['settings', 'sign-out'] as const) expect((await readWayBack(ME, how)).kind, how).toBe(expected);
        // A way back kept elsewhere is one all the same.
        says.vault = ['google'];
        expect((await readWayBack(ME, 'settings')).kind).toBe('kept');
    });

    it('a tick taken back is over the account\'s word, and is told before any keeper is asked (`soFar`)', async () => {
        tick('0');
        const first: WayBackAnswer[] = [];
        const askedBy: number[] = [];
        const answer = await readWayBack(ME, 'glance', home({ saidKept: true }), (a) => { first.push(a); askedBy.push(says.asked.length); });
        expect(first).toEqual([{ saidKept: false, signIns: null, elsewhere: null, kind: 'unknown' }]);
        expect(askedBy).toEqual([0]);
        expect(answer.kind).toBe('nothing');
    });

    it('no community in use: never "nothing"', async () => {
        says.inUse = null;
        expect(await glance()).toBe('unknown');
    });
});

// What each place reads, from its source: a new ask of its own would bring back two places that say two things.
describe('nobody asks by itself', () => {
    const NATIVE = path.resolve(__dirname, '../..');
    const code = (file: string) => readFileSync(path.join(NATIVE, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const PLACES: [string, RegExp][] = [
        ['app/(tabs)/settings.tsx', /readWayBack\(identity, 'settings'\)/],
        ['app/(tabs)/index.tsx', /readWayBack\(\w+, 'glance'/],
        ['app/ways-back.tsx', /readSaidKept\(identity, account\)/],
        ['components/OneWayBackCard.tsx', /readWayBack\(identity, 'glance'/],
        ['components/WayBackBellLine.tsx', /readWayBack\(identity, 'glance'\)/],
        ['utils/sign-out-facts.ts', /readWayBack\(identity, 'sign-out'\)/],
        ['components/settings/WayBackScreen.tsx', /signInElsewhere/],
        ['utils/home-cards.ts', /ctx\.wayBack/],
    ];
    /** The keepers' own asks, and the member's word where it is kept. (Ways back lists every copy: utils/ways-back.ts asks for it.) */
    const ASKS = /\b(communityCopyStatus|communityCopies|vaultStatus|vaultCopyKnowledge|wordsWrittenDown|wordsTakenBack|wordsSaidWrittenDown)\(/;

    it.each(PLACES)('%s reads the one answer', (file, reads) => {
        const source = code(file);
        expect(source).toMatch(reads);
        expect(ASKS.exec(source)?.[0] ?? null, `${file} asks by itself`).toBeNull();
    });

    it("Home's card reads the phone's note of the key vault for its record alone, never for whether to warn", () => {
        const source = code('components/OneWayBackCard.tsx');
        expect(source.match(/vaultSignInCopyKnown\(/g)).toHaveLength(1);
        expect([...source.matchAll(/\bvault\b(?!')/g)].length).toBe(source.match(/\bvaultCopy: vault\b/g)!.length + source.match(/\[stored, vault\]/g)!.length);
    });
});
