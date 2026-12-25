/**
 * The owed phone walk of 25 Dec 2026 ('Also seen' 12 and 14), the parts both apps read from core.
 *
 * - 14: every gift sentence counts its Beans: "1 Bean" (and "is", "it's") for one, "Beans" for anything else, 1.50 included,
 *   for one, two and three or more names ("Pip gave you 1 Beans of credit" on the web's Home).
 * - 12: a message request of the member's own with no line in it (cancelled, or never written in) is no chat-list row.
 */
import { describe, expect, it } from 'vitest';
import { giftHeadline, giftTakenDownLine, giftWaitingLine, giftWaitingTitle, giftYoursLine, type GiftFacts } from '../gift-words.js';
import { isOwnEmptyRequest } from '../dm-requests.js';

const gift = (amount_c: number, people: string[], community = false): GiftFacts => ({
    amount_c, open: false, from: people.map((name) => ({ pubkey: null, name })), community, latestAt: null, openedAt: null, again: false,
});

describe('14: gift sentences say Bean for one and Beans for the rest', () => {
    // amount, givers, what each sentence must say
    const cases: Array<[number, string[], { headline: string; title: string; line: string; yours: string }]> = [
        [100, ['Pip'], {
            headline: 'Pip gave you 1 Bean of credit',
            title: 'Your 1 Bean from Pip is waiting',
            line: "Your 1 Bean from Pip is waiting. Share one thing you could offer, and it's yours to use.",
            yours: 'Your 1 Bean from Pip is yours to use.',
        }],
        [100, ['Pip', 'Wren'], {
            headline: 'Pip and Wren gave you 1 Bean of credit',
            title: 'Your 1 Bean from Pip and Wren is waiting',
            line: "Your 1 Bean from Pip and Wren is waiting. Share one thing you could offer, and it's yours to use.",
            yours: 'Your 1 Bean from Pip and Wren is yours to use.',
        }],
        [100, ['Pip', 'Wren', 'Kit'], {
            headline: 'Pip and 2 others gave you 1 Bean of credit',
            title: 'Your 1 Bean from Pip and 2 others is waiting',
            line: "Your 1 Bean from Pip and 2 others is waiting. Share one thing you could offer, and it's yours to use.",
            yours: 'Your 1 Bean from Pip and 2 others is yours to use.',
        }],
        [150, ['Pip'], {
            headline: 'Pip gave you 1.50 Beans of credit',
            title: 'Your 1.50 Beans from Pip are waiting',
            line: "Your 1.50 Beans from Pip are waiting. Share one thing you could offer, and they're yours to use.",
            yours: 'Your 1.50 Beans from Pip are yours to use.',
        }],
        [200, ['Pip', 'Wren'], {
            headline: 'Pip and Wren gave you 2 Beans of credit',
            title: 'Your 2 Beans from Pip and Wren are waiting',
            line: "Your 2 Beans from Pip and Wren are waiting. Share one thing you could offer, and they're yours to use.",
            yours: 'Your 2 Beans from Pip and Wren are yours to use.',
        }],
        [10000, ['Pip', 'Wren', 'Kit'], {
            headline: 'Pip and 2 others gave you 100 Beans of credit',
            title: 'Your 100 Beans from Pip and 2 others are waiting',
            line: "Your 100 Beans from Pip and 2 others are waiting. Share one thing you could offer, and they're yours to use.",
            yours: 'Your 100 Beans from Pip and 2 others are yours to use.',
        }],
    ];
    it.each(cases)('%i hundredths from %j', (amount, people, want) => {
        const g = gift(amount, people);
        expect(giftHeadline(g, 'Riverside')).toBe(want.headline);
        expect(giftWaitingTitle(g, 'Riverside')).toBe(want.title);
        expect(giftWaitingLine(g, 'Riverside')).toBe(want.line);
        expect(giftYoursLine(g, 'Riverside')).toBe(want.yours);
    });

    it('the community alone, as the one name', () => {
        expect(giftHeadline(gift(100, [], true), 'Riverside')).toBe('Riverside gave you 1 Bean of credit');
    });

    it.each([
        [100, "Your offer was taken down, so your 1 Bean is waiting again. Share one thing you could offer, and it's yours to use."],
        [250, "Your offer was taken down, so your 2.50 Beans are waiting again. Share one thing you could offer, and they're yours to use."],
    ])('taken down, %i hundredths', (amount, want) => {
        expect(giftTakenDownLine({ amount_c: amount })).toBe(want);
    });
});

describe("12: a request of the member's own with no line in it is no row", () => {
    const me = 'me-key';
    const pending = (from: string, state = 'pending') => ({ state, from, at: '2026-12-24T00:00:00Z', nextLineIsRequest: true });
    const cases: Array<[string, unknown, boolean, boolean]> = [
        ['mine, cancelled (pending, no line): the walk', pending(me), false, true],
        ['mine, as the phone stores it (JSON text)', JSON.stringify(pending(me)), false, true],
        ['mine, opened and never written in', pending(me), false, true],
        ['mine, expired, no line', pending(me, 'expired'), false, true],
        ['mine, waiting with my line in it', pending(me), true, false],
        ['mine, accepted, no line yet', pending(me, 'accepted'), false, false],
        ["someone else's request to me", pending('them'), false, false],
        ['no request (requests off, or an ordinary chat)', null, false, false],
        ['unreadable JSON text', '{not json', false, false],
        ['a request with no opener named', { state: 'pending' }, false, false],
    ];
    it.each(cases)('%s', (_name, request, hasLine, out) => {
        expect(isOwnEmptyRequest(request, me, hasLine)).toBe(out);
    });
});
