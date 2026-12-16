/**
 * utils/send-handoff.ts: Send handed over in memory by a tap in the app (Learn's Thank, K8 round 2), taken once, within a
 * minute; and what it opens: the member list's name for the key, or nothing (review of #3243).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { SEND_REQUEST_MS, enterprisePrefill, handOverSend, sendPrefill, takeSendRequest } from '../send-handoff';

const ADA = 'ada'.padEnd(64, '0');
const ME = 'me'.padEnd(64, '0');
const T0 = 1_800_000_000_000;

beforeEach(() => { takeSendRequest(); });

describe('the hand-over', () => {
    it('is taken once: the second read finds nothing', () => {
        handOverSend({ to: ADA, note: 'Thanks' }, T0);
        expect(takeSendRequest(T0 + 10)).toEqual({ to: ADA, note: 'Thanks' });
        expect(takeSendRequest(T0 + 20)).toBeNull();
    });

    it.each([
        ['taken at once', 0, true],
        ['taken at the minute', SEND_REQUEST_MS, true],
        ['taken just after the minute', SEND_REQUEST_MS + 1, false],
        ['a clock that went back', -1, false],
    ] as const)('%s -> %s', (_, after, kept) => {
        handOverSend({ to: ADA, note: 'n' }, T0);
        expect(takeSendRequest(T0 + after) !== null).toBe(kept);
        // Gone either way: a stale request isn't left for a later visit.
        expect(takeSendRequest(T0 + after)).toBeNull();
    });

    it('a newer tap replaces an older one', () => {
        handOverSend({ to: ADA, note: 'first' }, T0);
        handOverSend({ to: ME, note: 'second' }, T0 + 1);
        expect(takeSendRequest(T0 + 2)).toEqual({ to: ME, note: 'second' });
    });
});

describe('what a request opens (sendPrefill)', () => {
    const LIST = [{ publicKey: ADA, callsign: 'Ada' }, { publicKey: ME, callsign: 'Me' }];
    it.each([
        ['a member the list holds', { to: ADA, note: 'n' }, { to: ADA, name: 'Ada', note: 'n' }],
        ['a key the list does not hold', { to: 'f'.repeat(64), note: 'n' }, null],
        ['the member themselves', { to: ME, note: 'n' }, null],
        ['no key', { to: '', note: 'n' }, null],
        ['no request', null, null],
    ] as const)('%s -> %j', (_, request, opens) => {
        expect(sendPrefill(request, LIST, ME)).toEqual(opens);
    });
});

describe('an enterprise\'s page hands over its key (stall slice 3)', () => {
    const STALL = 'c'.repeat(64);
    // The node's read of an enterprise open for trade (GET /api/treasury/:t): what core enterpriseTakesSend reads, by those names.
    const READ = { publicKey: STALL, name: 'Riverside stall', avatar: '/api/members/stall/avatar', status: 'active', paused: false, lifecycle: 'ongoing', goalAmount_c: null };
    it('the flag rides with the key, and no name is handed over', () => {
        handOverSend({ to: STALL, note: '', enterprise: true }, T0);
        expect(takeSendRequest(T0 + 1)).toEqual({ to: STALL, note: '', enterprise: true });
        // A member's request carries no flag.
        handOverSend({ to: ADA, note: 'n' }, T0);
        expect(takeSendRequest(T0 + 1)).toStrictEqual({ to: ADA, note: 'n' });
    });
    it('the member list never names an enterprise\'s request', () => {
        expect(sendPrefill({ to: ADA, note: '', enterprise: true }, [{ publicKey: ADA, callsign: 'Ada' }], ME)).toBeNull();
    });
    it.each([
        ['the node\'s read of that key', { to: STALL, note: '', enterprise: true }, READ, { to: STALL, name: 'Riverside stall', note: '', avatarUrl: '/api/members/stall/avatar', enterprise: true }],
        ['a read of another key', { to: STALL, note: '', enterprise: true }, { ...READ, publicKey: ADA }, null],
        // Only an enterprise open for trade (Marty, 3 Dec 2026: "active enterprises only"; the node refuses the rest).
        ['a wound-up enterprise', { to: STALL, note: '', enterprise: true }, { ...READ, status: 'completed' }, null],
        ['an enterprise winding up', { to: STALL, note: '', enterprise: true }, { ...READ, status: 'winding_up' }, null],
        ['a paused enterprise', { to: STALL, note: '', enterprise: true }, { ...READ, paused: true }, null],
        ['a project', { to: STALL, note: '', enterprise: true }, { ...READ, lifecycle: 'bounded', goalAmount_c: 50_000 }, null],
        ['no read', { to: STALL, note: '', enterprise: true }, null, null],
        ['a member\'s request', { to: STALL, note: '' }, READ, null],
        ['the member themselves', { to: ME, note: '', enterprise: true }, { ...READ, publicKey: ME }, null],
    ] as const)('enterprisePrefill: %s -> %j', (_, request, read, opens) => {
        // Red if the form could open on a name the node did not give for that key, or on an enterprise it would refuse.
        expect(enterprisePrefill(request, read, ME)).toEqual(opens);
    });
});
