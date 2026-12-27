/** The one rule for a post on its way (composer-sends.ts): which words are the same post, and what each end of a send lets go of. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formDrawn, postGoesOut as goesOut, sameWords, stillSending, watchSends, type PostWords } from './composer-sends';
import { keepComposerPost, readComposerPost, type KeptPost } from './composer-draft';

const offer = (title: string, description = 'From my tree'): PostWords => ({ kind: 'offer', title, description, own: [] });
const poll = (title: string, own = ['Saturday', 'Sunday'], description = ''): PostWords => ({ kind: 'poll', title, description, own });
const event = (title: string, start = '2090-01-01T10:00', place = ''): PostWords => ({ kind: 'event', title, description: '', own: [start, '', place, '', ''] });
const kept = (title: string, description = 'From my tree'): KeptPost => ({
    type: 'offer', title, description, category: 'food', tags: [], freeTags: [], credits: '2', priceType: 'fixed', repeatable: false,
    cashAlsoNeeded: false, photos: [], focus: null, door: false, topic: null, pin: null,
});

/** A send whose page keeps its words in the form, unless the test says otherwise. */
const postGoesOut = (author: string, words: PostWords, held: () => boolean = () => true) => goesOut(author, words, held);

describe('sameWords', () => {
    it.each<[string, PostWords, PostWords, boolean]>([
        ['the same Offer', offer('Lemons'), offer('Lemons'), true],
        ['a space more at the end', offer('Lemons'), offer('Lemons ', 'From my tree '), true],
        ['another title', offer('Lemons'), offer('Limes'), false],
        ['another description', offer('Lemons'), offer('Lemons', 'From the market'), false],
        ['the same poll', poll('Which day?'), poll('Which day?'), true],
        ['a poll with another option', poll('Which day?'), poll('Which day?', ['Saturday', 'Monday']), false],
        ['a poll with one option more', poll('Which day?'), poll('Which day?', ['Saturday', 'Sunday', 'Monday']), false],
        ['the same event', event('Working bee'), event('Working bee'), true],
        ['the event on another date', event('Working bee'), event('Working bee', '2090-01-08T10:00'), false],
        ['the event at a place named since', event('Working bee'), event('Working bee', '2090-01-01T10:00', 'The hall'), false],
        ["a poll's question left as an Offer's title", poll('Which day?'), offer('Which day?', ''), true],
        ["an Offer's title on an event nothing was written for", offer('Lemons', ''), event('Lemons', ''), true],
        ["an Offer's title on an event with its own time", offer('Lemons', ''), event('Lemons'), false],
    ])('%s: %#', (_what, sent, now, same) => { expect(sameWords(sent, now)).toBe(same); });
});

describe('a send', () => {
    beforeEach(() => localStorage.clear());

    it('is out until it ends, for its own account and its own words', () => {
        const send = postGoesOut('wren', offer('Lemons'));
        expect(stillSending('wren', offer('Lemons'))).toBe(true);
        expect(stillSending('wren', offer('Limes'))).toBe(false);
        expect(stillSending('pip', offer('Lemons'))).toBe(false);
        send.over();
        expect(stillSending('wren', offer('Lemons'))).toBe(false);
    });

    it.each([
        ['landed: the kept post goes', 'landed', 'wren', 'Lemons', null],
        ['landed, the kept words changed since: they stay', 'landed', 'wren', 'Limes', 'Limes'],
        ["landed, and the kept post is another account's: it stays", 'landed', 'pip', 'Lemons', 'Lemons'],
        ['not landed: it stays as it was', 'over', 'wren', 'Lemons', 'Lemons'],
    ] as const)('%s', (_what, how, author, title, left) => {
        keepComposerPost(author, kept(title));
        postGoesOut('wren', offer('Lemons'))[how]();
        expect(readComposerPost(author)?.title ?? null).toBe(left);
    });

    it('tells the page once of each end, and nothing after it stops watching', () => {
        const page = vi.fn();
        const stop = watchSends(page);
        const first = postGoesOut('wren', offer('Lemons'));
        first.landed(); first.landed(); first.over();
        expect(page.mock.calls).toEqual([['wren', null], ['wren', offer('Lemons')]]);
        stop();
        postGoesOut('wren', offer('Limes')).over();
        expect(page).toHaveBeenCalledTimes(2);
    });
});

describe('a post that failed after its form was left', () => {
    beforeEach(() => localStorage.clear());

    // [what, sent, kept in this browser, the page's form has it, told]
    it.each<[string, PostWords, string | null, boolean, boolean]>([
        ['an Offer kept in this browser, its page gone', offer('Lemons'), 'Lemons', false, false],
        ['an Offer not kept there yet, its page up', offer('Lemons'), null, true, false],
        ['an Offer kept nowhere', offer('Lemons'), null, false, true],
        ['an Offer whose kept words have changed', offer('Lemons'), 'Limes', false, true],
        ['a poll its page has', poll('Which day?'), null, true, false],
        ['a poll whose page has gone', poll('Which day?'), null, false, true],
        ["a poll whose page has gone, its question kept as an Offer's title: its options are not", poll('Lemons', undefined, 'From my tree'), 'Lemons', false, true],
        ['an event whose page has gone', event('Working bee'), null, false, true],
    ])('%s', (_what, words, title, held, told) => {
        if (title) keepComposerPost('wren', kept(title));
        const say = vi.fn();
        const send = postGoesOut('wren', words, () => held);
        send.failed(say);
        send.over();
        expect(say).toHaveBeenCalledTimes(told ? 1 : 0);
        expect(stillSending('wren', words)).toBe(false);
        formDrawn(null);
        expect(say, 'once').toHaveBeenCalledTimes(told ? 1 : 0);
        formDrawn(words); // nothing is left behind for the next test
    });

    it.each<[string, PostWords | null, boolean]>([
        ['seen again in the form', poll('Which day?'), false],
        ['only its question seen, as the title of an Offer', offer('Which day?', ''), true],
        ['never seen again', null, true],
    ])('a poll its page had, %s: told as the page goes: %#', (_what, shown, told) => {
        const say = vi.fn();
        let held = true;
        postGoesOut('wren', poll('Which day?'), () => held).failed(say);
        formDrawn(shown);
        expect(say, 'the page still has it').not.toHaveBeenCalled();
        held = false;
        formDrawn(null);
        formDrawn(null);
        expect(say).toHaveBeenCalledTimes(told ? 1 : 0);
    });

    it('one that landed is never said to have failed', () => {
        const say = vi.fn();
        const send = postGoesOut('wren', poll('Which day?'), () => false);
        send.landed();
        send.failed(say);
        expect(say).not.toHaveBeenCalled();
    });
});
