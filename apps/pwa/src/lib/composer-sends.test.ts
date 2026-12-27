/** The one rule for a post on its way (composer-sends.ts): which words are the same post, and what each end of a send lets go of. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { postGoesOut, sameWords, stillSending, watchSends, type PostWords } from './composer-sends';
import { keepComposerPost, readComposerPost, type KeptPost } from './composer-draft';

const offer = (title: string, description = 'From my tree'): PostWords => ({ kind: 'offer', title, description, own: [] });
const poll = (title: string, own = ['Saturday', 'Sunday'], description = ''): PostWords => ({ kind: 'poll', title, description, own });
const event = (title: string, start = '2090-01-01T10:00', place = ''): PostWords => ({ kind: 'event', title, description: '', own: [start, '', place, '', ''] });
const kept = (title: string, description = 'From my tree'): KeptPost => ({
    type: 'offer', title, description, category: 'food', tags: [], freeTags: [], credits: '2', priceType: 'fixed', repeatable: false,
    cashAlsoNeeded: false, photos: [], focus: null, door: false, topic: null, pin: null, audience: { scope: 'public', groupId: '' },
});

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

    // [what, sent, kept in this browser, told]. Only this browser counts as kept: a page's form is lost to a reload.
    it.each<[string, PostWords, string | null, boolean]>([
        ['an Offer kept in this browser', offer('Lemons'), 'Lemons', false],
        ['an Offer kept nowhere', offer('Lemons'), null, true],
        ['an Offer whose kept words have changed', offer('Lemons'), 'Limes', true],
        ['a poll', poll('Which day?'), null, true],
        ["a poll whose question is kept as an Offer's title: its options are not", poll('Lemons', undefined, 'From my tree'), 'Lemons', true],
        ['an event', event('Working bee'), null, true],
    ])('%s', (_what, words, title, told) => {
        if (title) keepComposerPost('wren', kept(title));
        const say = vi.fn();
        const send = postGoesOut('wren', words);
        send.failed(say);
        expect(say, 'at once').toHaveBeenCalledTimes(told ? 1 : 0);
        send.failed(say); send.over();
        expect(say, 'and once').toHaveBeenCalledTimes(told ? 1 : 0);
        expect(stillSending('wren', words)).toBe(false);
    });

    it('an Offer its page writes down as it hears of the failure is kept', () => {
        const stop = watchSends(() => keepComposerPost('wren', kept('Lemons')));
        localStorage.clear();
        const say = vi.fn();
        const send = postGoesOut('wren', offer('Lemons'));
        localStorage.clear();
        send.failed(say);
        stop();
        expect(say).not.toHaveBeenCalled();
    });

    it('one that landed is never said to have failed', () => {
        const say = vi.fn();
        const send = postGoesOut('wren', poll('Which day?'));
        send.landed();
        send.failed(say);
        expect(say).not.toHaveBeenCalled();
    });
});
