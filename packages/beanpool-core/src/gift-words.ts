/**
 * Credit someone gave you, and the first Offer that opens it: the words, one table for the phone and the web
 * (scratch/fable-design/DESIGN-credit-unlock-offer-fable.md §2.4, slice FO2; Marty, 4 + 5 Dec 2026: "yes to all credit
 * unlock picks, go").
 *
 * - **Personal and warm.** The giver's name, never the system: "Marty gave you 100 Beans of credit". A person comes before
 *   the community ("Marty and Riverside gave you 1,100 Beans of credit"); a giver who has left is not named (the node
 *   leaves them out of `from`), and with nobody to name, the community is.
 * - **Invite, never lecture.** Never "free", "unlock", "locked", "required", "must" or "contribution". "{n}" is always
 *   followed by "Bean" or "Beans", as the figure counts in the member's language: "1 Bean", "1.5 Beans", "100 Beans" (walk
 *   of 25 Dec 2026: "Pip gave you 1 Beans of credit"). Short for 320 dp at 1.3×.
 * - **The same names as the node.** {@link giftNames} is the node's own rule (apps/server/src/engine/credit-unlock.ts
 *   giftWaitingLine): the people, biggest first, then the community when it gave part or when nobody else is named. So the
 *   sentence an app draws before the tap is the sentence the node sends on a refusal.
 *
 * Pure: every sentence is a `word()` key or a `t()` / `tn()` call, shown in the member's language. No figure is worked out
 * here; every amount is the node's, in whole hundredths of a Bean.
 */
import { formatHundredths, isHundredths, type Hundredths } from './hundredths.js';
import { currentLanguage, pluralCategory, t, tn, word } from './words.js';

/** The words with no figure and no name in them (DESIGN §2.4). Shown through t(). */
export const GIFT_WORDS = {
    /** Under the card's headline. */
    sub: word("Share one thing you could offer, and they're yours to use."),
    /** The ask, whole. */
    ask: word("A community flourishes when each of us shares something. What's one thing you could offer? It can be small."),
    /** The ask without its last sentence: the card's stop rule at 320 × 569, text at 1.3× (DESIGN §2.5). */
    askShort: word("A community flourishes when each of us shares something. What's one thing you could offer?"),
    /** The rest of Marty's sentence: wide screens, and the ideas sheet. */
    more: word("Something you love doing, something you're good at, or something you have plenty of."),
    moreIdeas: word('More ideas ›'),
    notNow: word('Not now'),
    /** The one button, at the card, the spending sheet and the Need door (decided 5 Dec 2026: a capital O). */
    post: word('Post my Offer'),
    /** The thank-you's first line, and its two buttons. */
    up: word('Your offer is up for your neighbours to see.'),
    seeOffer: word('See my Offer'),
    done: word('Done'),
    /** The Need door, for a member who holds no gift (`offer_first`; the node's own sentence, N). */
    offerFirst: word('Share one thing you could offer first. Then ask for anything.'),
    /** The photo box, in a form opened from an idea (D5: every listing still needs a photo). */
    photo: word('Add one photo: you, your garden, your tools, anything that shows it.'),
    /** Owners, on the Community health panel (D4): the button. */
    remind: word('Remind them'),
} as const;

/** One person who gave part of the gift, as the node names them. */
export interface GiftGiver {
    pubkey: string | null;
    name: string;
}

/**
 * The gift, as any answer that carries it is read: Home's `me.gift` (DESIGN §2.11: `state`, `amount_c`, `from`,
 * `community`, `latestAt`, `again`, `openedAt`), a refusal's `gift` (`held_c`, `open`, `from`, `community`), or the Post
 * answer's `giftOpened` (`amount_c`, `from`, `community`, read as opened).
 */
export interface GiftFacts {
    amount_c: Hundredths;
    open: boolean;
    /** The people who gave it, biggest first, each with a name. */
    from: GiftGiver[];
    /** The community gave part of it (an admin confirmed them: the known floor). */
    community: boolean;
    /** When the latest piece arrived (ISO), where the answer says. */
    latestAt: string | null;
    /** When the earliest Offer that counts was posted, on an opened gift (ISO), where the answer says. */
    openedAt: string | null;
    /** Waiting again: a person removed their only Offer (D6). */
    again: boolean;
}

const isoOrNull = (v: unknown): string | null => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null);

/**
 * The gift from a node's answer, or null when there is none to speak of: no answer, an amount that is not a whole number
 * of hundredths above 0. Unknown fields are ignored and a missing one reads as no, so an older or newer node's answer never
 * throws. `opened`: the answer is the Post answer's `giftOpened`, which is an opening by what it is.
 */
export function giftFactsOf(answer: unknown, opened = false): GiftFacts | null {
    const a = answer && typeof answer === 'object' ? (answer as Record<string, unknown>) : null;
    if (!a) return null;
    const amount = isHundredths(a.amount_c) ? a.amount_c : isHundredths(a.held_c) ? a.held_c : 0;
    if (amount <= 0) return null;
    const from: GiftGiver[] = [];
    for (const g of Array.isArray(a.from) ? a.from : []) {
        const row = g && typeof g === 'object' ? (g as Record<string, unknown>) : null;
        const name = typeof row?.name === 'string' ? row.name.trim() : '';
        if (!name) continue;
        from.push({ pubkey: typeof row?.pubkey === 'string' ? row.pubkey : typeof row?.key === 'string' ? row.key : null, name });
    }
    return {
        amount_c: amount,
        open: opened || a.state === 'opened' || a.open === true,
        from,
        community: a.community === true,
        latestAt: isoOrNull(a.latestAt),
        openedAt: isoOrNull(a.openedAt),
        again: a.again === true,
    };
}

/**
 * Who the sentences name, in order: the people (biggest first), then the community when it gave part, or when no person is
 * named. The node's own rule (credit-unlock.ts giftWaitingLine). Empty only when nobody can be named at all: no person and
 * no community name.
 */
export function giftNames(g: Pick<GiftFacts, 'from' | 'community'>, community: string | null | undefined): string[] {
    const names = g.from.map((p) => p.name);
    const here = typeof community === 'string' ? community.trim() : '';
    if ((g.community || names.length === 0) && here) names.push(here);
    return names;
}

/** How many Beans a figure in hundredths is, the number a sentence's plural reads: 100 is one Bean, 150 is 1.5. */
export const beansOfHundredths = (c: Hundredths): number => c / 100;

/**
 * The sentence for one, two, or three and more names: one copy of the choice, so every sentence below counts the same way.
 * Each names its Beans by their own count (`one` and `two` are plurals of the Beans); three and more count the people too,
 * so the Beans' form picks between two sentences: `manyOne` when the figure reads as one Bean in the member's language.
 */
function byNames(
    names: string[],
    c: Hundredths,
    one: (beans: number, v: { n: string; name: string }) => string,
    two: (beans: number, v: { n: string; name: string; other: string }) => string,
    many: (count: number, v: { beans: string; name: string }) => string,
    manyOne: (count: number, v: { beans: string; name: string }) => string,
): string | null {
    const n = formatHundredths(c);
    const beans = beansOfHundredths(c);
    if (names.length === 0) return null;
    if (names.length === 1) return one(beans, { n, name: names[0]! });
    if (names.length === 2) return two(beans, { n, name: names[0]!, other: names[1]! });
    const v = { beans: n, name: names[0]! };
    return pluralCategory(currentLanguage(), beans) === 'one' ? manyOne(names.length - 1, v) : many(names.length - 1, v);
}

/** "Marty gave you 100 Beans of credit": the card's headline (and the "gave you" notice's title, N). Null with nobody to name. */
export function giftHeadline(g: GiftFacts, community: string | null | undefined): string | null {
    return byNames(giftNames(g, community), g.amount_c,
        (b, v) => tn(b, '{name} gave you {n} Bean of credit', '{name} gave you {n} Beans of credit', v),
        (b, v) => tn(b, '{name} and {other} gave you {n} Bean of credit', '{name} and {other} gave you {n} Beans of credit', v),
        (c, v) => tn(c, '{name} and {n} other gave you {beans} Beans of credit', '{name} and {n} others gave you {beans} Beans of credit', v),
        (c, v) => tn(c, '{name} and {n} other gave you {beans} Bean of credit', '{name} and {n} others gave you {beans} Bean of credit', v));
}

/** "Your 100 Beans from Marty are waiting": the one-line band (the app draws its ›) and the spending sheet's title. */
export function giftWaitingTitle(g: GiftFacts, community: string | null | undefined): string | null {
    return byNames(giftNames(g, community), g.amount_c,
        (b, v) => tn(b, 'Your {n} Bean from {name} is waiting', 'Your {n} Beans from {name} are waiting', v),
        (b, v) => tn(b, 'Your {n} Bean from {name} and {other} is waiting', 'Your {n} Beans from {name} and {other} are waiting', v),
        (c, v) => tn(c, 'Your {beans} Beans from {name} and {n} other are waiting', 'Your {beans} Beans from {name} and {n} others are waiting', v),
        (c, v) => tn(c, 'Your {beans} Bean from {name} and {n} other is waiting', 'Your {beans} Bean from {name} and {n} others is waiting', v));
}

/**
 * The node's spending sentence, whole (N: the same keys as apps/server/src/engine/credit-unlock.ts giftWaitingLine): the
 * Ledger's note while the gift waits, and a bill's line.
 */
export function giftWaitingLine(g: GiftFacts, community: string | null | undefined): string | null {
    return byNames(giftNames(g, community), g.amount_c,
        (b, v) => tn(b,
            "Your {n} Bean from {name} is waiting. Share one thing you could offer, and it's yours to use.",
            "Your {n} Beans from {name} are waiting. Share one thing you could offer, and they're yours to use.", v),
        (b, v) => tn(b,
            "Your {n} Bean from {name} and {other} is waiting. Share one thing you could offer, and it's yours to use.",
            "Your {n} Beans from {name} and {other} are waiting. Share one thing you could offer, and they're yours to use.", v),
        (c, v) => tn(c,
            "Your {beans} Beans from {name} and {n} other are waiting. Share one thing you could offer, and they're yours to use.",
            "Your {beans} Beans from {name} and {n} others are waiting. Share one thing you could offer, and they're yours to use.", v),
        (c, v) => tn(c,
            "Your {beans} Bean from {name} and {n} other is waiting. Share one thing you could offer, and it's yours to use.",
            "Your {beans} Bean from {name} and {n} others is waiting. Share one thing you could offer, and it's yours to use.", v));
}

/** "Your 100 Beans from Marty are yours to use.": the thank-you's second line. */
export function giftYoursLine(g: GiftFacts, community: string | null | undefined): string | null {
    return byNames(giftNames(g, community), g.amount_c,
        (b, v) => tn(b, 'Your {n} Bean from {name} is yours to use.', 'Your {n} Beans from {name} are yours to use.', v),
        (b, v) => tn(b, 'Your {n} Bean from {name} and {other} is yours to use.', 'Your {n} Beans from {name} and {other} are yours to use.', v),
        (c, v) => tn(c, 'Your {beans} Beans from {name} and {n} other are yours to use.', 'Your {beans} Beans from {name} and {n} others are yours to use.', v),
        (c, v) => tn(c, 'Your {beans} Bean from {name} and {n} other is yours to use.', 'Your {beans} Bean from {name} and {n} others is yours to use.', v));
}

/** After a person removed their only Offer (D6): the card's line under the headline. */
export function giftTakenDownLine(g: Pick<GiftFacts, 'amount_c'>): string {
    return tn(beansOfHundredths(g.amount_c),
        "Your offer was taken down, so your {n} Bean is waiting again. Share one thing you could offer, and it's yours to use.",
        "Your offer was taken down, so your {n} Beans are waiting again. Share one thing you could offer, and they're yours to use.",
        { n: formatHundredths(g.amount_c) });
}

/** "Thank you, Sam": the thank-you's title. */
export function giftThanksTitle(me: string): string {
    return t('Thank you, {me}', { me: me.trim() });
}

/** "Not sure? Ask Marty ›": in the ideas sheet when a person gave the credit; it opens a chat with them. */
export function giftAskLine(name: string): string {
    return t('Not sure? Ask {name} ›', { name });
}

/** Owners, on the Community health panel (D4): counts only, never names. */
export const giftOwnerWords = {
    /** "31 people have Beans waiting on a first Offer." */
    waiting: (count: number) => tn(count, '{n} person has Beans waiting on a first Offer.', '{n} people have Beans waiting on a first Offer.'),
    /** "Reminded 31 people on 5 Dec. You can remind again from 4 Jan." Both dates written as the app writes a date. */
    reminded: (count: number, on: string, next: string) =>
        tn(count, 'Reminded {n} person on {date}. You can remind again from {next}.', 'Reminded {n} people on {date}. You can remind again from {next}.', { date: on, next }),
    remind: () => t(GIFT_WORDS.remind),
};
