/**
 * The money words, once, for the phone and the web app (scratch/fable-design/DESIGN-money-words-2612-fable.md, slice MW0;
 * Marty, 27 Dec 2026: every one of the design's picks). One name for each money thing, and an amount is always a number and
 * the word: "15 Beans", never "B", never a picture on its own.
 *
 * - {@link beansAmount} / {@link signedBeans}: how an amount is written (§2.2). Zero never has a sign.
 * - {@link helpTimeWords}: "about 40 minutes of help" (§2.10).
 * - {@link howBeansCard}: the How Beans work card (§2.5). {@link MONEY_TIP_WORDS} and {@link priceTip}: the tips (§2.6).
 * - The level words (§2.7), the deal sentences (§2.4), the Ledger's row names (§2.8) and Home's month line (§2.9).
 *
 * Every figure is whole hundredths of a Bean (`*_c`), and every rate and threshold is read from the module the node itself
 * reads (protocol, circulation, hundredths): none is typed into a sentence. A screen takes its sentence from here and
 * composes none. Pure: no I/O, no Node built-ins (the barrel is bundled for the phone).
 */
import { formatCount, formatNumber, t, tn, word, type WordKey } from './words.js';
import { FEE_DEN, FEE_NUM, dealAmountFor, feeOf, formatHundredths, isHundredths, isMoveAmount, type Hundredths } from './hundredths.js';
import type { ParsedAmount } from './amount-input.js';
import { priceUnitTakesQuantity } from './price-units.js';
import { PER_COUNTERPARTY_VOLUME_CAP, PROTOCOL_CONSTANTS, TIER_LEVELS, type TierName } from './protocol.js';
import { CIRCULATION_FREE_BEANS } from './circulation.js';
import type { DealQuantityUnit } from './lending.js';

// ── How an amount is written (§2.2) ──────────────────────────────────────────────────────────────────────────────

/** The plural form is read from the Beans; a figure that is none keeps the plural and shows "—". */
const counted = (c: Hundredths): number => (isHundredths(c) ? c / 100 : 0);

/** "15 Beans", "1 Bean", "14.78 Beans", "1,500 Beans", "−50 Beans" (a true minus), "0 Beans". */
export function beansAmount(c: Hundredths): string {
    return tn(counted(c), '{n} Bean', '{n} Beans', { n: formatHundredths(c) });
}

/** A balance or a row of Beans moving, with its sign: "+120 Beans", "−50 Beans", "0 Beans". */
export function signedBeans(c: Hundredths): string {
    if (!isHundredths(c) || c <= 0) return beansAmount(c);
    return tn(counted(c), '{n} Bean', '{n} Beans', { n: `+${formatHundredths(c)}` });
}

/**
 * The market fee as it is written, "1.5%", from the rate the node charges (hundredths.ts FEE_NUM / FEE_DEN). The percent
 * sign sits where the language puts it (Turkish "%1,5", French "1,5 %").
 */
export function marketFeeRate(): string {
    const percent = (FEE_NUM * 100) / FEE_DEN;
    return t('{rate}%', { rate: formatNumber(percent, percent % 1 === 0 ? 0 : 1) });
}

/** The hour's rough rate in whole Beans (protocol REFERENCE_RATE): 40. */
const hourBeans = (): number => Math.round(PROTOCOL_CONSTANTS.REFERENCE_RATE / 100);

// ── A feel for size (§2.10) ──────────────────────────────────────────────────────────────────────────────────────

/**
 * "about 40 minutes of help", at the hour's rough rate. Under an hour: minutes to the nearest 5. From an hour: to the nearest
 * half hour. From ten hours: whole hours. Under 5 minutes, or not a figure: null, and nothing is shown. The sign is dropped
 * (a debt is as long to work off as a balance is to spend).
 */
export function helpTimeWords(c: Hundredths): string | null {
    if (!isHundredths(c)) return null;
    let minutes = (Math.abs(c) * 60) / PROTOCOL_CONSTANTS.REFERENCE_RATE;
    if (minutes < 5) return null;
    if (minutes < 60) {
        const fives = Math.round(minutes / 5) * 5;
        if (fives < 60) return tn(fives, 'about {n} minute of help', 'about {n} minutes of help', { n: formatCount(fives) });
        minutes = 60;
    }
    const hours = minutes >= 600 ? Math.round(minutes / 60) : Math.round(minutes / 30) / 2;
    const figure = hours % 1 === 0 ? formatCount(hours) : formatNumber(hours, 1);
    return tn(hours, 'about {n} hour of help', 'about {n} hours of help', { n: figure });
}

// ── The How Beans work card (§2.5) ───────────────────────────────────────────────────────────────────────────────

/** The card's title, its button, its link to the guide, and the quiet line that opens it (the Wallet's foot). */
export const HOW_BEANS_WORDS = {
    title: word('How Beans work'),
    gotIt: word('Got it'),
    more: word('More in the guide ›'),
    door: word('How Beans work ›'),
} as const;

/** The guide page "More in the guide ›" opens. */
export const HOW_BEANS_GUIDE = 'how-it-works';

export type HowBeansLineId = 'record' | 'hour' | 'held' | 'below' | 'offer' | 'commons';
export interface HowBeansLine { id: HowBeansLineId; heading: string; text: string }
export interface HowBeansCard { title: string; lines: HowBeansLine[] }

/**
 * The six short lines, in the member's language. `beans`: whether this community has Beans (without them the card is not
 * offered: null). `deals`: whether it has deals on (features.escrow); "Held in trust" is left out where it has none.
 */
export function howBeansCard(node: { beans: boolean; deals: boolean }): HowBeansCard | null {
    if (!node.beans) return null;
    const hour = hourBeans();
    const lines: HowBeansLine[] = [
        {
            id: 'record',
            heading: t('Beans are a record of help.'),
            text: t('You earn Beans when you help someone. You spend them when someone helps you. They are not money from a bank, and everyone starts at zero.'),
        },
        {
            id: 'hour',
            heading: tn(hour, "About {n} Bean for an hour's help.", "About {n} Beans for an hour's help.", { n: formatCount(hour) }),
            text: t('That is a rough guide. The two of you agree the price.'),
        },
        {
            id: 'held',
            heading: t('Held in trust.'),
            text: t("In a deal, the buyer's Beans are held in trust until the job is done. Then they go to the seller."),
        },
        {
            id: 'below',
            heading: t('Below zero is fine.'),
            text: t('A credit line lets you spend before you earn. Owing costs nothing: there is no interest.'),
        },
        {
            id: 'offer',
            heading: t('Share one Offer.'),
            text: t('Someone here can give you credit. It is yours to use once you have shared one Offer. You earn more credit by trading.'),
        },
        {
            id: 'commons',
            heading: t('The Commons.'),
            text: t('A small fee on each sale, and a monthly fee on Beans held above {free}, go to the Commons: the pool your community shares.',
                { free: formatHundredths(CIRCULATION_FREE_BEANS) }),
        },
    ];
    return { title: t(HOW_BEANS_WORDS.title), lines: node.deals ? lines : lines.filter((l) => l.id !== 'held') };
}

// ── The tips (§2.6) ──────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The new words of three of Home's tips, by the tip's id (home-tips.ts). Slice MW4 puts them on the card; until then the
 * card keeps the words approved on 8 Oct.
 */
export const MONEY_TIP_WORDS: Readonly<Record<'credit' | 'private' | 'deal', WordKey>> = {
    credit: word('You can go below zero: that is your credit line. Credit someone gave you is yours to use once you have shared one Offer, and you earn more by trading. Being below zero costs nothing.'),
    // The second sentence is the one the join screen shows (credit-sight CREDIT_SIGHT_WORDS.told).
    private: word('Your trades are private. People who give credit here (the owners, admins and vouchers) can see your balance and your credit line, and each look is recorded.'),
    deal: word("When a deal is agreed, the buyer's Beans are held in trust until the job is done and confirmed. If a deal gets stuck, an admin can step in."),
};

/** The "price" tip with the hour's rate read from the protocol, never typed. */
export function priceTip(): string {
    const hour = hourBeans();
    return tn(hour,
        "A rough guide: {n} Bean is about an hour of someone's time. You and the other person agree the real price.",
        "A rough guide: {n} Beans is about an hour of someone's time. You and the other person agree the real price.",
        { n: formatCount(hour) });
}

// ── Levels (§2.7) ────────────────────────────────────────────────────────────────────────────────────────────────

export const LEVEL_NAME_WORDS: Readonly<Record<TierName, WordKey>> = {
    Newcomer: word('Newcomer'),
    Resident: word('Resident'),
    Steward: word('Steward'),
    Elder: word('Elder'),
};

export const LEVEL_WORDS = {
    yourLevel: word('Your trust level'),
    recognition: word('A level is recognition, not permission. It gives no credit.'),
    highest: word('This is the highest level.'),
    badgeGiven: word('Your community gave you this badge.'),
    fourLevels: word('The four levels'),
    youAreHere: word('You are here'),
    whatBuilds: word('What builds your trust points'),
    traded: word('Traded in the Market'),
    partners: word('People you have traded with'),
    reviews: word('Your reviews'),
    noReviews: word('No reviews yet'),
    grows: word('Trust points grow quickly at first, then more slowly. Gifts add none.'),
} as const;

/** A level's place in TIER_LEVELS, from anything a caller hands in (0 for no such level). */
const levelAt = (index: number) => TIER_LEVELS[Math.max(0, Math.min(TIER_LEVELS.length - 1, Math.trunc(index) || 0))]!;
/** A level's picture and name, for "{emoji} {level}" in a sentence: 🏠, Resident. */
const levelName = (index: number) => ({ emoji: levelAt(index).emoji, level: t(LEVEL_NAME_WORDS[levelAt(index).name]) });
/** Where a level starts, in whole trust points. */
const levelStart = (index: number): string => formatCount(levelAt(index).minCredit / 100);

/** "Level 1 of 4" (index into TIER_LEVELS, as memberLevel gives it). */
export function levelPlaceLine(index: number): string {
    const n = TIER_LEVELS.indexOf(levelAt(index)) + 1;
    return t('Level {n} of {total}', { n: formatCount(n), total: formatCount(TIER_LEVELS.length) });
}

/** "3 trust points": the figure memberLevel gives (`credit`), rounded down to whole points. */
export function trustPointsLine(credit_c: Hundredths): string {
    const points = isHundredths(credit_c) && credit_c > 0 ? Math.floor(credit_c / 100) : 0;
    return tn(points, '{n} trust point', '{n} trust points', { n: formatCount(points) });
}

/** "197 more to 🏠 Resident", rounded up; at the top level, "This is the highest level." */
export function trustPointsToGoLine(index: number, credit_c: Hundredths): string {
    const at = TIER_LEVELS.indexOf(levelAt(index));
    if (at >= TIER_LEVELS.length - 1) return t(LEVEL_WORDS.highest);
    const have = isHundredths(credit_c) && credit_c > 0 ? credit_c : 0;
    const need = Math.ceil(Math.max(0, levelAt(at + 1).minCredit - have) / 100);
    return t('{n} more to {emoji} {level}', { n: formatCount(need), ...levelName(at + 1) });
}

/** A level's one or two sentences in "The four levels". Never a perk: a level is a badge. */
export function levelAboutLine(name: TierName): string {
    const index = TIER_LEVELS.findIndex((l) => l.name === name);
    switch (name) {
        case 'Newcomer': return t('Where everyone starts.');
        case 'Resident': return t('From {n} trust points. You have traded with your neighbours.', { n: levelStart(index) });
        case 'Steward': return t('From {n}. You trade often, with many people.', { n: levelStart(index) });
        case 'Elder': return t("From {n}. Your community's highest recognition.", { n: levelStart(index) });
    }
}

/** "To reach 🏠 Resident" */
export function toReachLine(index: number): string {
    return t('To reach {emoji} {level}', levelName(index));
}

/** How trust points grow, with the most that trade with one person counts (protocol PER_COUNTERPARTY_VOLUME_CAP). */
export function trustGrowsLine(): string {
    const cap = PER_COUNTERPARTY_VOLUME_CAP / 100;
    return tn(cap,
        'Trust points grow with what you trade in the Market. Trading with someone new counts most: trade with any one person counts up to {n} Bean.',
        'Trust points grow with what you trade in the Market. Trading with someone new counts most: trade with any one person counts up to {n} Beans.',
        { n: formatCount(cap) });
}

/** "About 580 Beans more to trade, with about 2 new people." The figures are the caller's own estimate. */
export function moreToTradeLine(more_c: Hundredths, people: number): string {
    return t('About {beans} more to trade, with about {people}.', {
        beans: beansAmount(more_c),
        people: tn(people, '{n} new person', '{n} new people', { n: formatCount(people) }),
    });
}

// ── Deals (§2.3, §2.4) ───────────────────────────────────────────────────────────────────────────────────────────

/** Who someone is in a deal, where the app holds no name for them. */
const PARTS = { buyer: word('the buyer'), seller: word('the seller') } as const;
/** The person's name; where the app holds none, their part in the deal. */
const nameOr = (name: string | null | undefined, part: keyof typeof PARTS): string => name?.trim() || t(PARTS[part]);
/** What reaches the seller: the price less the market fee, as the node takes it (feeOf). Not a price: NaN, which reads "—". */
const netOf = (amount_c: Hundredths): number => (isMoveAmount(amount_c) ? amount_c - feeOf(amount_c) : Number.NaN);

export const DEAL_WORDS = {
    heldTitle: word('🤝 Held in trust'),
    /** Wherever "held in trust" is first met. */
    heldMeans: word('Held in trust: nobody can spend these Beans until the deal ends.'),
    free: word('This one is free. No Beans move.'),
    approve: word('Approve and hold in trust'),
    /** The same button on a free request, where nothing is held. */
    approveFree: word('Approve'),
    cancel: word('Cancel deal'),
    /** The helper's warning: a listing still shown has paid nothing yet. */
    notPaidYet: word('If this post still shows here, you have not had your Beans yet.'),
    /** The phone's notification channel, and the Settings row. */
    channelAlerts: word('When Beans are held in trust, released or sent back'),
    settingsAlerts: word('Beans held in trust, released or in dispute'),
} as const;

// What is known of a deal's Beans. A sentence says Beans are held, or names a figure, only from these two: 0 is a free deal
// (nothing is held), null is a figure the app doesn't know, whose sentence has none. Never the price of one unit in its place.

/** A listing as these words read it: its price as the app holds it, what the price is for, and whether the thing is lent. */
export interface PricedListing {
    price_c?: unknown;
    priceType?: string | null;
    lendable?: unknown;
}

/**
 * What the reader's own deal holds: the deal's amount where the app has read the deal. While it is loading, or the read
 * failed: 0 on a free listing, the price where the price is the whole deal (`fixed`; the node keeps it unchanged while the deal
 * is open), and null for a price per hour, day, week, month, year, kilo or item, which is the price of one.
 */
export function heldFigure(deal_c: unknown, listing: PricedListing): Hundredths | null {
    if (isMoveAmount(deal_c)) return deal_c;
    const { price_c } = listing;
    if (!isMoveAmount(price_c)) return null;
    return price_c === 0 || (listing.priceType ?? 'fixed') === 'fixed' ? price_c : null;
}

/**
 * What taking a listing up would hold: free by its price, whatever the quantity box says; the price times the quantity as the
 * node counts it (dealAmountFor); the price itself where it takes no quantity. Null: the price or the quantity isn't known yet
 * (`quantity` as parsed, null where none was read), or they come to more than a deal can hold.
 */
export function takeUpFigure(listing: PricedListing, quantity: ParsedAmount | null): Hundredths | null {
    const { price_c } = listing;
    if (!isMoveAmount(price_c)) return null;
    if (price_c === 0 || !priceUnitTakesQuantity(listing.priceType)) return price_c;
    if (!usable(quantity)) return null;
    try {
        return dealAmountFor(price_c, quantity.value);
    } catch {
        return null;
    }
}

/** A quantity a deal can be made for: read, and above 0. */
const usable = (quantity: ParsedAmount | null): quantity is { ok: true; value: number } => !!quantity?.ok && quantity.value > 0;

/**
 * The box of an Offer's Accept step (a thing lent included), both apps: its line, and its heading ("Held in trust", the phone's)
 * only where Beans will be held. A quantity still to be typed: the line without a figure. No line (null) for a price the app
 * doesn't hold, or a quantity past what a deal can be: the Accept press says why.
 */
export function offerStepWords(listing: PricedListing, quantity: ParsedAmount | null, ownerName?: string | null): { heading: string | null; line: string | null } {
    const figure = takeUpFigure(listing, quantity);
    if (figure === null && (!isMoveAmount(listing.price_c) || usable(quantity))) return { heading: null, line: null };
    const loan = Boolean(listing.lendable);
    if (figure === 0) return { heading: null, line: loan ? t('Free to borrow. Nothing is held: the lender says yes first.') : t(DEAL_WORDS.free) };
    const line = loan ? loanAskLine(figure, ownerName) : figure === null ? heldWhenConfirmLine() : payNowLine(figure, ownerName);
    return { heading: t(DEAL_WORDS.heldTitle), line };
}

/** Under a Need's quantity box: when its author's Beans are held. Null where none will be (a free Need), or its price isn't known. */
export function needStepNote(listing: PricedListing, authorName?: string | null): string | null {
    return isMoveAmount(listing.price_c) && listing.price_c > 0 ? heldWhenYesLine(authorName) : null;
}

/** The yes to a request: "Approve and hold in trust", and only "Approve" where the request is for nothing. */
export function approveWords(amount_c: unknown): string {
    return amount_c === 0 ? t(DEAL_WORDS.approveFree) : t(DEAL_WORDS.approve);
}

/** A deal's line in its chat, with the listing it is on where the chat holds its title: one chat carries every deal two people have. */
export function titledDealLine(line: string, title: string | null | undefined): string {
    const listing = title?.trim();
    return listing ? t('{title}: {text}', { title: listing, text: line }) : line;
}

/**
 * The Accept step where the deal is made at once and the reader pays: the node takes the price into the deal's hold now
 * (engine/escrow.ts acceptPost), only the payer releases it, and the fee comes out of what the other person gets.
 */
export function payNowLine(amount_c: Hundredths, sellerName?: string | null): string {
    if (amount_c === 0) return t(DEAL_WORDS.free);
    return tn(counted(amount_c),
        'You pay {n} Bean. It is held in trust until you say the job is done. Then {name} gets {net}. The {rate} market fee goes to the Commons.',
        'You pay {n} Beans. They are held in trust until you say the job is done. Then {name} gets {net}. The {rate} market fee goes to the Commons.',
        { n: formatHundredths(amount_c), name: nameOr(sellerName, 'seller'), net: beansAmount(netOf(amount_c)), rate: marketFeeRate() });
}

/** The same step where the other person says yes first (requestPost holds nothing; approvePostRequest takes the hold). */
export function payOnYesLine(amount_c: Hundredths, sellerName?: string | null): string {
    if (amount_c === 0) return t(DEAL_WORDS.free);
    return tn(counted(amount_c),
        'When {name} says yes, {n} Bean of yours is held in trust until you say the job is done. Then {name} gets {net}. The {rate} market fee goes to the Commons.',
        'When {name} says yes, {n} Beans of yours are held in trust until you say the job is done. Then {name} gets {net}. The {rate} market fee goes to the Commons.',
        { n: formatHundredths(amount_c), name: nameOr(sellerName, 'seller'), net: beansAmount(netOf(amount_c)), rate: marketFeeRate() });
}

/** For a step that shows no figure yet (a time or a weight still to be typed). */
export function heldWhenYesLine(name?: string | null): string {
    return t('The Beans are held in trust when {name} says yes.', { name: nameOr(name, 'seller') });
}

/** The same, where the reader's own Confirm takes the hold (an Offer is accepted at once: engine/escrow.ts acceptPost). */
export function heldWhenConfirmLine(): string {
    return t('The Beans are held in trust when you confirm.');
}

/**
 * Asking to borrow: nothing is held until the lender says yes (approvePostRequest), and only the borrower releases
 * (completePostTransaction). `amount_c` null: the days are not typed yet. A free loan has its own words (offerStepWords).
 */
export function loanAskLine(amount_c: Hundredths | null, lenderName?: string | null): string {
    const name = nameOr(lenderName, 'seller');
    if (amount_c === null) {
        return t('Nothing is held until {name} says yes. Then the fee is held in trust until you release it, after it is back. The {rate} market fee goes to the Commons.',
            { name, rate: marketFeeRate() });
    }
    if (amount_c === 0) return t(DEAL_WORDS.free);
    return tn(counted(amount_c),
        'Nothing is held until {name} says yes. Then {n} Bean is held in trust. Once it is back, you release it and {name} gets {net}. The {rate} market fee goes to the Commons.',
        'Nothing is held until {name} says yes. Then {n} Beans are held in trust. Once it is back, you release them and {name} gets {net}. The {rate} market fee goes to the Commons.',
        { n: formatHundredths(amount_c), name, net: beansAmount(netOf(amount_c)), rate: marketFeeRate() });
}

/**
 * The one who does the job, while the Beans are held: what to do, and what reaches them when the payer releases. `held_c` is
 * heldFigure's: null, a figure not known (yet), leaves it out.
 */
export function helperWaitingLine(held_c: Hundredths | null, buyerName?: string | null): string {
    if (held_c === 0) return t(DEAL_WORDS.free);
    if (!isMoveAmount(held_c)) return t('Do what you agreed, then ask {name} to release the Beans.', { name: nameOr(buyerName, 'buyer') });
    return t('Do what you agreed, then ask {name} to release the Beans. After the {rate} market fee you get {net}.',
        { name: nameOr(buyerName, 'buyer'), rate: marketFeeRate(), net: beansAmount(netOf(held_c)) });
}

/**
 * Asked before a cancel. `held_c`: what the deal holds (0 on a free one, where nothing goes back; not read: not free).
 * `buyer`: whoever paid, the one the Beans go back to (cancelPostTransaction).
 */
export function cancelDealQuestion(held_c: Hundredths | null | undefined, buyer: { you: true } | { you?: false; name?: string | null }): string {
    if (held_c === 0) return t('Cancel this deal? It is free, so no Beans move.');
    return buyer.you
        ? t('Cancel this deal? The Beans held in trust go back to you.')
        : t('Cancel this deal? The Beans held in trust go back to {name}.', { name: nameOr(buyer.name, 'buyer') });
}

/** The line after a cancel; `held_c` as cancelDealQuestion reads it. */
export function dealCancelledLine(held_c: Hundredths | null | undefined, buyer: { you: true } | { you?: false; name?: string | null }): string {
    if (held_c === 0) return t('Deal cancelled. It was free, so no Beans moved.');
    return buyer.you
        ? t('Deal cancelled. The Beans went back to you.')
        : t('Deal cancelled. The Beans went back to {name}.', { name: nameOr(buyer.name, 'buyer') });
}

/** A chat's line for a hold: "🤝 15 Beans held in trust". */
export function heldChipLine(amount_c: Hundredths): string {
    if (amount_c === 0) return t(DEAL_WORDS.free);
    return tn(counted(amount_c), '🤝 {n} Bean held in trust', '🤝 {n} Beans held in trust', { n: formatHundredths(amount_c) });
}

/** "2 days", "1.5 hours": the units a deal was struck for, or '' where it has none. */
function dealUnits(unit: DealQuantityUnit | null, count: number): string {
    if (unit === null || !(count > 0)) return '';
    const n = Number.isInteger(count) ? formatCount(count) : formatNumber(count);
    switch (unit) {
        case 'hour': return tn(count, '{n} hour', '{n} hours', { n });
        case 'day': return tn(count, '{n} day', '{n} days', { n });
        case 'week': return tn(count, '{n} week', '{n} weeks', { n });
        case 'month': return tn(count, '{n} month', '{n} months', { n });
        case 'year': return tn(count, '{n} year', '{n} years', { n });
        case 'kilo': return tn(count, '{n} kilo', '{n} kilos', { n });
    }
}

/** What a deal holds, once it holds it: "30 Beans are held in trust for 2 days."; a figure not known: "Beans held in trust." */
export function heldForLine(amount_c: Hundredths | null | undefined, unit: DealQuantityUnit | null = null, count = 0): string {
    if (amount_c === 0) return t(DEAL_WORDS.free);
    if (!isMoveAmount(amount_c)) return t('Beans held in trust.');
    const n = formatHundredths(amount_c);
    const units = dealUnits(unit, count);
    return units
        ? tn(counted(amount_c), '{n} Bean is held in trust for {units}.', '{n} Beans are held in trust for {units}.', { n, units })
        : tn(counted(amount_c), '{n} Bean is held in trust.', '{n} Beans are held in trust.', { n });
}

/** A helper's line after asking to do a Need: the price, the fee and what reaches them. */
export function askedToEarnLine(amount_c: Hundredths): string {
    if (amount_c === 0) return t(DEAL_WORDS.free);
    return tn(counted(amount_c),
        'You asked for {n} Bean. After the {rate} market fee you get {net}.',
        'You asked for {n} Beans. After the {rate} market fee you get {net}.',
        { n: formatHundredths(amount_c), net: beansAmount(netOf(amount_c)), rate: marketFeeRate() });
}

/**
 * The payer's Release confirm: what moves, and to whom (the figure from deal-step's releaseAmount). `held_c`: what the deal
 * holds, which alone says a deal is free: the figure released is also 0 for a paid deal whose time box is empty.
 */
export function releasingLine(amount_c: Hundredths, held_c: Hundredths | null | undefined, name?: string | null): string {
    if (held_c === 0) return t(DEAL_WORDS.free);
    return tn(counted(amount_c), 'Releasing {n} Bean to {name}', 'Releasing {n} Beans to {name}',
        { n: formatHundredths(amount_c), name: nameOr(name, 'seller') });
}

/** Under a price the reader would be paid: "After the 1.5% market fee you get 14.78 Beans." */
export function youGetLine(price_c: Hundredths): string {
    if (price_c === 0) return t(DEAL_WORDS.free);
    const net = netOf(price_c);
    return tn(counted(net), 'After the {rate} market fee you get {n} Bean.', 'After the {rate} market fee you get {n} Beans.',
        { n: formatHundredths(net), rate: marketFeeRate() });
}

/** Under a price on the reader's own Need: what reaches whoever helps them. */
export function helperGetsLine(price_c: Hundredths): string {
    if (price_c === 0) return t(DEAL_WORDS.free);
    const net = netOf(price_c);
    return tn(counted(net), 'After the {rate} market fee, the person who helps you gets {n} Bean.', 'After the {rate} market fee, the person who helps you gets {n} Beans.',
        { n: formatHundredths(net), rate: marketFeeRate() });
}

/** The fee line where no figure is typed yet. */
export function marketFeeLine(): string {
    return t('The {rate} market fee goes to the Commons.', { rate: marketFeeRate() });
}

/** The Send form's button: "Send 20 Beans"; "Send Beans" until there is an amount. */
export function sendButtonWords(amount_c: Hundredths): string {
    if (!isMoveAmount(amount_c) || amount_c === 0) return t('Send Beans');
    return tn(counted(amount_c), 'Send {n} Bean', 'Send {n} Beans', { n: formatHundredths(amount_c) });
}

/** Over what arrives. A send pays no fee, so it is the whole amount (state-engine.ts: feeExempt for a direct send). */
export function getsWords(name: string): string {
    return t('{name} gets:', { name });
}

// ── The Ledger's rows (§2.8) ─────────────────────────────────────────────────────────────────────────────────────

/** Which way a deal's Beans went, from the reader's side: into the deal's hold, or out of it to the seller or back to the buyer. */
export type LedgerDealFlow = 'into-trust' | 'paid-to-you' | 'back-to-you';

export interface LedgerDealRow {
    flow: LedgerDealFlow;
    /** The deal's status as the node gives it ('pending', 'completed', 'cancelled'); anything else, or none: not known. */
    status?: string | null;
    title?: string | null;
    /** The other person's name. */
    name?: string | null;
}

export interface LedgerRowName {
    text: string;
    /** A cancelled pair: nothing was lost or gained, so it is drawn in the quiet text colour. */
    quiet: boolean;
}

/**
 * What a row of a deal's Beans is called. It says what happened, and says "Held in trust" only while the deal is known to be
 * under way. A deal the app doesn't hold reads "Market deal". A row out of the hold is named by which way it went, since
 * that already happened (a done deal's buyer gets Beans back too: hours not used, or an admin's split).
 */
export function ledgerDealRowName(row: LedgerDealRow): LedgerRowName {
    const { flow, status, name } = row;
    const title = row.title?.trim() || '';
    const known = status === 'pending' || status === 'completed' || status === 'cancelled';
    const quiet = status === 'cancelled';
    const unknown = (): LedgerRowName => ({ text: title ? t('Market deal: {title}', { title }) : t('Market deal'), quiet });
    if (!known) return unknown();
    const what = title || t('Market deal');
    const who = name?.trim() || '';
    if (flow === 'back-to-you') return { text: t('Sent back to you: {title}', { title: what }), quiet };
    if (flow === 'paid-to-you') {
        // A cancelled deal pays no seller.
        if (status === 'cancelled') return unknown();
        return { text: who ? t('{name} paid you: {title}', { name: who, title: what }) : t('The buyer paid you: {title}', { title: what }), quiet };
    }
    const to = nameOr(who, 'seller');
    if (status === 'pending') return { text: t('Held in trust: {title} (for {name})', { title: what, name: to }), quiet };
    if (status === 'completed') return { text: t('Paid {name}: {title}', { name: to, title: what }), quiet };
    return { text: t('Held, then sent back: {title}', { title: what }), quiet };
}

// ── Home's month line (§2.9) ─────────────────────────────────────────────────────────────────────────────────────

/** The Home answer's month: how many trades, what came in and went out, and whether the card read only part of the month. */
export interface MonthFigures { trades: number; in_c: Hundredths; out_c: Hundredths; more?: boolean }

/**
 * "This month: 3 trades · 120 in · 60 out". No signs: "in" and "out" say the direction, and the card's title says Beans.
 * Nothing moved: "This month: no trades yet." The figures are the node's; this only says them.
 */
export function monthLine(month: MonthFigures): string {
    if (!month.more && !month.trades && !month.in_c && !month.out_c) return t('This month: no trades yet.');
    const values = {
        trades: tn(month.trades, '{n} trade', '{n} trades', { n: formatCount(month.trades) }),
        in: formatHundredths(month.in_c),
        out: formatHundredths(month.out_c),
    };
    return month.more
        ? t('This month so far: {trades} · {in} in · {out} out', values)
        : t('This month: {trades} · {in} in · {out} out', values);
}
