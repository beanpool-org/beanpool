import { describe, it, expect } from 'vitest';
import { BACK_TO, itemDoorReturn, keptItemBack, newPostDoorReturn, type ItemReturn, type Tab } from './door-return';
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
        expect(newPostDoorReturn('marketplace')).toEqual({ tab: 'marketplace' });
        expect(newPostDoorReturn('home', { tool: { id: 't' } })).toEqual({ tab: 'home', tool: { id: 't' } });
        expect(newPostDoorReturn('map')).toBeNull();
        expect(newPostDoorReturn('home', { forumTopic: 'topic-1' })).toEqual({ tab: 'messages', forumTopic: 'topic-1' });
    });

    it('every tab has its own Back words', () => {
        const tabs: Tab[] = ['home', 'map', 'marketplace', 'pulse', 'learn', 'messages', 'people', 'ledger', 'projects'];
        expect(new Set(tabs.map((tab) => BACK_TO[tab])).size).toBe(tabs.length);
        expect(BACK_TO.map).toBe('Back to Map');
    });
});
