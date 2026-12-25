/**
 * The phone's tables read with a word from outside the code (the node's answer, a link, another member's reaction) answer
 * their own keys only: a plain object answers "constructor", "__proto__" and the like from Object.prototype (#3478). Each name
 * goes through each function and reads as not found. The join link's codes are in words-door.test.ts, beside its mocks.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../node-post', () => ({
    signedGet: async () => ({ ok: false, status: 503, json: async () => ({}) }),
    signedPost: async () => ({ ok: false, status: 503, json: async () => ({}) }),
}));

import { currentZoneId, sameZone } from '../events';
import { categoryEmoji, categoryLabel } from '../../constants/categories';
import { chatEmoji, ownerKindName, ownerKindWord, type YourChatKind } from '../your-groups';
import { reactionSummary } from '../chat-actions';
import { creditRowText, type CreditPerson } from '../credit-view';

const PROTOTYPE_NAMES = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf'] as const;

/** Words a table answered from Object.prototype would put on a screen. */
const LEAKED = /function |\[object |native code/;

const person = (level: string): CreditPerson => ({
    memberPubkey: 'a'.repeat(64), callsign: 'Jane', status: 'active', own: false, line_c: 130000, usable_c: 130000, liveOffers: 1,
    balance_c: 0, owed_c: 0, over_c: 0, paused: false, canGive: true,
    risk: { level: level as CreditPerson['risk']['level'], reasons: [], more: false },
} as CreditPerson);

describe.each(PROTOTYPE_NAMES)('"%s" reads as not found', (name) => {
    it('currentZoneId / sameZone: a zone spelled as the node sent it', () => {
        expect(currentZoneId(name)).toBe(name);
        expect(sameZone(name, 'Europe/Kyiv')).toBe(false);
        expect(sameZone(name, name)).toBe(true);
    });

    it('categoryEmoji / categoryLabel: General\'s, never a function', () => {
        expect(categoryEmoji(name)).toBe(categoryEmoji('general'));
        expect(categoryLabel(name)).toBe(categoryLabel('general'));
    });

    it('ownerKindName / ownerKindWord / chatEmoji: a group\'s words and the plain emblem', () => {
        expect(ownerKindName(name as YourChatKind)).toBe(ownerKindName('group'));
        expect(ownerKindWord(name as YourChatKind)).toBe(ownerKindWord('group'));
        expect(chatEmoji('group', name)).toBe('👥');
    });

    it('reactionSummary: the reaction is drawn and counted as its own', () => {
        const s = reactionSummary({ reactions: [{ emoji: name, author: 'b' }, { emoji: name, author: 'c' }, { emoji: '👍', author: 'd' }] }, 'b');
        expect(s.emojis).toEqual([name, '👍']);
        expect(Object.prototype.hasOwnProperty.call(s.counts, name)).toBe(true);
        expect(s.counts[name]).toBe(2);
        expect(s.total).toBe(3);
        expect(s.mine).toBe(name);
    });

    it('creditRowText: a level this build has no shape for reads as not known', () => {
        const row = creditRowText(person(name), 'owner');
        const known = creditRowText(person('not_known'), 'owner');
        expect(row.level).toBe('not_known');
        expect(row.riskShape).toBe(known.riskShape);
        expect(row.riskLine).toBe(known.riskLine);
        expect(`${row.risk} ${row.riskShape} ${row.riskLine}`).not.toMatch(LEAKED);
    });
});

describe('the readers still read what they know', () => {
    it('own keys answer as before', () => {
        expect(currentZoneId('Europe/Kiev')).toBe('Europe/Kyiv');
        expect(categoryEmoji('food_produce')).toBe(categoryEmoji('food'));
        expect(chatEmoji('group', 'social')).toBe('🌻');
        expect(creditRowText(person('high'), 'owner').level).toBe('high');
    });
});
