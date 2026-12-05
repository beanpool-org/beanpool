/**
 * The Map composer's unfinished Offer or Need, kept in this browser (lib/composer-draft.ts; DESIGN-credit-unlock-offer-fable.md
 * §2.6, the follow-up FO4 left). The page's own restore and "Unfinished post · Start fresh" are pages/MapPage.test.tsx; here,
 * the store: one post for the community and account it was written in, only when it holds anything, photos dropped before
 * the words when the browser can't hold them, and nothing after it went up or the member started fresh.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const node = vi.hoisted(() => ({ url: 'https://riverside.example' }));
vi.mock('./api', () => ({ getNodeApiUrl: () => node.url }));

import { COMPOSER_DRAFT_KEY, dropComposerPost, forgetKeptTopic, keepComposerPost, keptPostHasWords, keptPostPrint, readComposerPost, type KeptPost } from './composer-draft';

const KIM = 'b'.repeat(64);
const ROB = 'a'.repeat(64);
const post = (over: Partial<KeptPost> = {}): KeptPost => ({
    type: 'offer', title: 'Fresh eggs', description: 'A dozen a week', category: 'food', tags: ['eggs'], freeTags: ['free-range'],
    credits: '5', priceType: 'fixed', repeatable: true, cashAlsoNeeded: false, photos: ['data:image/jpeg;base64,AAA'], focus: { x: 0.5, y: 0.4 }, door: false,
    topic: null,
    ...over,
});

beforeEach(() => { node.url = 'https://riverside.example'; localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe('the unfinished post kept in this browser', () => {
    it('comes back whole for the same community and account; never its pin', () => {
        keepComposerPost(KIM, post());
        expect(readComposerPost(KIM)).toEqual(post());
        expect(Object.keys(JSON.parse(localStorage.getItem(COMPOSER_DRAFT_KEY)!).post)).not.toContain('pin');
    });

    it("another account's page, or another community's, finds nothing; one post is kept, the newest", () => {
        keepComposerPost(KIM, post());
        expect(readComposerPost(ROB)).toBeNull();
        node.url = 'https://hilltop.example';
        expect(readComposerPost(KIM)).toBeNull();
        node.url = 'https://riverside.example';
        keepComposerPost(KIM, post({ type: 'need', title: 'A lift to town' }));
        expect(readComposerPost(KIM)).toMatchObject({ type: 'need', title: 'A lift to town' });
    });

    it('a post with no title, words or photo is not offered back (the phone\'s isRestorableDraft)', () => {
        const rows: Array<[Partial<KeptPost>, boolean]> = [
            [{ title: '', description: '', photos: [] }, false],
            [{ title: '   ', description: '\n', photos: [] }, false],
            [{ title: 'Eggs', description: '', photos: [] }, true],
            [{ title: '', description: 'A dozen', photos: [] }, true],
            [{ title: '', description: '', photos: ['data:image/jpeg;base64,AAA'] }, true],
        ];
        for (const [over, back] of rows) {
            expect(keptPostHasWords(post(over)), JSON.stringify(over)).toBe(back);
            keepComposerPost(KIM, post(over));
            expect(readComposerPost(KIM) !== null, JSON.stringify(over)).toBe(back);
        }
    });

    it('a store too full for the photos keeps the words; one that keeps nothing leaves the page as it was', () => {
        // The tests' localStorage is a plain stand-in (setupTests.ts): its own setItem is the one to fill up.
        const real = localStorage.setItem.bind(localStorage);
        const set = vi.spyOn(localStorage, 'setItem').mockImplementation((k: string, v: string) => {
            if (v.includes('data:image')) throw new DOMException('full', 'QuotaExceededError');
            real(k, v);
        });
        keepComposerPost(KIM, post());
        expect(readComposerPost(KIM)).toEqual(post({ photos: [], focus: null }));
        set.mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
        expect(() => keepComposerPost(KIM, post({ title: 'Newer' }))).not.toThrow();
        expect(readComposerPost(KIM)?.title).toBe('Fresh eggs');
    });

    it('anything odd in the store reads as nothing kept, or as safe defaults', () => {
        for (const raw of ['not json', 'null', '{}', JSON.stringify({ here: 'https://riverside.example|' + KIM, post: 'x' })]) {
            localStorage.setItem(COMPOSER_DRAFT_KEY, raw);
            expect(readComposerPost(KIM), raw).toBeNull();
        }
        localStorage.setItem(COMPOSER_DRAFT_KEY, JSON.stringify({
            here: `https://riverside.example|${KIM}`,
            post: { type: 'event', title: 'Eggs', tags: ['a', 3], photos: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'], category: '', priceType: 7 },
        }));
        expect(readComposerPost(KIM)).toEqual({
            type: 'need', title: 'Eggs', description: '', category: 'general', tags: ['a'], freeTags: [], credits: '', priceType: 'fixed',
            repeatable: false, cashAlsoNeeded: false, photos: ['p1', 'p2', 'p3', 'p4', 'p5'], focus: null, door: false, topic: null,
        });
    });

    it('a door\'s untouched draft is known as one; its print changes with anything the member could change, never with its focus', () => {
        keepComposerPost(KIM, post({ door: true }));
        expect(readComposerPost(KIM)?.door).toBe(true);
        const print = keptPostPrint(post());
        expect(keptPostPrint(post({ focus: { x: 0.1, y: 0.9 } }))).toBe(print);
        const changes: Partial<KeptPost>[] = [
            { type: 'need' }, { title: 'Eggs' }, { description: 'Two dozen' }, { category: 'home' }, { tags: [] }, { freeTags: [] },
            { credits: '6' }, { priceType: 'hour' }, { repeatable: false }, { cashAlsoNeeded: true }, { photos: [] },
        ];
        for (const change of changes) expect(keptPostPrint(post(change)), JSON.stringify(change)).not.toBe(print);
    });

    it('went up, or Start fresh: nothing is kept', () => {
        keepComposerPost(KIM, post());
        dropComposerPost();
        expect(localStorage.getItem(COMPOSER_DRAFT_KEY)).toBeNull();
        expect(readComposerPost(KIM)).toBeNull();
        // An emptied form lets only its own account's post go (pages/MapPage.tsx): another's, or another community's, stays.
        keepComposerPost(KIM, post());
        dropComposerPost(ROB);
        node.url = 'https://hilltop.example';
        dropComposerPost(KIM);
        node.url = 'https://riverside.example';
        expect(readComposerPost(KIM)).toEqual(post());
        dropComposerPost(KIM);
        expect(readComposerPost(KIM)).toBeNull();
    });

    // Review of #3435, item 2: a Need made from a forum topic waits in the store while the page is gone ("See my Offer" leaves
    // the Map), and is linked to its topic once it posts: the topic is kept with it, and goes with it.
    it('the topic a Need was made from comes back with it; the composer closed lets only the topic go, and only for this account', () => {
        keepComposerPost(KIM, post({ type: 'need', topic: 'ft-7' }));
        expect(readComposerPost(KIM)).toEqual(post({ type: 'need', topic: 'ft-7' }));
        forgetKeptTopic(ROB);
        node.url = 'https://hilltop.example';
        forgetKeptTopic(KIM);
        node.url = 'https://riverside.example';
        expect(readComposerPost(KIM)?.topic, "another account's or community's close leaves it").toBe('ft-7');
        forgetKeptTopic(KIM);
        expect(readComposerPost(KIM)).toEqual(post({ type: 'need', topic: null }));
        // Nothing to forget, or nothing kept: the store is left as it is.
        const before = localStorage.getItem(COMPOSER_DRAFT_KEY);
        forgetKeptTopic(KIM);
        expect(localStorage.getItem(COMPOSER_DRAFT_KEY)).toBe(before);
        dropComposerPost(KIM);
        expect(() => forgetKeptTopic(KIM)).not.toThrow();
        expect(localStorage.getItem(COMPOSER_DRAFT_KEY)).toBeNull();
        // A topic that is not a topic id reads as none; the post itself still comes back.
        for (const odd of ['', 7, { id: 'ft-7' }]) {
            localStorage.setItem(COMPOSER_DRAFT_KEY, JSON.stringify({ here: `https://riverside.example|${KIM}`, post: { ...post(), topic: odd } }));
            expect(readComposerPost(KIM)?.topic, JSON.stringify(odd)).toBeNull();
        }
    });
});
