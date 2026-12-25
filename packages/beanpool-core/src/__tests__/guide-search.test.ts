import { describe, expect, it } from 'vitest';
import { searchGuide, type Guide, type GuidePage } from '../member-guide.js';

// How the guide's search orders pages (the phone and the web app share this one function). What the real pages rank is
// pinned on the pages in apps/native/utils/__tests__/guide.test.ts; this is the rule, on a small guide whose pages mimic
// the case that broke it: a page for the people who give credit says "gift" in nearly every paragraph, and the page a
// member wants, "Sending a gift", says it a few times.

const page = (slug: string, title: string, summary: string, paragraphs: string[]): GuidePage => ({
    slug, title, summary, section: 'about', related: [], blocks: paragraphs.map(text => ({ type: 'p' as const, text })),
});
const guide = (...guides: GuidePage[]): Guide => ({
    schema: 2, version: 1, hash: 'h',
    sections: [{ id: 'about', title: 'About', summary: 'S', slugs: guides.map(g => g.slug) }],
    guides,
});

const REPEATS = Array.from({ length: 12 }, (_, i) => `Paragraph ${i}: a gift of Beans, and what a gift changes; give a gift and the gift counts.`);
const GIVER = page('credit-risk', 'Credit risk: what it reads', 'What the people who give credit see.', REPEATS);
const MEMBER = page('gifts', 'Sending a gift', 'Send beans to someone, with no trade.', ['A gift cannot be taken back.', 'Gifts have no fee.']);
const OTHER = page('how-it-works', 'How it works', 'Beans, trading and offers.', ['Beans move between members.']);

describe('searchGuide: the page named for what is typed comes first', () => {
    it('a page that only repeats the word in its body does not outrank the page whose title has it', () => {
        const g = guide(GIVER, MEMBER, OTHER);
        const byBody = searchGuide(g, 'gift').find(r => r.page.slug === 'credit-risk')!;
        const byTitle = searchGuide(g, 'gift').find(r => r.page.slug === 'gifts')!;
        // The giver page really scores higher on the word, so only the order puts the member's page first.
        expect(byBody.score).toBeGreaterThan(byTitle.score);
        expect(searchGuide(g, 'gift').map(r => r.page.slug)).toEqual(['gifts', 'credit-risk']);
    });

    it('with every word typed, the page whose title or summary covers more of them leads', () => {
        const g = guide(GIVER, MEMBER, OTHER);
        // "give" is in the giver page's summary, "beans" in the member page's; only "gift" (the synonym of "give") in its title.
        expect(searchGuide(g, 'give beans')[0].page.slug).toBe('gifts');
        expect(searchGuide(g, 'send a gift')[0].page.slug).toBe('gifts');
    });

    it('a typed word in the title counts for more than one in the summary, even when the other page scores higher', () => {
        const titled = page('gifts', 'Sending a gift', 'Send beans to someone.', ['A gift cannot be taken back.']);
        const summarised = page('your-balance', 'Your balance and history', 'How many beans you have, and every trade and gift.',
            Array.from({ length: 6 }, () => 'Your beans, every gift and every trade.'));
        const found = searchGuide(guide(summarised, titled), 'give beans');
        // Both pages have both words in the title or summary; only the title says "gift", and that decides it.
        expect(found.map(r => r.page.slug)).toEqual(['gifts', 'your-balance']);
        expect(found[1].score).toBeGreaterThan(found[0].score);
    });

    it('between pages named alike the old order stands: the higher score first', () => {
        const events = page('events', 'Events', 'Meet up.', Array.from({ length: 8 }, () => 'An event on the map. Add an event.'));
        const eventChat = page('event-chat', 'Event chat', 'Talk about it.', ['Chat about an event.']);
        expect(searchGuide(guide(eventChat, events), 'event').map(r => r.page.slug)).toEqual(['events', 'event-chat']);
    });

    it('a page that has the word only in its body still comes after, and is still found', () => {
        const g = guide(GIVER, OTHER);
        expect(searchGuide(g, 'gift').map(r => r.page.slug)).toEqual(['credit-risk']);
        expect(searchGuide(g, 'credit risk')[0].page.slug).toBe('credit-risk');
    });
});

describe('searchGuide: a plural finds the singular word', () => {
    it('"gifts" finds "gift" and leads like it', () => {
        const g = guide(GIVER, MEMBER, OTHER);
        expect(searchGuide(g, 'gifts').map(r => r.page.slug)).toEqual(['gifts', 'credit-risk']);
    });

    it('only the whole word: "beans" does not find every word that starts with "bean"', () => {
        const g = guide(
            page('a', 'Alpha', 'S', ['BeanPool is a network.']),
            page('b', 'Beta', 'S', ['Spend your Beans here.']),
        );
        expect(searchGuide(g, 'beans').map(r => r.page.slug)).toEqual(['b']);
        // ...but a singular word on a page is found by its plural.
        expect(searchGuide(guide(page('c', 'Gamma', 'S', ['One bean is enough.'])), 'beans').map(r => r.page.slug)).toEqual(['c']);
    });

    it('a word that ends in "ss", or has only three letters, is searched as typed', () => {
        // Cut to "clas" and "bu", the words of page a would be found; as typed, only page b has them.
        const g = guide(page('a', 'Alpha', 'S', ['A clas and a bu.']), page('b', 'Beta', 'S', ['A class and a bus.']));
        expect(searchGuide(g, 'class').map(r => r.page.slug)).toEqual(['b']);
        expect(searchGuide(g, 'bus').map(r => r.page.slug)).toEqual(['b']);
    });
});

describe('searchGuide: a page skipped unread is only ever one counting would not have found', () => {
    // A search skips a page whose kept, sorted words lack a word of the query, before counting (member-guide.ts, "Which
    // pages can match"). Each way a word can match, found only in the body, so only the kept words can say yes.
    const body = (slug: string, ...paragraphs: string[]) => page(slug, slug, 'S', paragraphs);
    const g = guide(
        body('prefix', 'Voting closes on Friday.'),
        body('synonym', 'The decision is made together.'),
        body('singular', 'One gift is enough.'),
        body('prefix-only', 'BeanPool is a network.'),
        body('list', 'Before you start:'),
        body('empty'),
    );
    g.guides[4].blocks.push({ type: 'ul', items: ['Keep your twelve words safe.', 'Never share them.'] });
    g.guides[4].blocks.push({ type: 'h2', text: 'Headings count too' });
    const found = (q: string) => searchGuide(g, q).map(r => r.page.slug);

    it.each([
        ['vot', ['prefix']],
        ['governance', ['synonym']],
        ['gifts', ['singular']],
        ['beans', []],
        ['bean', ['prefix-only']],
        ['twelve', ['list']],
        ['share', ['list']],
        ['headings', ['list']],
        ['seed', ['list']],
        ['voting decision', []],
        ['zz', []],
    ])('%s', (q, want) => {
        expect(found(q)).toEqual(want);
    });

    it('a page shown in another language is found by a word only in its English blocks, or only in its English title', () => {
        const shown: GuidePage = {
            ...page('home', 'Início', 'Resumo.', ['Texto traduzido.']),
            english: { title: 'Home page', summary: 'Summary.' },
            englishBlocks: [{ type: 'p', text: 'The English body says marmalade.' }],
        };
        expect(searchGuide(guide(shown), 'marmalade').map(r => r.page.slug)).toEqual(['home']);
        expect(searchGuide(guide(shown), 'home').map(r => r.page.slug)).toEqual(['home']);
        expect(searchGuide(guide(shown), 'texto marmalade').map(r => r.page.slug)).toEqual(['home']);
    });
});

describe('searchGuide: a page whose text changes is searched as it now reads', () => {
    it('a block changed in place, a block added, a list item changed: the kept words are read again', () => {
        const g = guide(page('a', 'Alpha', 'S', ['apples and pears']), page('b', 'Beta', 'S', ['plums']));
        expect(searchGuide(g, 'apples').map(r => r.page.slug)).toEqual(['a']);
        // The same blocks array, its text changed in place.
        (g.guides[0].blocks[0] as { text: string }).text = 'cherries only';
        expect(searchGuide(g, 'apples')).toEqual([]);
        expect(searchGuide(g, 'cherries').map(r => r.page.slug)).toEqual(['a']);
        // A block added to the same array.
        g.guides[1].blocks.push({ type: 'p', text: 'apples at last' });
        expect(searchGuide(g, 'apples').map(r => r.page.slug)).toEqual(['b']);
        // A list item changed in place.
        g.guides[1].blocks.push({ type: 'ul', items: ['figs'] });
        expect(searchGuide(g, 'figs').map(r => r.page.slug)).toEqual(['b']);
        (g.guides[1].blocks[2] as { items: string[] }).items[0] = 'dates';
        expect(searchGuide(g, 'figs')).toEqual([]);
        expect(searchGuide(g, 'dates').map(r => r.page.slug)).toEqual(['b']);
    });
});

describe('searchGuide: a word that names a built-in of every object is just a word', () => {
    it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf', 'how constructor works'])('"%s" searches without throwing', query => {
        expect(() => searchGuide(guide(GIVER, MEMBER, OTHER), query)).not.toThrow();
        expect(Array.isArray(searchGuide(guide(GIVER, MEMBER, OTHER), query))).toBe(true);
    });
    it('a page that says "constructor" is found by it', () => {
        const BUILDER = page('builder', 'The constructor', 'Who builds the hall.', ['The constructor builds the hall.']);
        expect(searchGuide(guide(GIVER, BUILDER), 'constructor').map(r => r.page.slug)).toEqual(['builder']);
    });
});
