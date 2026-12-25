/**
 * Who is a person (walk of 25 Dec 2026, row 8): the members table also holds accounts that are no one to message or befriend,
 * and every list and count of people leaves them out by this one rule, on the node and on the phone.
 *
 * Not a person:
 * - the node's own system account (public key `SYSTEM`, seeded on every node, the author of its notices);
 * - an escrow wallet (`escrow_<deal or listing id>`), where a deal's Beans are held in trust;
 * - a project wallet (`project_<id>`);
 * - a treasury: an enterprise's, or the BeanPool one every node seeds (`is_treasury`).
 *
 * The web's People list showed "System" with Message and + Add while the count and the phone's list left it out.
 */

/** The node's system account's key. */
export const SYSTEM_ACCOUNT_KEY = 'SYSTEM';

/** Key prefixes of wallets that are no one: an escrow's and a project's. */
const WALLET_PREFIXES = ['escrow_', 'project_'] as const;

/** Whether this members row is a person: `isTreasury` is the row's `is_treasury` (absent where the copy holds none). */
export function isPersonAccount(publicKey: string, isTreasury?: unknown): boolean {
    if (typeof publicKey !== 'string' || publicKey === '' || publicKey === SYSTEM_ACCOUNT_KEY) return false;
    if (WALLET_PREFIXES.some(p => publicKey.startsWith(p))) return false;
    return !isTreasury;
}

/**
 * The same rule as an SQL condition on a members table, for a query to AND in: `col` is the key column (with its table alias
 * when the query needs one), `treasury` the treasury column, left out where the table has none (the phone's copy, which the
 * node's directory never sends a treasury). substr, not LIKE: an `_` in a LIKE pattern is any character.
 */
export function personAccountSql(col = 'public_key', treasury: string | null = 'is_treasury'): string {
    const parts = [
        `${col} != '${SYSTEM_ACCOUNT_KEY}'`,
        ...WALLET_PREFIXES.map(p => `substr(${col}, 1, ${p.length}) != '${p}'`),
    ];
    if (treasury) parts.push(`NOT coalesce(${treasury}, 0)`);
    return `(${parts.join(' AND ')})`;
}
