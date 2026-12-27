/**
 * The enterprise on the other side of a Ledger row, named for the account whose rows are read: a member's rows name people
 * from the member directory, which never lists an enterprise, so without this a payment to one was called by a piece of its
 * key. An enterprise's name is its members' to read (GET /api/treasury/:t), and a person's name is never given here.
 *
 * Read beside a transaction `t`, binding the reading account once, where the JOIN stands:
 * `SELECT t.*, ${ENTERPRISE_COLUMNS} FROM transactions t ${ENTERPRISE_JOIN}`.
 */
export const ENTERPRISE_COLUMNS = 'ent.public_key AS enterprise_key, ent.callsign AS enterprise_name, ent.status AS enterprise_status';
export const ENTERPRISE_JOIN = `LEFT JOIN members ent ON ent.is_treasury = 1
                                AND ent.public_key = CASE WHEN t.from_pubkey = ? THEN t.to_pubkey ELSE t.from_pubkey END`;

/** An enterprise on a row; `name` null when it has none to show: removed (its page is gone too), or this reader may not read it. */
export interface LedgerEnterprise { name: string | null }

/** The row's enterprise, or null when its other side is not one. A wound-up enterprise keeps its name. */
export function enterpriseOnRow(row: { enterprise_key?: string | null; enterprise_name?: string | null; enterprise_status?: string | null }, mayName = true): LedgerEnterprise | null {
    if (!row.enterprise_key) return null;
    const gone = row.enterprise_status === 'pruned' || row.enterprise_status === 'deleted';
    return { name: mayName && !gone && row.enterprise_name?.trim() ? row.enterprise_name : null };
}
