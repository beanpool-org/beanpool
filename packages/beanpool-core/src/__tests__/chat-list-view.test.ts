import { describe, expect, it } from 'vitest';
import {
    CHAT_LIST_PANES, chatListFiltersOn, chatListKeeps, chatListMatches, chatListSortAllowed, heldDealsByPeer, NO_CHAT_LIST_FILTERS, rowTime, sortChatRows,
} from '../chat-list-view.js';

describe('rowTime', () => {
    const now = new Date(2026, 8, 19, 15, 0);
    it('is the time today, the weekday this week, the day and month before, and nothing for garbage', () => {
        expect(rowTime(new Date(2026, 8, 19, 9, 5).toISOString(), now)).toBe('09:05');
        expect(rowTime(new Date(2026, 8, 17, 9, 5).toISOString(), now)).toBe('Thu');
        expect(rowTime(new Date(2026, 7, 2, 9, 5).toISOString(), now)).toBe('2 Aug');
        expect(rowTime('garbage', now)).toBe('');
        expect(rowTime(null, now)).toBe('');
    });
});

describe('Filter and sort', () => {
    type Row = { id: string; at: number; unread: number; beans: number };
    const rows: Row[] = [
        { id: 'a', at: 1, unread: 0, beans: 500 },
        { id: 'b', at: 3, unread: 0, beans: 0 },
        { id: 'c', at: 2, unread: 2, beans: 100 },
    ];
    const ids = (sort: Parameters<typeof sortChatRows>[1]) =>
        sortChatRows(rows, sort, { movedAt: (r) => r.at, unread: (r) => r.unread, beans: (r) => r.beans }).map((r) => r.id);

    it('orders by newest, or unread first, or by Beans, newest first within ties, and never sorts the input', () => {
        expect(ids('recent')).toEqual(['b', 'c', 'a']);
        expect(ids('unread')).toEqual(['c', 'b', 'a']);
        expect(ids('credits_desc')).toEqual(['a', 'c', 'b']);
        expect(ids('credits_asc')).toEqual(['b', 'c', 'a']);
        expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    });

    it('keeps a row by Unread only and Friends Only', () => {
        const friends = new Set(['k1']);
        const all = { unreadOnly: false, friendsOnly: false };
        expect(chatListKeeps({ unread: 0 }, all, friends)).toBe(true);
        expect(chatListKeeps({ unread: 0 }, { ...all, unreadOnly: true }, friends)).toBe(false);
        expect(chatListKeeps({ unread: 1 }, { ...all, unreadOnly: true }, friends)).toBe(true);
        expect(chatListKeeps({ peerKey: 'k1' }, { ...all, friendsOnly: true }, friends)).toBe(true);
        expect(chatListKeeps({ peerKey: 'k2' }, { ...all, friendsOnly: true }, friends)).toBe(false);
        expect(chatListKeeps({ peerKey: null }, { ...all, friendsOnly: true }, friends)).toBe(false);
    });

    it('matches any of a row\'s words, whatever the case, and everything when nothing is typed', () => {
        expect(chatListMatches('  LEM ', ['Bo', 'Lemons'])).toBe(true);
        expect(chatListMatches('lem', ['Bo', null, undefined])).toBe(false);
        expect(chatListMatches('   ', [])).toBe(true);
    });

    it('counts the choices away from the defaults, and drops a Beans sort where Beans are off', () => {
        expect(chatListFiltersOn(NO_CHAT_LIST_FILTERS)).toBe(0);
        expect(chatListFiltersOn({ sort: 'unread', unreadOnly: true, friendsOnly: true })).toBe(3);
        expect(chatListSortAllowed('credits_desc', false)).toBe('recent');
        expect(chatListSortAllowed('credits_asc', true)).toBe('credits_asc');
        expect(chatListSortAllowed('unread', false)).toBe('unread');
    });

    it('has the two panes in order', () => {
        expect(CHAT_LIST_PANES.map((p) => p.id)).toEqual(['messages', 'groups']);
    });
});

describe('heldDealsByPeer: what a chat holds in trust, by the other person (a chat names no listing)', () => {
    const deal = (peer: string, amount_c: number, extra: Record<string, unknown> = {}) => ({
        buyerPublicKey: 'me', sellerPublicKey: peer, status: 'pending', amount_c, postTitle: `${peer} ${amount_c}`, ...extra,
    });

    it('adds up every pending deal of a pair, whichever side I am on, and lists each title', () => {
        const held = heldDealsByPeer([deal('ana', 300), deal('bo', 500), deal('ana', 250, { buyerPublicKey: 'ana', sellerPublicKey: 'me' })], 'me');
        expect(held.get('ana')).toEqual({ beans_c: 550, titles: ['ana 300', 'ana 250'] });
        expect(held.get('bo')).toEqual({ beans_c: 500, titles: ['bo 500'] });
    });

    it.each([
        ['asked for, nothing held yet', { status: 'requested' }],
        ['finished', { status: 'completed' }],
        ['cancelled', { status: 'cancelled' }],
        ['a period of a standing deal: paid at its start, never held (deal-step.ts)', { standingId: 'sd-1' }],
        ["other people's", { buyerPublicKey: 'cy' }],
        ['with myself', { sellerPublicKey: 'me' }],
    ])('leaves out a deal that is %s', (_what, extra) => {
        expect(heldDealsByPeer([deal('ana', 300, extra)], 'me').size).toBe(0);
    });

    it('a gift holds 0 and is still found by its title; a missing figure or title is none', () => {
        expect(heldDealsByPeer([deal('ana', 0)], 'me').get('ana')).toEqual({ beans_c: 0, titles: ['ana 0'] });
        expect(heldDealsByPeer([deal('ana', 0, { amount_c: null, postTitle: null })], 'me').get('ana')).toEqual({ beans_c: 0, titles: [] });
    });
});
