/**
 * "Send Beans" on an enterprise's page, core (DESIGN-stall-consignment-fable.md §6 slice 3; Marty, 26 Nov 2026, question 3):
 * who is offered it, and the recipient as the node's read names it. Both apps draw exactly these. Each check names the change
 * that turns it red.
 */
import { describe, expect, it } from 'vitest';
import { ENTERPRISE_WOUND_UP, enterpriseSendOffered, enterpriseSendRecipient, type EnterpriseSendReader } from '../enterprise-send';

const STALL = 'a'.repeat(64);
const KIM = 'b'.repeat(64);
const member: EnterpriseSendReader = { signedIn: true, memberView: true, beansLive: true, sample: false, enterprise: { publicKey: STALL, status: 'active' }, me: KIM };
// The node's read of a paused enterprise, whole: its status stays 'active' and `paused` is set (routes/treasury.ts detail).
const PAUSED_READ = { publicKey: STALL, status: 'active', paused: true, pausedAt: '2026-11-30T00:00:00.000Z' };

describe('who is offered "Send Beans" on an enterprise\'s page', () => {
    const rows: Array<[string, Partial<EnterpriseSendReader>, boolean]> = [
        ['a signed-in member, Beans live, an active enterprise', {}, true],
        ['a paused enterprise (the node takes the send)', { enterprise: PAUSED_READ }, true],
        ['an enterprise winding up (the node takes the send)', { enterprise: { publicKey: STALL, status: 'winding_up' } }, true],
        ['a wound-up enterprise (the node refuses the send)', { enterprise: { publicKey: STALL, status: ENTERPRISE_WOUND_UP } }, false],
        ['a guest: no key', { signedIn: false }, false],
        ['a visitor: the node gave a visitor\'s page', { memberView: false }, false],
        ['Beans off, or the worldwide preview', { beansLive: false }, false],
        ['Example Valley\'s sample enterprise', { sample: true }, false],
        ['before the node\'s read is in', { enterprise: null }, false],
        ['a read with no key', { enterprise: { status: 'active' } }, false],
        ['the reader\'s own key (never a send to oneself)', { enterprise: { publicKey: KIM, status: 'active' } }, false],
    ];
    it.each(rows)('%s', (_label, over, want) => {
        // Red if a rule here is dropped or turned: a guest, a visitor or Beans off shown a button the node refuses or forbids.
        expect(enterpriseSendOffered({ ...member, ...over })).toBe(want);
    });
});

describe('the recipient as the Send form names an enterprise', () => {
    it('its name and logo, from the node\'s read of it, by its key', () => {
        expect(enterpriseSendRecipient(STALL, { publicKey: STALL, name: 'Riverside stall', avatar: '/api/members/x/avatar', status: 'active' }))
            .toEqual({ publicKey: STALL, name: 'Riverside stall', avatarUrl: '/api/members/x/avatar' });
        expect(enterpriseSendRecipient(STALL, { publicKey: STALL, callsign: 'Riverside stall', status: 'active' }))
            .toEqual({ publicKey: STALL, name: 'Riverside stall', avatarUrl: null });
    });
    it('nobody for a read of another key, a wound-up enterprise, no read, or no name', () => {
        // Red if the form could name a recipient the node did not name under that key, or one it would refuse.
        expect(enterpriseSendRecipient(STALL, { publicKey: KIM, name: 'Someone else', status: 'active' })).toBeNull();
        expect(enterpriseSendRecipient(STALL, { publicKey: STALL, name: 'Riverside stall', status: ENTERPRISE_WOUND_UP })).toBeNull();
        expect(enterpriseSendRecipient(STALL, null)).toBeNull();
        expect(enterpriseSendRecipient(STALL, { publicKey: STALL, name: '  ', status: 'active' })).toBeNull();
    });
});
