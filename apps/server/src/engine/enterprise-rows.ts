/**
 * An enterprise's account rows as its page may say them to one reader: Recent Activity (GET /api/treasury/:t, `flow`) and
 * Income & Spend (…/ledger). Each row goes out as facts (@beanpool/core EnterpriseRowFacts), which both apps put in the
 * Ledger's words (enterpriseRowName); a note the node wrote itself ("Escrow hold for offer <id>") is never one of them.
 *
 * Who may read what is one rule for both lists (`mayRead`). Its Beans are the community's business (docs/the-commons.md
 * §2.2), so every reader of the page has every amount, and whether the Beans were held, paid or sent back. Who paid or was
 * paid, what they wrote and what the deal was for are a trade's, and a trade shows only its two people (Marty, 2026-09-28):
 * the enterprise's side is its keepers, the other side the member on the row. The Commons, the genesis grant, another
 * community and another enterprise are no person and stay named.
 */
import { ENTERPRISE_LEAVING_GIFT_NOTE, ENTERPRISE_WAGE_NOTE, isSyntheticAccount, type EnterpriseRowFacts, type EnterpriseRowReason } from '@beanpool/core';
import { db } from '../db/db.js';

type NodeNotes = readonly (readonly [RegExp, EnterpriseRowReason])[];
/**
 * The notes the node writes on an enterprise's rows with the Commons, and why each moved its Beans (the group: a Decision's
 * title). test-enterprise-row-words.ts lists every note the server writes on a Commons or another community's row, and goes
 * red for a new one: an enterprise's needs its reason here and its words in core.
 */
const COMMONS_NOTES: NodeNotes = [
    [/^Surplus swept to Commons /, 'surplus'],
    [/^Final wind-up sweep from /, 'wind-up'],
    [/^Commons grant: ([\s\S]*)$/, 'grant'],
    [/^Deficit write-off: ([\s\S]*)$/, 'write-off'],
    [/^Commissioning across the /, 'commission'],
    [/^Refunded cross-community fee /, 'fee-back'],
];
/** And on its rows with another community: a sale to it, and its own purchase there that came back (federation-settlement-exchange.ts). */
const COMMUNITY_NOTES: NodeNotes = [
    [/^Cross-community sale /, 'sale'],
    [/^Refunded — the other community had reached its credit limit /, 'back-limit'],
    [/^Refunded — the other community did not complete the sale /, 'back-unfinished'],
    [/^Refunded — this purchase could not be confirmed with the other community /, 'back-unconfirmed'],
    [/^Refunded — /, 'back'],
];
const reasonOf = (notes: NodeNotes, memo: string): Pick<EnterpriseRowFacts, 'reason' | 'memo'> => {
    for (const [note, reason] of notes) {
        const said = note.exec(memo);
        if (said) return { reason, ...(said[1] ? { memo: said[1] } : {}) };
    }
    return {};
};

interface Row { from_pubkey: string; to_pubkey: string; memo: string | null }
interface Account { name: string | null; enterprise: boolean; visitor: boolean }

/** The rows of `enterprise` for `reader`; `keeper`: whether they may drive it (canOperateTreasury). For one answer: it reads each account and deal once. */
export function enterpriseRowsFor(enterprise: string, reader: string | undefined, keeper: boolean) {
    const accountRow = db.prepare('SELECT callsign, status, is_treasury, is_visitor FROM members WHERE public_key = ?');
    const dealRow = db.prepare(`SELECT mt.buyer_pubkey, mt.seller_pubkey, mt.status, p.title FROM marketplace_transactions mt
                                LEFT JOIN posts p ON p.id = mt.post_id WHERE mt.id = ?`);
    const accounts = new Map<string, Account | null>();
    const accountOf = (key: string): Account | null => {
        if (!accounts.has(key)) {
            const m = accountRow.get(key) as { callsign: string | null; status: string | null; is_treasury: number | null; is_visitor: number | null } | undefined;
            // A removed member's or enterprise's name is on no list and no page (as engine/ledger-enterprise.ts).
            const gone = m?.status === 'pruned' || m?.status === 'deleted';
            accounts.set(key, m ? { name: gone ? null : m.callsign?.trim() || null, enterprise: m.is_treasury === 1, visitor: m.is_visitor === 1 } : null);
        }
        return accounts.get(key)!;
    };
    const deals = new Map<string, Pick<EnterpriseRowFacts, 'deal' | 'name'>>();
    const dealOf = (hold: string): Pick<EnterpriseRowFacts, 'deal' | 'name'> => {
        if (!deals.has(hold)) {
            const d = dealRow.get(hold.slice('escrow_'.length)) as { buyer_pubkey: string; seller_pubkey: string; status: string; title: string | null } | undefined;
            const other = d?.buyer_pubkey === enterprise ? d.seller_pubkey : d?.seller_pubkey === enterprise ? d.buyer_pubkey : null;
            deals.set(hold, !d || !other ? {} : {
                deal: { status: d.status, buyer: d.buyer_pubkey === enterprise, ...(keeper || other === reader ? { title: d.title } : {}) },
                ...(keeper || other === reader ? { name: accountOf(other)?.name ?? null } : {}),
            });
        }
        return deals.get(hold)!;
    };

    /** Whether this reader may read a row with that account whole: its name, its key, its note, who signed. */
    const mayRead = (counterparty: string): boolean => keeper || (!!reader && counterparty === reader)
        || counterparty === 'COMMONS_POOL' || counterparty === 'genesis' || counterparty.startsWith('bridge_')
        || (!isSyntheticAccount(counterparty) && !!accountOf(counterparty)?.enterprise);

    const factsOf = (row: Row): EnterpriseRowFacts => {
        const incoming = row.to_pubkey === enterprise;
        const other = incoming ? row.from_pubkey : row.to_pubkey;
        const memo = row.memo ?? '';
        if (other === `escrow_${enterprise}`) return { incoming, kind: 'pledges' };
        if (/^escrow_x[nc]-/.test(other)) return { incoming, kind: 'purchase' };
        if (other.startsWith('escrow_')) return { incoming, kind: 'deal', ...dealOf(other) };
        if (other.startsWith('bridge_')) return { incoming, kind: 'community', ...reasonOf(COMMUNITY_NOTES, memo) };
        if (other === 'COMMONS_POOL') return { incoming, kind: 'commons', ...reasonOf(COMMONS_NOTES, memo) };
        const account = isSyntheticAccount(other) ? null : accountOf(other);
        const kind = account?.enterprise ? 'enterprise' : account && !account.visitor ? 'member' : 'other';
        if (!mayRead(other)) return { incoming, kind };
        const name = account?.name ?? null;
        if (!incoming && ENTERPRISE_WAGE_NOTE.test(memo)) return { incoming, kind, name, reason: 'wage' };
        return { incoming, kind, name, memo: incoming && ENTERPRISE_LEAVING_GIFT_NOTE.test(memo) ? '' : memo };
    };
    return { mayRead, factsOf };
}
