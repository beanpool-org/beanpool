/**
 * Gifted credit opens with a first Offer: the node's one rule, and every sentence a refusal of it speaks.
 *
 * DECIDED (Marty, 4 Dec 2026, "go"; 5 Dec 2026, "yes to all credit unlock picks, go"): credit someone gave a member (a
 * vouch, a member's gift of credit line, the community's known floor) is theirs to use once they have shared one Offer,
 * ever. Beans they hold are always theirs to spend; a Need the Beans they hold cover is fine; credit earned by trading
 * still follows live Offers (D1, D7). Spec: scratch/fable-design/DESIGN-credit-unlock-offer-fable.md §2.1-2.3.
 *
 * Nothing else decides. `usableFloor()` (state-engine.ts, core usableAllowance with `shared`) stays the one number, and
 * `transfer()` stays the backstop that refuses any spend below it: a door that forgot this helper still cannot spend a
 * waiting gift, it would only say so in plainer words. This file moves no Bean and writes no row.
 *
 *   spendCheck(payer, amount)   ok · gift_waiting · offers_needed · short          (a read)
 *   assertCanSpend(…, reader)   throws that refusal; a reader who is not the payer reads only "{name} can't pay …"
 *   needCheck(author, price)    ok · gift_waiting · offer_first                    (the Need door)
 *   giftOf(member)              what they were given, whether it is open, who gave it (up to three, and how many in all)
 */

import { formatHundredths, word, wordsFor } from '@beanpool/core';
import { creditCap, getMember } from '@beanpool/engine';
import { db } from '../db/db.js';
import { getProfileSwitches } from '../config/node-profile.js';
import { getBalance, sharedOffer, usableFloorIfShared, directoryName, floorLockedError } from '../state-engine.js';

// Sentences with values in them, in English as the words layer writes them, found again on the way out in the member's
// language (member-words.ts). Their drafts are in apps/server/words.
const { t: tr, tn: trn } = wordsFor('en');

export type SpendCode = 'ok' | 'gift_waiting' | 'offers_needed' | 'short';
export type NeedCode = 'ok' | 'gift_waiting' | 'offer_first';

/** One person who gave part of the gift, by the name the app shows. A giver who has left is not named. */
export interface Giver { pubkey: string; name: string }

/** The most people a gift names (DESIGN §2.8, §2.11): `me.gift`, `giftOpened`, a refusal's `gift`, the giver's notice. */
export const GIVERS_NAMED = 3;

/**
 * What a member was given (DESIGN §2.2 giftOf): the amount, whether it is open, up to GIVERS_NAMED people (biggest first),
 * how many people gave in all (`people`, which `from` may be shorter than), and the community's part. Every answer that
 * carries it (a refusal's `gift`, Home's `me.gift`, the Post's `giftOpened`) names the same people and the same count.
 */
export interface Gift { held_c: number; open: boolean; from: Giver[]; people: number; community: boolean }

/** The balance read a door already holds (state-engine.ts BalanceAnswer), so a check never reads it twice. */
export interface BalanceRead { balance_c: number; floor_c: number; usableFloor_c: number; knownGrant_c?: number; roomHeld_c?: number }

/** The two parts of a member's line that are gifts, as a balance read or the trust profile gives them. */
export type GiftParts = Pick<BalanceRead, 'knownGrant_c' | 'roomHeld_c'>;

const NO_GIFT: Gift = { held_c: 0, open: false, from: [], people: 0, community: false };

/**
 * The gift: the known grant and the room people gave them, as the trust profile reads them (so a frozen line, a keeper's
 * known pledges and the cap all count: DESIGN §9 item 2), within the community's cap. `open` is the node's sharedOffer.
 * An enterprise holds none (its line is its keepers' pledges).
 */
export function giftOf(member: string, read?: GiftParts): Gift {
    const b = read && read.knownGrant_c !== undefined && read.roomHeld_c !== undefined ? read : getBalance(member);
    const held = Math.min(creditCap(db), Math.max(0, Number(b.knownGrant_c) || 0) + Math.max(0, Number(b.roomHeld_c) || 0));
    if (held <= 0) return { ...NO_GIFT, open: sharedOffer(member) };
    // Every giver, so `people` is the true count; names only for the first GIVERS_NAMED. A giver with no name is neither
    // named nor counted.
    const rows = db.prepare(`SELECT g.from_pubkey AS pubkey, m.callsign AS callsign, SUM(g.amount_c) AS amount_c FROM room_gifts g
        JOIN members m ON m.public_key = g.from_pubkey AND m.status = 'active'
        WHERE g.to_pubkey = ? AND g.from_pubkey != g.to_pubkey GROUP BY g.from_pubkey ORDER BY amount_c DESC, MIN(g.at) ASC`)
        .all(member) as Array<{ pubkey: string; callsign: string | null; amount_c: number }>;
    const named = rows.map(r => ({ pubkey: r.pubkey, name: typeof r.callsign === 'string' ? r.callsign.trim() : '' })).filter(g => g.name.length > 0);
    const community = Math.max(0, Number(b.knownGrant_c) || 0) > 0;
    return { held_c: held, open: sharedOffer(member), from: named.slice(0, GIVERS_NAMED), people: named.length, community };
}

/**
 * The spending sentence while a gift waits (DESIGN §2.4, N): the people first, then the community. One sentence for one
 * giver or the community alone, one for two, one for three or more: "{name} and {n} others", where {n} counts every other
 * giver (`people`, the community as one), so it says what `me.gift` says ("{name} and {count} others gave you").
 */
export function giftWaitingLine(g: Gift): string {
    const n = formatHundredths(g.held_c, 'en');
    const names = g.from.map(p => p.name);
    const withCommunity = g.community || g.people === 0;
    if (withCommunity) names.push(directoryName());
    const givers = g.people + (withCommunity ? 1 : 0);
    // "1 Bean", "1.5 Beans": the Beans counted as core's gift-words counts them (English here: one is exactly 1).
    const beans = g.held_c / 100;
    if (givers === 1) return trn(beans,
        "Your {n} Bean from {name} is waiting. Share one thing you could offer, and it's yours to use.",
        "Your {n} Beans from {name} are waiting. Share one thing you could offer, and they're yours to use.", { n, name: names[0] });
    if (givers === 2) return trn(beans,
        "Your {n} Bean from {name} and {other} is waiting. Share one thing you could offer, and it's yours to use.",
        "Your {n} Beans from {name} and {other} are waiting. Share one thing you could offer, and they're yours to use.", { n, name: names[0], other: names[1] });
    if (g.held_c === 100) return trn(givers - 1,
        "Your {beans} Bean from {name} and {n} other is waiting. Share one thing you could offer, and it's yours to use.",
        "Your {beans} Bean from {name} and {n} others is waiting. Share one thing you could offer, and it's yours to use.",
        { beans: n, name: names[0] });
    return trn(givers - 1,
        "Your {beans} Beans from {name} and {n} other are waiting. Share one thing you could offer, and they're yours to use.",
        "Your {beans} Beans from {name} and {n} others are waiting. Share one thing you could offer, and they're yours to use.",
        { beans: n, name: names[0] });
}

/** What the Need door says to a member who holds no gift (DESIGN §2.4, N). */
export const OFFER_FIRST_LINE = word('Share one thing you could offer first. Then ask for anything.');

/**
 * Whether `payer` can spend `amount` now (DESIGN §2.2). A read: it moves nothing.
 *   ok             after >= the usable floor
 *   gift_waiting   not shared · a gift above 0 · sharing a first Offer would make it payable (the floor as if shared, one live)
 *   offers_needed  within the whole line: earned credit waits for live Offers (FLOOR_LOCKED)
 *   short          anything else: that door's own "not enough" sentence
 */
export function spendCheck(payer: string, amount: number, read?: BalanceRead): { code: SpendCode; after: number; gift: Gift } {
    const b = read ?? getBalance(payer);
    const after = b.balance_c - amount;
    if (after >= b.usableFloor_c) return { code: 'ok', after, gift: NO_GIFT };
    const gift = giftOf(payer, read);
    if (!gift.open && gift.held_c > 0 && after >= usableFloorIfShared(payer)) return { code: 'gift_waiting', after, gift };
    if (after >= b.floor_c) return { code: 'offers_needed', after, gift };
    return { code: 'short', after, gift };
}

export const GIFT_WAITING_PREFIX = 'GIFT_WAITING';

/** The other party's sentence: never the reason, never a figure (DESIGN §2.2, §2.4). */
export function cantPayLine(payer: string): string {
    // A member's name is never empty (members.callsign NOT NULL); an enterprise's is its own.
    return tr("{name} can't pay for this just now.", { name: getMember(db, payer)?.callsign?.trim() ?? '' });
}

/**
 * Throws the refusal for a spend `spendCheck` says no to, or returns. `reader`: who reads the answer. The payer, or a keeper
 * acting for the paying enterprise (pass the payer), reads the reason; anyone else (a helper on a Need, a seller saying
 * yes) reads only "{name} can't pay for this just now." `insufficient`: that door's "not enough" sentence. The
 * `offers_needed` refusal is FLOOR_LOCKED (state-engine.ts floorLockedError: apps in the stores read its prefix and fields).
 */
export function assertCanSpend(payer: string, amount: number, reader: string, opts: { insufficient: string; read?: BalanceRead }): void {
    const c = spendCheck(payer, amount, opts.read);
    if (c.code === 'ok') return;
    if (reader !== payer) throw Object.assign(new Error(cantPayLine(payer)), { code: 'payer_cant_pay' });
    if (c.code === 'gift_waiting') {
        throw Object.assign(new Error(`${GIFT_WAITING_PREFIX}: ${giftWaitingLine(c.gift)}`), { code: GIFT_WAITING_PREFIX, gift: c.gift });
    }
    if (c.code === 'offers_needed') throw floorLockedError(payer, c.after);
    throw new Error(opts.insufficient);
}

/**
 * The Need door (DESIGN §2.1, D1): a Need is a promise to pay. Fine where Beans are off, once the author has shared an
 * Offer, or when the Beans they hold cover its price (one unit's, for a Need by the hour or the kilo). Nothing is held back
 * here: the real check is at the yes, when the Beans are held.
 */
export function needCheck(author: string, price_c: number): { code: NeedCode; gift: Gift } {
    if (!getProfileSwitches().beans) return { code: 'ok', gift: NO_GIFT };
    if (sharedOffer(author)) return { code: 'ok', gift: NO_GIFT };
    const b = getBalance(author);
    if (b.balance_c >= Math.max(0, price_c)) return { code: 'ok', gift: NO_GIFT };
    const gift = giftOf(author, b);
    return { code: gift.held_c > 0 ? 'gift_waiting' : 'offer_first', gift };
}

/**
 * Throws the Need door's refusal, or returns. The sentence alone, no code in front: an older phone prints a Need refusal
 * as it comes (DESIGN §2.11, §2.12). The code and the gift ride beside it.
 */
export function assertNeedAllowed(author: string, price_c: number): void {
    const c = needCheck(author, price_c);
    if (c.code === 'ok') return;
    const line = c.code === 'gift_waiting' ? giftWaitingLine(c.gift) : OFFER_FIRST_LINE;
    throw Object.assign(new Error(line), { code: c.code === 'gift_waiting' ? GIFT_WAITING_PREFIX : 'OFFER_FIRST', gift: c.gift, status: 400 });
}
