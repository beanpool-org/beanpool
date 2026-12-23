import { describe, it, expect } from 'vitest';
import { backWords, itemDoorReturn, newPostDoorReturn, type Tab } from './door-return';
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

    it('New Post from another tab goes back to it; from the Map it simply closes; a forum topic wins over the tab', () => {
        expect(newPostDoorReturn('marketplace')).toEqual({ tab: 'marketplace' });
        expect(newPostDoorReturn('home', { tool: { id: 't' } })).toEqual({ tab: 'home', tool: { id: 't' } });
        expect(newPostDoorReturn('map')).toBeNull();
        expect(newPostDoorReturn('home', { forumTopic: 'topic-1' })).toEqual({ tab: 'messages', forumTopic: 'topic-1' });
    });

    it('every tab has its own Back words', () => {
        const tabs: Tab[] = ['home', 'map', 'marketplace', 'pulse', 'learn', 'messages', 'people', 'ledger', 'projects'];
        expect(new Set(tabs.map((tab) => backWords(tab))).size).toBe(tabs.length);
        expect(backWords('map')).toBe('Back to Map');
    });
});
