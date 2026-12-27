/**
 * The Map composer's unfinished Offer or Need, kept in this browser (lib/composer-draft.ts; DESIGN-credit-unlock-offer-fable.md
 * §2.6, the follow-up FO4 left). The page's own restore and "Unfinished post · Start fresh" are pages/MapPage.test.tsx; here,
 * the store: one post for the community and account it was written in, only when it holds anything, photos dropped before
 * the words when the browser can't hold them, and nothing after it went up or the member started fresh.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const node = vi.hoisted(() => ({ url: 'https://riverside.example' }));
vi.mock('./api', () => ({ getNodeApiUrl: () => node.url }));

import { COMPOSER_DRAFT_KEY, dropComposerPost, keepComposerPost, keptPostClosed, keptPostHasWords, keptPostPrint, readComposerPost, type KeptPost } from './composer-draft';

const KIM = 'b'.repeat(64);
const ROB = 'a'.repeat(64);
const post = (over: Partial<KeptPost> = {}): KeptPost => ({
    type: 'offer', title: 'Fresh eggs', description: 'A dozen a week', category: 'food', tags: ['eggs'], freeTags: ['free-range'],
    credits: '5', priceType: 'fixed', repeatable: true, cashAlsoNeeded: false, photos: ['data:image/jpeg;base64,AAA'], focus: { x: 0.5, y: 0.4 }, door: false,
    topic: null, pin: null, audience: { scope: 'public', groupId: '' },
    ...over,
});
const PIN = { lat: -28.554, lng: 153.503, approximate: true };

beforeEach(() => { node.url = 'https://riverside.example'; localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe('the unfinished post kept in this browser', () => {
    // It used to keep everything but the pin ("never its pin"), and a Need that came back asked for its location again (the
    // walk of 6 Dec 2026). The pin is kept now, as the phone's draft keeps it, at the precision it was kept with.
    it('comes back whole for the same community and account, its pin with it as it was kept', () => {
        keepComposerPost(KIM, post());
        expect(readComposerPost(KIM)).toEqual(post());
        keepComposerPost(KIM, post({ pin: PIN }));
        expect(readComposerPost(KIM)).toEqual(post({ pin: PIN }));
        keepComposerPost(KIM, post({ pin: { ...PIN, lat: -28.5544, lng: 153.5026, approximate: false } }));
        expect(readComposerPost(KIM)?.pin).toEqual({ lat: -28.5544, lng: 153.5026, approximate: false });
    });

    it('a pin that is not one reads as none; the post itself still comes back', () => {
        const odd: unknown[] = [
            'here', 7, [1, 2], { lat: -28.5 }, { lat: '-28.5', lng: '153.5' }, { lat: NaN, lng: 153.5 }, { lat: -28.5, lng: Infinity },
            { lat: 91, lng: 153.5 }, { lat: -28.5, lng: -181 },
        ];
        for (const pin of odd) {
            localStorage.setItem(COMPOSER_DRAFT_KEY, JSON.stringify({ here: `https://riverside.example|${KIM}`, post: { ...post(), pin } }));
            expect(readComposerPost(KIM), JSON.stringify(pin)).toEqual(post({ pin: null }));
        }
        // Approximate only when it says so.
        localStorage.setItem(COMPOSER_DRAFT_KEY, JSON.stringify({ here: `https://riverside.example|${KIM}`, post: { ...post(), pin: { lat: -28.5, lng: 153.5, approximate: 'yes' } } }));
        expect(readComposerPost(KIM)?.pin).toEqual({ lat: -28.5, lng: 153.5, approximate: false });
    });

    // [what the store holds, what it reads as]. Everyone only when it says so in so many words; a group with no id is one that
    // can't be named, and the page asks the member (pages/MapPage.tsx THE AUDIENCE).
    it.each<[string, unknown, KeptPost['audience']]>([
        ['Everyone', { scope: 'public', groupId: '' }, { scope: 'public', groupId: '' }],
        ['a group', { scope: 'group', groupId: 'g1' }, { scope: 'group', groupId: 'g1' }],
        ['nothing (kept before it was stored)', undefined, { scope: 'group', groupId: '' }],
        ['null', null, { scope: 'group', groupId: '' }],
        ['a word', 'public', { scope: 'group', groupId: '' }],
        ['no scope', { groupId: 'g1' }, { scope: 'group', groupId: '' }],
        ['another scope', { scope: 'PUBLIC', groupId: '' }, { scope: 'group', groupId: '' }],
        ['a group with no id', { scope: 'group' }, { scope: 'group', groupId: '' }],
        ['a group whose id is no text', { scope: 'group', groupId: 7 }, { scope: 'group', groupId: '' }],
        ['Everyone, with a group beside it', { scope: 'public', groupId: 'g1' }, { scope: 'public', groupId: '' }],
    ])('who it is for, kept as %s', (_what, audience, reads) => {
        localStorage.setItem(COMPOSER_DRAFT_KEY, JSON.stringify({ here: `https://riverside.example|${KIM}`, post: { ...post(), audience } }));
        expect(readComposerPost(KIM)).toEqual(post({ audience: reads }));
        // Closed, it is for whom it was.
        keptPostClosed(KIM);
        expect(readComposerPost(KIM)?.audience).toEqual(reads);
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
            // A kept post with no category picked comes back with none (P6): it was 'general', which posted it under General
            // without the member choosing.
            type: 'need', title: 'Eggs', description: '', category: '', tags: ['a'], freeTags: [], credits: '', priceType: 'fixed',
            repeatable: false, cashAlsoNeeded: false, photos: ['p1', 'p2', 'p3', 'p4', 'p5'], focus: null, door: false, topic: null, pin: null,
            // It says nothing of who it was for: a group that can't be named, never Everyone.
            audience: { scope: 'group', groupId: '' },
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
            { pin: PIN }, { pin: { ...PIN, approximate: false } }, { pin: { ...PIN, lat: -28.555 } },
            { audience: { scope: 'group', groupId: 'g1' } },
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
    // The pin the same (the walk of 6 Dec 2026): kept while the page is gone, and let go by a close, as the ✕ takes it off the map.
    it('the topic a Need was made from comes back with it; the composer closed lets only the topic and the pin go, and only for this account', () => {
        keepComposerPost(KIM, post({ type: 'need', topic: 'ft-7', pin: PIN }));
        expect(readComposerPost(KIM)).toEqual(post({ type: 'need', topic: 'ft-7', pin: PIN }));
        keptPostClosed(ROB);
        node.url = 'https://hilltop.example';
        keptPostClosed(KIM);
        node.url = 'https://riverside.example';
        expect(readComposerPost(KIM)?.topic, "another account's or community's close leaves it").toBe('ft-7');
        expect(readComposerPost(KIM)?.pin, "another account's or community's close leaves it").toEqual(PIN);
        keptPostClosed(KIM);
        expect(readComposerPost(KIM)).toEqual(post({ type: 'need', topic: null, pin: null }));
        // Only a pin to let go: it goes.
        keepComposerPost(KIM, post({ pin: PIN }));
        keptPostClosed(KIM);
        expect(readComposerPost(KIM)).toEqual(post());
        // Nothing to forget, or nothing kept: the store is left as it is.
        const before = localStorage.getItem(COMPOSER_DRAFT_KEY);
        keptPostClosed(KIM);
        expect(localStorage.getItem(COMPOSER_DRAFT_KEY)).toBe(before);
        dropComposerPost(KIM);
        expect(() => keptPostClosed(KIM)).not.toThrow();
        expect(localStorage.getItem(COMPOSER_DRAFT_KEY)).toBeNull();
        // A topic that is not a topic id reads as none; the post itself still comes back.
        for (const odd of ['', 7, { id: 'ft-7' }]) {
            localStorage.setItem(COMPOSER_DRAFT_KEY, JSON.stringify({ here: `https://riverside.example|${KIM}`, post: { ...post(), topic: odd } }));
            expect(readComposerPost(KIM)?.topic, JSON.stringify(odd)).toBeNull();
        }
    });
});
