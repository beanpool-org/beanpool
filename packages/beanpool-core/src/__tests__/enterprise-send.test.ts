/**
 * "Send Beans" on an enterprise's page, core (DESIGN-stall-consignment-fable.md §6 slice 3; Marty, 26 Nov 2026, question 3):
 * who is offered it, and the recipient as the node's read names it. Which enterprises: those open for trade only (Marty,
 * 3 Dec 2026: "active enterprises only"). Both apps draw exactly these, and the node refuses a member's send by the same rule
 * (apps/server/src/test-enterprise-take-up.ts §16). Each check names the change that turns it red.
 */
import { describe, expect, it } from 'vitest';
import {
    enterpriseSendOffered, enterpriseSendRecipient, enterpriseSendRefusal, enterpriseTakesSend, type EnterpriseSendReader,
} from '../enterprise-send';

const STALL = 'a'.repeat(64);
const KIM = 'b'.repeat(64);
/** The node's read of an open enterprise, as GET /api/treasury/:t gives it (routes/treasury.ts): the fields the rule reads. */
const OPEN_READ = { publicKey: STALL, status: 'active', paused: false, lifecycle: 'ongoing', goalAmount_c: null };
const member: EnterpriseSendReader = { signedIn: true, memberView: true, beansLive: true, sample: false, enterprise: OPEN_READ, me: KIM };

/**
 * Every status an enterprise's row can hold. members.status has no CHECK in schema.sql, so these are the values the node
 * writes on an enterprise's row, measured 3 Dec 2026: 'active' (createTreasury, createCrowdfundProject), 'proposed' (a Commons
 * project proposal), 'funded' and 'rejected' (Commons projects), 'winding_up' and 'completed' (initiateWindUp,
 * finaliseWindUp), 'suspended' (member wizards), 'disabled', 'pruned' (a cancelled project) and 'deleted'; and 'pending' and
 * 'cancelled' (named in the decision, never written), a status nobody has written yet, none and null. Winding up is a status
 * in the node's read, not a flag of its own, so this axis covers it.
 */
const STATUSES: unknown[] = [
    'active', 'proposed', 'funded', 'rejected', 'winding_up', 'completed', 'suspended', 'disabled', 'pruned', 'deleted',
    'pending', 'cancelled', 'some_new_status', undefined, null,
];
/** `paused` as the node gives it (a boolean), and what a read that is not the node's might carry. */
const PAUSED: unknown[] = [false, true, undefined, null, 0, 1];
/** A project is lifecycle 'bounded' (createTreasury makes one bounded when it has a goal or an end date). */
const LIFECYCLES: unknown[] = ['ongoing', 'bounded', undefined, null, 'something_else'];
const GOALS: unknown[] = [null, undefined, 500_000, 0];

const table = STATUSES.flatMap(status => PAUSED.flatMap(paused => LIFECYCLES.flatMap(lifecycle => GOALS.map(goalAmount_c => ({
    status, paused, lifecycle, goalAmount_c,
})))));
const label = (e: Record<string, unknown>) => JSON.stringify(e, (_k, v) => (v === undefined ? '(none)' : v));

describe('which enterprises take a member\'s send (Marty, 3 Dec 2026: "active enterprises only")', () => {
    it(`exactly one of ${table.length} reads is open for trade: active, not paused, ongoing, no goal`, () => {
        const open = table.filter(e => enterpriseTakesSend(e));
        // Red if any other status, a paused one, a project, or a read missing a field is taken as open; or the open one isn't.
        expect(open).toEqual([{ status: 'active', paused: false, lifecycle: 'ongoing', goalAmount_c: null }]);
        expect(table.length).toBe(STATUSES.length * PAUSED.length * LIFECYCLES.length * GOALS.length);
    });

    it(`every one of the ${table.length} reads: the page, the Send form and the node's words read it alike`, () => {
        const wrong: string[] = [];
        for (const e of table) {
            const takes = enterpriseTakesSend(e);
            const why = enterpriseSendRefusal(e);
            const project = e.lifecycle === 'bounded' || typeof e.goalAmount_c === 'number';
            const otherwiseOpen = e.status === 'active' && e.paused === false;
            // One rule: taken exactly when there is no refusal; a project's words only for a project otherwise open.
            if (takes !== (why === null)) wrong.push(`${label(e)}: takes ${takes} but refusal ${why}`);
            if (why !== (takes ? null : otherwiseOpen && project ? 'project' : 'not_open')) wrong.push(`${label(e)}: refusal ${why}`);
            // The button and the recipient draw the same rule: red if either keeps its own list (as the wound-up one did).
            if (enterpriseSendOffered({ ...member, enterprise: { publicKey: STALL, ...e } }) !== takes) wrong.push(`${label(e)}: button`);
            const named = enterpriseSendRecipient(STALL, { publicKey: STALL, name: 'Riverside stall', ...e });
            if ((named?.name ?? null) !== (takes ? 'Riverside stall' : null)) wrong.push(`${label(e)}: recipient`);
        }
        expect(wrong).toEqual([]);
    });

    it('the node\'s real reads, whole: paused, winding up, wound up, a project, a project proposed', () => {
        const rows: Array<[string, Record<string, unknown>, ReturnType<typeof enterpriseSendRefusal>]> = [
            ['an open enterprise', OPEN_READ, null],
            // The node keeps a paused enterprise's status 'active' and sets `paused` (routes/treasury.ts detail).
            ['a paused enterprise', { ...OPEN_READ, paused: true, pausedAt: '2026-11-30T00:00:00.000Z' }, 'not_open'],
            ['an enterprise winding up', { ...OPEN_READ, status: 'winding_up', windUpInitiatedAt: '2026-12-01T00:00:00.000Z' }, 'not_open'],
            ['a wound-up enterprise', { ...OPEN_READ, status: 'completed', windUpFinalisedAt: '2026-12-02T00:00:00.000Z' }, 'not_open'],
            ['a project with a goal', { ...OPEN_READ, lifecycle: 'bounded', goalAmount_c: 50_000, deadlineAt: '2027-01-01T00:00:00.000Z' }, 'project'],
            ['a project with only an end date', { ...OPEN_READ, lifecycle: 'bounded', deadlineAt: '2027-01-01T00:00:00.000Z' }, 'project'],
            ['a Commons project still proposed', { ...OPEN_READ, status: 'proposed', lifecycle: 'bounded', goalAmount_c: 50_000 }, 'not_open'],
            ['a paused project', { ...OPEN_READ, paused: true, lifecycle: 'bounded', goalAmount_c: 50_000 }, 'not_open'],
        ];
        for (const [what, read, why] of rows) {
            expect([what, enterpriseSendRefusal(read)]).toEqual([what, why]);
            expect([what, enterpriseSendOffered({ ...member, enterprise: read })]).toEqual([what, why === null]);
        }
        expect(enterpriseSendRefusal(null)).toBe('not_open');
        expect(enterpriseSendRefusal(undefined)).toBe('not_open');
    });
});

describe('who is offered "Send Beans" on an enterprise\'s page', () => {
    const rows: Array<[string, Partial<EnterpriseSendReader>, boolean]> = [
        ['a signed-in member, Beans live, an enterprise open for trade', {}, true],
        ['a guest: no key', { signedIn: false }, false],
        ['a visitor: the node gave a visitor\'s page', { memberView: false }, false],
        ['Beans off, or the worldwide preview', { beansLive: false }, false],
        ['Example Valley\'s sample enterprise', { sample: true }, false],
        ['before the node\'s read is in', { enterprise: null }, false],
        ['a read with no key', { enterprise: { ...OPEN_READ, publicKey: undefined } }, false],
        ['the reader\'s own key (never a send to oneself)', { enterprise: { ...OPEN_READ, publicKey: KIM } }, false],
    ];
    it.each(rows)('%s', (_label, over, want) => {
        // Red if a rule here is dropped or turned: a guest, a visitor or Beans off shown a button the node refuses or forbids.
        expect(enterpriseSendOffered({ ...member, ...over })).toBe(want);
    });
});

describe('the recipient as the Send form names an enterprise', () => {
    it('its name and logo, from the node\'s read of it, by its key', () => {
        expect(enterpriseSendRecipient(STALL, { ...OPEN_READ, name: 'Riverside stall', avatar: '/api/members/x/avatar' }))
            .toEqual({ publicKey: STALL, name: 'Riverside stall', avatarUrl: '/api/members/x/avatar' });
        expect(enterpriseSendRecipient(STALL, { ...OPEN_READ, callsign: 'Riverside stall' }))
            .toEqual({ publicKey: STALL, name: 'Riverside stall', avatarUrl: null });
    });
    it('nobody for a read of another key, one not open for trade, no read, or no name', () => {
        // Red if the form could name a recipient the node did not name under that key, or one it would refuse.
        expect(enterpriseSendRecipient(STALL, { ...OPEN_READ, publicKey: KIM, name: 'Someone else' })).toBeNull();
        expect(enterpriseSendRecipient(STALL, { ...OPEN_READ, name: 'Riverside stall', status: 'completed' })).toBeNull();
        expect(enterpriseSendRecipient(STALL, { ...OPEN_READ, name: 'Riverside stall', paused: true })).toBeNull();
        expect(enterpriseSendRecipient(STALL, { ...OPEN_READ, name: 'Riverside stall', lifecycle: 'bounded' })).toBeNull();
        expect(enterpriseSendRecipient(STALL, null)).toBeNull();
        expect(enterpriseSendRecipient(STALL, { ...OPEN_READ, name: '  ' })).toBeNull();
    });
});
