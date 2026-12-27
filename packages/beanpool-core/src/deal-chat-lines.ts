/**
 * A deal's line in its chat, in the reader's language (sweep 23 Dec, bundle B18, finding T5).
 *
 * The node stores each deal line as a system message: its type (`system_type`: ESCROW_FUNDED, ESCROW_RELEASED,
 * ESCROW_CANCELLED, ESCROW_DISPUTE_RESOLVED) and its data (`metadata`, JSON: amount_c in whole hundredths, the two
 * sides' keys, a ruling). It also writes an English sentence beside them, for a reader that has no words layer (an app
 * from before this one): no app here ever shows that sentence for a type this file knows. Both apps draw a deal line
 * from its type and data through this one function, wherever it shows: the chat itself, the Talk list's preview, the Home
 * chat card and a quote of the line.
 *
 * A ruling names who made it only by the name the node gives (`resolvedByName`, an admin's own callsign; without one, "An
 * admin"), and carries the admin's reason as they typed it: their words, shown as written.
 */
import { formatHundredths, isHundredths } from './hundredths.js';
import { DEAL_WORDS, dealCancelledLine } from './money-words.js';
import { t, tn, word, type WordKey } from './words.js';

/** The deal line types this file draws; any other type is the caller's to show. */
export const DEAL_LINE_TYPES = ['ESCROW_FUNDED', 'ESCROW_RELEASED', 'ESCROW_CANCELLED', 'ESCROW_DISPUTE_RESOLVED'] as const;
export type DealLineType = typeof DEAL_LINE_TYPES[number];

/**
 * The fields of a deal line's data these words read (dealChatLine, disputeRulingLine), and no others. A reader that carries
 * less than the whole data keeps these: the node's Home chat card, when a ruling's data with the admin's long reason is
 * too long to carry whole (apps/server routes/home-answer.ts), so the line keeps its figure, its ruling and its names.
 */
export const DEAL_LINE_FIELDS = ['amount_c', 'sellerPubkey', 'resolution', 'resolvedByName', 'reason'] as const;

/** How an admin settled a dispute, as the node records it (apps/server engine/escrow.ts resolveDispute's `action`). */
export const DISPUTE_RULINGS = ['release_to_seller', 'refund_to_buyer', 'split'] as const;
export type DisputeRuling = typeof DISPUTE_RULINGS[number];

const RULED_BY_NAME: Readonly<Record<DisputeRuling, WordKey>> = {
    release_to_seller: word('{name} settled the dispute: the Beans went to the provider.'),
    refund_to_buyer: word('{name} settled the dispute: the Beans went back to the buyer.'),
    split: word('{name} settled the dispute: the Beans were split half and half.'),
};
const RULED_BY_AN_ADMIN: Readonly<Record<DisputeRuling, WordKey>> = {
    release_to_seller: word('An admin settled the dispute: the Beans went to the provider.'),
    refund_to_buyer: word('An admin settled the dispute: the Beans went back to the buyer.'),
    split: word('An admin settled the dispute: the Beans were split half and half.'),
};
const RULING_WORDS = {
    /** A ruling the node names in a way this build doesn't know: still a settled dispute, never the node's English. */
    unknownByName: word('{name} settled the dispute.'),
    unknownByAnAdmin: word('An admin settled the dispute.'),
    withReason: word('{ruling} Their reason: {reason}', "a settled dispute's chat line, then the admin's own words"),
} as const;

const own = (table: object, key: unknown): boolean => typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);

/** A line's metadata as the node sends it: a JSON string, an object already parsed, or nothing. */
function metaOf(metadata: unknown): Record<string, unknown> {
    if (typeof metadata === 'string') {
        try {
            const parsed = JSON.parse(metadata);
            return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
        } catch {
            return {};
        }
    }
    return metadata && typeof metadata === 'object' ? metadata as Record<string, unknown> : {};
}

const textOf = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** A settled dispute's line: who ruled, what it did, and the admin's reason when they gave one. */
export function disputeRulingLine(metadata: unknown): string {
    const meta = metaOf(metadata);
    const name = textOf(meta.resolvedByName);
    // A free deal (amount_c 0) held nothing, so a ruling on it moved no Beans: only who settled it.
    const ruling = meta.amount_c !== 0 && own(RULED_BY_NAME, meta.resolution) ? meta.resolution as DisputeRuling : null;
    const line = ruling
        ? (name ? t(RULED_BY_NAME[ruling], { name }) : t(RULED_BY_AN_ADMIN[ruling]))
        : (name ? t(RULING_WORDS.unknownByName, { name }) : t(RULING_WORDS.unknownByAnAdmin));
    const reason = textOf(meta.reason);
    return reason ? t(RULING_WORDS.withReason, { ruling: line, reason }) : line;
}

/**
 * A deal line in the reader's language, from its type and data, or null for a type this file doesn't draw (the caller
 * shows that one as it always has). `me`: the reader's key, so a release reads "to you" for the provider. `seller`: the
 * provider's key when the line's data doesn't carry it (a caller that knows the deal). `buyerName`: who paid, for a
 * cancelled deal's line to someone else (without it, "the buyer"). A cancel's data is short, so a reader that trims a long
 * line's data (DEAL_LINE_FIELDS) never trims its `buyerPubkey`.
 */
export function dealChatLine(systemType: string | null | undefined, metadata: unknown, me?: string | null, seller?: string | null, buyerName?: string | null): string | null {
    if (!(DEAL_LINE_TYPES as readonly string[]).includes(systemType ?? '')) return null;
    const meta = metaOf(metadata);
    const c = meta.amount_c;
    const sum = isHundredths(c) && c > 0 ? { n: c / 100, values: { n: formatHundredths(c) } } : null;
    switch (systemType as DealLineType) {
        case 'ESCROW_FUNDED':
            // The node writes this line for a free deal too (amount_c 0): nothing is held. A figure that isn't there is not free.
            if (c === 0) return t(DEAL_WORDS.free);
            return sum ? tn(sum.n, '{n} Bean held in trust.', '{n} Beans held in trust.', sum.values) : t('Beans held in trust.');
        case 'ESCROW_RELEASED': {
            // A free deal ends with the same line, amount_c 0: nobody was paid. A figure that isn't there is not free.
            if (c === 0) return t('That deal is done.');
            const provider = textOf(meta.sellerPubkey) ?? textOf(seller);
            if (!!me && provider === me) {
                return sum ? tn(sum.n, 'Payment of {n} Bean released to you.', 'Payment of {n} Beans released to you.', sum.values) : t('Payment of Beans released to you.');
            }
            return sum ? tn(sum.n, 'Payment of {n} Bean released to the provider.', 'Payment of {n} Beans released to the provider.', sum.values) : t('Payment of Beans released to the provider.');
        }
        case 'ESCROW_CANCELLED': {
            // A free deal's cancel carries amount_c 0: nothing went back. A figure that isn't there is not a free deal.
            const held = isHundredths(c) ? c : undefined;
            return dealCancelledLine(held, !!me && meta.buyerPubkey === me ? { you: true } : { name: buyerName });
        }
        case 'ESCROW_DISPUTE_RESOLVED':
            return disputeRulingLine(meta);
    }
}
