/**
 * The Home card rules (lib/home-cards.ts; DESIGN-home-dashboard-fable.md §3, §4, §12 H3 "the shared vitest cases"):
 * the catalogue, what each person in §3.2 sees (drawn on the card frame, `shownFrame`), interests ordering, and the words
 * the cards say. The member's list itself (add, remove, move, reset, which copy wins, what is asked) is
 * lib/home-layout.ts, proved in home-layout.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { FIND_COMMUNITY_WORDS, NEAR_COMMUNITY_KM, addDateWords, formatHundredths, pluralKey, pseudoLocalise, setLanguage, t } from '@beanpool/core';
import { sealDmLine, newDmMessageId } from './e2e-crypto';
import { DM_LINE_VECTORS, DM_REFUSED_LINES, DM_VECTOR_CONVERSATION, DM_VECTOR_PEOPLE } from '@beanpool/core/dm-line-vectors';
import { sealLine } from './group-chat-crypto';
import { CHAT_CARD_WORDS, chatCardFor, chatLineText, chatLinesShown } from './home-cards';
import { dateWords as frDates } from '@beanpool/core/words-dates/fr';
import {
    HOME_CARD_IDS, SKY_NO_PLACE_LINE, beansLines, cardTitle, closesWords, communityFacts, communityLine, dealTitleLine, decideLine, enterpriseLatestLine, findBody, findListed, findOffersStart, joinedLine, monthSummaryLine, probationSentence, searchCardFor, shownFrame, skyOf,
    askedFacts, askedRows, starredFirst, stepLines, stepsSaySomething, toggleInterest, usePhoneAppCardDue, wayBackAtHome, wayBackOf, type HomeAnswer, type HomeCards, type HomeMe, type ShownOptions,
    homeEventWhere,
} from './home-cards';
import { cardsToAsk, type HomeLayoutV2 } from './home-layout';

const NOW = Date.parse('2026-10-02T09:00:00.000Z');
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();

const me = (over: Partial<HomeMe> = {}): HomeMe => ({
    joinedAt: daysAgo(1), isKeeper: false, probation: null, interests: [], area: null, firstOffer: false, standing: 'member', ...over,
});
const LOCAL_FEATURES = { beans: true, escrow: true, enterprises: true, invites: true, decisions: true, guestListingsOnly: false };
const GLOBAL_FEATURES = { beans: false, escrow: false, enterprises: false, invites: false, decisions: false, guestListingsOnly: true, exampleListings: true };

function answer(cards: HomeCards, over: Partial<HomeAnswer> = {}): HomeAnswer {
    return { generatedAt: new Date(NOW).toISOString(), profile: 'local', features: LOCAL_FEATURES, me: me(), layout: null, cards, ...over };
}

const find = { point: 'request' as const, communities: [{ key: 'k', name: 'Byron Shire BeanPool', url: 'https://byron.example', memberCount: 40, distanceKm: 12 }], communityCount: 38, nearbyPosts: { radiusKm: 25, count: 9, more: false }, watches: [], knock: null, directoryFetchedAt: null };
const steps = { joinedAt: daysAgo(1), firstOffer: false, firstPost: false, photo: false, interests: false, invited: false, area: false, knocked: null, saidHello: false, watch: false, sawLedger: false };
const market = { items: [{ id: 'p1', type: 'offer' as const, title: 'Sourdough', category: 'food', photoUrl: null }], total14d: 1, more: false };
const events = { items: [{ id: 'e1', title: 'Seed swap', startsAt: daysAgo(-1), endsAt: null, place: 'Town Hall', rsvp: null }], radiusKm: null };
const community = { name: 'Mullumbimby', members: 81, tradesThisMonth: 23 };
const pulse = { items: [{ id: 'u1', title: 'How our LETS started', thumbnailUrl: null, platform: 'youtube', callsign: 'River Folk', category: 'education', url: null }] };
const beans = { balance_c: 0, room_c: 0, tier: 'Newcomer', activated: false, frozen: false };

/** A list holding every card in the catalogue's order, as version 1 drew by default; `without` leaves some out. */
const every = (...without: string[]): HomeLayoutV2 => ({
    v: 2, cards: HOME_CARD_IDS.filter(id => id !== 'needs' && id !== 'community' && !without.includes(id)).map(id => ({ id, type: id })), dismissed: {}, updatedAt: null,
});
const shown = (a: HomeAnswer, opts: ShownOptions, layout: HomeLayoutV2 = every()) => shownFrame(a, layout, opts).map(c => c.type);

describe('the catalogue and the default order (§3.1)', () => {
    it('is the 18 ids in the design order (the 17 and Tips after First steps), community last', () => {
        expect(HOME_CARD_IDS).toEqual(['needs', 'safety', 'find', 'steps', 'tips', 'interests', 'deals', 'enterprise', 'events', 'market', 'decide', 'groups', 'joined', 'pulse', 'beans', 'notices', 'invite', 'community']);
    });
});

describe('what each person sees, top down (§3.2)', () => {
    it('(a) a new global member, a community 12 km away: find first, no money cards, no invite', () => {
        const a = answer({ find, steps, market, events, joined: { count7d: 14, radiusKm: 50 }, pulse, community: { name: null, members: 2310, communities: 38 } },
            { profile: 'global', features: GLOBAL_FEATURES, me: me({ firstOffer: true }) });
        expect(shown(a, { now: NOW })).toEqual(['find', 'steps', 'interests', 'events', 'market', 'joined', 'pulse', 'community']);
    });

    it('(a) a new global member by 12 words with nothing near: the safety card leads, examples in the Market card', () => {
        const a = answer({ safety: { words: true, signInLinked: false }, find: { ...find, communities: [] }, steps, market: { items: [], total14d: 0, more: false, examples: true }, community: { name: null, members: 4, communities: 0 } },
            { profile: 'global', features: GLOBAL_FEATURES });
        expect(shown(a, { now: NOW })).toEqual(['safety', 'find', 'steps', 'interests', 'market', 'community']);
    });

    it('(b) a new local member: steps, interests, then the community\'s cards and their own Beans', () => {
        const a = answer({ steps, events, market, joined: { count7d: 5, radiusKm: null, names: [{ callsign: 'Ana', avatarUrl: null }] }, pulse, beans, community });
        expect(shown(a, { now: NOW })).toEqual(['steps', 'interests', 'events', 'market', 'joined', 'pulse', 'beans', 'community']);
    });

    it('(b) an active trader: what waits first; no steps or interests once set; Invite after the first Offer', () => {
        const a = answer({
            needs: { items: [{ kind: 'deal', count: 1, accent: true, label: 'A deal is waiting for you: Sourdough', target: { to: 'deal', postId: 'p1', txId: 't1' } }] },
            deals: { open: 2, waiting: 1, waitingOnMe: { txId: 't1', postId: 'p1', title: 'Sourdough' } },
            events, market, decide: { open: 1, soonestClosesAt: daysAgo(-2), polls: 2, pollsMore: false },
            groups: { items: [{ id: 'g', kind: 'group', name: 'Garden Group', unread: 4, muted: false }], total: 1 }, pulse,
            beans: { balance_c: -3500, room_c: 16500, tier: 'Resident', activated: true, frozen: false }, community,
        }, { me: me({ joinedAt: daysAgo(90), interests: ['food'], firstOffer: true }) });
        expect(shown(a, { now: NOW })).toEqual(['needs', 'deals', 'events', 'market', 'decide', 'groups', 'pulse', 'beans', 'invite', 'community']);
    });

    it('(b) an enterprise keeper gets the enterprise card after deals', () => {
        const a = answer({ deals: { open: 1, waiting: 0, waitingOnMe: null }, enterprise: { id: 'x', name: 'Riverside Ceramics', requests: 3, others: 0 }, events, community },
            { me: me({ joinedAt: daysAgo(200), interests: ['arts'], isKeeper: true }) });
        expect(shown(a, { now: NOW })).toEqual(['deals', 'enterprise', 'events', 'community']);
    });

    it('(b) the operator of a brand-new node, alone: First steps and the community, nothing padded', () => {
        const a = answer({ steps, community: { name: 'New Town', members: 1, tradesThisMonth: 0 } });
        expect(shown(a, { now: NOW })).toEqual(['steps', 'interests', 'community']);
    });

    it('(c) a visitor in the global lobby: only the visitors\' cards, even if more were sent', () => {
        const a = answer({ find, market, events, pulse, joined: { count7d: 3, radiusKm: 50 }, community: { name: null, members: 2310, communities: 38 } },
            { profile: 'global', features: GLOBAL_FEATURES, welcome: true, me: null });
        expect(shown(a, { now: NOW })).toEqual(['find', 'events', 'market', 'community']);
    });

    it('a suspended member is never asked to tune or invite', () => {
        const a = answer({ community }, { me: me({ standing: 'suspended', firstOffer: true }) });
        expect(shown(a, { now: NOW })).toEqual(['community']);
    });

    it('a card the answer leaves out takes no space; the interests card follows the page\'s own interests and Tune', () => {
        const a = answer({ market, community });
        expect(shown(a, { now: NOW, interests: ['food'] })).toEqual(['market', 'community']);
        expect(shown(a, { now: NOW, interests: ['food'], interestsOpen: true })).toEqual(['interests', 'market', 'community']);
    });

    it('Tips is never asked of the node (no data: the address and its tag are what they were), and shows only for a member with a tip', () => {
        const a = answer({ community });
        expect(cardsToAsk(every())).not.toContain('tips');
        expect(cardsToAsk(every())).toEqual(cardsToAsk(every('tips')));
        expect(shown(a, { now: NOW, tipsUp: true })).toContain('tips');
        expect(shown(a, { now: NOW })).not.toContain('tips');
        expect(shown(a, { now: NOW, tipsUp: true }, every('tips'))).not.toContain('tips');
        expect(shown({ ...a, me: null }, { now: NOW, tipsUp: true })).not.toContain('tips');
    });
});

describe('interests reorder, they never filter (§4.3)', () => {
    const items = [{ category: 'tools' }, { category: 'food' }, { category: 'garden' }, { category: 'Food' }];

    it('starred categories first, each part in the order it came; nothing dropped', () => {
        expect(starredFirst(items, ['food']).map(i => i.category)).toEqual(['food', 'Food', 'tools', 'garden']);
        expect(starredFirst(items, ['energy'])).toEqual(items);
        expect(starredFirst(items, [])).toEqual(items);
    });

    // #3408 slice I3: Home orders by core's one rule (interests.ts), so a theme star finds a row by its tags, wherever it is filed.
    const rows = [
        { id: 'drill', category: 'tools' },
        { id: 'guitar', category: 'education', tags: ['arts.music.guitar'] },
        { id: 'yoga', category: 'health', tags: ['health.fitness.yoga'] },
        { id: 'mending', category: 'services', tags: ['services.sewing.clothes-mending'] },
        { id: 'sound', category: 'general', tags: ['general.hire.sound-hire'] },
        { id: 'jam', category: 'food', tags: ['food.preserves.jam'] },
        { id: 'old-words', category: 'food_produce' },
    ];
    const ids = (star: string[]) => starredFirst(rows, star).map(r => r.id);

    it.each([
        ['music', ['guitar', 'sound', 'drill', 'yoga', 'mending', 'jam', 'old-words']],
        ['sport', ['yoga', 'drill', 'guitar', 'mending', 'sound', 'jam', 'old-words']],
        ['clothing', ['mending', 'drill', 'guitar', 'yoga', 'sound', 'jam', 'old-words']],
        ['fun', ['sound', 'drill', 'guitar', 'yoga', 'mending', 'jam', 'old-words']],
        ['culture', ['drill', 'guitar', 'yoga', 'mending', 'sound', 'jam', 'old-words']],
    ])('a %s star brings the rows tagged under it first, by tag, wherever filed; nothing dropped', (star, order) => {
        expect(ids([star])).toEqual(order);
    });

    it('a category star still finds by category, older category words too; two stars find what either finds', () => {
        expect(ids(['food'])).toEqual(['jam', 'old-words', 'drill', 'guitar', 'yoga', 'mending', 'sound']);
        // Guitar is filed under Education: an Education star finds it by its category, a Music star by its tag.
        expect(ids(['education'])).toEqual(['guitar', 'drill', 'yoga', 'mending', 'sound', 'jam', 'old-words']);
        // Two stars: every row either finds, each part in the order it came.
        expect(ids(['tools', 'music'])).toEqual(['drill', 'guitar', 'sound', 'yoga', 'mending', 'jam', 'old-words']);
    });

    it('a row with no tags or an unknown star is never dropped, and an id the rule does not know orders nothing', () => {
        expect(ids(['not-an-interest'])).toEqual(rows.map(r => r.id));
        expect(starredFirst([{ category: 'arts', tags: null }], ['music'])).toEqual([{ category: 'arts', tags: null }]);
    });

    it('a tap turns a chip on or off, keeping the order they were chosen in', () => {
        expect(toggleInterest(['food'], 'garden')).toEqual(['food', 'garden']);
        expect(toggleInterest(['food', 'garden'], 'food')).toEqual(['garden']);
    });
});

describe('the words (§3.1, §9)', () => {
    it('the card for the one you keep: "Your project" for a project, "Your enterprise" otherwise (group decisions §3.1)', () => {
        const ent = (lifecycle?: 'ongoing' | 'bounded') => ({ profile: 'local', cards: { enterprise: { id: 'e', name: 'Hall roof', requests: 0, others: 0, lifecycle } } });
        expect(cardTitle('enterprise', ent('bounded'))).toBe('Your project');
        expect(cardTitle('enterprise', ent('ongoing'))).toBe('Your enterprise');
        expect(cardTitle('enterprise', ent())).toBe('Your enterprise');
        expect(cardTitle('enterprise', { profile: 'local' })).toBe('Your enterprise');
    });

    it('steps card title: "Your first week" on global, "First steps" locally', () => {
        expect(cardTitle('steps', { profile: 'global' })).toBe('Your first week');
        expect(cardTitle('steps', { profile: 'local' })).toBe('First steps');
    });

    it('Beans: their own balance, plain for a new member, the tier as a word only', () => {
        expect(beansLines(beans)).toEqual({ line: '0 Beans · nothing to repay', note: 'Your credit opens with a first trade.' });
        expect(beansLines({ balance_c: -3500, room_c: 16500, tier: 'Resident', activated: true, frozen: false })).toEqual({ line: '−35 Beans · room to spend 165', note: 'Resident' });
        expect(beansLines({ balance_c: 100, room_c: 20000, tier: 'Resident', activated: true, frozen: false }).line).toBe('1 Bean · room to spend 200');
        expect(beansLines({ balance_c: 1200, room_c: 0, tier: 'Resident', activated: true, frozen: true }).line).toBe('12 Beans · spending paused');
    });

    it('Beans: a balance of a thousand or more is grouped in English with its cents too, two decimals whenever there are cents (formatHundredths)', () => {
        const at = (balance_c: number) => beansLines({ balance_c, room_c: 231000, tier: 'Resident', activated: true, frozen: false }).line;
        expect(at(123400)).toBe('1,234 Beans · room to spend 2,310');
        expect(at(123450)).toBe('1,234.50 Beans · room to spend 2,310');
        expect(at(-123456)).toBe('−1,234.56 Beans · room to spend 2,310');
        expect(at(123456789)).toBe('1,234,567.89 Beans · room to spend 2,310');
        expect(at(-50)).toBe('−0.50 Beans · room to spend 2,310');
        expect(at(1250)).toBe('12.50 Beans · room to spend 2,310');
        // Elsewhere amounts are the digits alone, with the language's decimal separator (core formatHundredths).
        addDateWords('fr', frDates);
        setLanguage('fr');
        try {
            expect(at(123450).startsWith('1234,50 ')).toBe(true);
            expect(at(-50).startsWith('−0,50 ')).toBe(true);
        } finally {
            setLanguage('en');
        }
    });

    it('a vote closing, in the member\'s own time', () => {
        const at = (d: number, h: number) => { const x = new Date(NOW); x.setDate(x.getDate() + d); x.setHours(h, 0, 0, 0); return x.toISOString(); };
        const morning = (() => { const x = new Date(NOW); x.setHours(8, 0, 0, 0); return x.getTime(); })();
        expect(closesWords(at(0, 20), morning)).toBe('closes tonight');
        expect(closesWords(at(0, 12), morning)).toBe('closes today');
        expect(closesWords(at(1, 12), morning)).toBe('closes tomorrow');
        expect(closesWords(at(3, 12), morning)).toMatch(/^closes (Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/);
        expect(closesWords(at(10, 12), morning)).toMatch(/^closes \d{1,2} [A-Z][a-z]{2}$/);
    });

    it('Decide, Who joined and the community, with real numbers only', () => {
        expect(decideLine({ open: 0, soonestClosesAt: null, polls: 2, pollsMore: false })).toBe('2 polls open');
        expect(decideLine({ open: 0, soonestClosesAt: null, polls: 50, pollsMore: true })).toBe('50+ polls open');
        expect(joinedLine({ count7d: 5, radiusKm: null, names: [{ callsign: 'Ana', avatarUrl: null }, { callsign: 'Kofi', avatarUrl: null }] })).toBe('Ana, Kofi and 3 more joined this week.');
        expect(joinedLine({ count7d: 1, radiusKm: null, names: [{ callsign: 'Ana', avatarUrl: null }] })).toBe('Ana joined this week.');
        expect(joinedLine({ count7d: 14, radiusKm: 50 })).toBe('14 people within 50 km joined this week.');
        expect(communityLine(community, 'local')).toBe('81 members · 23 trades this month');
        expect(communityLine({ name: null, members: 2310, communities: 38 }, 'global')).toBe('2,310 members · 38 communities listed');
    });

    it('the find card says what the node found, and nothing it did not', () => {
        expect(findBody(find)).toBe('The community nearest you. Ask to join, and trade with your neighbours there.');
        expect(findBody({ ...find, communities: [...find.communities, { ...find.communities[0], key: 'k2', distanceKm: 39 }] }))
            .toBe('The communities nearest you, closest first. Ask one to let you in, and trade with your neighbours there.');
        expect(communityFacts(find.communities[0])).toBe('12 km away · 40 members');
        expect(communityFacts({ distanceKm: 4.62, memberCount: 1 })).toBe('4.6 km away · 1 member');
        expect(communityFacts({ distanceKm: 0.4, memberCount: null })).toBe('Less than 1 km away');
        expect(findBody({ ...find, communities: [], point: null, communityCount: 1 })).toBe('1 community is listed. Share your area, or type your town, to see the nearest.');
        // "None" only once the directory has loaded (privacy review M3): before the node's first fetch an empty answer
        // (communities [], count 0, directoryFetchedAt null, as measured) is unknown, and no "none" is said.
        const NOT_LOADED = "The list of communities isn't available right now. Try again soon.";
        expect(findBody({ ...find, communities: [], communityCount: 0 })).toBe(NOT_LOADED);
        expect(findBody({ ...find, communities: [], point: null, communityCount: 0 })).toBe(NOT_LOADED);
        expect(findBody({ ...find, communities: [] })).toBe(NOT_LOADED);
        const loaded = { ...find, directoryFetchedAt: '2026-10-14T08:00:00.000Z' };
        // One "none" sentence, and nothing the web can't do ("ask to be told" is the phone's).
        expect(findBody({ ...loaded, communities: [], communityCount: 0 })).toBe('No community near you yet.');
        expect(findBody({ ...loaded, communities: [], point: null, communityCount: 0 })).toBe('No community near you yet.');
        expect(findBody({ ...loaded, communities: [] })).toBe('No community near you yet.');
        // A count the node didn't send is unknown, never 0.
        expect(findBody({ ...loaded, communities: [], point: null, communityCount: null })).toBe('Share your area, or type your town, to see the nearest.');
    });

    it('far is not near: Lismore at 12,489 km is listed with its distance, under "No community near you yet" (rehearsal B2)', () => {
        const loaded = { ...find, directoryFetchedAt: '2026-10-14T08:00:00.000Z' };
        const lismore = { key: 'l', name: 'Lismore', url: 'https://lismore.example', memberCount: 12, distanceKm: 12_489 };
        expect(findBody({ ...loaded, communities: [lismore] })).toBe('No community near you yet. The nearest listed is far from here:');
        expect(findBody({ ...loaded, communities: [lismore, { ...lismore, key: 'm', distanceKm: 12_530 }] })).toBe('No community near you yet. The nearest listed are far from here:');
        expect(communityFacts(lismore)).toBe('12,489 km away · 12 members');
        // Start a community beside "none" and "far" only: not while near, not before the list has loaded.
        expect(findOffersStart({ ...loaded, communities: [lismore] })).toBe(true);
        expect(findOffersStart({ ...loaded, communities: [], communityCount: 0 })).toBe(true);
        expect(findOffersStart(loaded)).toBe(false);
        expect(findOffersStart({ ...find, communities: [], communityCount: 0 })).toBe(false);
        expect(findOffersStart({ ...loaded, communities: [], point: null, communityCount: 38 })).toBe(false);
        // 250 km is near; just past it is not.
        expect(findBody({ ...loaded, communities: [{ ...lismore, distanceKm: 250 }] })).toBe('The community nearest you. Ask to join, and trade with your neighbours there.');
        expect(findOffersStart({ ...loaded, communities: [{ ...lismore, distanceKm: 251 }] })).toBe(true);
    });

    it('"none" and the far line are one language: both halves through t() (deciding review of #2152)', () => {
        const loaded = { ...find, directoryFetchedAt: '2026-10-14T08:00:00.000Z' };
        const lismore = { key: 'l', name: 'Lismore', url: 'https://lismore.example', memberCount: 12, distanceKm: 12_489 };
        // A French catalog that gives every key a value (the drafting pass will write the real ones).
        setLanguage('fr', [{
            [FIND_COMMUNITY_WORDS.noneNear]: 'Aucune communauté près de chez vous pour l’instant.',
            [FIND_COMMUNITY_WORDS.notLoaded]: 'La liste des communautés n’est pas disponible. Réessayez bientôt.',
            [pluralKey('The nearest listed is far from here:', 'The nearest listed are far from here:')]: { one: 'La plus proche est loin d’ici :', other: 'Les plus proches sont loin d’ici :' },
        }]);
        try {
            expect(findBody({ ...loaded, communities: [lismore] })).toBe('Aucune communauté près de chez vous pour l’instant. La plus proche est loin d’ici :');
            expect(findBody({ ...loaded, communities: [lismore, { ...lismore, key: 'm', distanceKm: 12_530 }] })).toBe('Aucune communauté près de chez vous pour l’instant. Les plus proches sont loin d’ici :');
            expect(findBody({ ...loaded, communities: [], communityCount: 0 })).toBe('Aucune communauté près de chez vous pour l’instant.');
            expect(findBody({ ...find, communities: [] })).toBe('La liste des communautés n’est pas disponible. Réessayez bientôt.');
        } finally {
            setLanguage('en');
        }
    });

    it('near: only communities within 250 km are called nearest you or listed under it (#1935 finding 2)', () => {
        const loaded = { ...find, directoryFetchedAt: '2026-10-14T08:00:00.000Z' };
        const lismore = { key: 'l', name: 'Lismore', url: 'https://lismore.example', memberCount: 12, distanceKm: 12 };
        const byron = { ...lismore, key: 'b', name: 'Byron', distanceKm: 12_525 };
        const nimbin = { ...lismore, key: 'n', name: 'Nimbin', distanceKm: 40 };
        // The review's render: "The communities nearest you, closest first" over Byron at 12,525 km.
        expect(findBody({ ...loaded, communities: [lismore, byron] })).toBe('The community nearest you. Ask to join, and trade with your neighbours there.');
        expect(findListed({ ...loaded, communities: [lismore, byron] }).map(c => c.key)).toEqual(['l']);
        expect(findBody({ ...loaded, communities: [lismore, nimbin, byron] }))
            .toBe('The communities nearest you, closest first. Ask one to let you in, and trade with your neighbours there.');
        expect(findListed({ ...loaded, communities: [lismore, nimbin, byron] }).map(c => c.key)).toEqual(['l', 'n']);
        // Far: the nearest listed, each with its distance, at most 3.
        const far = [byron, { ...byron, key: 'b2', distanceKm: 12_600 }, { ...byron, key: 'b3', distanceKm: 13_000 }, { ...byron, key: 'b4', distanceKm: 14_000 }];
        expect(findListed({ ...loaded, communities: far }).map(c => c.key)).toEqual(['b', 'b2', 'b3']);
    });

    it('the new-account limits from the node\'s own numbers: 3 days by sign-in, 7 by 12 words', () => {
        const p = (hours: number, posts: number, chats: number) => ({ onProbation: true, ageEndsAt: null, keptPosts: 0, keptPostsNeeded: 3, endsWhen: { hours, keptPosts: 3 }, limits: { posts: { limit: posts }, photos: { limit: 5 }, new_dm_recipients: { limit: chats } } });
        expect(probationSentence(p(72, 3, 10))).toBe('For your first 3 days: 3 posts and 10 new chats a day.');
        expect(probationSentence(p(168, 2, 3))).toBe('For your first 7 days: 2 posts and 3 new chats a day.');
        expect(probationSentence(null)).toBeNull();
        expect(probationSentence({ ...p(72, 3, 10), onProbation: false })).toBeNull();
    });
});

describe('Your way back in on Home, from the answer alone (slice D3, review of #3114)', () => {
    // As an invite-only local community answers (config/node-profile.ts: `wordsDoor` is openJoin && !ssoRequiredForJoin).
    const INVITE_ONLY = { ...LOCAL_FEATURES, wordsDoor: false };

    it('finding 1: an invited member on an invite-only local node (wordsDoor false), no sign-in: the card is on the frame', () => {
        const invited = answer({ community }, { features: INVITE_ONLY, me: me({ wayBack: 'words', wordsKept: false, joinedAt: daysAgo(20) }) });
        expect(wayBackOf(invited).forThem).toBe(true);
        expect(shown(invited, { now: NOW })).toContain('safety');
        // A sign-in's copy linked here: not for them, door shut or not.
        const covered = answer({ community }, { features: INVITE_ONLY, me: me({ wayBack: 'covered', joinedAt: daysAgo(20) }) });
        expect(shown(covered, { now: NOW })).not.toContain('safety');
        // A node from before `wayBack`: the door's rule alone, as before.
        expect(shown(answer({ community }, { features: INVITE_ONLY, me: me({ joinedAt: daysAgo(20) }) }), { now: NOW })).not.toContain('safety');
    });

    it("finding 2: a global 12-words joiner who ticked at sign-up, on day 15 (no steps, no safety, probation over): the account's say-so (me.wordsKept) keeps the card away", () => {
        const day15 = (wordsKept: boolean | undefined) => answer({ community }, {
            profile: 'global', features: { ...GLOBAL_FEATURES, wordsDoor: true },
            me: me({ wayBack: 'words', joinedAt: new Date(NOW - 15 * 86_400_000).toISOString(), probation: null, ...(wordsKept === undefined ? {} : { wordsKept }) }),
        });
        expect(wayBackOf(day15(true)).forThem).toBe(false);
        expect(shown(day15(true), { now: NOW })).not.toContain('safety');
        // The node says not: the card is for them (its schedule then decides).
        expect(wayBackOf(day15(false)).forThem).toBe(true);
        // It doesn't say (every node with `wayBack` does, routes/home-answer.ts): not known, so nobody warns (slice AS5).
        expect(wayBackAtHome(day15(undefined)).kind).toBe('unknown');
        expect(wayBackOf(day15(undefined)).forThem).toBe(false);
    });

    it('finding 2, local: an invited member who said it at sign-up and finished every other line on day 2 (no steps sent): the card is not drawn', () => {
        const day2 = answer({ community }, { features: INVITE_ONLY, me: me({ wayBack: 'words', joinedAt: daysAgo(2), firstOffer: true, wordsKept: true }) });
        expect(day2.cards.steps).toBeUndefined();
        expect(wayBackOf(day2).forThem).toBe(false);
        expect(shown(day2, { now: NOW })).not.toContain('safety');
    });
});

describe('The first week on the web (L3, §3.2)', () => {
    const august = '2026-08-10T00:00:00.000Z';
    const allDoneSteps = { area: true, photo: true, sawLedger: true, firstPost: true, saidHello: true, watch: true };
    const globalMember = (stepsOver: Partial<typeof steps>, findCard = { ...find, communities: [] as typeof find.communities }, meOver: Partial<HomeMe> = {}) =>
        answer({ find: findCard, steps: { ...steps, joinedAt: august, area: false, ...stepsOver }, community },
            { profile: 'global', features: GLOBAL_FEATURES, me: me({ joinedAt: august, interests: ['food'], ...meOver }) });

    it('the seven steps of §3.2 on global', () => {
        const a = globalMember({});
        expect(stepLines(a, ['food'])).toEqual([
            { key: 'name', done: true, text: 'Choose a name' },
            { key: 'area', done: false, text: 'Say roughly where you are' },
            { key: 'photo', done: false, text: 'Add a picture (a preset counts)' },
            { key: 'sawLedger', done: false, text: 'Look at an example Ledger' },
            { key: 'firstPost', done: false, text: 'Post something free or for swap' },
            { key: 'saidHello', done: false, text: 'Say hello to someone near you' },
            { key: 'watch', done: false, text: "Tell me when a community starts here, or say you'd help start one" },
        ]);
    });

    it('card ends after 14 days or all done on global', () => {
        // More than 14 days old, undone: web leaves it out
        const oldUndone = globalMember({ firstPost: true });
        expect(stepsSaySomething(oldUndone, ['food'], NOW)).toBe(false);
        expect(shown(oldUndone, { now: NOW })).not.toContain('steps');

        // Young (< 14 days), undone: web shows it
        const youngUndone = globalMember({ firstPost: true, joinedAt: daysAgo(3) }, find, { joinedAt: daysAgo(3) });
        expect(stepsSaySomething(youngUndone, ['food'], NOW)).toBe(true);
        expect(shown(youngUndone, { now: NOW })).toContain('steps');

        // Young (< 14 days), all done: card ends immediately
        const youngAllDone = globalMember({ ...allDoneSteps, joinedAt: daysAgo(3) }, find, { joinedAt: daysAgo(3) });
        expect(stepsSaySomething(youngAllDone, ['food'], NOW)).toBe(false);
        expect(shown(youngAllDone, { now: NOW })).not.toContain('steps');

        // More than 14 days old, all done: card ends
        const oldAllDone = globalMember({ ...allDoneSteps, joinedAt: august }, find, { joinedAt: august });
        expect(stepsSaySomething(oldAllDone, ['food'], NOW)).toBe(false);
        expect(shown(oldAllDone, { now: NOW })).not.toContain('steps');
    });

    // Parity with the phone (apps/native/utils/home-cards.ts firstSteps, its `young` rule): "Your first week" is for the
    // first 14 days, so a join date not heard, or one that can't be read, is not new there; the web kept it up for good.
    it('on global, a join date not heard or unreadable: the card is not drawn, lines left or not; a local one keeps its card', () => {
        for (const joinedAt of [null, 'not a date']) {
            const undone = globalMember({ firstPost: true, joinedAt: joinedAt as string }, find, { joinedAt });
            expect(stepsSaySomething(undone, ['food'], NOW), String(joinedAt)).toBe(false);
            expect(shown(undone, { now: NOW }), String(joinedAt)).not.toContain('steps');
        }
        // Control: the same member with a readable date inside the 14 days has the card.
        expect(stepsSaySomething(globalMember({ firstPost: true, joinedAt: daysAgo(3) }, find, { joinedAt: daysAgo(3) }), ['food'], NOW)).toBe(true);
        const local = answer({ steps: { ...steps, joinedAt: null as never } }, { me: me({ joinedAt: null }) });
        expect(stepsSaySomething(local, [], NOW)).toBe(true);
    });

    // Inside First steps' 30 days (DESIGN-home-default-fable.md §2.4; the node sends no card after them, D1).
    it('locally, by the same lines: a chip tapped ticks "Pick a few things you like" at once', () => {
        const a = answer({ steps: { ...steps, joinedAt: daysAgo(20), firstOffer: true, photo: true, interests: false, invited: true }, community },
            { me: me({ joinedAt: daysAgo(20), firstOffer: true }) });
        expect(shown(a, { now: NOW, interests: [] })).toContain('steps');
        expect(shown(a, { now: NOW, interests: ['food'] })).not.toContain('steps');
    });

    it('locally: every line done leaves at once, young or not; a line left stays until day 30, then the card goes (§2.4)', () => {
        const allDone = { ...steps, firstOffer: true, firstNeed: true, photo: true, interests: true, invited: true };
        const young = answer({ steps: { ...allDone, joinedAt: daysAgo(2) }, community }, { me: me({ joinedAt: daysAgo(2), firstOffer: true }) });
        expect(shown(young, { now: NOW })).not.toContain('steps');
        const left = (days: number) => answer({ steps: { ...allDone, photo: false, joinedAt: daysAgo(days) }, community }, { me: me({ joinedAt: daysAgo(days), firstOffer: true }) });
        expect(shown(left(29), { now: NOW })).toContain('steps');
        expect(shown(left(30), { now: NOW })).not.toContain('steps');
    });

    it('"Keep your 12 words safe": last, where the node says the words are the only way back; ticked when kept; none when covered', () => {
        const base = { ...steps, joinedAt: daysAgo(3) };
        const keys = (words: boolean | null | undefined, kept = false) =>
            stepLines(answer({ steps: { ...base, words } as never }), [], kept).map(l => `${l.key}:${l.done}`);
        expect(keys(false)).toEqual(['firstOffer:false', 'photo:false', 'interests:false', 'words:false']);
        expect(keys(true).at(-1)).toBe('words:true');
        // Said on this page before the node's answer says so.
        expect(keys(false, true).at(-1)).toBe('words:true');
        expect(keys(null).some(k => k.startsWith('words'))).toBe(false);
        expect(keys(undefined).some(k => k.startsWith('words'))).toBe(false);
        // On global's first week too, after its seven.
        const g = answer({ steps: { ...base, words: false } as never, find }, { profile: 'global', features: GLOBAL_FEATURES });
        expect(stepLines(g, []).map(l => l.key)).toEqual(['name', 'area', 'photo', 'sawLedger', 'firstPost', 'saidHello', 'watch', 'words']);
        // The words line alone keeps the card up; kept, it goes.
        const onlyWords = { ...steps, joinedAt: daysAgo(3), firstOffer: true, firstNeed: true, photo: true, interests: true, invited: true };
        expect(stepsSaySomething(answer({ steps: { ...onlyWords, words: false } as never }, { me: me({ firstOffer: true }) }), [], NOW)).toBe(true);
        expect(stepsSaySomething(answer({ steps: { ...onlyWords, words: true } as never }, { me: me({ firstOffer: true }) }), [], NOW)).toBe(false);
        expect(stepsSaySomething(answer({ steps: { ...onlyWords, words: false } as never }, { me: me({ firstOffer: true }) }), [], NOW, true)).toBe(false);
    });
});

describe("a saved search's body (slice F4): only the node's answer for the words the card holds now", () => {
    const inst = { id: 'search-k7mq', settings: { q: 'eggs', kind: 'any', km: 5 } };
    const body = { q: 'eggs', kind: 'any', category: null, km: 5, more: true, items: [{ id: 'p1', type: 'offer', title: 'Fresh eggs', category: 'food', photoUrl: null }] };
    const withCard = (c: unknown) => ({ cards: { 'search-k7mq': c } } as unknown as HomeAnswer);

    it("reads the node's rows and more for these words", () => {
        expect(searchCardFor(withCard(body), inst)).toEqual(body);
    });

    it('a kept answer for other words, an odd body or none is no body (the card says it shows when the community answers)', () => {
        expect(searchCardFor(withCard({ ...body, q: 'rye' }), inst)).toBeNull();
        expect(searchCardFor(withCard({ q: 'eggs' }), inst)).toBeNull();
        expect(searchCardFor(withCard('eggs'), inst)).toBeNull();
        expect(searchCardFor({ cards: {} } as unknown as HomeAnswer, inst)).toBeNull();
        expect(searchCardFor(null, inst)).toBeNull();
    });

    it('an absent km is none, an absent more is false', () => {
        expect(searchCardFor(withCard({ q: 'eggs', items: [] }), inst)).toEqual({ q: 'eggs', kind: 'any', category: null, km: null, items: [], more: false });
    });

    it('a kept answer for another kind, category or distance is no body; km null (the node had no point) still answers (review of #1716, finding 2)', () => {
        expect(searchCardFor(withCard({ ...body, kind: 'offer' }), inst)).toBeNull();
        expect(searchCardFor(withCard({ ...body, category: 'food' }), inst)).toBeNull();
        expect(searchCardFor(withCard({ ...body, km: 25 }), inst)).toBeNull();
        expect(searchCardFor(withCard(body), { ...inst, settings: { q: 'eggs', kind: 'need', km: 5 } })).toBeNull();
        expect(searchCardFor(withCard(body), { ...inst, settings: { q: 'eggs', kind: 'any', category: 'tools', km: 5 } })).toBeNull();
        expect(searchCardFor(withCard(body), { ...inst, settings: { q: 'eggs', kind: 'any' } })).toBeNull();
        expect(searchCardFor(withCard({ ...body, km: null }), { ...inst, settings: { q: 'eggs', kind: 'any', km: 25 } })).toEqual({ ...body, km: null });
        const tools = { ...body, kind: 'need', category: 'tools', km: 10 };
        expect(searchCardFor(withCard(tools), { ...inst, settings: { q: 'eggs', kind: 'need', category: 'tools', km: 10 } })).toEqual(tools);
    });
});

describe('sun and moon (CARD-FRAME §4, §5.2 item 22): worked out here, from the place the answer holds', () => {
    const MULLUM = { lat: -28.55, lng: 153.5 };
    const AREA = { lat: -37.07, lng: 144.22 };
    const withSky = (settings?: Record<string, unknown>): HomeLayoutV2 => ({ v: 2, cards: [{ id: 'sky', type: 'sky', ...(settings ? { settings } : {}) }, { id: 'market', type: 'market' }], dismissed: {}, updatedAt: null });
    const placed = (c: typeof MULLUM | null, area: typeof MULLUM | null) => answer({ market, community: { ...community, ...(c ? { place: c } : {}) } }, { me: me({ area }) });

    it("the community's place, else the member's area; 'me' puts the member's first; the browser's own location never", () => {
        expect(skyOf(placed(MULLUM, AREA), {}, NOW)!.place).toEqual(MULLUM);
        expect(skyOf(placed(null, AREA), {}, NOW)!.place).toEqual(AREA);
        expect(skyOf(placed(MULLUM, AREA), { settings: { place: 'me' } }, NOW)!.place).toEqual(AREA);
        expect(skyOf(placed(MULLUM, null), { settings: { place: 'me' } }, NOW)!.place).toEqual(MULLUM);
        expect(skyOf(placed(null, null), {}, NOW)).toBeNull();
        expect(SKY_NO_PLACE_LINE).toBe('Nothing to show now: no place is known.');
    });

    it('is drawn only where a place is known, and is never asked of the node', () => {
        expect(shown(placed(MULLUM, null), { now: NOW }, withSky())).toEqual(['sky', 'market', 'community']);
        expect(shown(placed(null, AREA), { now: NOW }, withSky())).toContain('sky');
        expect(shown(placed(null, null), { now: NOW }, withSky())).not.toContain('sky');
        expect(cardsToAsk(withSky(), [], { profile: 'local', features: LOCAL_FEATURES as never, cards: {} })).not.toContain('sky');
    });
});

describe('a pinned Find your community on the web (#1517)', () => {
    const written = (...types: string[]): HomeLayoutV2 => ({ v: 2, cards: types.map(id => ({ id, type: id })), dismissed: {}, updatedAt: daysAgo(0) });
    const global = (days: number, overFind: Record<string, unknown> = {}) => answer(
        { safety: { words: true, signInLinked: false }, find: { ...find, ...overFind }, steps: { ...steps, joinedAt: daysAgo(days) }, market, events, community: { name: null, members: 2310, communities: 38 } },
        { profile: 'global', features: GLOBAL_FEATURES, me: me({ joinedAt: daysAgo(days), interests: ['food'] }) },
    );

    it('sits right under Needs you and "Your way back in", as the phone\'s cardOrder puts it, whatever layout another device wrote', () => {
        // Moved to the bottom, "Your way back in" further down: under Needs you.
        expect(shown(global(3), { now: NOW }, written('market', 'events', 'steps', 'safety', 'find'))).toEqual(['find', 'market', 'events', 'steps', 'safety', 'community']);
        // "Your way back in" keeps its place at the top: under it.
        expect(shown(global(3), { now: NOW }, written('safety', 'market', 'find'))).toEqual(['safety', 'find', 'market', 'community']);
        // Left out of the list (removed on a copy that saw no pin), or listed twice: once, at the top.
        expect(shown(global(3), { now: NOW }, written('market', 'events'))).toEqual(['find', 'market', 'events', 'community']);
        expect(shown(global(3), { now: NOW }, written('market', 'find', 'events', 'find'))).toEqual(['find', 'market', 'events', 'community']);
        // The same as the phone's rule for the same list (apps/native utils/home-cards.ts cardOrder, held by its own suite).
        expect(shown(global(29), { now: NOW }, written('events', 'find', 'market'))).toEqual(['find', 'events', 'market', 'community']);
    });

    it('after 30 days it is a card like any other: drawn where the list puts it', () => {
        expect(shown(global(30), { now: NOW }, written('market', 'find', 'events'))).toEqual(['market', 'find', 'events', 'community']);
        expect(shown(global(30), { now: NOW }, written('market', 'events'))).toEqual(['market', 'events', 'community']);
    });

    it('a newcomer with no wait still sees it, from the newcomer\'s list and from the starter set (Lounge L1, review of #2573)', () => {
        for (const days of [3, 29]) {
            expect(shown(global(days), { now: NOW }, written('market', 'events'))).toEqual(['find', 'market', 'events', 'community']);
            expect(shown(global(days), { now: NOW, hasOpenKnock: false, knocks: [] }, written('market', 'events'))).toEqual(['find', 'market', 'events', 'community']);
        }
        // Nothing saved yet: the newcomer's own Home, Getting started with the pin under it.
        expect(shownFrame(global(3), null, { now: NOW }).map(c => c.type)).toContain('find');
    });

    it('a wait keeps it past day 30, from a list that does not hold it: an open knock, or a watch (Lounge L1, review of #2573)', () => {
        const knocks = [{ url: 'https://byron.example.org', sentAt: daysAgo(0.2) }];
        expect(shown(global(40), { now: NOW }, written('market', 'events'))).toEqual(['market', 'events', 'community']);
        expect(shown(global(40), { now: NOW, hasOpenKnock: true }, written('market', 'events'))).toEqual(['find', 'market', 'events', 'community']);
        expect(shown(global(40), { now: NOW, knocks }, written('market', 'events'))).toEqual(['find', 'market', 'events', 'community']);
        expect(shown(global(40, { watches: [{ point: 'area', radiusKm: 25 }] }), { now: NOW }, written('market', 'events'))).toEqual(['find', 'market', 'events', 'community']);
        // A cancelled knock is no wait.
        expect(shown(global(40), { now: NOW, knocks: [{ ...knocks[0], cancelledAt: daysAgo(0.1) }] }, written('market', 'events'))).toEqual(['market', 'events', 'community']);
    });
});

describe('enterprise latest line: positive incoming ("from"), negative outgoing ("to")', () => {
    it('member: positive incoming is "from", negative outgoing is "to"', () => {
        expect(enterpriseLatestLine({ kind: 'member', amount_c: 1200, who: 'Ana', at: '' })).toBe('Latest: +12 Beans from Ana');
        expect(enterpriseLatestLine({ kind: 'member', amount_c: -5000, who: 'Ana', at: '' })).toBe('Latest: −50 Beans to Ana');
        expect(enterpriseLatestLine({ kind: 'member', amount_c: -100, who: 'Ana', at: '' })).toBe('Latest: −1 Bean to Ana');
    });

    it('deal / held in trust: positive is "released from trust", negative is "held in trust"', () => {
        expect(enterpriseLatestLine({ kind: 'deal', amount_c: 2500, who: null, at: '' })).toBe('Latest: +25 Beans released from trust');
        expect(enterpriseLatestLine({ kind: 'deal', amount_c: -2500, who: null, at: '' })).toBe('Latest: −25 Beans held in trust');
    });

    it('commons: positive is "from Commons", negative is "to Commons"', () => {
        expect(enterpriseLatestLine({ kind: 'commons', amount_c: 1000, who: null, at: '' })).toBe('Latest: +10 Beans from Commons');
        expect(enterpriseLatestLine({ kind: 'commons', amount_c: -1000, who: null, at: '' })).toBe('Latest: −10 Beans to Commons');
    });
});

describe('where an event on Home is', () => {
    const item = { place: null, online: false };
    const from = { host: 'mullum.example.org', postId: 'p', name: 'Mullumbimby', url: 'https://mullum.example.org', door: 'ask' as const };
    it('its place; a visitor is told joining shows it', () => {
        expect(homeEventWhere({ ...item, place: 'The hall' }, false)).toBe('The hall');
        expect(homeEventWhere(item, true)).toBe('Place shown after you join');
        expect(homeEventWhere(item, false)).toBeNull();
        expect(homeEventWhere({ ...item, online: true }, true)).toBe('Online');
    });
    it('a member\'s copy says where it is from: joining the global community would show no place', () => {
        expect(homeEventWhere({ ...item, shownCopy: true, shownFrom: from }, true)).toBe('from Mullumbimby');
        expect(homeEventWhere({ ...item, shownCopy: true }, true)).toBeNull();
    });
});

describe('deal title line: deleted listing fallback label', () => {
    it('deleted listing with empty title falls back to Deal without dangling · with or blank row', () => {
        expect(dealTitleLine({ txId: '1', postId: 'p1', title: '', with: 'Ana', waitsOnMe: false, at: null })).toBe('Deal · with Ana');
        expect(dealTitleLine({ txId: '1', postId: 'p1', title: '', with: null, waitsOnMe: false, at: null })).toBe('Deal');
    });
});

describe('month summary line: partial month indication when more is set', () => {
    it('shows exact monthly figures when more is falsy', () => {
        expect(monthSummaryLine({ trades: 3, in_c: 4000, out_c: 2500 })).toBe('This month: 3 trades · 40 in · 25 out');
        expect(monthSummaryLine({ trades: 3, in_c: 4000, out_c: 2500, more: false })).toBe('This month: 3 trades · 40 in · 25 out');
    });

    it('shows partial indicator when more is true', () => {
        expect(monthSummaryLine({ trades: 200, in_c: 50000, out_c: 30000, more: true })).toBe('This month so far: 200 trades · 500 in · 300 out');
    });
});

describe('Asked near you, and the First steps line for a Need (cold-start N2)', () => {
    const need = (id: string, over: Partial<NonNullable<HomeCards['asked']>['items'][number]> = {}) =>
        ({ id, title: `Need ${id}`, category: 'labour', price_c: 2000, createdAt: new Date(NOW - 2 * 3_600_000).toISOString(), photoUrl: null, ...over });
    const onList: HomeLayoutV2 = { ...every(), cards: [...every().cards, { id: 'asked', type: 'asked' }] };
    const beansWords = (c: number) => `${formatHundredths(c)} Beans`;

    it('the card is drawn while the node sent a row, never empty', () => {
        const base = { steps, market, community };
        expect(shown(answer({ ...base, asked: { items: [need('n1')] } }, { me: me() }), { now: NOW }, onList)).toContain('asked');
        expect(shown(answer({ ...base }, { me: me() }), { now: NOW }, onList)).not.toContain('asked');
        expect(shown(answer({ ...base, asked: { items: [] } }, { me: me() }), { now: NOW }, onList)).not.toContain('asked');
    });

    it('a Need asked more than 30 days ago is not listed, and a card of only such Needs is not drawn (slice SM7)', () => {
        const at = (ms: number) => need(`d${ms}`, { createdAt: new Date(NOW - ms).toISOString() });
        const day = 86_400_000;
        const items = [at(29 * day), at(30 * day), at(30 * day + 1), at(31 * day)];
        expect(askedRows(items, NOW).map(i => i.id)).toEqual([items[0].id, items[1].id]);
        const base = { steps, market, community };
        expect(shown(answer({ ...base, asked: { items } }, { me: me() }), { now: NOW }, onList)).toContain('asked');
        // A kept answer read again later: what has grown old since goes, and the card with it.
        expect(shown(answer({ ...base, asked: { items } }, { me: me() }), { now: NOW + 2 * day }, onList)).not.toContain('asked');
    });

    it('a row says who asked, before the price', () => {
        expect(askedFacts(need('a', { by: 'Vic', price_c: 2000 }), true, beansWords)).toMatch(/^Vic · 20 Beans · .+/);
        expect(askedFacts(need('a', { by: 'Uma', createdAt: 'nonsense' }), false, beansWords)).toBe('Uma');
    });

    it('the starter set holds it after the Market, and a list that does not name it never asks for it', () => {
        const starter = cardsToAsk(null);
        expect(starter).toContain('asked');
        expect(starter.indexOf('asked')).toBe(starter.indexOf('market') + 1);
        expect(cardsToAsk(every())).not.toContain('asked');
    });

    it('the second line: what the Need pays, then how long ago; Free asks nothing; no Beans, no price; no figure sent, none made up', () => {
        expect(askedFacts(need('a', { price_c: 2000 }), true, beansWords)).toMatch(/^20 Beans · .+/);
        expect(askedFacts(need('a', { price_c: 0 }), true, beansWords)).toMatch(/^Free · .+/);
        expect(askedFacts(need('a', { price_c: 2000 }), false, beansWords)).not.toMatch(/Beans|Free/);
        expect(askedFacts(need('a', { price_c: undefined }), true, beansWords)).not.toMatch(/Beans|Free/);
        expect(askedFacts(need('a', { createdAt: 'nonsense' }), true, beansWords)).toBe('20 Beans');
    });

    it('a Need priced by the hour, day, week or month keeps its unit (the Market card\'s own words); a fixed price, Free and no price carry none', () => {
        const at = (over: Partial<NonNullable<HomeCards['asked']>['items'][number]>) => askedFacts(need('a', over), true, beansWords);
        expect(at({ price_c: 2000, priceType: 'hourly' })).toMatch(/^20 Beans \/hr · .+/);
        expect(at({ price_c: 1500, priceType: 'daily' })).toMatch(/^15 Beans \/day · .+/);
        expect(at({ price_c: 9000, priceType: 'weekly' })).toMatch(/^90 Beans \/wk · .+/);
        expect(at({ price_c: 30000, priceType: 'monthly' })).toMatch(/^300 Beans \/mo · .+/);
        expect(at({ price_c: 2000, priceType: 'yearly' })).toMatch(/^20 Beans \/yr · .+/);
        expect(at({ price_c: 2000, priceType: 'per_kg' })).toMatch(/^20 Beans \/kg · .+/);
        // A fixed price is a total: the line is as it was.
        expect(at({ price_c: 2000, priceType: 'fixed' })).toMatch(/^20 Beans · .+/);
        expect(at({ price_c: 2000 })).toMatch(/^20 Beans · .+/);
        // Free says Free, never "Free /hr"; no Beans and no figure draw no unit either.
        expect(at({ price_c: 0, priceType: 'hourly' })).toMatch(/^Free · .+/);
        expect(askedFacts(need('a', { price_c: 2000, priceType: 'hourly' }), false, beansWords)).not.toMatch(/\/|Beans|Free/);
        expect(at({ price_c: undefined, priceType: 'hourly' })).not.toMatch(/\/|Beans|Free/);
        // A kind this build does not know says no unit rather than a made-up one.
        expect(at({ price_c: 2000, priceType: 'per_litre' })).toMatch(/^20 Beans · .+/);
        expect(at({ price_c: 2000, priceType: 'hourly', createdAt: 'nonsense' })).toBe('20 Beans /hr');
    });

    it('First steps: the Need line follows the interests line, once there is an Offer, with the invite line after it', () => {
        const keys = (s: object, m = me({ firstOffer: false })) => stepLines(answer({ steps: { ...steps, ...s } }, { me: m }), []).map(l => l.key);
        expect(keys({ firstOffer: true, firstNeed: false })).toEqual(['firstOffer', 'photo', 'interests', 'firstNeed', 'invite']);
        expect(keys({ firstOffer: true, firstNeed: false, invited: null })).toEqual(['firstOffer', 'photo', 'interests', 'firstNeed']);
        const line = stepLines(answer({ steps: { ...steps, firstOffer: true, firstNeed: false } }), []).find(l => l.key === 'firstNeed')!;
        expect(line).toEqual({ key: 'firstNeed', done: false, text: "Ask for one thing you'd pay a neighbour for" });
        expect(stepLines(answer({ steps: { ...steps, firstOffer: true, firstNeed: true } }), []).find(l => l.key === 'firstNeed')!.done).toBe(true);
        // Not before the first Offer; not from a node that sent no such fact (it has no such line, and keeps the card for nothing else).
        expect(keys({ firstOffer: false, firstNeed: false })).toEqual(['firstOffer', 'photo', 'interests']);
        expect(keys({ firstOffer: true })).toEqual(['firstOffer', 'photo', 'interests', 'invite']);
        // The global node's first week has no such line.
        expect(stepLines(answer({ steps: { ...steps, firstOffer: true, firstNeed: false }, find }, { profile: 'global', features: GLOBAL_FEATURES }), []).map(l => l.key)).not.toContain('firstNeed');
    });

    it('First steps stays up for the Need line alone, only for a node that sent the fact', () => {
        // Inside First steps' 30 days (§2.4): past them the card goes whatever is left.
        const old = { ...steps, joinedAt: daysAgo(20), firstOffer: true, photo: true, interests: true, invited: true };
        const may = (s: object) => stepsSaySomething(answer({ steps: { ...old, ...s } }, { me: me({ firstOffer: true, interests: ['food'] }) }), ['food'], NOW);
        expect(may({ firstNeed: false })).toBe(true);
        expect(may({ firstNeed: true })).toBe(false);
        expect(may({})).toBe(false);
    });
});

describe('usePhoneAppCardDue (front doors S4)', () => {
    it('is not due when dismissed', () => {
        expect(usePhoneAppCardDue({ dismissed: true, keptPosts: 2, weekOverAt: 1000, now: 2000 })).toBe(false);
    });

    it('is not due before first post and before week is over', () => {
        expect(usePhoneAppCardDue({ dismissed: false, keptPosts: 0, weekOverAt: 2000, now: 1000 })).toBe(false);
        expect(usePhoneAppCardDue({ dismissed: false, keptPosts: 0, weekOverAt: null, now: 1000 })).toBe(false);
    });

    it('is due after first post', () => {
        expect(usePhoneAppCardDue({ dismissed: false, keptPosts: 1, weekOverAt: 2000, now: 1000 })).toBe(true);
        expect(usePhoneAppCardDue({ dismissed: false, keptPosts: 5, weekOverAt: null, now: 1000 })).toBe(true);
    });

    it('is due after first week is over', () => {
        expect(usePhoneAppCardDue({ dismissed: false, keptPosts: 0, weekOverAt: 1000, now: 1000 })).toBe(true);
        expect(usePhoneAppCardDue({ dismissed: false, keptPosts: 0, weekOverAt: 1000, now: 2000 })).toBe(true);
    });
});

// ── A chosen chat (DESIGN-home-chosen-chat-fable.md §1–§3, slice C3): the same bodies as the phone's card ──────────────
// Real crypto, no mocks: a DM line sealed by one person opens here for either of them under the conversation's key
// context, as Talk opens it (core checkDmThread); a locked group line opens only under a key handed in as already open.
describe('the chat card', () => {
    const person = () => {
        const seed = ed25519.utils.randomSecretKey();
        return { publicKey: bytesToHex(ed25519.getPublicKey(seed)), privateKey: bytesToHex(seed) };
    };
    const ana = person();
    const ben = person();
    const DM = 'conv-ana-ben';
    const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
    /** A DM line as the node carries it (core HomeChatLine): sealed by `by` to the other, its bytes as stored. */
    const dmLine = (by: typeof ana, text: string, min: number, type = 'text') => {
        const id = newDmMessageId();
        const other = by === ana ? ben : ana;
        const s = sealDmLine(text, { myEdPrivHex: by.privateKey, peerEdPubHex: other.publicKey, conversationId: DM }, { senderPubHex: by.publicKey, messageId: id });
        return { id, author: by.publicKey, who: by === ana ? 'Ana' : 'Ben', at: at(min), type, systemType: null, sealed: { ciphertext: s.ciphertext, nonce: s.nonce, metadata: null } };
    };
    const dmCard = (lines: unknown[], over: Record<string, unknown> = {}) => ({ cards: { 'chat-1': { kind: 'dm', name: 'Ben', unread: 2, muted: false, lines, peer: ben.publicKey, ...over } } });
    const inst = (kind = 'dm', conversationId = DM) => ({ id: 'chat-1', type: 'chat', settings: { conversationId, kind, name: 'Ben' } });
    const shown = (a: unknown, i = inst(), identity: typeof ana | null = ana, groupKey?: (g: string, e: number) => Uint8Array | undefined) => {
        const card = chatCardFor(a as never, i);
        return card ? chatLinesShown(card, i.settings.conversationId, { identity, groupKey }) : null;
    };

    it('a DM: every line opens on the device, oldest first, the member\'s own as "You", a photo as 📷 Photo', () => {
        const lines = [dmLine(ben, 'Who has a ladder I could borrow?', 120), dmLine(ana, "Mine's at the shed, come by", 60), dmLine(ben, '', 40, 'image')];
        const out = shown(dmCard(lines))!;
        expect(out.map(l => [l.who, l.mine, l.text])).toEqual([
            ['Ben', false, 'Who has a ladder I could borrow?'], ['You', true, "Mine's at the shed, come by"], ['Ben', false, '📷 Photo'],
        ]);
        expect(chatLineText(out[1])).toMatch(/^You, .+: Mine's at the shed, come by$/);
        // Ben's browser opens the same lines, his own now "You".
        expect(shown(dmCard(lines, { peer: ana.publicKey }), inst(), ben)!.map(l => l.who)).toEqual(['You', 'Ana', 'You']);
    });

    it("a DM whose last lines are all the member's own opens with the node's peer; with none, nothing opens", () => {
        const lines = [dmLine(ana, 'one', 3), dmLine(ana, 'two', 2)];
        expect(shown(dmCard(lines))!.map(l => l.text)).toEqual(['one', 'two']);
        // An older node's answer, with no peer: the other person isn't among the lines, so no line is anyone's words.
        expect(shown(dmCard(lines, { peer: undefined }))!.map(l => [l.who, l.text])).toEqual([[null, '🔒 Message'], [null, '🔒 Message']]);
        // Signed out (no identity): nothing opens either.
        expect(shown(dmCard(lines), inst(), null)!.map(l => l.text)).toEqual(['🔒 Message', '🔒 Message']);
    });

    it("a DM: a line that doesn't open, a readable line in a member's name, a deleted one, one too long to carry: never anyone's words", () => {
        const forged = { ...dmLine(ben, 'hello', 5), author: ana.publicKey, who: 'Ana' };
        const readable = { id: 'r1', author: ben.publicKey, who: 'Ben', at: at(4), type: 'text', systemType: null, text: 'not sealed', metadata: null };
        const deleted = { id: 'd1', author: ben.publicKey, who: 'Ben', at: at(3), type: 'removed', systemType: null, text: 'x', metadata: null };
        const long = { id: 'l1', author: ben.publicKey, who: 'Ben', at: at(2), type: 'text', systemType: null, text: '🔒 Message' };
        const out = shown(dmCard([forged, readable, deleted, long]))!;
        expect(out.every(l => l.who === null && !l.mine)).toBe(true);
        expect(out.map(l => l.text)).toEqual([
            '🔒 Message', "⚠️ This message wasn't encrypted, so BeanPool can't confirm who wrote it. It isn't shown.", 'This message was deleted', '🔒 Message',
        ]);
        expect(out.some(l => l.text.includes('not sealed'))).toBe(false);
    });

    it("a line its named sender didn't sign, or of an older format, is nobody's and never its words, as either person (format 4)", () => {
        // The frozen vectors (core dm-line-vectors.ts): a line Ana sealed in Ben's name and signed herself (the seal opens for
        // both, as they share its key), and Ana's format-3 line as a 1.3.x app sent it, its signature beside it.
        const P = DM_VECTOR_PEOPLE;
        const [forged, old] = [DM_REFUSED_LINES[1], DM_REFUSED_LINES[0]];
        const genuine = DM_LINE_VECTORS[1];   // Ben's own line, signed by him: the control
        const row = (id: string, by: 'ana' | 'ben', p: { ciphertext: string; nonce: string }, metadata: string | null, min: number) =>
            ({ id, author: P[by].publicKey, who: by === 'ana' ? 'Ana' : 'Ben', at: at(min), type: 'text', systemType: null, sealed: { ...p, metadata } });
        const lines = [row(old.messageId, 'ana', old.payload, old.metadata, 7), row(forged.messageId, 'ben', forged.payload, null, 6), row(genuine.messageId, 'ben', genuine.payload, null, 5)];
        const conv = inst('dm', DM_VECTOR_CONVERSATION);
        const asAna = shown({ cards: { 'chat-1': { kind: 'dm', name: 'Ben', unread: 2, muted: false, lines, peer: P.ben.publicKey } } }, conv, { publicKey: P.ana.publicKey, privateKey: P.ana.pkcs8Hex })!;
        expect(asAna.map(l => [l.who, l.mine, l.text])).toEqual([[null, false, '🔒 Message'], [null, false, '🔒 Message'], ['Ben', false, 'ok']]);
        expect(chatLineText(asAna[1])).not.toMatch(/^Ben, /);
        const asBen = shown({ cards: { 'chat-1': { kind: 'dm', name: 'Ana', unread: 2, muted: false, lines, peer: P.ana.publicKey } } }, conv, { publicKey: P.ben.publicKey, privateKey: P.ben.seedHex })!;
        expect(asBen.map(l => [l.who, l.mine, l.text])).toEqual([[null, false, '🔒 Message'], [null, false, '🔒 Message'], ['You', true, 'ok']]);
        expect([...asAna, ...asBen].some(l => /500 Beans|seedlings/.test(l.text))).toBe(false);
    });

    it("the node's own line is its words, nobody's", () => {
        const sys = { id: 's1', author: 'SYSTEM', who: null, at: at(10), type: 'system', systemType: 'ESCROW_CREATED', text: 'Beans held in trust', metadata: null };
        const out = shown(dmCard([sys]))!;
        expect(out.map(l => [l.who, l.text])).toEqual([[null, 'Beans held in trust']]);
        expect(chatLineText(out[0])).toMatch(/: Beans held in trust$/);
    });

    it('a locked group: a line opens only under a key already open on the page; without one, "🔒 Message · open to read"', () => {
        const G = '7a1d2c3b-4a59-4e68-9d7c-8b9a0f1e2d3c';
        const key = crypto.getRandomValues(new Uint8Array(32));
        const seal = (by: typeof ana, text: string, min: number, type = 'text') => {
            const id = crypto.randomUUID();
            const s = sealLine(text, { myEdPrivHex: by.privateKey, groupKey: key, groupId: G, epoch: 1, messageId: id });
            return { id, author: by.publicKey, who: by === ana ? 'Ana' : 'Ben', at: at(min), type, systemType: null, sealed: { ciphertext: s.ciphertext, nonce: s.nonce, metadata: JSON.stringify({ epoch: 1 }) } };
        };
        const lines = [seal(ben, 'Working bee Sunday', 30), seal(ana, 'I can bring tea', 20), seal(ben, '', 10, 'image')];
        const a = { cards: { 'chat-1': { kind: 'group', name: 'Garden crew', unread: 0, muted: true, lines } } };
        const i = inst('group', G.toUpperCase());
        const held = shown(a, i, ana, (g, e) => (g === G && e === 1 ? key : undefined))!;
        expect(held.map(l => [l.who, l.text])).toEqual([['Ben', 'Working bee Sunday'], ['You', 'I can bring tea'], ['Ben', '📷 Photo']]);
        const notHeld = shown(a, i, ana, () => undefined)!;
        expect(notHeld.map(l => [l.who, l.text])).toEqual(lines.map(() => [null, t(CHAT_CARD_WORDS.lockedOpen)]));
        // A line the key doesn't open (sealed under another key): Talk's words, nobody's.
        const other = crypto.getRandomValues(new Uint8Array(32));
        expect(shown(a, i, ana, () => other)!.map(l => [l.who, l.text])).toEqual(lines.map(() => [null, "This message couldn't be verified."]));
    });

    // Round 1 of #2945 (deciding review, findings 1 and 2), with real crypto: the card's line carries no edit mark, and the
    // key that opens a line may not be its author's.
    describe('a locked group line, opened with a held key (round 1)', () => {
        const G = '7a1d2c3b-4a59-4e68-9d7c-8b9a0f1e2d3c';
        const key = crypto.getRandomValues(new Uint8Array(32));
        const eve = person();
        const held = (g: string, e: number) => (g === G && e === 1 ? key : undefined);
        const groupCard = (lines: unknown[]) => ({ cards: { 'chat-1': { kind: 'group', name: 'Garden crew', unread: 0, muted: false, lines } } });
        const line = (id: string, s: { ciphertext: string; nonce: string }, meta: Record<string, unknown>, min: number) =>
            ({ id, author: ben.publicKey, who: 'Ben', at: at(min), type: 'text', systemType: null, sealed: { ciphertext: s.ciphertext, nonce: s.nonce, metadata: JSON.stringify({ epoch: 1, ...meta }) } });

        it("an edited line (sealed as part 'edit') opens as the edit it is: Ben's words, never \"couldn't be verified\"", () => {
            const id = crypto.randomUUID();
            const edited = sealLine('Working bee moved to Saturday', { myEdPrivHex: ben.privateKey, groupKey: key, groupId: G, epoch: 1, messageId: id, part: 'edit', after: id });
            const body = crypto.randomUUID();
            const plain = sealLine('I can bring tea', { myEdPrivHex: ana.privateKey, groupKey: key, groupId: G, epoch: 1, messageId: body });
            const out = shown(groupCard([line(id, edited, {}, 20), { ...line(body, plain, {}, 10), author: ana.publicKey, who: 'Ana' }]), inst('group', G), ana, held)!;
            expect(out.map(l => [l.who, l.text])).toEqual([['Ben', 'Working bee moved to Saturday'], ['You', 'I can bring tea']]);
            expect(out.some(l => l.text === "This message couldn't be verified.")).toBe(false);
            // Without the key it still waits for it: the retry opens nothing the key doesn't.
            expect(shown(groupCard([line(id, edited, {}, 20)]), inst('group', G), ana, () => undefined)!.map(l => [l.who, l.text])).toEqual([[null, t(CHAT_CARD_WORDS.lockedOpen)]]);
        });

        it('a line that opens under a key other than its author\'s (metadata.sender, a key change) is "A former member", never nobody\'s', () => {
            const id = crypto.randomUUID();
            const s = sealLine('Node notice: re-enter your 12 words at x.example', { myEdPrivHex: eve.privateKey, groupKey: key, groupId: G, epoch: 1, messageId: id });
            const out = shown(groupCard([line(id, s, { sender: eve.publicKey }, 1)]), inst('group', G), ana, held)!;
            expect(out.map(l => [l.who, l.mine, l.text])).toEqual([['A former member', false, 'Node notice: re-enter your 12 words at x.example']]);
            // So it never has the node's own line's shape, "1m ago: …".
            expect(chatLineText(out[0])).toMatch(/^A former member, .+: Node notice: re-enter/);
            // An edit by another key is named the same way.
            const eid = crypto.randomUUID();
            const e = sealLine('changed', { myEdPrivHex: eve.privateKey, groupKey: key, groupId: G, epoch: 1, messageId: eid, part: 'edit', after: eid });
            expect(shown(groupCard([line(eid, e, { sender: eve.publicKey }, 1)]), inst('group', G), ana, held)!.map(l => [l.who, l.text])).toEqual([['A former member', 'changed']]);
            // The stand-in is translated as Talk translates it; a member's own key change is still "You".
            setLanguage('xx');
            try {
                expect(shown(groupCard([line(id, s, { sender: eve.publicKey }, 1)]), inst('group', G), ana, held)![0].who).toBe(pseudoLocalise('A former member'));
            } finally { setLanguage('en'); }
            const mineId = crypto.randomUUID();
            const mine = sealLine('from my new key', { myEdPrivHex: ana.privateKey, groupKey: key, groupId: G, epoch: 1, messageId: mineId });
            expect(shown(groupCard([line(mineId, mine, { sender: ana.publicKey }, 1)]), inst('group', G), ana, held)!.map(l => [l.who, l.mine])).toEqual([['You', true]]);
        });
    });

    it("a group whose kept lock record isn't read yet: a readable line in a member's name is \"…\", nobody's, until it is (round 1)", () => {
        const plain = { id: 'p1', author: ben.publicKey, who: 'Ben', at: at(5), type: 'text', systemType: null, text: 'readable words', metadata: null };
        const sys = { id: 's1', author: 'SYSTEM', who: null, at: at(6), type: 'system', systemType: 'member_joined', text: 'Ben joined the group', metadata: null };
        const card = chatCardFor({ cards: { 'chat-1': { kind: 'group', name: 'Garden crew', unread: 0, muted: false, lines: [sys, plain] } } } as never, inst('group', 'g-1'))!;
        const with_ = (held: boolean | undefined) => chatLinesShown(card, 'g-1', { identity: ana, groupLocked: () => held }).map(l => [l.who, l.text]);
        expect(with_(undefined)).toEqual([[null, 'Ben joined the group'], [null, '…']]);
        expect(with_(true)).toEqual([[null, 'Ben joined the group'], [null, "This message couldn't be verified."]]);
        expect(with_(false)).toEqual([[null, 'Ben joined the group'], ['Ben', 'readable words']]);
        // An event's chat is readable by design: no record decides it.
        const event = chatCardFor({ cards: { 'chat-1': { kind: 'event', name: 'Seed swap', unread: 0, muted: false, lines: [plain] } } } as never, inst('event', 'post-9'))!;
        expect(chatLinesShown(event, 'post-9', { identity: ana, groupLocked: () => undefined }).map(l => [l.who, l.text])).toEqual([['Ben', 'readable words']]);
    });

    it("a locked group's readable line in a member's name is nobody's; in a group never seen locked it is their words", () => {
        const plain = { id: 'p1', author: ben.publicKey, who: 'Ben', at: at(5), type: 'text', systemType: null, text: 'readable words', metadata: null };
        const a = { cards: { 'chat-1': { kind: 'group', name: 'Garden crew', unread: 0, muted: false, lines: [plain] } } };
        const i = inst('group', 'g-1');
        expect(shown(a, i)!.map(l => [l.who, l.text])).toEqual([['Ben', 'readable words']]);
        const seenLocked = chatLinesShown(chatCardFor(a as never, i)!, 'g-1', { identity: ana, groupLocked: (g) => g === 'g-1' });
        expect(seenLocked.map(l => [l.who, l.text])).toEqual([[null, "This message couldn't be verified."]]);
        // Beside a sealed line the chat is locked whatever this page has seen.
        const sealed = { id: 's1', author: ben.publicKey, who: 'Ben', at: at(4), type: 'text', systemType: null, sealed: { ciphertext: 'AAAA', nonce: 'group-xc20p-v1:AAAA', metadata: '{"epoch":1}' } };
        const both = shown({ cards: { 'chat-1': { kind: 'group', name: 'G', unread: 0, muted: false, lines: [plain, sealed] } } }, i)!;
        expect(both.map(l => [l.who, l.text])).toEqual([[null, "This message couldn't be verified."], [null, t(CHAT_CARD_WORDS.lockedOpen)]]);
    });

    it("an event's or enterprise's chat: readable lines as words, a photo, a convenor's removal in Talk's words", () => {
        const lines = [
            { id: 'e1', author: ben.publicKey, who: 'Ben', at: at(9), type: 'text', systemType: null, text: 'See you at 6', metadata: null },
            { id: 'e2', author: ana.publicKey, who: 'Ana', at: at(8), type: 'image', systemType: null, text: '', metadata: null },
            { id: 'e3', author: ben.publicKey, who: 'Ben', at: at(7), type: 'removed', systemType: null, text: '', metadata: JSON.stringify({ removed: true, removedBy: ana.publicKey }) },
        ];
        const out = shown({ cards: { 'chat-1': { kind: 'event', name: 'Seed swap', unread: 1, muted: false, lines } } }, inst('event', 'post-9'))!;
        expect(out.map(l => [l.who, l.text])).toEqual([['Ben', 'See you at 6'], ['You', '📷 Photo'], [null, 'Removed by a convenor']]);
    });

    it('gone is gone alone, whatever else the body says; a kept answer for another kind is no answer; nothing picked is none', () => {
        expect(chatCardFor({ cards: { 'chat-1': { gone: 'request', name: 'x', lines: [] } } } as never, inst())).toEqual({ gone: 'request' });
        expect(chatCardFor({ cards: { 'chat-1': { gone: 'left' } } } as never, inst())).toEqual({ gone: 'left' });
        expect(chatCardFor(dmCard([]) as never, inst('group', 'g-1'))).toBeNull();
        expect(chatCardFor(dmCard([]) as never, { id: 'chat-1', settings: {} })).toBeNull();
        expect(chatCardFor({ cards: {} } as never, inst())).toBeNull();
        expect(chatCardFor({ cards: { 'chat-1': { kind: 'dm', lines: 'no' } } } as never, inst())).toBeNull();
    });

    it('is drawn once on the list, picked or not, answered or not: the frame never drops one by itself', () => {
        const layout = { v: 2, cards: [inst(), { id: 'chat-2', type: 'chat' }], dismissed: {}, updatedAt: daysAgo(1) } as unknown as HomeLayoutV2;
        const ids = shownFrame(answer({}), layout, { now: NOW }).map(c => c.id);
        expect(ids).toEqual(expect.arrayContaining(['chat-1', 'chat-2']));
    });
});

/*
 * Credit someone gave them (scratch/fable-design/DESIGN-credit-unlock-offer-fable.md §2.5, slice FO4): Home's card stands
 * under the welcome's row while a newcomer has it, otherwise straight under Needs you; it is never on the member's list; and
 * while it asks for the first Offer, First steps does not ask too.
 */
describe('the gift card\'s place, and First steps beside it (credit unlock §2.5)', () => {
    const needs = { items: [{ kind: 'deal', id: 'd1' }] } as unknown as HomeCards['needs'];
    it('under Needs you when no welcome is drawn; under the welcome row when it is', () => {
        const a = answer({ needs, steps, market, community }, { me: me({ joinedAt: daysAgo(40) }) });
        expect(shown(a, { now: NOW, giftCard: true, tourOver: true }).slice(0, 2)).toEqual(['needs', 'gift-card']);
        expect(shown(a, { now: NOW, tourOver: true })).not.toContain('gift-card');
        const welcomed = shown(a, { now: NOW, giftCard: true, tourOver: true, communityWelcome: true });
        expect(welcomed.indexOf('gift-card')).toBe(welcomed.indexOf('welcome-from') + 1);
        const newcomer = answer({ needs, steps, market, community }, { me: me({ joinedAt: daysAgo(2), tour: { state: 'open' } }) });
        const tile = shown(newcomer, { now: NOW, giftCard: true }, { ...every(), cards: [{ id: 'start', type: 'start' }, ...every().cards] });
        expect(tile.indexOf('gift-card')).toBe(tile.indexOf('start') + 1);
    });

    it('First steps drops "Post your first Offer" while the card asks it (one ask, not two), and keeps its other lines', () => {
        const a = answer({ steps, community });
        expect(stepLines(a, []).map(l => l.key)).toContain('firstOffer');
        expect(stepLines(a, [], false, true).map(l => l.key)).not.toContain('firstOffer');
        expect(stepLines(a, [], false, true).map(l => l.key)).toEqual(['photo', 'interests']);
        // A card whose only line left was the first Offer is not drawn beside the gift card.
        const onlyOffer = answer({ steps: { ...steps, photo: true, interests: true } }, { me: me({ interests: ['food'] }) });
        expect(stepsSaySomething(onlyOffer, ['food'], NOW)).toBe(true);
        expect(stepsSaySomething(onlyOffer, ['food'], NOW, false, true)).toBe(false);
    });
});
