import { describe, it, expect } from 'vitest';
import {
    beansFigure, beansHeld, wageNoteWords, payOutSplit, payOutFeeWords, checkPayOutAmount, scopedEffectsFor, scopedEffectLabel, rollChoices,
    scopedEffectWords, scopedTallyWords, scopedOutcomeWords, scopedClosesWords, type RollPerson,
} from '../scoped-decision';
import { setLanguage } from '../words';

const roll: RollPerson[] = [
    { pubkey: 'ann', name: 'Ann', role: 'lead' }, { pubkey: 'bob', name: 'Bob', role: 'keeper' }, { pubkey: 'cat', name: 'Cat', role: 'keeper' },
];
const tally = { voted: 2, roll: 4, quorumRequired: 3, thresholdRequired: 0.6 };

describe("an enterprise's keepers' vote, as the apps show it", () => {
    it('while open: turnout only, never Yes or No', () => {
        const w = scopedTallyWords({ status: 'open', tally: { ...tally, yes: 2, no: 0 } });
        expect(w).toBe('2 of 4 have voted. 3 must vote. Yes and No show when it closes.');
        expect(w).not.toMatch(/Yes \d|No \d/);
    });

    it('once closed: the split', () => {
        expect(scopedTallyWords({ status: 'executed', tally: { ...tally, voted: 3, yes: 2, no: 1 } })).toBe('Yes 2 · No 1. 3 of 4 voted.');
        expect(scopedOutcomeWords({ status: 'executed' })).toBe('Passed and carried out');
        expect(scopedOutcomeWords({ status: 'execution_void', executionReason: 'The enterprise is winding up' })).toBe('Passed, but there was nothing to do: The enterprise is winding up');
        expect(scopedOutcomeWords({ status: 'failed' })).toBe('Did not pass');
    });

    it('the pay-out carries the 1.5% fee, out of the amount, in whole hundredths (truncated: the recipient keeps the rest)', () => {
        expect(payOutSplit(4000)).toEqual({ receives: 3940, fee: 60 });
        expect(payOutSplit(100)).toEqual({ receives: 99, fee: 1 });
        expect(payOutFeeWords(4000, 'Ali')).toBe('Ali receives 39.40 Beans. The 1.5% market fee (0.60 Beans) goes to the Commons.');
        expect(payOutFeeWords(4000, 'Ali')).not.toMatch(/Ʀ/);
        expect(beansFigure(1250)).toBe('12.50');
        expect(beansFigure(300)).toBe('3');
    });

    it('the amount: above 0, cents at most, no more than the enterprise holds', () => {
        expect(checkPayOutAmount('40', 12000)).toEqual({ amount: 4000 });
        expect(checkPayOutAmount('12.50', 12000)).toEqual({ amount: 1250 });
        expect(checkPayOutAmount('120', 12000)).toEqual({ amount: 12000 });
        expect(checkPayOutAmount('120.01', 12000)).toHaveProperty('error');
        expect(checkPayOutAmount('0', 12000)).toHaveProperty('error');
        expect(checkPayOutAmount('-5', 12000)).toHaveProperty('error');
        expect(checkPayOutAmount('1.005', 12000)).toHaveProperty('error');
        expect(checkPayOutAmount('abc', 12000)).toHaveProperty('error');
        expect(checkPayOutAmount('5', -1000)).toHaveProperty('error');
        // Could be a thousand or one (#2202): refused, in words that say why.
        expect(checkPayOutAmount('1,000', 200000)).toEqual({ error: 'Type the amount without thousands separators, like 1000.5.' });
    });

    it("the amount in the member's language (#2202): fr \"12,5\" is 12.5", () => {
        setLanguage('fr');
        try {
            expect(checkPayOutAmount('12,5', 12000)).toEqual({ amount: 1250 });
            expect(checkPayOutAmount('12.5', 12000)).toEqual({ amount: 1250 });
            expect(checkPayOutAmount('1.000', 2000)).toHaveProperty('error');
        } finally {
            setLanguage('en');
        }
    });

    it('what it holds, never below 0, as the node counts what it can pay (review opus-1767 N8)', () => {
        expect(beansHeld(11231)).toBe('112.31');
        expect(beansHeld(33)).toBe('0.33');
        expect(beansHeld(4000)).toBe('40');
        expect(beansHeld(3999)).toBe('39.99');
        expect(beansHeld(-500)).toBe('0');
        expect(checkPayOutAmount('113', 11231)).toEqual({ error: "The enterprise holds 112.31 Beans, so it can't pay more than that." });
        expect(checkPayOutAmount('112.32', 11231)).toEqual({ error: "The enterprise holds 112.31 Beans, so it can't pay more than that." });
        expect(checkPayOutAmount('112.31', 11231)).toEqual({ amount: 11231 });
    });

    it("a keeper's pay-out is a wage: capped at what it has earned above its costs, in the node's words (review opus-1767 N5)", () => {
        const wage = "Paying a keeper is a wage, and a wage comes only out of what the enterprise has earned above its costs (its earned surplus): 10 Beans now.";
        expect(checkPayOutAmount('50', 10000, 1000)).toEqual({ error: wage });
        expect(checkPayOutAmount('10.01', 10000, 1000)).toEqual({ error: wage });
        expect(checkPayOutAmount('10', 10000, 1000)).toEqual({ amount: 1000 });
        // Held is the lower cap: its words.
        expect(checkPayOutAmount('50', 4000, 10000)).toEqual({ error: "The enterprise holds 40 Beans, so it can't pay more than that." });
        expect(checkPayOutAmount('5', 10000, -300)).toEqual({ error: wage.replace('10 Beans', '0 Beans') });
        // Surplus not known: the node checks it.
        expect(checkPayOutAmount('50', 10000, null)).toEqual({ amount: 5000 });
        expect(checkPayOutAmount('50', 10000)).toEqual({ amount: 5000 });
        expect(wageNoteWords(1234, 'ongoing')).toBe('Paying a keeper is a wage: only out of what the enterprise has earned above its costs, 12.34 Beans now.');
        expect(wageNoteWords(null, 'bounded')).toBe('Paying a keeper is a wage: only out of what the project has earned.');
    });

    it("a project's collaborators can't vote the leader out; an enterprise's keepers can choose a new lead", () => {
        expect(scopedEffectsFor('bounded')).toEqual(['pay_out', 'remove_keeper']);
        expect(scopedEffectsFor('ongoing')).toEqual(['pay_out', 'remove_keeper', 'replace_lead']);
        expect(scopedEffectLabel('remove_keeper', 'bounded')).toBe('Remove a collaborator');
        expect(scopedEffectLabel('remove_keeper', 'ongoing')).toBe('Remove a keeper');
    });

    it('the pickers come from the roll: never yourself as the one paid or removed, never the lead to remove or as the new lead', () => {
        expect(rollChoices('pay_out', roll, 'bob').map(p => p.pubkey)).toEqual(['ann', 'cat']);
        // The node refuses a vote to remove yourself ("To leave, step down instead."), so the picker never offers it.
        expect(rollChoices('remove_keeper', roll, 'bob').map(p => p.pubkey)).toEqual(['cat']);
        expect(rollChoices('replace_lead', roll, 'ann').map(p => p.pubkey)).toEqual(['bob', 'cat']);
        // A keeper may propose themselves as the new lead: the node allows it, and the keepers vote on it.
        expect(rollChoices('replace_lead', roll, 'bob').map(p => p.pubkey)).toEqual(['bob', 'cat']);
    });

    it('what it does, in one line', () => {
        const nameOf = (pk: string) => roll.find(p => p.pubkey === pk)?.name ?? 'a member';
        expect(scopedEffectWords({ effect: 'pay_out', subject: 'cat', params: { amount_c: 4000 } }, nameOf)).toBe('Pay 40 Beans to Cat');
        expect(scopedEffectWords({ effect: 'remove_keeper', subject: 'bob', params: null }, nameOf, 'bounded')).toBe('Remove Bob as a collaborator');
        expect(scopedEffectWords({ effect: 'replace_lead', subject: 'bob', params: null }, nameOf)).toBe('Make Bob the lead keeper');
        expect(scopedEffectWords({ effect: 'replace_lead', subject: 'bob', params: null }, nameOf, 'bounded')).toBe('Make Bob the leader');
    });

    it('when it closes', () => {
        const now = Date.parse('2026-10-11T00:00:00Z');
        expect(scopedClosesWords('2026-10-14T00:00:00Z', now)).toBe('closes in 3 days');
        expect(scopedClosesWords('2026-10-11T05:30:00Z', now)).toBe('closes in 5 hours');
        expect(scopedClosesWords('2026-10-11T00:20:00Z', now)).toBe('closes within the hour');
    });
});
