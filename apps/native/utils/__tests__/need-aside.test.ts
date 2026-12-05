/**
 * utils/need-aside.ts: the Need set aside at the Need door, kept on the phone (review of #3432). Read back only for the community
 * it was written on, only whole (a form object), its focus a list or nothing, its topic only in the shape a topic seed has.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The node's balance answer (utils/db.ts refreshBalanceFromServer) needAsideComesBack reads: `answer` resolves it; a pending
// promise never answers.
const node = vi.hoisted(() => ({ answer: null as unknown as Promise<unknown> }));
vi.mock('../db', () => ({ refreshBalanceFromServer: () => node.answer }));
const store = vi.hoisted(() => ({ map: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => store.map.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => { store.map.set(k, v); }),
        removeItem: vi.fn(async (k: string) => { store.map.delete(k); }),
    },
}));

import { NEED_ASIDE_KEY, NEED_ASIDE_READ_MS, dropNeedAside, keepNeedAside, needAsideComesBack, needAsideFrom, needAsideTakenNow, readNeedAside, type NeedAside } from '../need-aside';

const NODE = 'https://riverside.example';
const NEED: NeedAside = {
    form: { postType: 'need', postTitle: 'Borrow a long ladder', postDescription: 'Two days', postPhotos: ['data:image/jpeg;base64,abc'] },
    focus: [{ x: 0.2, y: 0.8 }],
    seed: { topicId: 't1', title: 'Borrow a long ladder', words: 'Two days' },
};

beforeEach(() => {
    store.map.clear();
    store.map.set('beanpool_anchor_url', NODE);
});

describe('the Need set aside, kept and read back', () => {
    it('kept for the community it was written on, read back whole, and gone once dropped', async () => {
        await keepNeedAside(NEED);
        const raw = JSON.parse(store.map.get(NEED_ASIDE_KEY)!);
        expect(raw.anchorUrl).toBe(NODE);
        expect(typeof raw.savedAt).toBe('number');
        expect(await readNeedAside(NODE)).toEqual(NEED);
        await dropNeedAside();
        expect(store.map.has(NEED_ASIDE_KEY)).toBe(false);
        expect(await readNeedAside(NODE)).toBeNull();
    });

    it('another community finds nothing, and what it holds stays for its own', async () => {
        await keepNeedAside(NEED);
        expect(await readNeedAside('https://hillside.example')).toBeNull();
        expect(store.map.has(NEED_ASIDE_KEY)).toBe(true);
    });

    it.each<[string, string | null]>([
        ['nothing kept', null],
        ['not JSON', '{not json'],
        ['no form', JSON.stringify({ anchorUrl: NODE, focus: null, seed: null })],
        ['a form that is a list', JSON.stringify({ anchorUrl: NODE, form: [], focus: null, seed: null })],
        ['no community named', JSON.stringify({ form: NEED.form, focus: null, seed: null })],
    ])('%s: null', (_what, raw) => {
        expect(needAsideFrom(raw, NODE)).toBeNull();
    });

    it('a focus that is not a list is none; a topic that is not a seed is none; the Need itself still comes back', () => {
        const back = needAsideFrom(JSON.stringify({ anchorUrl: NODE, form: NEED.form, focus: 'x', seed: { topicId: '', title: 'a', words: 'b' } }), NODE);
        expect(back).toEqual({ form: NEED.form, focus: null, seed: null });
        const noWords = needAsideFrom(JSON.stringify({ anchorUrl: NODE, form: NEED.form, focus: null, seed: { topicId: 't1', title: 'a' } }), NODE);
        expect(noWords?.seed).toBeNull();
    });
});

describe('whether the node takes the Need set aside by now (its needCheck, read from the balance answer)', () => {
    // The follow-up the FO3 review named: an Offer posted elsewhere (a group's form, the web) or Beans paid to them make the
    // Need go through, so it waits no longer. Only the node's own answer says so; no answer, and the Need waits on.
    const priced = (credits: unknown): NeedAside => ({ ...NEED, form: { ...NEED.form, postCredits: credits } });
    const cases: Array<[string, NeedAside, unknown, boolean]> = [
        ['an Offer of theirs counts (gift.open), no Beans', priced('5'), { balance_c: 0, gift: { held_c: 10_000, open: true } }, true],
        ['an Offer counts with no gift held at all', priced('5'), { balance_c: 0, gift: { held_c: 0, open: true } }, true],
        ['Beans held cover the price exactly', priced('5'), { balance_c: 500, gift: { held_c: 10_000, open: false } }, true],
        ['Beans held cover a price in hundredths', priced('2.5'), { balance_c: 250, gift: { held_c: 0, open: false } }, true],
        ['one hundredth short', priced('5'), { balance_c: 499, gift: { held_c: 10_000, open: false } }, false],
        ['no price typed: a Need of 0, covered by holding 0', priced(''), { balance_c: 0, gift: { held_c: 10_000, open: false } }, true],
        ['below zero, a Need of 0: not covered', priced(''), { balance_c: -100, gift: { held_c: 10_000, open: false } }, false],
        ['no answer (offline, refused)', priced('5'), null, false],
        ['a balance that is not whole hundredths', priced('5'), { balance_c: 5.5, gift: { held_c: 0, open: false } }, false],
        ['open only as true counts', priced('5'), { balance_c: 0, gift: { held_c: 0, open: 'yes' } }, false],
        ['a price the form would refuse reads as 0', priced('abc'), { balance_c: 0 }, true],
    ];
    it.each(cases)('%s', (_why, aside, read, expected) => {
        expect(needAsideTakenNow(aside, read)).toBe(expected);
    });
});

describe('reading the node\'s answer for it, within NEED_ASIDE_READ_MS', () => {
    afterEach(() => { vi.useRealTimers(); });
    const priced = { ...NEED, form: { ...NEED.form, postCredits: '5' } };

    it('an answer in time decides, and leaves no timer behind (review of #3435)', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        node.answer = Promise.resolve({ balance_c: 0, gift: { held_c: 10_000, open: true } });
        await expect(needAsideComesBack(priced, 'k'.repeat(64))).resolves.toBe(true);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('no answer in time: the Need waits on; no key: nothing is read', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        node.answer = new Promise(() => {});
        const asked = needAsideComesBack(priced, 'k'.repeat(64));
        await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
        vi.advanceTimersByTime(NEED_ASIDE_READ_MS);
        await expect(asked).resolves.toBe(false);
        expect(vi.getTimerCount()).toBe(0);
        await expect(needAsideComesBack(priced, null)).resolves.toBe(false);
    });
});
