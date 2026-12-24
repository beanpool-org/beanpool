import { describe, it, expect } from 'vitest';
import { BACK_TO, itemDoorReturn, keptItemBack, newPostDoorReturn, WAY_BACK_LIVES_ON, wayBacksLetGoOn, type ItemReturn, type NewPostReturn, type Tab } from './door-return';
import { billDoor } from './bill-door';

describe('lib/door-return: where a door between tabs takes the member back to', () => {
    it.each<[string, Tab, string | undefined, Tab | null]>([
        ['a Home card', 'home', 'post-1', 'home'],
        ["a chat's View Post", 'messages', 'post-1', 'messages'],
        ['a Commons listing', 'projects', 'post-1', 'projects'],
        ['the Market itself (its own Back)', 'marketplace', 'post-1', null],
        ["the Map (a post made there goes on to the Market; its cards name the Map themselves)", 'map', 'post-1', null],
        ['Your deals', 'home', 'deals_active', null],
        ['a bill', 'home', billDoor('b1'), null],
        ["Commons' new poll", 'projects', 'new-poll', null],
        ["Commons' new event", 'projects', 'new-event', null],
        ['the Market with no listing', 'home', undefined, null],
    ])('an item door from %s', (_name, from, contextId, back) => {
        expect(itemDoorReturn(from, contextId)).toBe(back);
    });

    // An event's Copy or Edit keeps the item's way back only for the listing the door opened (review of #3454 at c528e843).
    it.each<[string, ItemReturn | null, string, Tab | null]>([
        ['the event a Home card opened', { tab: 'home', postId: 'ev-1' }, 'ev-1', 'home'],
        ['the event a map card opened', { tab: 'map', postId: 'ev-1' }, 'ev-1', 'map'],
        ['another event, opened in the Market after the door\'s listing', { tab: 'home', postId: 'ev-1' }, 'ev-2', null],
        ['an event with no door behind it', null, 'ev-1', null],
    ])('an event\'s Copy or Edit on %s', (_name, itemReturn, eventId, kept) => {
        expect(keptItemBack(itemReturn, eventId)).toBe(kept);
    });

    it('New Post from another tab goes back to it; from the Map it simply closes; a forum topic wins over the tab', () => {
        expect(newPostDoorReturn(null, 'marketplace')).toEqual({ tab: 'marketplace' });
        expect(newPostDoorReturn(null, 'home', { tool: { id: 't' } })).toEqual({ tab: 'home', tool: { id: 't' } });
        expect(newPostDoorReturn(null, 'map')).toBeNull();
        expect(newPostDoorReturn(null, 'home', { forumTopic: 'topic-1' })).toEqual({ tab: 'messages', forumTopic: 'topic-1' });
    });

    // THE INVARIANT 4 (review of #3454 at 5af21f30, finding 2): a door raised over the composer the Map has (the gift sheet's
    // Something else or an idea, over a refused Need) keeps the way back standing, whatever the door carries.
    it.each<[string, NewPostReturn | null, Omit<NewPostReturn, 'tab'> | undefined]>([
        ["Home's first Need, then Something else", { tab: 'home' }, undefined],
        ["the Market's + ADD POST, then an idea", { tab: 'marketplace' }, { tool: undefined }],
        ["a forum topic's Make this a Need, then an idea", { tab: 'messages', forumTopic: 'topic-7' }, { forumTopic: undefined }],
        ["an event's Edit, then a door with a topic of its own", { tab: 'marketplace', postId: 'ev-1', itemBack: 'home' }, { forumTopic: 'topic-9' }],
        ["the Map's own +, then Something else", null, undefined],
        ["a tool over the Map", null, { tool: { id: 't' } }],
    ])('a door on the Map over %s keeps the way back standing', (_name, current, extra) => {
        expect(newPostDoorReturn(current, 'map', extra)).toBe(current);
    });

    it('a door from another tab replaces the way back standing with its own (a new flow, on a fresh Map)', () => {
        expect(newPostDoorReturn({ tab: 'home' }, 'projects')).toEqual({ tab: 'projects' });
    });

    // THE INVARIANT 3: a change of tab lets go every way back whose flow lives on another tab, and keeps the one that lives there.
    it.each<[Tab, string[]]>([
        ['map', ['item', 'learn']],
        ['marketplace', ['newPost', 'calendar', 'learn']],
        ['learn', ['newPost', 'calendar', 'item']],
        ['home', ['newPost', 'calendar', 'item', 'learn']],
        ['messages', ['newPost', 'calendar', 'item', 'learn']],
        ['projects', ['newPost', 'calendar', 'item', 'learn']],
    ])('a change of tab to %s lets go %j', (tab, gone) => {
        expect(wayBacksLetGoOn(tab).sort()).toEqual([...gone].sort());
    });

    it('every way back lives on one tab: the composer and the calendar the Map, an item the Market, Learn its own', () => {
        expect(WAY_BACK_LIVES_ON).toEqual({ newPost: 'map', calendar: 'map', item: 'marketplace', learn: 'learn' });
    });

    it('every tab has its own Back words', () => {
        const tabs: Tab[] = ['home', 'map', 'marketplace', 'pulse', 'learn', 'messages', 'people', 'ledger', 'projects'];
        expect(new Set(tabs.map((tab) => BACK_TO[tab])).size).toBe(tabs.length);
        expect(BACK_TO.map).toBe('Back to Map');
    });
});
