/**
 * The Market feed's filter rows: what each row carries for each type pill, and that the category chip —
 * now the map's chip and tile panel, not the old white sheet — actually takes posts out of the feed.
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { INTEREST_IDS, isStarred, postTagsOf, word } from '@beanpool/core';
import {
    MARKET_TYPE_PILLS, marketSecondRow, feedPostVisible, forYouEmojis, forYouKeeps, marketFiltersActive, marketFeedQuery, DEFAULT_MARKET_FILTERS,
    distanceChipLabel, moreChipLabel, marketMoreCount, marketMoreRows,
    type MarketFilterState,
    marketSearchFromLink, marketSearchQuery, marketAnswerStands, marketSearchMatches, marketSearchToSave, saveSearchParam, readSaveSearchParam,
} from '../market-filters';
import { CATEGORY_FILTER_CHIPS, categoryPanelReducer } from '../map-filters';
import { CATEGORY_META } from '../../constants/categories';

const HOUR = 60 * 60 * 1000;
/** Wednesday 2026-09-16, 10:00 local. */
const WED = new Date(2026, 8, 16, 10, 0, 0, 0).getTime();

function post(id: string, type: string, category: string, extra: Record<string, unknown> = {}) {
    return { id, type, category, status: 'active', author_pubkey: `pk-${id}`, author_energy_cycled: 0, ...extra };
}
function event(id: string, startMs: number, extra: Record<string, unknown> = {}) {
    return post(id, 'event', 'community', {
        event_start_at: new Date(startMs).toISOString(),
        event_end_at: new Date(startMs + 2 * HOUR).toISOString(),
        lat: -28.55, lng: 153.5,
        ...extra,
    });
}

const FEED = [
    post('honey', 'offer', 'food'),
    post('beans', 'need', 'food'),
    post('lift', 'offer', 'transport', { cash_also_needed: 1 }),
    // A Steward's least credit, 600 Beans, in whole hundredths as the node sends it.
    post('fence', 'need', 'labour', { author_energy_cycled: 60000 }),
    post('ute', 'offer', 'Transport'),
    post('vote', 'poll', 'governance'),
    event('market-today', WED + 2 * HOUR),
    event('working-bee-next-month', WED + 30 * 24 * HOUR),
];

const ctx = { blockedUsers: [] as string[], favCategories: ['food'], nowMs: WED };
function state(over: Partial<MarketFilterState> = {}): MarketFilterState {
    return { ...DEFAULT_MARKET_FILTERS, ...over };
}
const shown = (s: MarketFilterState, posts = FEED) => posts.filter(p => feedPostVisible(p, s, ctx)).map(p => p.id).sort();

describe('the type row', () => {
    it('keeps All, For You and Polls, and gains Events', () => {
        expect(MARKET_TYPE_PILLS.map(p => p.id)).toEqual(['all', 'for-you', 'offers', 'needs', 'events', 'polls']);
        expect(MARKET_TYPE_PILLS.map(p => p.label)).toEqual(['All', '★ For You', 'Offers', 'Needs', 'Events', 'Polls']);
    });
});

describe('the second row per type', () => {
    it.each(['all', 'for-you', 'offers', 'needs'] as const)('%s: the category chip, then Distance; Beans only and New members in More', (type) => {
        expect(marketSecondRow(type)).toEqual({ kind: 'filters', category: true, extras: ['distance', 'beans', 'newMembers'] });
    });

    it('Polls: Distance only (polls have no goods category, no price, and are no first trade)', () => {
        expect(marketSecondRow('polls')).toEqual({ kind: 'filters', category: false, extras: ['distance'] });
    });

    it("Events: the map's date chips and nothing else", () => {
        const row = marketSecondRow('events');
        expect(row.kind).toBe('eventWindows');
        if (row.kind !== 'eventWindows') return;
        expect(row.chips.map(c => c.label)).toEqual(['All', 'Today', 'This weekend', 'Next 7 days']);
    });

    it("the category panel is the map's: All Categories first, then every category", () => {
        expect(CATEGORY_FILTER_CHIPS.map(c => c.id)).toEqual(Object.keys(CATEGORY_META));
    });
});

describe('the category chip filters the feed', () => {
    it('with no category, All shows every live post, poll and upcoming event', () => {
        expect(shown(state())).toEqual(['beans', 'fence', 'honey', 'lift', 'market-today', 'ute', 'vote', 'working-bee-next-month']);
    });

    it('a tile picked in the panel is the category that filters', () => {
        const picked = categoryPanelReducer({ category: 'all', open: true }, { kind: 'pick', category: 'food' });
        expect(picked.open).toBe(false);
        expect(shown(state({ category: picked.category }))).toEqual(['beans', 'honey']);
    });

    it('Food under Offers keeps only the food offer', () => {
        expect(shown(state({ type: 'offers', category: 'food' }))).toEqual(['honey']);
    });

    it('a legacy alias sits under the tile its card shows', () => {
        expect(shown(state({ type: 'offers', category: 'transport' }))).toEqual(['lift', 'ute']);
    });

    it('a category nothing is filed under empties the feed', () => {
        expect(shown(state({ category: 'energy' }))).toEqual([]);
    });

    it('All Categories clears it', () => {
        const cleared = categoryPanelReducer({ category: 'food', open: true }, { kind: 'pick', category: 'all' });
        expect(shown(state({ category: cleared.category }))).toHaveLength(8);
    });
});

describe('a remembered choice filters only while its chip is on screen', () => {
    it('Polls ignores the remembered category and Beans only', () => {
        expect(shown(state({ type: 'polls', category: 'food', beansOnly: true }))).toEqual(['vote']);
    });

    it('Events ignores category, New members and Beans only, and filters by date', () => {
        const s = state({ type: 'events', category: 'food', newMembers: true, beansOnly: true });
        expect(shown(s)).toEqual(['market-today', 'working-bee-next-month']);
        expect(shown({ ...s, eventWindow: 'today' })).toEqual(['market-today']);
    });

    it('a remembered date window does not filter events under All', () => {
        expect(shown(state({ eventWindow: 'today' }))).toContain('working-bee-next-month');
    });

    it('back on Offers the remembered category filters again', () => {
        expect(shown(state({ type: 'offers', category: 'food', eventWindow: 'today' }))).toEqual(['honey']);
    });
});

describe("the feed's own filters still work", () => {
    it('Beans only drops cash-too listings, polls and events', () => {
        expect(shown(state({ beansOnly: true }))).toEqual(['beans', 'fence', 'honey', 'ute']);
    });

    it('New members keeps the posts of members still to make a first trade', () => {
        const first = [post('first', 'need', 'labour', { authorFoundingNeeded: true }), post('traded', 'need', 'labour')];
        expect(shown(state({ newMembers: true }), first)).toEqual(['first']);
    });

    it('Distance drops located posts outside the radius and keeps posts with no location', () => {
        const near = post('near', 'offer', 'food', { lat: -28.55, lng: 153.5 });
        const far = post('far', 'offer', 'food', { lat: -37.07, lng: 144.21 });
        const nowhere = post('nowhere', 'offer', 'food');
        const s = state({ radiusKm: 10, center: { lat: -28.55, lng: 153.5 } });
        expect(shown(s, [near, far, nowhere])).toEqual(['near', 'nowhere']);
    });

    it('For You keeps starred categories and never polls or events', () => {
        expect(shown(state({ type: 'for-you' }))).toEqual(['beans', 'honey']);
    });

    // #3408 slice I4: For You's line is core's one rule (interests.ts), the server's own for Home and the notice (I2).
    describe('For You by a theme star: a listing\'s tags, wherever it is filed (#3408 I4)', () => {
        const forYou = (stars: string[], posts: Record<string, unknown>[]) =>
            posts.filter(p => feedPostVisible(p, state({ type: 'for-you' }), { ...ctx, favCategories: stars })).map(p => p.id).sort();
        // The phone's own copy keeps tags as the node stores them (utils/db.ts posts.tags: ids, space-separated); a server's
        // search answer sends a list. Both read the same.
        const LISTINGS = [
            post('guitar', 'offer', 'education', { tags: 'education.lessons.lessons arts.music.guitar' }),
            post('band', 'need', 'general', { tags: ['arts.music.band'] }),
            post('yoga', 'offer', 'health', { tags: 'health.fitness.yoga' }),
            post('pottery', 'offer', 'arts', { tags: 'arts.crafts.pottery' }),
            post('hire-x', 'offer', 'general', { tags: 'general.hire-x' }),
            post('mend', 'offer', 'services', { tags: 'services.sewing.clothes-mending' }),
            post('old-word', 'offer', 'food_produce'),
            post('wisdom', 'offer', 'mindset'),
            post('untagged', 'offer', 'education'),
            post('vote', 'poll', 'general', { tags: 'arts.music' }),
            event('gig', WED + 2 * HOUR, { tags: 'arts.music.band' }),
        ];

        it('Music keeps the guitar lesson filed under Education and the band Need, as text or as a list; never the poll or the event', () => {
            expect(forYou(['music'], LISTINGS)).toEqual(['band', 'guitar']);
        });
        it('Sport the yoga class; Clothing the mending; Fun & Games never the dot trap (general.hire-x is not under general.hire)', () => {
            expect(forYou(['sport'], LISTINGS)).toEqual(['yoga']);
            expect(forYou(['clothing'], LISTINGS)).toEqual(['mend']);
            expect(forYou(['fun'], LISTINGS)).toEqual([]);
        });
        it('category stars keep what they kept: an older category word is its id\'s, Mindset is a star of its own, and an untagged listing its category\'s', () => {
            expect(forYou(['food'], LISTINGS)).toEqual(['old-word']);
            expect(forYou(['mindset'], LISTINGS)).toEqual(['wisdom']);
            expect(forYou(['education'], LISTINGS)).toEqual(['guitar', 'untagged']);
            expect(forYou(['general'], LISTINGS)).toEqual(['band', 'hire-x']);
        });
        it('no star keeps nothing; a theme and a category together keep each listing once', () => {
            expect(forYou([], LISTINGS)).toEqual([]);
            expect(forYou(['music', 'arts'], LISTINGS)).toEqual(['band', 'guitar', 'pottery']);
        });
        it('the same answer as core for every listing and every one of the 22', () => {
            for (const p of LISTINGS.filter(l => l.type !== 'poll' && l.type !== 'event')) {
                for (const id of INTEREST_IDS) {
                    expect(forYouKeeps(p, [id]), `${p.id} / ${id}`).toBe(isStarred(new Set([id]), p.category, postTagsOf((p as { tags?: unknown }).tags)));
                }
            }
        });
        it('the folded panel\'s "Prioritizing:" names each star it can, themes too, in the order starred', () => {
            expect(forYouEmojis(['music', 'food', 'mindset', 'culture'])).toBe('🎵 🥕 📜 🗣️');
            expect(forYouEmojis(['transport', 'a-newer-theme'])).toBe('🚲');
            expect(forYouEmojis([])).toBe('');
        });
    });

    it('a group chip keeps only that group', () => {
        const g = post('guild', 'offer', 'food', { target_group_id: 'g1' });
        expect(shown(state({ groupId: 'g1' }), [...FEED, g])).toEqual(['guild']);
    });

    it('blocked authors, sold listings and ended events stay out', () => {
        const sold = post('sold', 'offer', 'food', { status: 'completed' });
        const ended = event('ended', WED - 5 * HOUR);
        const blocked = post('blocked', 'offer', 'food');
        const s = state();
        expect([sold, ended, blocked].filter(p => feedPostVisible(p, s, { ...ctx, blockedUsers: ['pk-blocked'] }))).toEqual([]);
    });
});

describe('chip labels and the empty state', () => {
    it('Distance names its setting, and More says how many of its filters are on', () => {
        expect(distanceChipLabel(null)).toBe('📍 Distance ▾');
        expect(distanceChipLabel(5)).toBe('📍 5km ▾');
        expect(distanceChipLabel(0.5)).toBe('📍 500m ▾');
        expect(moreChipLabel(0)).toBe('More ▾');
        expect(moreChipLabel(2)).toBe('More · 2 ▾');
        expect(marketMoreCount(state({ beansOnly: true, newMembers: true, groupId: 'g1' }))).toBe(3);
        // Under Polls and Events the two switches are not offered, so they don't count; the group does.
        expect(marketMoreCount(state({ type: 'polls', beansOnly: true, newMembers: true }))).toBe(0);
        expect(marketMoreCount(state({ type: 'events', beansOnly: true, groupId: 'g1' }))).toBe(1);
    });

    it.each([
        ['all', true, true, ['beans', 'newMembers', 'who', 'pricing']],
        ['offers', true, false, ['beans', 'newMembers', 'pricing']],
        ['needs', false, false, []],
        ['for-you', false, true, ['who']],
        ['polls', true, true, ['who', 'pricing']],
        ['polls', false, false, []],
        ['events', true, true, ['who']],
        ['events', true, false, []],
    ] as const)('More under %s (Beans %s, in a group %s) holds %j', (type, showsBeans, inGroup, rows) => {
        expect(marketMoreRows(type, { showsBeans, inGroup })).toEqual(rows);
    });

    // Where there are no Beans nobody has made a first trade, so "New members" would be everyone: like Beans only and the
    // Pricing Guide it is not offered, under any type (the web hides it there too).
    it.each(MARKET_TYPE_PILLS.flatMap(p => [[p.id, true], [p.id, false]] as const))('with no Beans, More under %s (in a group %s) offers at most the groups', (type, inGroup) => {
        expect(marketMoreRows(type, { showsBeans: false, inGroup })).toEqual(inGroup ? ['who'] : []);
    });

    it('counts only filters on screen as narrowing the feed', () => {
        expect(marketFiltersActive(state())).toBe(false);
        expect(marketFiltersActive(state({ category: 'food' }))).toBe(true);
        expect(marketFiltersActive(state({ eventWindow: 'today' }))).toBe(false);
        expect(marketFiltersActive(state({ type: 'events', eventWindow: 'today' }))).toBe(true);
        expect(marketFiltersActive(state({ groupId: 'g1' }))).toBe(true);
    });
});

// Run against the phone's real schema in live-post-apply.test.ts; here, the read each chip asks for.
describe('what the feed asks the cache for', () => {
    it('maps each type pill to its post type; All and For You read every type, events included', () => {
        expect(marketFeedQuery('all', 'all')).toEqual({ includeEvents: true });
        expect(marketFeedQuery('for-you', 'all')).toEqual({ includeEvents: true });
        expect(marketFeedQuery('offers', 'all')).toEqual({ includeEvents: true, type: 'offer' });
        expect(marketFeedQuery('needs', 'all')).toEqual({ includeEvents: true, type: 'need' });
        expect(marketFeedQuery('events', 'all')).toEqual({ includeEvents: true, type: 'event' });
        expect(marketFeedQuery('polls', 'all')).toEqual({ includeEvents: true, type: 'poll' });
    });

    it("with no group chip adds the groups the member is in; a group chip reads that group alone", () => {
        expect(marketFeedQuery('offers', 'all', 'pk-me')).toEqual({ includeEvents: true, type: 'offer', includeGroupsOf: 'pk-me' });
        expect(marketFeedQuery('offers', 'g1', 'pk-me')).toEqual({ includeEvents: true, type: 'offer', targetGroupId: 'g1' });
        expect(marketFeedQuery('all', 'all', null)).toEqual({ includeEvents: true });
    });
});

describe('marketSearchFromLink: a saved search\'s See more fills the Market\'s search (CARD-FRAME §4)', () => {
    it('takes the words, trimmed and held to a saved search\'s 40 characters; nothing for none', () => {
        expect(marketSearchFromLink('eggs')).toBe('eggs');
        expect(marketSearchFromLink(['  duck eggs ', 'x'])).toBe('duck eggs');
        expect(marketSearchFromLink('y'.repeat(60))).toBe('y'.repeat(40));
        expect(marketSearchFromLink('   ')).toBeNull();
        expect(marketSearchFromLink('')).toBeNull();
        expect(marketSearchFromLink(undefined)).toBeNull();
    });
});

describe('Save this search to Home: the Market\'s search as a saved search (Marty, 7 Oct)', () => {
    const at = (over: Partial<MarketFilterState>) => ({ ...DEFAULT_MARKET_FILTERS, ...over });
    it('takes the words, Offers or Needs from the pill, the category chip and the distance chip', () => {
        expect(marketSearchToSave(at({ type: 'offers', category: 'food', radiusKm: 5 }), 'eggs')).toEqual({ q: 'eggs', kind: 'offer', category: 'food', km: 5, tags: ['food.eggs'] });
        expect(marketSearchToSave(at({ type: 'needs' }), ' help moving ')).toEqual({ q: 'help moving', kind: 'need', tags: ['tech.repair.it-support', 'general.sharing.volunteer', 'transport.delivery.moving'] });
        expect(marketSearchToSave(at({ type: 'all', category: 'tools', radiusKm: 3 }), 'drill')).toEqual({ q: 'drill', kind: 'any', category: 'tools', km: 5, tags: ['tools.power.drills'] });
        expect(marketSearchToSave(at({}), 'lemon')?.tags).toEqual(['food.fruit.lemon']);
        expect(marketSearchToSave(at({}), 'lemon', 'food.fruit.orange')?.tags).toEqual(['food.fruit.orange', 'food.fruit.lemon']);
        expect(marketSearchToSave(at({ type: 'for-you' }), 'eggs')?.kind).toBe('any');
    });
    it('offers nothing to save without words, or under Events or Polls (a saved search is Offers and Needs)', () => {
        expect(marketSearchToSave(at({}), '   ')).toBeNull();
        expect(marketSearchToSave(at({ type: 'events' }), 'market day')).toBeNull();
        expect(marketSearchToSave(at({ type: 'polls' }), 'compost')).toBeNull();
    });
    it('carries the search to Home and reads it back; anything else is nothing', () => {
        const s = marketSearchToSave(at({ type: 'offers', category: 'food', radiusKm: 2 }), 'eggs')!;
        expect(readSaveSearchParam(saveSearchParam(s))).toEqual(s);
        expect(readSaveSearchParam([saveSearchParam(s), 'x'])).toEqual(s);
        for (const bad of [undefined, '', 'eggs', '{', '[]', JSON.stringify({ q: '  ' }), JSON.stringify({ kind: 'offer' })]) expect(readSaveSearchParam(bad)).toBeNull();
        expect(readSaveSearchParam(JSON.stringify({ q: 'eggs', kind: 'nope', km: 7, category: 'zzz' }))).toEqual({ q: 'eggs', kind: 'any' });
    });
});

describe('the Market\'s search in any script (review of #1716, finding 1)', () => {
    const eggs = { title: 'Свежие яйца', description: 'от наших кур' };
    const garden = { title: 'Jardín comunitario', description: null };
    const duck = { title: 'Duck 蛋 by the dozen', description: '' };
    const spade = { title: 'Spade to lend', description: 'garden tools' };

    it('asks the node for the words as written, not for nothing', () => {
        expect(marketSearchQuery('яйца')).toBe('яйца');
        expect(marketSearchQuery('jardín')).toBe('jardín');
        expect(marketSearchQuery('अंडे')).toBe('अंडे');
        expect(marketSearchQuery('蛋')).toBe('蛋');
        expect(marketSearchQuery('eggs').split(' ')).toEqual(expect.arrayContaining(['eggs', 'chicken']));
    });

    it('its own filter keeps the listing that holds the words and drops the rest', () => {
        expect(marketSearchMatches(eggs, 'яйца')).toBe(true);
        expect(marketSearchMatches(garden, 'jardín')).toBe(true);
        expect(marketSearchMatches(duck, '蛋')).toBe(true);
        for (const q of ['яйца', 'jardín', '蛋']) expect(marketSearchMatches(spade, q)).toBe(false);
        expect(marketSearchMatches(spade, 'garden')).toBe(true);
    });

    it('finds a word with an apostrophe whichever apostrophe the listing or the search was typed with (#1828 check, finding 1)', () => {
        const ios = { title: 'Don’t miss: garden tools', description: 'It’s all here' };
        const plain = { title: "Don't miss: garden tools", description: '' };
        const modifier = { title: 'Donʼt miss', description: 'пʼять' };
        for (const q of ["don't", 'don’t', 'donʼt']) for (const p of [ios, plain, modifier]) expect(marketSearchMatches(p, q)).toBe(true);
        expect(marketSearchMatches(ios, "it's")).toBe(true);
        expect(marketSearchMatches({ title: 'L’eau de source', description: '' }, "l'eau")).toBe(true);
        expect(marketSearchMatches({ title: 'Eau de cologne', description: '' }, "l'eau")).toBe(true);
        expect(marketSearchMatches(modifier, "п'ять")).toBe(true);
        expect(marketSearchMatches(modifier, 'п’ять')).toBe(true);
        expect(marketSearchMatches({ title: 'Donuts and dolls', description: '' }, "don't")).toBe(false);
    });

    it('parts a Chinese list at its punctuation, so the word after the comma is asked and found mid-run (#1781)', () => {
        const milk = { title: '新鲜牛奶出售', description: '' };
        expect(marketSearchQuery('鸡蛋，牛奶')).toBe('鸡蛋 牛奶');
        expect(marketSearchQuery('鸡蛋、牛奶')).toBe('鸡蛋 牛奶');
        expect(marketSearchMatches(milk, '鸡蛋，牛奶')).toBe(true);
        expect(marketSearchMatches(milk, '鸡蛋、牛奶')).toBe(true);
        expect(marketSearchMatches(spade, '鸡蛋，牛奶')).toBe(false);
    });

    it('the Market screen searches and filters with these, not words of its own', () => {
        const src = fs.readFileSync(path.join(__dirname, '../../app/(tabs)/market.tsx'), 'utf8');
        expect(src).toMatch(/marketSearchQuery\(q\)/);
        expect(src).toMatch(/marketSearchMatches\(p, searchQuery\)/);
        expect(src).not.toMatch(/expandSearchTerms/);
    });
});

describe('a listing found by a tag its author typed (DESIGN-tags-free-entry-fable.md §4)', () => {
    it("the Market's own filter reads the words of a typed tag, in either shape a row comes in", () => {
        const title = { title: 'Old laptop', description: 'Works well' };
        expect(marketSearchMatches({ ...title, freeTags: ['2nd hand'] }, 'hand')).toBe(true);
        expect(marketSearchMatches({ ...title, free_tags: '["2nd hand"]' }, 'hand')).toBe(true);
        expect(marketSearchMatches(title, 'hand')).toBe(false);
    });
});

// The screen itself, with the node's answer: market-fill-render.test.ts.
describe('whether the node\'s answer stands for the search (review of #2691, finding 1)', () => {
    it('for the words it was asked, however the box is spaced; not for others, and not with no answer', () => {
        expect(marketAnswerStands('limon', 'limon')).toBe(true);
        expect(marketAnswerStands('  limon ', 'limon')).toBe(true);
        expect(marketAnswerStands('limon', 'limo')).toBe(false);
        expect(marketAnswerStands('limon', null)).toBe(false);
    });

    it('the screen reads this, and no field the node never sends', () => {
        const src = fs.readFileSync(path.join(__dirname, '../../app/(tabs)/market.tsx'), 'utf8');
        expect(src).toMatch(/marketAnswerStands\(searchQuery, searchResults !== null \? searchResultsWords : null\)/);
        expect(src).not.toMatch(/search_keywords/);
    });
});
