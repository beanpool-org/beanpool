/**
 * The Home card for credit someone gave you, its one-line band, the thank-you, the ideas sheet and the spending sheet:
 * what both apps draw, worked out once here from the node's answer (scratch/fable-design/DESIGN-credit-unlock-offer-fable.md
 * §2.5–§2.8, slice FO2; Marty, 4 + 5 Dec 2026). The phone and the web draw the rows and hand a row's `opening` to their own
 * composer door; neither composes a sentence, a figure or a choice of card.
 *
 * - **Who sees the card** (§2.5): a member whose `me.gift` waits. The node leaves `me.gift` out for a member with no gift,
 *   a frozen line, a suspended member and an opening more than 7 days old; where Beans are off there is no card.
 * - **Not now, and the thank-you** are kept in the Home layout's own `dismissed` map (`{ key: date }`, as the community
 *   welcome's ×: home-welcome.ts COMMUNITY_WELCOME_DISMISSED_KEY), so the phone and the web agree. Two fixed keys, each
 *   holding the moment it was pressed: a gift that arrives after "Not now" shows the full card again, once; a waiting that
 *   comes back after a thank-you (a person removed their only Offer, D6) shows it again too; a second opening is thanked.
 * - **The spending sheet** (§2.7) is drawn from the node's refusal (`code` and `gift` beside the sentence), never from a
 *   guess: GIFT_WAITING names the gift, OFFER_FIRST is the Need door with no gift.
 */
import {
    GIFT_WORDS, giftAskLine, giftFactsOf, giftHeadline, giftNames, giftTakenDownLine, giftThanksTitle, giftWaitingTitle,
    giftYoursLine, type GiftFacts, type GiftGiver,
} from './gift-words.js';
import type { PricingGuideItem } from './pricing-catalog.js';
import { GIFT_IDEAS, GIFT_IDEAS_NARROW, starterOffersFor } from './starter-offers.js';
import { STARTER_SHEET_WORDS, starterRowFor, type StarterRow } from './starter-sheet.js';
import { t } from './words.js';

/** The Home layout's `dismissed` keys (home-frame.ts: at most 32 characters, a date each). */
export const GIFT_NOT_NOW_KEY = 'gift-not-now';
export const GIFT_THANKED_KEY = 'gift-thanked';

/** What the Home card is built from: the node's answer and what the app already holds. */
export interface GiftCardInput {
    /** Home answer `me.gift` (DESIGN §2.11), as the node sent it. */
    gift: unknown;
    /** The Post answer's `giftOpened`, right after the Post that opened it (§2.8): the thank-you, even before Home is read again. */
    opened?: unknown;
    /** The community's own name, as the app shows it (never written into code: it comes from the node). */
    community: string;
    /** The member's own name, for the thank-you. */
    me: string;
    /** The Home layout's `dismissed` map. */
    dismissed?: Readonly<Record<string, string>> | null;
    /** The categories the member starred, for the ideas sheet. */
    stars?: readonly unknown[] | null;
    /** Whether Beans show here. No Beans (the worldwide community): no card. */
    beans: boolean;
    /** The community's price guide, when the app has it. */
    guide?: readonly PricingGuideItem[] | null;
    /** A wide card (the web from 640 px): Marty's whole sentence and all five ideas. */
    wide?: boolean;
    /** The band was tapped: the full card, whatever "Not now" says. */
    expand?: boolean;
}

interface GiftCardBase {
    /** Whose photo the card shows: the first person who gave it. Not a button (small cards never open a profile). Null: only the community gave. */
    giver: GiftGiver | null;
    /** The `dismissed` key the card's own put-away writes ("Not now" or Done); the app stamps it with the moment it was pressed. */
    dismiss: { key: string };
}

/** The full card (§2.5, mockup frame 1). */
export interface GiftCardFull extends GiftCardBase {
    kind: 'card';
    headline: string;
    /** Under the headline: "Share one thing…", or after a person removed their only Offer, "Your offer was taken down…". */
    sub: string;
    /** The ask, whole; and without "It can be small.", which the stop rule drops first at 320 × 569, text at 1.3× (§2.5). */
    ask: string;
    askShort: string;
    /** Marty's whole sentence: wide only. */
    more: string | null;
    /** Three ideas on a narrow card, five on a wide one. A tap opens the composer filled in. */
    rows: StarterRow[];
    moreIdeas: string;
    notNow: string;
}

/** The one line after "Not now" (§2.5, frame 2): it stays while the Beans wait; a tap opens the card (`expand`). */
export interface GiftCardBand extends GiftCardBase {
    kind: 'band';
    /** "Your 100 Beans from Marty are waiting": the app draws its ›. */
    text: string;
}

/** The thank-you (§2.8, frame 5): words only, no payout. */
export interface GiftCardThanks extends GiftCardBase {
    kind: 'thanks';
    title: string;
    lines: string[];
    seeOffer: string;
    done: string;
}

export type GiftCard = GiftCardFull | GiftCardBand | GiftCardThanks;

const when = (iso: string | null | undefined): number => (typeof iso === 'string' ? Date.parse(iso) : NaN);
/** a is later than b; a missing b counts as never, a missing a as no. */
const later = (a: string | null | undefined, b: string | null | undefined): boolean => {
    const x = when(a);
    if (!Number.isFinite(x)) return false;
    const y = when(b);
    return !Number.isFinite(y) || x > y;
};

/** The five ideas as rows: the first three on a narrow card. */
function ideaRows(opts: { beans: boolean; guide?: readonly PricingGuideItem[] | null }, count: number): StarterRow[] {
    return GIFT_IDEAS.slice(0, count).map((idea) => starterRowFor(idea, opts, idea.emoji));
}

/**
 * Which card Home draws for the gift, and its words, or null for none. First match wins: no Beans, no gift or nobody to
 * name: none; just opened (the Post answer) or opened and not thanked since: the thank-you; waiting: the full card, unless
 * "Not now" was pressed after the latest gift arrived and after the last thank-you (then the band); anything else: none.
 */
export function giftCard(input: GiftCardInput): GiftCard | null {
    if (!input.beans) return null;
    const dismissed = input.dismissed ?? {};
    const justOpened = giftFactsOf(input.opened, true);
    const home = giftFactsOf(input.gift);
    const g: GiftFacts | null = justOpened ?? home;
    if (!g) return null;
    const giver = g.from[0] ?? null;

    if (g.open) {
        // The opening the card thanks for: the Post answer's (always), or Home's while it was not closed since it opened.
        const thank = justOpened !== null || (g.openedAt !== null && later(g.openedAt, dismissed[GIFT_THANKED_KEY]));
        const yours = giftYoursLine(g, input.community);
        if (!thank || !yours) return null;
        return {
            kind: 'thanks',
            giver,
            dismiss: { key: GIFT_THANKED_KEY },
            title: giftThanksTitle(input.me),
            lines: [t(GIFT_WORDS.up), yours],
            seeOffer: t(GIFT_WORDS.seeOffer),
            done: t(GIFT_WORDS.done),
        };
    }

    const headline = giftHeadline(g, input.community);
    const waiting = giftWaitingTitle(g, input.community);
    if (!headline || !waiting) return null;
    const notNow = dismissed[GIFT_NOT_NOW_KEY];
    const full = input.expand === true || notNow === undefined
        // A gift that arrived after "Not now" shows the full card again, once (§2.5).
        || later(g.latestAt, notNow)
        // Waiting again after a thank-you (a person removed their only Offer, D6): the full card with its "taken down" line.
        || (g.again && later(dismissed[GIFT_THANKED_KEY], notNow));
    if (!full) return { kind: 'band', giver, dismiss: { key: GIFT_NOT_NOW_KEY }, text: waiting };
    const wide = input.wide === true;
    return {
        kind: 'card',
        giver,
        dismiss: { key: GIFT_NOT_NOW_KEY },
        headline,
        sub: g.again ? giftTakenDownLine(g) : t(GIFT_WORDS.sub),
        ask: t(GIFT_WORDS.ask),
        askShort: t(GIFT_WORDS.askShort),
        more: wide ? t(GIFT_WORDS.more) : null,
        rows: ideaRows(input, wide ? GIFT_IDEAS.length : GIFT_IDEAS_NARROW),
        moreIdeas: t(GIFT_WORDS.moreIdeas),
        notNow: t(GIFT_WORDS.notNow),
    };
}

/** The ideas sheet "More ideas ›" and "Post my Offer" open (§2.6). */
export interface GiftIdeasSheet {
    title: string;
    /** Marty's whole sentence: "Something you love doing, …". */
    lead: string;
    /** "Pick one. Every word is yours to change before it posts." */
    note: string;
    /** The five ideas, then up to three from what the member starred (none twice). */
    rows: StarterRow[];
    /** "Something else": the blank form. */
    other: { title: string; label: string };
    /** "Not sure? Ask Marty ›" when a person gave the credit: it opens a chat with them (the welcome's "Say hello" door). */
    ask: { text: string; giver: GiftGiver } | null;
}

/**
 * The ideas sheet: all five ideas, then up to three drafts from what the member starred (a draft that is one of the five is
 * not shown twice; nothing starred adds nothing), then "Something else". `gift`: the gift from any answer that carries it
 * (Home's `me.gift`, a refusal's `gift`), for "Not sure? Ask {name} ›"; without a person to ask, no such line.
 */
export function giftIdeasSheet(opts: { stars?: readonly unknown[] | null; beans: boolean; guide?: readonly PricingGuideItem[] | null; gift?: unknown }): GiftIdeasSheet {
    const ideas = new Set<string>(GIFT_IDEAS.map((idea) => idea.title));
    const starred = starterOffersFor(opts.stars, { fallback: false }).filter((draft) => !ideas.has(draft.title));
    const giver = giftFactsOf(opts.gift)?.from[0] ?? null;
    return {
        title: t(STARTER_SHEET_WORDS.title),
        lead: t(GIFT_WORDS.more),
        note: t(STARTER_SHEET_WORDS.note),
        rows: [...ideaRows(opts, GIFT_IDEAS.length), ...starred.map((draft) => starterRowFor(draft, opts))],
        other: { title: t(STARTER_SHEET_WORDS.other), label: t(STARTER_SHEET_WORDS.otherLabel) },
        ask: giver ? { text: giftAskLine(giver.name), giver } : null,
    };
}

/** The one sheet at the moment of spending (§2.7, frame 4), or at the Need door. */
export interface GiftSpendSheet {
    code: 'GIFT_WAITING' | 'OFFER_FIRST';
    giver: GiftGiver | null;
    /** "Your 100 Beans from Marty are waiting" (GIFT_WAITING); null at the Need door with no gift. */
    title: string | null;
    /** "Share one thing you could offer, and they're yours to use." or "Share one thing you could offer first. Then ask for anything." */
    line: string;
    /** "Post my Offer": opens the ideas sheet; after posting the member comes back to what they were doing. */
    post: string;
    notNow: string;
}

/**
 * The spending sheet from the node's refusal (its `code` and `gift`, beside the sentence: DESIGN §2.11), or null for any
 * other refusal: the app then shows the node's own sentence, as it always has. GIFT_WAITING with a gift nobody can be named
 * for is null too: the node's sentence says it. Paying a bill (§2.7) refuses with the bill door's own code,
 * `bill_gift_waiting` (apps/server/src/routes/bills.ts respondBillRefusal), with the same gift beside it: the same sheet.
 */
export function giftSpendSheet(refusal: unknown, community: string): GiftSpendSheet | null {
    const r = refusal && typeof refusal === 'object' ? (refusal as Record<string, unknown>) : null;
    const code = r?.code;
    const post = t(GIFT_WORDS.post);
    const notNow = t(GIFT_WORDS.notNow);
    if (code === 'OFFER_FIRST') return { code, giver: null, title: null, line: t(GIFT_WORDS.offerFirst), post, notNow };
    if (code !== 'GIFT_WAITING' && code !== 'bill_gift_waiting') return null;
    const g = giftFactsOf(r?.gift);
    if (!g || g.open) return null;
    const title = giftWaitingTitle(g, community);
    if (!title || giftNames(g, community).length === 0) return null;
    return { code: 'GIFT_WAITING', giver: g.from[0] ?? null, title, line: t(GIFT_WORDS.sub), post, notNow };
}
