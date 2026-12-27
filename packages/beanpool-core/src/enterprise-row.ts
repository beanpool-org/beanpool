/**
 * An enterprise's account rows, as its page says them: Recent Activity and Income & Spend, on the phone and the web. The same
 * words as a member's own Ledger (money-words.ts: a deal's Beans are held, paid or sent back), but nobody reading the page is
 * the enterprise, so no sentence says "you". Pure, like money-words.ts.
 */
import { billLedgerNote } from './bills.js';
import { ledgerDealRowName, ledgerPeerName, type LedgerDealFlow, type LedgerRowTitle } from './money-words.js';
import { t } from './words.js';

/** What is on the other side of an enterprise's row. `other`: an account the node has no more to say of. */
export type EnterpriseRowKind = 'deal' | 'pledges' | 'purchase' | 'commons' | 'community' | 'enterprise' | 'member' | 'other';
/** Why Beans moved, where the node wrote the row's note itself. The words are here; its English note is never shown. */
export type EnterpriseRowReason = 'surplus' | 'wind-up' | 'grant' | 'write-off' | 'wage';

/**
 * One row of an enterprise's account as the node tells it to one reader (apps/server engine/enterprise-rows.ts): only what
 * that reader may know of it. A trade shows only its two people, so to anyone but its keepers and the member on the row a
 * name, a deal's title and a note are left out, never sent for an app to hide.
 */
export interface EnterpriseRowFacts {
    /** The Beans came to the enterprise. */
    incoming: boolean;
    /** None: a node that doesn't say. The row then reads "Received" or "Sent". */
    kind?: EnterpriseRowKind | null;
    /** The other side's name. */
    name?: string | null;
    /** A deal's state; `buyer`: the enterprise is its buyer. None: the node holds no deal for the row. */
    deal?: { status?: string | null; title?: string | null; buyer: boolean } | null;
    reason?: EnterpriseRowReason | null;
    /** What a person wrote on the row (for a grant or a write-off, its Decision's title). Never a note the node wrote. */
    memo?: string | null;
}

export interface EnterpriseRowTitle extends LedgerRowTitle {
    /** Who or what the other side is, for a "With" column. */
    who: string;
}

const REASON_WORDS: Readonly<Record<EnterpriseRowReason, (title: string) => string>> = {
    surplus: () => t('Surplus sent to the Commons'),
    'wind-up': () => t('What was left when it wound up'),
    grant: (title) => (title ? t('Grant: {title}', { title }) : ''),
    'write-off': (title) => (title ? t('Debt written off: {title}', { title }) : ''),
    wage: () => t('Pay that was waiting'),
};

/**
 * What an enterprise's page calls a row: the Ledger's words for a deal ({@link ledgerDealRowName}: held, paid, sent back),
 * and "Received from Mia" or "Sent to Mia" between two accounts. With less known it says less, and never the node's note.
 */
export function enterpriseRowName(row: EnterpriseRowFacts): EnterpriseRowTitle {
    const { incoming, kind, deal } = row;
    const name = row.name?.trim() || '';
    const memo = row.memo?.trim() || '';
    // A bill's note is the node's words round what the bill was for: said in the reader's language, as on their Ledger.
    const note = row.reason ? REASON_WORDS[row.reason]?.(memo) ?? '' : billLedgerNote(memo, !incoming, null) ?? memo;
    const plain = (text: string, who = text): EnterpriseRowTitle => ({ text, who, note, quiet: false });
    switch (kind) {
        case 'deal': {
            const flow: LedgerDealFlow = !incoming ? 'into-trust' : deal?.buyer ? 'back-to-you' : 'paid-to-you';
            const said = ledgerDealRowName({ flow, status: deal?.status, title: deal?.title, name, enterprise: true });
            return { ...said, who: !deal ? t('Market deal') : name || (deal.buyer ? t('the seller') : t('the buyer')), note: '' };
        }
        case 'pledges': return plain(t('Pledges to the project'));
        case 'purchase': {
            const what = t('Purchase in another community');
            return plain(incoming ? t('Sent back: {title}', { title: what }) : what, t('Another community'));
        }
        case 'commons': return plain(t('The Commons'));
        case 'community': return plain(t('Another community'));
        default: {
            const from = name || (kind === 'member' ? t('a member') : '');
            const text = from
                ? (incoming ? t('Received from {name}', { name: from }) : t('Sent to {name}', { name: from }))
                : (incoming ? t('Received', undefined, 'Beans came in') : t('Sent', undefined, 'Beans went out'));
            return plain(text, name || (kind === 'member' ? t('A member') : ledgerPeerName({ enterprise: kind ? kind === 'enterprise' : null })));
        }
    }
}
