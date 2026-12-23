/**
 * The tabs a node hides (features.ts hiddenTabsFor): one rule for the phone's tab bar and the web's bottom bar and side
 * menu (bug + UX sweep, 23 Dec 2026, B7/P2: the web never hid Ledger or Commons where the phone did). Every case the
 * node's three switches make, the way each app's strip reads it.
 */
import { describe, it, expect } from 'vitest';
import { hiddenTabsFor, type HideableTab, type TabFeatures } from '../features.js';

type Said = boolean | undefined;
const SAID: readonly Said[] = [true, false, undefined];

/** What the design says, written out: showcase keeps both; Beans off hides Ledger, and Commons too where Decisions are off. */
function expected(beans: Said, decisions: Said, showcase: Said): HideableTab[] {
    if (showcase === true || beans !== false) return [];
    return decisions === false ? ['projects', 'ledger'] : ['ledger'];
}

describe('the tabs a node hides', () => {
    for (const beans of SAID) {
        for (const decisions of SAID) {
            for (const showcase of SAID) {
                const features: TabFeatures = {
                    ...(beans === undefined ? {} : { beans }),
                    ...(decisions === undefined ? {} : { decisions }),
                    ...(showcase === undefined ? {} : { showcase }),
                };
                const want = expected(beans, decisions, showcase);
                it(`beans ${beans}, decisions ${decisions}, showcase ${showcase} → hides [${want.join(', ')}]`, () => {
                    expect(hiddenTabsFor(features)).toEqual(want);
                });
            }
        }
    }

    it('a node that says nothing, or nothing yet, hides nothing', () => {
        expect(hiddenTabsFor(null)).toEqual([]);
        expect(hiddenTabsFor(undefined)).toEqual([]);
        expect(hiddenTabsFor({})).toEqual([]);
    });

    it('never hides Commons without Ledger', () => {
        for (const beans of SAID) for (const decisions of SAID) for (const showcase of SAID) {
            const hidden = hiddenTabsFor({ beans, decisions, showcase });
            if (hidden.includes('projects')) expect(hidden).toContain('ledger');
        }
    });
});
