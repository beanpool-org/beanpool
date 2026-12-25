/**
 * What the node tells about credit someone gave a member (slice FO1, "the node tells"; DESIGN-credit-unlock-offer-fable.md
 * §2.4, §2.8, §2.11). DECIDED (Marty, 4 Dec 2026, "go"; 5 Dec 2026, "yes to all credit unlock picks, go", D3: the giver
 * hears). The rule itself is engine/credit-unlock.ts; this file says it to people and moves no Bean.
 *
 *   homeGift(member)        Home's `me.gift`: the reader's own gift, waiting or just opened (never anyone else's)
 *   offerOpeners / offerOpened   inside the Post that makes an Offer (engine/posts.ts createPost, one transaction): who it
 *                           opens a gift for, the Post answer's `giftOpened`, and the givers' kept notices (D3)
 *   gaveYouNotice           "{name} gave you {n} Beans of credit", then the ask: a vouch from a profile, a member's gift of
 *                           credit line, an admin's confirmation (engine/vouchers.ts, credit-gift.ts, credit-notices.ts)
 *   gaveYouTitleFor         the same title for a whole gift, every giver named as the card names them: the owners' reminder
 *                           (engine/gift-reminder.ts, slice FO5, D4)
 *
 * The giver's notice (D3) goes inside the Post that turns `shared` from no to yes, when the member holds a gift then and no
 * Offer of theirs was ever taken away by a person: so once per member, with nothing stored to remember it (after it, a gift
 * waits again only through such a removal, and a re-opening tells no giver). To each person named on the card (up to three,
 * the biggest gift first), or, when only the community gave, to whoever invited them; never a giver who has left or is
 * suspended, never the member, never one who blocked the member or whom the member blocked (both ways, as the starred-Need
 * push: engine/member-blocks.ts header, asked-push.ts); for a group's Offer only givers in that group. It carries the
 * member's name and the Offer's title (cut at 120), no Beans and no balance, kept and pushed as the credit notices are,
 * data kind `first_offer` with `screen: 'post'`, so a tap opens the Offer on both apps (native push-notice-check.ts
 * noticeRoute, pwa NeedsYouIcons.tsx).
 *
 * A kept notice's title holds 80 characters (kept-notices.ts NOTICE_LIMITS; a longer one is not kept at all). A name is not
 * bounded at sign-up, so each title cuts the name with "…" to fit: never a notice left unkept for a long name.
 *
 * Every read here is of the trust profile and the posts, never the ledger (getBalance charges as it reads): these run inside
 * a writer's transaction.
 */
import { formatHundredths, word, wordsFor } from '@beanpool/core';
import { db } from '../db/db.js';
import { getProfileSwitches } from '../config/node-profile.js';
import { getMember, getMemberTrustProfile, offerRemovedByAPerson, readsAsMember, sharedOffer, sharedOfferAt } from '../state-engine.js';
import { giftOf, GIVERS_NAMED, type Gift, type Giver } from './credit-unlock.js';
import { keepNotice, NOTICE_LIMITS } from './kept-notices.js';
import { hasBlocked } from './member-blocks.js';
import { invitedByOf } from './way-back.js';
import type { VoucherNotice } from './vouchers.js';

// Sentences with values in them, in English as the words layer writes them; their drafts are in apps/server/words.
const { t: tr, tn: trn } = wordsFor('en');

export const GIFT_TELL_WORDS = {
    /** After "{name} gave you {n} Beans of credit", while no Offer of theirs counts yet (DESIGN §2.4, N). */
    ask: word("What's one thing you could offer your community? Share one, and they're yours to use."),
    /** The same, once they have shared one. */
    yours: word("They're yours to use."),
} as const;

/** How long Home keeps the thank-you after the Offer that opened the gift (DESIGN §2.5, §2.11). */
export const THANKED_DAYS = 7;
/** The most of an Offer's title the giver's notice carries (DESIGN §2.8). */
export const FIRST_OFFER_TITLE_CHARS = 120;

const B = (c: number) => formatHundredths(c, 'en');
const DAY_MS = 24 * 60 * 60 * 1000;

/** `render(name)`, with the name cut with "…" until the whole fits a kept notice's title (never left unkept). */
function fittedTitle(render: (name: string) => string, name: string): string {
    const whole = render(name);
    if (whole.length <= NOTICE_LIMITS.title) return whole;
    const chars = Array.from(name);
    while (chars.length > 1) {
        chars.pop();
        const cut = render(`${chars.join('').trimEnd()}…`);
        if (cut.length <= NOTICE_LIMITS.title) return cut;
    }
    return render('…');
}

/** "{name} gave you {n} Beans of credit", within 80 characters (DESIGN §2.4, N). */
export function gaveYouTitle(name: string, amount_c: number): string {
    return fittedTitle((who) => trn(amount_c / 100, '{name} gave you {n} Bean of credit', '{name} gave you {n} Beans of credit', { name: who, n: B(amount_c) }), name);
}

/**
 * "{name} gave you {n} Beans of credit" for a whole gift (DESIGN §2.4, N): the card's headline, as the owners' reminder
 * sends it (engine/gift-reminder.ts, D4). The same givers and the same count as the spending sentence (credit-unlock.ts
 * giftWaitingLine): the people first, biggest first, then the community when it gave part or nobody is named; "{name} and
 * {other}" for two; "{name} and {n} others" for more, {n} counting every other giver. Within 80 characters: each name is
 * cut with "…" until the whole fits, never a notice left unkept.
 */
export function gaveYouTitleFor(g: Gift, community: string): string {
    const names = g.from.slice(0, GIVERS_NAMED).map((p) => p.name);
    const withCommunity = g.community || g.people === 0;
    if (withCommunity) names.push(community);
    const givers = g.people + (withCommunity ? 1 : 0);
    const n = B(g.held_c);
    // "1 Bean", "1.5 Beans": counted as core's gift-words counts them (English here: one is exactly 1).
    const beans = g.held_c / 100;
    const render = (who: string[]): string => givers <= 1 ? trn(beans, '{name} gave you {n} Bean of credit', '{name} gave you {n} Beans of credit', { name: who[0] ?? '', n })
        : givers === 2 ? trn(beans, '{name} and {other} gave you {n} Bean of credit', '{name} and {other} gave you {n} Beans of credit', { name: who[0] ?? '', other: who[1] ?? '', n })
        : g.held_c === 100 ? trn(givers - 1, '{name} and {n} other gave you {beans} Bean of credit', '{name} and {n} others gave you {beans} Bean of credit', { name: who[0] ?? '', beans: n })
        : trn(givers - 1, '{name} and {n} other gave you {beans} Beans of credit', '{name} and {n} others gave you {beans} Beans of credit', { name: who[0] ?? '', beans: n });
    const whole = render(names);
    if (whole.length <= NOTICE_LIMITS.title) return whole;
    let most = Math.max(1, ...names.map((s) => Array.from(s).length));
    while (most > 1) {
        most--;
        const cut = render(names.map((s) => {
            const chars = Array.from(s);
            return chars.length > most ? `${chars.slice(0, most).join('').trimEnd()}…` : s;
        }));
        if (cut.length <= NOTICE_LIMITS.title) return cut;
    }
    return render(names.map(() => '…'));
}

/** "{name} just shared their first offer", within 80 characters (DESIGN §2.4, N; D3). */
export function firstOfferTitle(name: string): string {
    return fittedTitle((who) => tr('{name} just shared their first offer', { name: who }), name);
}

/** The giver's notice's line: the Offer's title, cut at 120 characters, and "Take a look." (DESIGN §2.4, N). */
export function firstOfferBody(title: string): string {
    const chars = Array.from(title.trim());
    const shown = chars.length > FIRST_OFFER_TITLE_CHARS ? `${chars.slice(0, FIRST_OFFER_TITLE_CHARS - 1).join('').trimEnd()}…` : chars.join('');
    return tr('“{title}”. Take a look.', { title: shown });
}

/** The ask, or "They're yours to use." once an Offer of theirs counts. */
export function giftLine(member: string): string {
    return sharedOffer(member) ? GIFT_TELL_WORDS.yours : GIFT_TELL_WORDS.ask;
}

const isEnterprise = (pk: string) => !!(db.prepare('SELECT is_treasury FROM members WHERE public_key = ?').get(pk) as { is_treasury?: number } | undefined)?.is_treasury;

/** The gift as the trust profile reads it now (a freeze, the cap and a keeper's known pledges all counted), no ledger read. */
export function giftHeld(member: string): Gift {
    if (isEnterprise(member)) return { held_c: 0, open: false, from: [], people: 0, community: false };
    const p = getMemberTrustProfile(member);
    return giftOf(member, { knownGrant_c: p.knownGrant, roomHeld_c: p.roomHeld });
}

/**
 * The gift as an answer carries it: the amount, up to three people (biggest first), how many people gave in all (so "{name}
 * and {count} others" reads the same as the node's own sentence, engine/credit-unlock.ts giftWaitingLine, and a refusal's
 * `gift` names the same three and the same count), and whether the community gave part (its known floor).
 */
export interface GiftFace { amount_c: number; from: Giver[]; people: number; community: boolean }

export function giftFace(g: Gift): GiftFace {
    return { amount_c: g.held_c, from: g.from.slice(0, GIVERS_NAMED), people: g.people, community: g.community };
}

/** Home's `me.gift` (DESIGN §2.11): the reader's own, waiting or just opened. */
export interface HomeGift extends GiftFace {
    state: 'waiting' | 'opened';
    /** When the latest piece arrived (a vouch, a gift of credit line, the confirmation): a new gift after "Not now" shows the card again. */
    latestAt: string | null;
    /** Waiting again: a person took away an Offer of theirs that counted (a final removal). */
    again: boolean;
    /** With `opened`: when the Offer that opened it was posted, the thank-you's key (a re-opening after a removal is thanked too). */
    openedAt: string | null;
}

const isoOf = (t: string | null | undefined): string | null => {
    const ms = typeof t === 'string' ? Date.parse(t) : NaN;
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};

/** When the first and the latest piece of the gift arrived: the room people gave them, and the confirmation that gives the known floor. */
function giftTimes(member: string, community: boolean): { earliest: string | null; latest: string | null } {
    const room = db.prepare('SELECT MIN(at) AS first, MAX(at) AS last FROM room_gifts WHERE to_pubkey = ? AND from_pubkey != to_pubkey')
        .get(member) as { first: string | null; last: string | null };
    const conf = community
        ? db.prepare(`SELECT MIN(CASE WHEN needs_second = 1 THEN seconded_at ELSE confirmed_at END) AS first,
                             MAX(CASE WHEN needs_second = 1 THEN seconded_at ELSE confirmed_at END) AS last
                        FROM confirmations WHERE member_pubkey = ? AND revoked_at IS NULL AND (needs_second = 0 OR seconded_at IS NOT NULL)`)
            .get(member) as { first: string | null; last: string | null }
        : { first: null, last: null };
    const firsts = [isoOf(room.first), isoOf(conf.first)].filter((t): t is string => t !== null).sort();
    const lasts = [isoOf(room.last), isoOf(conf.last)].filter((t): t is string => t !== null).sort();
    return { earliest: firsts[0] ?? null, latest: lasts[lasts.length - 1] ?? null };
}

/**
 * The reader's own gift for Home (DESIGN §2.11): `waiting` while no Offer of theirs counts; `opened` for THANKED_DAYS after
 * the Offer that opened it, when they already held a gift as it was posted. Undefined with no gift (none given, a frozen
 * line, an enterprise, Beans off here), a gift that arrived after their first Offer (nothing waited), or an opening older
 * than THANKED_DAYS.
 */
export function homeGift(member: string, now: number = Date.now()): HomeGift | undefined {
    if (!getProfileSwitches().beans) return undefined;
    const gift = giftHeld(member);
    if (gift.held_c <= 0) return undefined;
    const { earliest, latest } = giftTimes(member, gift.community);
    if (!gift.open) return { state: 'waiting', ...giftFace(gift), latestAt: latest, again: offerRemovedByAPerson(member), openedAt: null };
    const openedAt = isoOf(sharedOfferAt(member));
    if (!openedAt || !earliest || earliest > openedAt) return undefined;
    if (now - Date.parse(openedAt) > THANKED_DAYS * DAY_MS) return undefined;
    return { state: 'opened', ...giftFace(gift), latestAt: latest, again: false, openedAt };
}

/** What the Post that made an Offer opened, and the notices it kept (told once it has committed: state-engine.ts createPost). */
export interface OfferOpened { giftOpened?: GiftFace; notices: VoucherNotice[] }

/**
 * Before the Offer's row is written, inside createPost's transaction: the members it could open a gift for (its author, and
 * the keeper who posted it for an enterprise, D2), those with no Offer that counts yet. An enterprise holds no gift.
 */
export function offerOpeners(keys: ReadonlyArray<string | null | undefined>): string[] {
    return [...new Set(keys.filter((k): k is string => typeof k === 'string' && k.length > 0))]
        .filter((k) => !isEnterprise(k) && !sharedOffer(k));
}

const inGroup = (pk: string, groupId: string | null | undefined) =>
    !!groupId && !!db.prepare("SELECT 1 FROM group_members WHERE group_id = ? AND member_pubkey = ? AND status = 'active'").get(groupId, pk);

/**
 * Who hears that `member` shared a first Offer (DESIGN §2.8): the people named on the card, else whoever invited them. Never
 * one who blocked the member, nor one the member blocked: no push about a blocked member's doings reaches the person who
 * blocked them (engine/member-blocks.ts header), and, as the starred-Need push (asked-push.ts), the member's own block
 * keeps their Offer from being pointed at the person they blocked. The inviter's fallback reads the same.
 */
function giversToTell(member: string, gift: Gift, post: { audienceScope: string; targetGroupId?: string | null }): string[] {
    const people = gift.from.slice(0, GIVERS_NAMED).map((g) => g.pubkey);
    const inviter = people.length === 0 && gift.community ? invitedByOf(member)?.key : undefined;
    const to = people.length > 0 ? people : inviter ? [inviter] : [];
    return [...new Set(to)].filter((r) => r !== member && readsAsMember(r) && !hasBlocked(r, member) && !hasBlocked(member, r)
        && (post.audienceScope !== 'group' || inGroup(r, post.targetGroupId)));
}

/**
 * After the Offer's row, in the same transaction: for each opener whose gift it opened (an Offer of theirs counts now, and
 * they hold a gift), `giftOpened` for the one who posted it (`actor`), and each giver's kept notice, unless a person ever
 * took away an Offer of theirs (then this is a re-opening, and no giver hears it again).
 */
export function offerOpened(openers: readonly string[], actor: string, post: { id: string; title: string; audienceScope: string; targetGroupId?: string | null }): OfferOpened {
    const out: OfferOpened = { notices: [] };
    for (const member of openers) {
        if (!sharedOffer(member)) continue;
        const gift = giftHeld(member);
        if (gift.held_c <= 0) continue;
        if (member === actor) out.giftOpened = giftFace(gift);
        if (offerRemovedByAPerson(member)) continue;
        const title = firstOfferTitle(getMember(member)?.callsign?.trim() ?? '');
        const body = firstOfferBody(post.title);
        const data = { kind: 'first_offer', screen: 'post', postId: post.id };
        for (const to of giversToTell(member, gift, post)) out.notices.push({ to, title, body, data, id: keepNotice(to, title, body, data) });
    }
    return out;
}

/**
 * "{name} gave you {n} Beans of credit", then the ask (or "They're yours to use." once an Offer of theirs counts), kept for
 * `to` inside the giving's own transaction (keepNotice never throws). `lead`: a sentence before the ask (an admin's
 * confirmation names who confirmed them). Told live and as a push once it has committed (engine/vouchers.ts tellVoucherNotice).
 */
export function gaveYouNotice(to: string, name: string, amount_c: number, data: Record<string, unknown>, lead?: string): VoucherNotice {
    const title = gaveYouTitle(name, amount_c);
    const body = lead ? `${lead} ${giftLine(to)}` : giftLine(to);
    return { to, title, body, data, id: keepNotice(to, title, body, data) };
}
