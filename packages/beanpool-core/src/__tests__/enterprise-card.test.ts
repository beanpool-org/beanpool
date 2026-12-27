/**
 * The one card (design §4.3): the badges and lines both apps draw, in order. A table over the states an enterprise can be
 * in (zero, owed, owing, funded, paused), then the list's order, the empty card and the count of open polls.
 */
import { describe, expect, it } from 'vitest';
import { commonsFindEmpty, enterpriseCardView, enterpriseRowLine, openPollCount, pollsOpenLine, sortCommonsEnterprises, type EnterpriseCardInput } from '../enterprise-card.js';
import { beans } from '../hundredths.js';

const NOW = Date.parse('2026-12-27T09:00:00.000Z');
const base: EnterpriseCardInput = { balance_c: 0, liveOffers: 2, lifecycle: 'ongoing', status: 'active', keepers: [{}, {}], purpose: 'Eggs from the shared flock' };

const drawn = (e: EnterpriseCardInput) => {
    const view = enterpriseCardView(e, NOW);
    return {
        badges: view.badges.map(b => b.text),
        lines: view.lines.map(l => `${l.id}: ${l.label ? `${l.label} ` : ''}${l.text}`),
    };
};

describe('enterpriseCardView: what an enterprise\'s card says', () => {
    it.each<[string, EnterpriseCardInput, string[], string[]]>([
        ['zero: nothing is said about Beans', base,
            ['🏛️ ENTERPRISE'],
            ['meta: 2 live offers · 2 keepers', 'purpose: Eggs from the shared flock']],
        ['owed to them', { ...base, balance_c: beans(5) },
            ['🏛️ ENTERPRISE'],
            ['meta: 2 live offers · 2 keepers', 'purpose: Eggs from the shared flock', 'owe: We owe them 5 Beans of work', 'balance: Balance +5 Beans']],
        ['they owe, one Bean', { ...base, balance_c: -beans(1), keepers: [], liveOffers: 1, purpose: null },
            ['🏛️ ENTERPRISE'],
            ['meta: 1 live offer', 'purpose: No stated purpose yet.', 'owe: They owe us 1 Bean of work', 'balance: Balance −1 Bean', 'deficit: in deficit (keepers eat last)']],
        ['funded', { ...base, lifecycle: 'bounded', goalAmount_c: beans(100), currentAmount_c: beans(100), status: 'completed', earnedSurplus_c: beans(3), keepers: [] },
            ['CLOSED', '🎉 FUNDED'],
            ['meta: Completed · Closed', 'purpose: Eggs from the shared flock', 'surplus: Earned Surplus: 3 Beans', 'raised: 100 raised of 100 Beans']],
        ['paused: the state takes the kind\'s place', { ...base, paused: true },
            ['⏸️ PAUSED'],
            ['meta: Paused for season · 2 keepers', 'purpose: Eggs from the shared flock']],
        ['a project still raising', { ...base, lifecycle: 'bounded', goalAmount_c: beans(500), currentAmount_c: beans(200), deadlineAt: new Date(NOW + 3 * 86400000).toISOString(), keepers: [] },
            ['🌱 PROJECT'],
            ['meta: 2 live offers', 'purpose: Eggs from the shared flock', 'raised: 200 raised of 500 Beans', 'deadline: 3 days left', 'pledge: Pledge Beans']],
        ['winding up', { ...base, status: 'winding_up', paused: true, keepers: [] },
            ['⏳ WINDING UP'],
            ['meta: Winding up', 'purpose: Eggs from the shared flock']],
    ])('%s', (_name, input, badges, lines) => {
        expect(drawn(input)).toEqual({ badges, lines });
    });

    it('a balance that is not a figure reads as a dash, never as nothing', () => {
        expect(drawn({ ...base, balance_c: null }).lines).toContain('balance: Balance —');
    });

    it('the bar is raised over goal, at most full; none without a goal', () => {
        expect(enterpriseCardView({ ...base, goalAmount_c: beans(500), currentAmount_c: beans(200) }, NOW).progress).toBe(40);
        expect(enterpriseCardView({ ...base, goalAmount_c: beans(5), currentAmount_c: beans(9) }, NOW).progress).toBe(100);
        expect(enterpriseCardView(base, NOW).progress).toBeNull();
    });
});

describe('enterpriseRowLine: the line under a kept enterprise in "Yours"', () => {
    it.each<[string, EnterpriseCardInput, string]>([
        ['zero', base, '2 live offers'],
        ['owed', { ...base, balance_c: beans(5) }, 'Balance +5 Beans · 2 live offers'],
        ['owing', { ...base, balance_c: -beans(5) }, 'Balance −5 Beans · 2 live offers'],
        ['a project with no goal, nothing owed', { ...base, lifecycle: 'bounded' }, '2 live offers'],
        ['project', { ...base, goalAmount_c: beans(500), currentAmount_c: beans(200), deadlineAt: new Date(NOW).toISOString() }, '200 raised of 500 Beans · Ends today'],
    ])('%s', (_name, input, line) => {
        expect(enterpriseRowLine(input, NOW)).toBe(line);
    });
});

describe('the list, its empty card, and the door to polls', () => {
    it('projects first, then the most live offers; ties keep the order sent', () => {
        const list = [
            { id: 'quiet', liveOffers: 0 }, { id: 'busy', liveOffers: 4 }, { id: 'small project', lifecycle: 'bounded', liveOffers: 0 },
            { id: 'quiet too', liveOffers: 0 }, { id: 'goal', goalAmount_c: 100, liveOffers: 1 },
        ];
        expect(sortCommonsEnterprises(list).map(e => e.id)).toEqual(['goal', 'small project', 'busy', 'quiet', 'quiet too']);
    });

    it('one empty card for the chip picked; chat groups\' where there are no enterprises', () => {
        expect(commonsFindEmpty('all', true)).toMatchObject({ title: 'No others yet', action: null });
        expect(commonsFindEmpty('projects', true).action).toBe('project');
        expect(commonsFindEmpty('enterprises', true).action).toBe('enterprise');
        expect(commonsFindEmpty('chat', true).action).toBe('group');
        expect(commonsFindEmpty('all', false).action).toBe('group');
    });

    it('counts the polls still open', () => {
        const poll = (status: string, ms: number) => ({ type: 'poll', status, pollClosesAt: new Date(NOW + ms).toISOString() });
        expect(openPollCount([poll('active', 1000), poll('active', -1000), poll('completed', 1000), { type: 'offer', status: 'active' }], NOW)).toBe(1);
        expect(pollsOpenLine(2)).toBe('Polls open: 2');
        expect(pollsOpenLine(100, true)).toBe('Polls open: 100+');
    });
});
