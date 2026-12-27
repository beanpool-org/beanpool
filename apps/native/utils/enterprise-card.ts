import { enterpriseCardView, enterpriseRaised } from '@beanpool/core';
import type { TreasurySummary } from './db';

/**
 * An enterprise's state as the phone's screens ask it, read off what core says its Commons card shows
 * (enterpriseCardView, the one rule for both apps): the badges, whether it takes pledges, and the line under its name.
 */

export type EnterpriseStateBadge = 'paused' | 'winding_up' | 'closed' | null;
export type EnterpriseKindBadge = 'funded' | 'project' | 'ongoing';

export interface EnterpriseCardStatus {
    stateBadge: EnterpriseStateBadge;
    kindBadge: EnterpriseKindBadge;
    /**
     * False while a state badge shows, unless the project is funded. "WINDING UP" beside "ONGOING" read as a
     * contradiction, and at 320dp + 1.3x text the two badges wrap onto two lines. The avatar (🏛️ / 🌱) still
     * shows the type; FUNDED stays because "Closed · Funded" is news, not a contradiction.
     */
    showKindBadge: boolean;
    hasGoal: boolean;
    isFunded: boolean;
    /** The card says "Pledge Beans": a goal not yet reached, and an enterprise the node still takes pledges for. */
    takesPledges: boolean;
    /** What the card shows as raised, whole hundredths of a Bean. */
    currentRaised: number;
    /** Meta line under the name, e.g. "Paused for season · 2 keepers". */
    meta: string;
}

type CardInput = Pick<TreasurySummary, 'balance_c' | 'liveOffers' | 'goalAmount_c' | 'currentAmount_c' | 'lifecycle' | 'status' | 'paused' | 'keepers' | 'deadlineAt'>;

/** Whole hundredths of a Bean, every figure (the node's `*_c` fields): compared as they are, never scaled. */
export function enterpriseCardStatus(item: CardInput): EnterpriseCardStatus {
    const view = enterpriseCardView(item);
    const { goal_c, raised_c } = enterpriseRaised(item);
    const stateBadge = view.badges.map(b => b.id).find(id => id === 'paused' || id === 'winding_up' || id === 'closed') ?? null;
    return {
        stateBadge: stateBadge as EnterpriseStateBadge,
        kindBadge: view.funded ? 'funded' : view.project ? 'project' : 'ongoing',
        showKindBadge: view.badges.some(b => b.id === 'funded' || b.id === 'project' || b.id === 'enterprise'),
        hasGoal: goal_c !== null,
        isFunded: view.funded,
        takesPledges: view.lines.some(l => l.id === 'pledge'),
        currentRaised: raised_c,
        meta: view.lines.find(l => l.id === 'meta')!.text,
    };
}
