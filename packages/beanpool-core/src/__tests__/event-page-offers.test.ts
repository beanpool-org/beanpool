import { describe, expect, it } from 'vitest';
import { eventPageOffers } from '../event-page-offers.js';

// An event page offers what looks ahead (Going / Interested, Add to calendar, Remind me) only while the event is to come
// (sweep 23 Dec, A16: "This event has ended." sat over an active Going, a calendar button and a reminder). Every case.
describe('eventPageOffers', () => {
    const cases: Array<[string, { ended: boolean; host: boolean; copy: boolean }, { answer: boolean; calendar: boolean; reminder: boolean }]> = [
        ['a member, to come', { ended: false, host: false, copy: false }, { answer: true, calendar: true, reminder: true }],
        ['a member, ended', { ended: true, host: false, copy: false }, { answer: false, calendar: false, reminder: false }],
        ['the host, to come', { ended: false, host: true, copy: false }, { answer: false, calendar: true, reminder: false }],
        ['the host, ended', { ended: true, host: true, copy: false }, { answer: false, calendar: false, reminder: false }],
        ["a member's copy, to come", { ended: false, host: false, copy: true }, { answer: false, calendar: true, reminder: false }],
        ["a member's copy, ended", { ended: true, host: false, copy: true }, { answer: false, calendar: false, reminder: false }],
    ];
    it.each(cases)('%s', (_what, ask, offers) => {
        expect(eventPageOffers(ask)).toEqual(offers);
    });
});
