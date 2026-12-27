import { describe, expect, it } from 'vitest';
import { groupKindLine, keeperWords, windingUpLine } from '../group-words.js';

describe('keeperWords (pick 8)', () => {
    it('a project has a leader and collaborators', () => {
        const w = keeperWords('bounded');
        expect([w.Kind, w.Lead, w.Keeper, w.Keepers, w.lead, w.keeper]).toEqual(['Project', 'Leader', 'Collaborator', 'Collaborators', 'leader', 'collaborator']);
    });
    it('an enterprise has a lead keeper and keepers, also when the lifecycle is missing', () => {
        for (const l of ['ongoing', null, undefined]) {
            const w = keeperWords(l);
            expect([w.Kind, w.Lead, w.Keeper, w.Keepers]).toEqual(['Enterprise', 'Lead keeper', 'Keeper', 'Keepers']);
        }
    });
    it('never shows the stored words', () => {
        for (const l of ['bounded', 'ongoing']) {
            const all = JSON.stringify(keeperWords(l)) + groupKindLine(l);
            expect(all).not.toMatch(/treasur|bounded|ongoing/i);
        }
    });
});

describe('windingUpLine: who started a wind-up, as far as the page knows', () => {
    const ROSA = { publicKey: 'rosa', callsign: 'Rosa' };
    const NAMELESS = { publicKey: 'kee', callsign: null };
    it.each([
        ['a keeper on the list', 'ongoing', 'rosa', [ROSA], 'Winding up (3 days left · started by Rosa)'],
        ['a keeper on the list, its key under the older name', 'ongoing', 'rosa', [{ memberPubkey: 'rosa', callsign: 'Rosa' }], 'Winding up (3 days left · started by Rosa)'],
        ['a keeper on the list with no name', 'ongoing', 'kee', [ROSA, NAMELESS], 'Winding up (3 days left · started by a keeper)'],
        ['a collaborator on the list', 'bounded', 'rosa', [ROSA], 'Winding up (3 days left · started by Rosa)'],
        ['a collaborator on the list with no name', 'bounded', 'kee', [ROSA, NAMELESS], 'Winding up (3 days left · started by a collaborator)'],
        ['an admin who keeps nothing here', 'ongoing', 'admin', [ROSA, NAMELESS], 'Winding up (3 days left)'],
        ['an admin who keeps nothing here, a project', 'bounded', 'admin', [ROSA, NAMELESS], 'Winding up (3 days left)'],
        ['someone, and no keepers list sent', 'ongoing', 'admin', undefined, 'Winding up (3 days left)'],
        ['no starter sent', 'ongoing', null, [ROSA, { callsign: 'No key' }], 'Winding up (3 days left · started by a keeper)'],
        ['no starter sent, a project', 'bounded', undefined, [ROSA], 'Winding up (3 days left · started by a collaborator)'],
    ] as const)('%s', (_who, lifecycle, windUpInitiatedBy, keepers, want) => {
        expect(windingUpLine(3, { lifecycle, windUpInitiatedBy, keepers })).toBe(want);
    });
    it('one day left', () => expect(windingUpLine(1, { windUpInitiatedBy: 'admin', keepers: [] })).toBe('Winding up (1 day left)'));
});
