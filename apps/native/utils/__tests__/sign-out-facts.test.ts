/**
 * What signing out goes by on the phone (utils/sign-out-facts.ts, slice AS2), over what the community, the key vault and the
 * phone's own notes can say, and held to Home's "Your way back in" card: both rules are the real ones (core signOutSheet;
 * home-cards.ts safetyWord, one-way-back.ts oneWayBackFromNode and oneWayBackSchedule).
 *
 * - Every keeper heard: the card still asks exactly where sign-out warns.
 * - One not heard, a copy waiting to be removed, or the say-so taken back: sign-out may warn where the card is quiet, never
 *   the other way round.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signOutSheet, wayBackState } from '@beanpool/core';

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
const HERE = 'https://riverside.example';
/** What each keeper answers: null is no answer. */
const says = vi.hoisted(() => ({ home: null as null | object, there: null as null | string[], vault: null as null | string[], hasVault: true, pending: [] as string[], rule: 'community' as string, never: false, knows: 'known' as string, asked: [] as string[] }));
vi.mock('../node-post', () => ({
    anchorUrl: async () => 'https://riverside.example',
    signedGet: async (_url: string, path: string) => {
        if (says.never) return new Promise(() => {});
        if (path !== '/api/home?cards=safety' || !says.home) throw new Error('offline');
        return new Response(JSON.stringify(says.home), { status: 200 });
    },
    signedPost: async () => new Response('{}', { status: 200 }),
}));
vi.mock('../vault', async (original) => ({
    ...(await original<object>()),
    hasVault: () => says.hasVault,
    vaultCopyKnowledge: async () => says.knows,
    vaultStatus: async () => { says.asked.push('vault'); if (says.never) return new Promise(() => {}); if (!says.vault) throw new Error('no answer'); return { providers: says.vault, copies: [], holds: [] }; },
}));
vi.mock('../vault-move', () => ({
    communityCopyStatus: async () => (says.there ? { providers: says.there, generation: 1 } : null),
    pendingCommunityRemovals: async () => says.pending.map((provider) => ({ url: 'https://riverside.example/', provider })),
}));
vi.mock('../copies-rule', () => ({ copiesAtFor: async () => { says.asked.push('rule'); return says.rule; } }));

import { readHomeAnswer, safetyWord } from '../home-cards';
import { oneWayBackFromNode, oneWayBackSchedule, wordsSaidWrittenDown } from '../one-way-back';
import { readSignOutFacts, readWayBackFacts, SIGN_OUT_CHECK_MS } from '../sign-out-facts';
import { oneWayBackStoreKey, wordsWrittenDownStoreKey } from '../storage-keys';
import { sayWordsKept } from '../words-kept';

const KEY = 'cd'.repeat(32);
const ME = { publicKey: KEY, privateKey: 'not-a-key', callsign: 'Ana', mnemonic: 'one two three' } as never;
const NO_WORDS = { publicKey: KEY, privateKey: 'not-a-key', callsign: 'Ana' } as never;
const NOW = Date.UTC(2026, 11, 27);
const home = (wayBack: 'words' | 'covered', wordsKept: boolean) =>
    ({ generatedAt: '', profile: 'local', features: {}, cards: {}, layout: null, me: { standing: 'member', joinedAt: '2026-11-01T00:00:00Z', wayBack, wordsKept } });

/** Whether Home's card still asks this member to keep a way back: up now, or put away with its line in the bell. */
async function cardAsks(vaultCopy: boolean): Promise<boolean> {
    const word = says.home ? safetyWord(readHomeAnswer(says.home)!, ['safety']) : null;
    const record = await oneWayBackFromNode(KEY, HERE, word, NOW, { vaultCopy });
    const s = oneWayBackSchedule(record, NOW, { kept: vaultCopy || await wordsSaidWrittenDown(KEY) });
    return !!s && (s.show || s.bell);
}
const kind = async (who = ME) => signOutSheet(await readSignOutFacts(who)).kind;

beforeEach(() => {
    store.map.clear();
    Object.assign(says, { home: null, there: null, vault: null, hasVault: true, pending: [], rule: 'community', never: false, knows: 'known', asked: [] });
});

describe("sign-out and Home's card, by one answer", () => {
    const NOTES = { nothing: null, 'said on the card': { done: 'checked' }, 'a sign-in marked linked, no copy known': { done: 'linked' }, 'put away': { dismissedAt: NOW - 1000 } } as const;
    const ROWS = (['words', 'covered'] as const).flatMap((wayBack) => [true, false].flatMap((kept) => [[], ['google']].flatMap((vault) =>
        (Object.keys(NOTES) as (keyof typeof NOTES)[]).flatMap((note) => (['on', 'never', 'taken back'] as const).map((tick) => ({ wayBack, kept, vault, note, tick }))))));
    const seed = (r: (typeof ROWS)[number]) => {
        says.home = home(r.wayBack, r.kept);
        says.there = r.wayBack === 'covered' ? ['google'] : [];
        says.vault = r.vault;
        if (NOTES[r.note]) store.map.set(oneWayBackStoreKey(KEY), JSON.stringify({ url: HERE, joinedAt: NOW - 5000, ...NOTES[r.note] }));
        if (r.tick !== 'never') store.map.set(wordsWrittenDownStoreKey(KEY), r.tick === 'on' ? '1' : '0');
    };

    /** Said on this phone, whichever way. Its newest word stands: a tick taken back is over the card's, and the account's. */
    const saidHere = (r: (typeof ROWS)[number]) => r.tick === 'on' || (r.tick === 'never' && r.note === 'said on the card');

    it.each(ROWS)('all heard: community $wayBack, said $kept, vault $vault, phone: $note, tick $tick', async (r) => {
        seed(r);
        const reallyKept = (r.kept && r.tick !== 'taken back') || saidHere(r) || r.wayBack === 'covered' || r.vault.length > 0;
        const [withWords, without] = [await kind(), await kind(NO_WORDS)];
        expect(withWords).toBe(reallyKept ? 'ready' : 'keep-words');
        expect(without).toBe(reallyKept ? 'ready' : 'keep-way');
        expect(await cardAsks(r.vault.length > 0)).toBe(withWords !== 'ready');
    });

    it.each(ROWS.flatMap((r) => (['community', 'vault', 'both'] as const).map((silent) => ({ ...r, silent }))))(
        '$silent silent: community $wayBack, said $kept, vault $vault, phone: $note, tick $tick', async (r) => {
            seed(r);
            if (r.silent !== 'vault') says.home = says.there = null;
            if (r.silent !== 'community') says.vault = null;
            const facts = await readSignOutFacts(ME);
            const known = facts.saidKept === true || (facts.signIns?.length ?? 0) > 0;
            // Only what was heard now or said on this phone counts: never the `linked` note.
            const heard = (r.silent === 'vault' && ((r.kept && r.tick !== 'taken back') || r.wayBack === 'covered')) || (r.silent === 'community' && r.vault.length > 0);
            expect(known).toBe(heard || saidHere(r));
            expect(signOutSheet(facts).kind).toBe(known ? 'ready' : 'keep-words');
            if (!known) expect(facts.signIns, 'not found is not none').toBeNull();
            if (known) expect(await cardAsks(r.vault.length > 0)).toBe(false);
        });
});

describe('what is not a way back', () => {
    it('a copy waiting to be removed', async () => {
        Object.assign(says, { home: home('covered', false), there: ['google'], vault: [], pending: ['google'] });
        expect(await kind()).toBe('keep-words');
        says.there = ['google', 'apple'];
        expect((await readSignOutFacts(ME)).signIns).toEqual(['Apple']);
    });

    it('the 12 words, once the member took it back on this phone; saying it again counts again', async () => {
        Object.assign(says, { home: home('words', true), there: [], vault: [] });
        store.map.set(oneWayBackStoreKey(KEY), JSON.stringify({ url: HERE, joinedAt: 1, done: 'checked' }));
        expect(await kind()).toBe('ready');
        await sayWordsKept(ME, false);
        expect(await kind()).toBe('keep-words');
        await sayWordsKept(ME, true);
        expect(await kind()).toBe('ready');
    });

    it('a member the community does not answer as its own, or an answer that says nothing of it: not known, never "no"', async () => {
        for (const odd of [{ ...home('words', true), me: null }, { ...home('words', false), me: { standing: 'member' } }]) {
            Object.assign(says, { home: odd, there: [], vault: [] });
            expect((await readSignOutFacts(ME)).saidKept).toBeNull();
            expect(await kind()).toBe('keep-words');
        }
    });
});

it('keepers that never answer: the sheet waits its bound, then says it can not check', async () => {
    vi.useFakeTimers();
    try {
        Object.assign(says, { never: true, there: [] });
        const asked = readSignOutFacts(ME);
        await vi.advanceTimersByTimeAsync(SIGN_OUT_CHECK_MS);
        expect(await asked).toMatchObject({ saidKept: null, signIns: null });
    } finally {
        vi.useRealTimers();
    }
});

it('an ask that breaks outright is "could not check": the sheet still comes', async () => {
    const real = Object.getOwnPropertyDescriptor(says, 'there')!;
    Object.defineProperty(says, 'there', { configurable: true, get() { throw new Error('broken'); } });
    try {
        Object.assign(says, { home: 'not an answer', vault: [] });
        expect(await readSignOutFacts(ME)).toMatchObject({ wordsHere: true, saidKept: null, signIns: null });
    } finally {
        Object.defineProperty(says, 'there', real);
    }
});

it('a sign-in is offered only where the community takes one', async () => {
    for (const [rule, offered] of [['vault', true], ['community', true], ['none', false]] as const) {
        says.rule = rule;
        expect((await readSignOutFacts(ME)).canAddSignIn).toBe(offered);
    }
});

// Settings' "Your way back in" (slice AS4) reads the same two answers each time Settings is opened.
describe("Settings' row", () => {
    it.each((['known', 'unknown', 'none'] as const).flatMap((knows) => [true, false].flatMap((kept) => [null, [], ['google']].map((there) => ({ knows, kept, there })))))(
        'vault copy $knows, said $kept, community $there: says kept only where the sheet lets go, and warns only where the sheet warns', async ({ knows, kept, there }) => {
            Object.assign(says, { knows, home: home('words', kept), there, vault: knows === 'none' ? [] : ['apple'] });
            const row = wayBackState(await readWayBackFacts(ME)).kind;
            const sheet = await kind();
            if (row === 'kept') expect(sheet).toBe('ready');
            if (row === 'nothing') expect(sheet).toBe('keep-words');
            expect(row).toBe(kept || there?.length || knows !== 'none' ? 'kept' : there ? 'nothing' : 'unknown');
        });

    it('the key vault is not asked where the phone knows it keeps no copy; nor is the rule for a new one, ever', async () => {
        Object.assign(says, { home: home('words', false), there: [], vault: ['google'], knows: 'none' });
        expect(await readWayBackFacts(ME)).toEqual({ saidKept: false, signIns: [] });
        expect(says.asked).toEqual([]);
        for (const knows of ['known', 'unknown']) {
            says.asked = [];
            says.knows = knows;
            expect((await readWayBackFacts(ME)).signIns).toEqual(['Google']);
            expect(says.asked).toEqual(['vault']);
        }
        // Signing out asks it whatever the phone remembers: a miss there costs an account.
        says.knows = 'none';
        expect((await readSignOutFacts(ME)).signIns).toEqual(['Google']);
    });
});
