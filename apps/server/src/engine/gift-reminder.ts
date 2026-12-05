/**
 * Owners: how many gifts are waiting, and one Remind button (credit unlock slice FO5; scratch/fable-design/
 * DESIGN-credit-unlock-offer-fable.md §2.9, §5 FO5, §7 D4). DECIDED (Marty, 4 Dec 2026, "go"; 5 Dec 2026, "yes to all credit
 * unlock picks, go"; D4 "(a) an owner's Remind button": one notice each, at most once in 30 days, counts only, no automatic
 * notice at the update). The rule itself is engine/credit-unlock.ts; what a member is told is engine/credit-unlock-tell.ts.
 *
 *   giftTally(now)            the four counts and how many a reminder would reach, in one pass
 *   giftCounts(tally)         the four counts: the Community health panel and the assistant's community_totals
 *   giftReminderState(tally)  the community's one stamp (when, how many) and from when the next reminder may go
 *   remindGiftWaiting(actor)  the Remind button: an owner's alone, at most once in 30 days, one notice each
 *
 * ## The four counts (§2.9)
 *
 * Of the people the Home card is for: members who read as members here (state-engine readsAsMember: not suspended, not
 * disabled, not removed, no visitor's row), not an enterprise, who hold credit someone gave them (credit-unlock-tell
 * giftHeld: the trust profile's known grant and the room people gave them, within the cap; a frozen line holds none).
 *   holding           hold credit someone gave them
 *   shared            of those, an Offer of theirs counts (state-engine sharedOffer: their own, or one they posted for an
 *                     enterprise they keep, D2; never one a person removed): the gift is open
 *   waiting           of those, none counts yet: the gift waits (holding = shared + waiting)
 *   openedNoOfferUp   of the shared, no Offer of theirs is up now: none of their own live (state-engine hasLiveOffer, the
 *                     count credit earned by trading follows) and none live that they posted for an enterprise. The cost of
 *                     "for good" (§4 risk 1): an Offer posted, the gift opened, the Offer taken down.
 * Exact counts, no step and no holding back: whether a member holds a gift is on the People list's credit line for everyone
 * who gives credit (core credit-sight.ts), and whether they have shared an Offer is the Market, which every member reads. No
 * key, name or date leaves this file in an answer.
 *
 * ## The reminder (D4)
 *
 * - **Who may press it:** an owner, by their own key session. The route refuses everyone else (routes/settings.ts:
 *   requireAdminRole(['owner']) refuses an admin, a moderator and every automation token; an AI assistant's token reaches
 *   no Settings route at all, admin-auth.ts checkAutomationToken), and this file refuses again for any key that is not an
 *   owner's now (node-roles.ts isNodeOwner), so no later caller can send it for an admin. No assistant tool calls it
 *   (test-gift-reminder.ts reads apps/server/src/agent for that): the assistant reads the counts and nothing more.
 * - **Who hears:** every member the Home card is for whose gift waits (credit-unlock-tell homeGift says `waiting`), except
 *   anyone whose latest piece of it arrived in the last 30 days (`latestAt`: a vouch, a gift of credit line, the
 *   confirmation). They were told then.
 * - **What they get:** "{name} gave you {n} Beans of credit" (every giver, as the card names them: credit-unlock-tell
 *   gaveYouTitleFor), then the ask, once: a kept notice, a live line and one push, kind `credit_reminder`. It names no screen,
 *   so a tap lands on Home, where the card is (native push-notice-check.ts noticeRoute: Home for a notice that names none).
 * - **At most once in 30 days, for the whole community:** one stamp, `{ at, by, count }`, in node_config `gift_reminder`,
 *   written in the same transaction as the notices; a press within 30 days of it is refused and sends nothing. One stamp, not
 *   one per member: no new table or column, and no list of names anywhere. The kept notices are not the record: a member's
 *   are trimmed to their newest 50, kept 60 days (kept-notices.ts). The stamp travels with the community's settings
 *   (config/community-settings.ts COMMUNITY_NODE_CONFIG_KEYS), so a standby that takes over keeps it and allows no second
 *   reminder inside the 30 days. A stamp this can't read is no stamp: only this file writes one, and a standby installs
 *   only one its check reads.
 * - **What the owner sees:** counts only. Before, how many it would reach; after, how many it reached, when, and from when
 *   the next may go. Nothing about who.
 * - Nothing is sent at an update and nothing on a timer: only an owner's press.
 *
 * Cost, on a panel load and on the assistant's read: one indexed pass over the members who could hold a gift at all (a
 * room_gifts row to them, or a live confirmation: idx_room_gifts_to, idx_confirmations_live_member), each with the trust
 * profile read the Home answer makes for one member, and the gift's times for those whose gift waits. Nothing stored or
 * cached. Every read here is of the trust profile and the posts, never the ledger (getBalance charges as it reads), so the
 * reminder's reads sit inside its transaction.
 */
import { db } from '../db/db.js';
import { getProfileSwitches } from '../config/node-profile.js';
import { assertPlainTablesWritable } from '../config/node-role.js';
import { directoryName, hasLiveOffer, readsAsMember } from '../state-engine.js';
import { isNodeOwner } from './node-roles.js';
import { GIFT_TELL_WORDS, gaveYouTitleFor, giftHeld, homeGift } from './credit-unlock-tell.js';
import type { Gift } from './credit-unlock.js';
import { keepNotice } from './kept-notices.js';
import type { VoucherNotice } from './vouchers.js';

/** The days between two reminders, and the days a gift counts as just told (D4). */
export const GIFT_REMINDER_DAYS = 30;
/** The community's one stamp, in node_config (config/community-settings.ts carries it to a standby). */
export const GIFT_REMINDER_KEY = 'gift_reminder';
/** The data kind of the reminder's notice. */
export const GIFT_REMINDER_KIND = 'credit_reminder';

const DAY_MS = 86_400_000;
const WINDOW_MS = GIFT_REMINDER_DAYS * DAY_MS;
const KEY = /^[0-9a-f]{64}$/;

/** The four counts (the header). */
export interface GiftCounts { holding: number; shared: number; waiting: number; openedNoOfferUp: number }

/** The four counts, and how many a reminder would reach now. */
export interface GiftTally extends GiftCounts { toRemind: number }

/** The stamp: when the last reminder went, which owner sent it, to how many people. */
export interface GiftReminderStamp { at: string; by: string; count: number }

/** What the panel reads: how many it would reach, the last reminder (when and how many, never who), and when the next may go. */
export interface GiftReminderState {
    days: number;
    toRemind: number;
    last: { at: string; count: number } | null;
    /** While the last is within 30 days: when the next may go. Null: one may go now. */
    nextAt: string | null;
}

export class GiftReminderError extends Error {
    constructor(readonly status: number, readonly code: string, message: string, readonly extra: Record<string, unknown> = {}) {
        super(message);
        this.name = 'GiftReminderError';
    }
}

/** Members who could hold a gift at all: a room_gifts row to them, or a live confirmation. The exact rule is giftHeld, after. */
const CANDIDATES_SQL = `SELECT m.public_key AS pk FROM members m
    WHERE m.is_visitor = 0 AND m.is_treasury = 0
      AND (EXISTS (SELECT 1 FROM room_gifts g WHERE g.to_pubkey = m.public_key)
           OR EXISTS (SELECT 1 FROM confirmations c WHERE c.member_pubkey = m.public_key AND c.revoked_at IS NULL))
    ORDER BY m.public_key`;

/** A live Offer this member posted for an enterprise they keep (the keeper's half of "an Offer up now"). */
const KEEPERS_LIVE_OFFER_SQL = `SELECT 1 FROM posts INDEXED BY idx_posts_created_by WHERE created_by = ? AND type = 'offer'
    AND shown_from_host IS NULL AND active = 1 AND (status = 'active' OR (status = 'pending' AND lendable = 1)) LIMIT 1`;

function offerUpNow(member: string): boolean {
    return hasLiveOffer(member) || !!db.prepare(KEEPERS_LIVE_OFFER_SQL).get(member);
}

/** Whether a reminder reaches this member now: their gift waits on Home, and its latest piece is not from the last 30 days. */
function remindable(member: string, now: number): boolean {
    const g = homeGift(member, now);
    if (!g || g.state !== 'waiting') return false;
    const latest = g.latestAt ? Date.parse(g.latestAt) : NaN;
    return !Number.isFinite(latest) || now - latest >= WINDOW_MS;
}

/** The people the Home card is for who hold a gift, each once, with the gift as the trust profile reads it now. */
function* holders(): Generator<{ pk: string; gift: Gift }> {
    for (const { pk } of db.prepare(CANDIDATES_SQL).all() as Array<{ pk: string }>) {
        if (!readsAsMember(pk)) continue;
        const gift = giftHeld(pk);
        if (gift.held_c > 0) yield { pk, gift };
    }
}

/** The four counts and how many a reminder would reach now; null where Beans are off (no gift waits, no card). */
export function giftTally(now: number = Date.now()): GiftTally | null {
    if (!getProfileSwitches().beans) return null;
    const t: GiftTally = { holding: 0, shared: 0, waiting: 0, openedNoOfferUp: 0, toRemind: 0 };
    for (const h of holders()) {
        t.holding++;
        if (h.gift.open) {
            t.shared++;
            if (!offerUpNow(h.pk)) t.openedNoOfferUp++;
        } else {
            t.waiting++;
            if (remindable(h.pk, now)) t.toRemind++;
        }
    }
    return t;
}

/** The four counts alone: what the assistant reads (never `toRemind`, which belongs to the button). */
export function giftCounts(tally: GiftTally | null): GiftCounts | null {
    return tally ? { holding: tally.holding, shared: tally.shared, waiting: tally.waiting, openedNoOfferUp: tally.openedNoOfferUp } : null;
}

/** The stamp, or null when there is none or it can't be read (only remindGiftWaiting writes one: the header). */
export function readGiftReminder(): GiftReminderStamp | null {
    const row = db.prepare('SELECT value FROM node_config WHERE key = ?').get(GIFT_REMINDER_KEY) as { value: string | null } | undefined;
    return parseGiftReminder(row?.value);
}

/** A stamp as stored, or null: `{ at, by, count }`, `at` a time, `by` a member's key, `count` a whole number from 1. */
export function parseGiftReminder(value: unknown): GiftReminderStamp | null {
    if (typeof value !== 'string' || value.length > 300) return null;
    let v: unknown;
    try { v = JSON.parse(value); } catch { return null; }
    const o = v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;
    if (!o || typeof o.at !== 'string' || !Number.isFinite(Date.parse(o.at)) || typeof o.by !== 'string' || !KEY.test(o.by)
        || !Number.isSafeInteger(o.count) || (o.count as number) < 1) return null;
    return { at: new Date(Date.parse(o.at)).toISOString(), by: o.by, count: o.count as number };
}

/** When the next reminder may go after `stamp`, or null when one may go at `now`. */
function nextAtOf(stamp: GiftReminderStamp | null, now: number): string | null {
    if (!stamp) return null;
    const next = Date.parse(stamp.at) + WINDOW_MS;
    return now < next ? new Date(next).toISOString() : null;
}

/** What the panel reads (the interface above); null where Beans are off. */
export function giftReminderState(tally: GiftTally | null, now: number = Date.now()): GiftReminderState | null {
    if (!tally) return null;
    const stamp = readGiftReminder();
    return { days: GIFT_REMINDER_DAYS, toRemind: tally.toRemind, last: stamp ? { at: stamp.at, count: stamp.count } : null, nextAt: nextAtOf(stamp, now) };
}

/** What the press answers: counts only. */
export interface GiftReminderDone { reminded: { at: string; count: number }; nextAt: string }

/**
 * The Remind button (D4; the header). `actor`: the owner's own key, from their key session. Throws GiftReminderError (or a
 * standby's refusal) and sends nothing when it refuses. Returns the answer and the notices it kept, to be told live and as a
 * push once the transaction has committed (engine/vouchers.ts tellVoucherNotice).
 */
export function remindGiftWaiting(actor: string, now: number = Date.now()): { answer: GiftReminderDone; notices: VoucherNotice[] } {
    // The node's rule, not the button's: an owner now, whatever called this.
    if (typeof actor !== 'string' || !KEY.test(actor) || !isNodeOwner(actor)) {
        throw new GiftReminderError(403, 'owner_only', 'Only an owner of this community can send this reminder.');
    }
    if (!getProfileSwitches().beans) {
        throw new GiftReminderError(409, 'no_beans', 'This community has no Beans, so no credit is waiting on a first Offer.');
    }
    assertPlainTablesWritable();
    return db.transaction(() => {
        const last = readGiftReminder();
        const nextAt = nextAtOf(last, now);
        if (last && nextAt) {
            throw new GiftReminderError(409, 'reminded_recently',
                `A reminder went on ${last.at.slice(0, 10)}. The next can go from ${nextAt.slice(0, 10)}.`,
                { reminded: { at: last.at, count: last.count }, nextAt });
        }
        const community = directoryName();
        const notices: VoucherNotice[] = [];
        for (const { pk, gift } of holders()) {
            if (gift.open || !remindable(pk, now)) continue;
            const title = gaveYouTitleFor(gift, community);
            const body = GIFT_TELL_WORDS.ask;
            const data = { kind: GIFT_REMINDER_KIND, amount: gift.held_c };
            notices.push({ to: pk, title, body, data, id: keepNotice(pk, title, body, data, now) });
        }
        if (notices.length === 0) {
            throw new GiftReminderError(409, 'nobody_to_remind',
                `Nobody would hear it now: no credit is waiting on a first Offer, or each person was given theirs in the last ${GIFT_REMINDER_DAYS} days and told then.`);
        }
        const at = new Date(now).toISOString();
        const stamp: GiftReminderStamp = { at, by: actor, count: notices.length };
        db.prepare("INSERT INTO node_config (key, value) VALUES ('gift_reminder', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
            .run(JSON.stringify(stamp));
        return { answer: { reminded: { at, count: notices.length }, nextAt: new Date(now + WINDOW_MS).toISOString() }, notices };
    })();
}
