/**
 * Credit someone gave you (scratch/fable-design/DESIGN-credit-unlock-offer-fable.md §2.4–§2.8, slice FO2; Marty, 4 + 5 Dec
 * 2026): the words, the five ideas, the Home card's model, the ideas and spending sheets, the Offer ladder and the Ledger
 * sentences on `gift.open`, and a bill's line. `me.gift` is FO1's (being built beside this slice): the fixtures are §2.11's
 * shape (state, amount_c, from, community, latestAt, again, openedAt).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
    GIFT_NOT_NOW_KEY, GIFT_THANKED_KEY, giftCard, giftIdeasSheet, giftSpendSheet, type GiftCardFull, type GiftCardInput,
} from '../gift-card.js';
import {
    GIFT_WORDS, giftFactsOf, giftHeadline, giftNames, giftOwnerWords, giftTakenDownLine, giftThanksTitle, giftWaitingLine,
    giftWaitingTitle, giftYoursLine, type GiftFacts,
} from '../gift-words.js';
import { GIFT_IDEAS, STARTER_OFFERS } from '../starter-offers.js';
import { DEFAULT_PRICING_CATALOG } from '../pricing-catalog.js';
import { creditStanding, creditStandingCard, offerLadder, type CreditStandingAnswer } from '../credit-standing.js';
import { creditSheet } from '../credit-sheet.js';
import { billBalanceOf, billMoneyLine, billPaySheet, type BillView } from '../bills.js';
import { setLanguage, type Catalog } from '../words.js';

const B = (beans: number) => beans * 100;
const HERE = 'Riverside';
const MARTY = { pubkey: 'pk-marty', name: 'Marty' };
const ANA = { pubkey: 'pk-ana', name: 'Ana' };
const KIT = { pubkey: 'pk-kit', name: 'Kit' };

/** Home answer `me.gift` (DESIGN §2.11), waiting. */
const waiting = (over: Record<string, unknown> = {}) => ({
    state: 'waiting', amount_c: B(100), from: [MARTY], community: false, latestAt: '2026-12-01T10:00:00.000Z', again: false, ...over,
});
const opened = (over: Record<string, unknown> = {}) => ({
    state: 'opened', amount_c: B(100), from: [MARTY], community: false, latestAt: '2026-12-01T10:00:00.000Z', again: false,
    openedAt: '2026-12-04T09:00:00.000Z', ...over,
});
const input = (over: Partial<GiftCardInput> = {}): GiftCardInput => ({
    gift: waiting(), community: HERE, me: 'Sam', beans: true, guide: DEFAULT_PRICING_CATALOG, ...over,
});
const facts = (over: Partial<GiftFacts> = {}): GiftFacts => ({
    amount_c: B(100), open: false, from: [MARTY], community: false, latestAt: null, openedAt: null, again: false, ...over,
});

const CORE_WORDS = fileURLToPath(new URL('../../words/', import.meta.url));
const SERVER_WORDS = fileURLToPath(new URL('../../../../apps/server/words/', import.meta.url));
const SERVER_UNLOCK = fileURLToPath(new URL('../../../../apps/server/src/engine/credit-unlock.ts', import.meta.url));
const catalog = (dir: string, lang: string) => JSON.parse(readFileSync(`${dir}${lang}.json`, 'utf8')) as Record<string, unknown>;
const LANGS = readdirSync(CORE_WORDS).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''));

afterEach(() => setLanguage('en'));

describe('the gift, as each answer carries it', () => {
    it('reads Home\'s me.gift, a refusal\'s gift and the Post answer\'s giftOpened', () => {
        expect(giftFactsOf(waiting())).toMatchObject({ amount_c: B(100), open: false, from: [MARTY], community: false, again: false });
        expect(giftFactsOf(opened())).toMatchObject({ open: true, openedAt: '2026-12-04T09:00:00.000Z' });
        // A refusal's gift (apps/server/src/engine/credit-unlock.ts Gift): held_c and open.
        expect(giftFactsOf({ held_c: B(50), open: false, from: [ANA], community: true })).toMatchObject({ amount_c: B(50), open: false, community: true });
        // The Post answer's giftOpened is an opening by what it is.
        expect(giftFactsOf({ amount_c: B(100), from: [MARTY], community: false }, true)?.open).toBe(true);
    });

    it('is nothing without an amount above 0 in whole hundredths, and never throws on an odd answer', () => {
        for (const odd of [null, undefined, 'x', 7, {}, { amount_c: 0 }, { amount_c: -5 }, { amount_c: 1.5 }, { held_c: 'lots' }]) {
            expect(giftFactsOf(odd), JSON.stringify(odd)).toBeNull();
        }
        // A giver with no name is not named; an odd `from` is no one.
        expect(giftFactsOf(waiting({ from: [{ pubkey: 'pk-x', name: '  ' }, MARTY, 'junk'] }))?.from).toEqual([MARTY]);
        expect(giftFactsOf(waiting({ from: 'Marty' }))?.from).toEqual([]);
    });
});

describe('the words name people first, then the community (the node\'s own rule)', () => {
    it('one giver, two, three and more, the community alone, and a person with the community', () => {
        expect(giftHeadline(facts(), HERE)).toBe('Marty gave you 100 Beans of credit');
        expect(giftHeadline(facts({ from: [MARTY, ANA] }), HERE)).toBe('Marty and Ana gave you 100 Beans of credit');
        expect(giftHeadline(facts({ from: [MARTY, ANA, KIT] }), HERE)).toBe('Marty and 2 others gave you 100 Beans of credit');
        expect(giftHeadline(facts({ from: [], community: true, amount_c: B(1000) }), HERE)).toBe('Riverside gave you 1,000 Beans of credit');
        // DESIGN §2.4: "Marty and Riverside gave you 1,100 Beans of credit".
        expect(giftHeadline(facts({ community: true, amount_c: B(1100) }), HERE)).toBe('Marty and Riverside gave you 1,100 Beans of credit');
        expect(giftHeadline(facts({ from: [MARTY, ANA, KIT], community: true }), HERE)).toBe('Marty and 3 others gave you 100 Beans of credit');
    });

    it('with nobody to name the community is named; with no community name either, there is no sentence', () => {
        expect(giftNames(facts({ from: [] }), HERE)).toEqual([HERE]);
        expect(giftNames(facts({ from: [] }), '')).toEqual([]);
        expect(giftHeadline(facts({ from: [] }), '  ')).toBeNull();
        expect(giftWaitingTitle(facts({ from: [] }), null)).toBeNull();
    });

    it('every sentence of the table, in each of its forms', () => {
        const two = facts({ from: [MARTY, ANA] });
        const many = facts({ from: [MARTY, ANA, KIT] });
        expect(giftWaitingTitle(facts(), HERE)).toBe('Your 100 Beans from Marty are waiting');
        expect(giftWaitingTitle(two, HERE)).toBe('Your 100 Beans from Marty and Ana are waiting');
        expect(giftWaitingTitle(many, HERE)).toBe('Your 100 Beans from Marty and 2 others are waiting');
        expect(giftWaitingLine(facts(), HERE)).toBe("Your 100 Beans from Marty are waiting. Share one thing you could offer, and they're yours to use.");
        expect(giftWaitingLine(two, HERE)).toBe("Your 100 Beans from Marty and Ana are waiting. Share one thing you could offer, and they're yours to use.");
        expect(giftWaitingLine(many, HERE)).toBe("Your 100 Beans from Marty and 2 others are waiting. Share one thing you could offer, and they're yours to use.");
        expect(giftYoursLine(facts(), HERE)).toBe('Your 100 Beans from Marty are yours to use.');
        expect(giftYoursLine(two, HERE)).toBe('Your 100 Beans from Marty and Ana are yours to use.');
        expect(giftYoursLine(many, HERE)).toBe('Your 100 Beans from Marty and 2 others are yours to use.');
        expect(giftTakenDownLine(facts())).toBe("Your offer was taken down, so your 100 Beans are waiting again. Share one thing you could offer, and they're yours to use.");
        expect(giftThanksTitle(' Sam ')).toBe('Thank you, Sam');
        expect(giftOwnerWords.waiting(31)).toBe('31 people have Beans waiting on a first Offer.');
        expect(giftOwnerWords.waiting(1)).toBe('1 person has Beans waiting on a first Offer.');
        expect(giftOwnerWords.reminded(31, '5 Dec', '4 Jan')).toBe('Reminded 31 people on 5 Dec. You can remind again from 4 Jan.');
        expect(giftOwnerWords.remind()).toBe('Remind them');
    });

    it('Marty\'s words direction: never "free", "unlock", "locked", "required", "must", "contribution", "resilience", "survival" or a currency mark; a figure is always followed by "Beans"', () => {
        const all = [
            ...Object.values(GIFT_WORDS),
            ...[facts(), facts({ from: [MARTY, ANA] }), facts({ from: [MARTY, ANA, KIT], community: true })].flatMap((f) => [
                giftHeadline(f, HERE), giftWaitingTitle(f, HERE), giftWaitingLine(f, HERE), giftYoursLine(f, HERE), giftTakenDownLine(f),
            ]),
            ...GIFT_IDEAS.flatMap((i) => [i.title, i.description]),
            giftOwnerWords.waiting(3),
        ].map(String);
        // The reminder's line holds two dates, not amounts: checked for the words only.
        expect(giftOwnerWords.reminded(3, '5 Dec', '4 Jan')).not.toMatch(/\bfree\b|unlock|locked|required|\bmust\b|contribution|resilien|surviv|Ʀ/i);
        for (const line of all) {
            expect(line, line).not.toMatch(/\bfree\b|unlock|locked|required|\bmust\b|contribution|resilien|surviv|Ʀ/i);
            for (const m of line.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
                // Counts ("2 others", "31 people") are people; every amount is Beans.
                if (/^\d+ (others?|people|person)\b/.test(line.slice(m.index!))) continue;
                expect(line.slice(m.index! + m[0].length), line).toMatch(/^ Beans\b/);
            }
        }
    });

    it('the spending sentences are the node\'s own keys, word for word (apps/server/src/engine/credit-unlock.ts), so the card and a refusal agree', () => {
        const server = readFileSync(SERVER_UNLOCK, 'utf8');
        const keys = [
            "Your {n} Beans from {name} are waiting. Share one thing you could offer, and they're yours to use.",
            "Your {n} Beans from {name} and {other} are waiting. Share one thing you could offer, and they're yours to use.",
            "Your {beans} Beans from {name} and {n} other are waiting. Share one thing you could offer, and they're yours to use.",
            "Your {beans} Beans from {name} and {n} others are waiting. Share one thing you could offer, and they're yours to use.",
            'Share one thing you could offer first. Then ask for anything.',
        ];
        for (const k of keys) expect(server, k).toContain(k);
        // Their drafts are the node's drafts: a member reads one sentence, in the app and in a refusal.
        const plural = `${keys[2]}|${keys[3]}`;
        for (const lang of LANGS) {
            const core = catalog(CORE_WORDS, lang);
            const node = catalog(SERVER_WORDS, lang);
            for (const k of [keys[0], keys[1], plural, keys[4]]) expect(core[k], `${lang}: ${k}`).toEqual(node[k]);
        }
    });

    it('every sentence has its machine draft in each of the 24 languages (labelled, unreviewed)', () => {
        const keys = [
            ...Object.values(GIFT_WORDS),
            // Each counts its Beans ("1 Bean", walk of 25 Dec 2026): one plural key per sentence, and for three names or more a
            // second sentence for one Bean beside the one for Beans.
            '{name} gave you {n} Bean of credit|{name} gave you {n} Beans of credit',
            '{name} and {other} gave you {n} Bean of credit|{name} and {other} gave you {n} Beans of credit',
            '{name} and {n} other gave you {beans} Beans of credit|{name} and {n} others gave you {beans} Beans of credit',
            '{name} and {n} other gave you {beans} Bean of credit|{name} and {n} others gave you {beans} Bean of credit',
            'Your {n} Bean from {name} is waiting|Your {n} Beans from {name} are waiting',
            'Your {n} Bean from {name} and {other} is waiting|Your {n} Beans from {name} and {other} are waiting',
            'Your {beans} Beans from {name} and {n} other are waiting|Your {beans} Beans from {name} and {n} others are waiting',
            'Your {beans} Bean from {name} and {n} other is waiting|Your {beans} Bean from {name} and {n} others is waiting',
            'Your {n} Bean from {name} is yours to use.|Your {n} Beans from {name} are yours to use.',
            'Your {n} Bean from {name} and {other} is yours to use.|Your {n} Beans from {name} and {other} are yours to use.',
            'Your {beans} Beans from {name} and {n} other are yours to use.|Your {beans} Beans from {name} and {n} others are yours to use.',
            'Your {beans} Bean from {name} and {n} other is yours to use.|Your {beans} Bean from {name} and {n} others is yours to use.',
            "Your offer was taken down, so your {n} Bean is waiting again. Share one thing you could offer, and it's yours to use.|Your offer was taken down, so your {n} Beans are waiting again. Share one thing you could offer, and they're yours to use.",
            'Thank you, {me}', 'Not sure? Ask {name} ›',
            '{n} person has Beans waiting on a first Offer.|{n} people have Beans waiting on a first Offer.',
            'Reminded {n} person on {date}. You can remind again from {next}.|Reminded {n} people on {date}. You can remind again from {next}.',
            ...GIFT_IDEAS.flatMap((i) => [i.title, i.description]),
            'Spending paused: {open} of your {line} credit line is open, and you owe {owed}.',
            'You have given as much as you have received. {open} of your {line} credit line is open.',
            'You have no live Offer: {open} of your {line} is open.',
        ];
        expect(LANGS).toHaveLength(24);
        for (const lang of LANGS) {
            const c = catalog(CORE_WORDS, lang);
            const missing = keys.filter((k) => c[k] === undefined);
            expect(missing, lang).toEqual([]);
            expect(String((c._meta as Record<string, unknown>).draftedBy), lang).toContain('credit-unlock FO2');
        }
    });
});

describe('the five ideas (DESIGN §2.6)', () => {
    it('Marty\'s five, in his order, two of them the table\'s own drafts', () => {
        expect(GIFT_IDEAS.map((i) => [i.emoji, i.title])).toEqual([
            ['🚗', 'A lift into town'], ['🍋', 'Lemons from my tree'], ['🌱', 'An hour in the garden'], ['📚', 'Teach something I know'], ['🛠️', 'Lend a tool'],
        ]);
        expect(GIFT_IDEAS[0]!.description).toBe(STARTER_OFFERS.transport[0]!.description);
        expect(GIFT_IDEAS[4]!.description).toBe('A tool from my shed, yours to borrow. Message me to say which one and for how long.');
        expect(STARTER_OFFERS.tools[0]!.description).toBe(GIFT_IDEAS[4]!.description);
    });

    it('each opens the composer filled in: the guide\'s figure where it prices this; an hour with none opens at 40; lemons ask; a tool lent is 0', () => {
        const sheet = giftIdeasSheet({ beans: true, guide: DEFAULT_PRICING_CATALOG });
        const [lift, lemons, garden, teach, tool] = sheet.rows;
        expect([lift!.price, lemons!.price, garden!.price, teach!.price, tool!.price]).toEqual(['40 Beans', null, '20 Beans an hour', '40 Beans an hour', 'Free']);
        expect([lift, lemons, garden, teach, tool].map((r) => [r!.opening.credits, r!.opening.priceType])).toEqual([
            [40, 'fixed'], [null, 'fixed'], [20, 'hourly'], [40, 'hourly'], [0, 'fixed'],
        ]);
        // The lift's figure is the guide's own (40 there today), the garden hour's the guide's weeding hour.
        expect(lift!.opening.credits).toBe(DEFAULT_PRICING_CATALOG.find((i) => /^Airport/.test(i.name))!.priceBeans);
        expect(garden!.opening.credits).toBe(DEFAULT_PRICING_CATALOG.find((i) => /^Garden Weeding/.test(i.name))!.priceBeans);
        expect(garden!.opening).toMatchObject({
            title: 'An hour in the garden',
            description: 'An hour of weeding, planting or watering in your garden. Tell me what needs doing and when.',
            category: 'labour',
            photoHint: 'Add one photo: you, your garden, your tools, anything that shows it.',
        });
        // With no guide reached: both hours open at 40, the lift asks.
        const bare = giftIdeasSheet({ beans: true, guide: null }).rows;
        expect(bare.slice(0, 5).map((r) => r.opening.credits)).toEqual([null, null, 40, 40, 0]);
        // Where Beans are off, every idea opens as one price of nothing.
        expect(giftIdeasSheet({ beans: false }).rows.map((r) => [r.price, r.opening.credits, r.opening.priceType])).toEqual(GIFT_IDEAS.map(() => [null, 0, 'fixed']));
    });

    it('the ideas sheet: all five, then up to three from what was starred (none twice), then Something else; "Ask Marty" when a person gave it', () => {
        const none = giftIdeasSheet({ beans: true, guide: DEFAULT_PRICING_CATALOG, stars: [] });
        expect(none.rows.map((r) => r.title)).toEqual(GIFT_IDEAS.map((i) => i.title));
        expect(none.lead).toBe("Something you love doing, something you're good at, or something you have plenty of.");
        expect(none.note).toBe('Pick one. Every word is yours to change before it posts.');
        expect(none.other.title).toBe('Something else');
        expect(none.ask).toBeNull();
        // Tools starred: its first draft is idea 5, so the sheet takes the next three it has, never "Lend a tool" twice.
        const tools = giftIdeasSheet({ beans: true, guide: DEFAULT_PRICING_CATALOG, stars: ['tools', 'food'], gift: waiting() });
        expect(tools.rows.map((r) => r.title)).toEqual([...GIFT_IDEAS.map((i) => i.title), 'Bread baked at home', 'Hire out a ladder']);
        expect(tools.ask).toEqual({ text: 'Not sure? Ask Marty ›', giver: MARTY });
        // The community alone gave it: nobody to ask.
        expect(giftIdeasSheet({ beans: true, gift: waiting({ from: [], community: true }) }).ask).toBeNull();
    });
});

describe('the Home card (DESIGN §2.5, §2.8)', () => {
    it('waiting: the full card, three ideas on a narrow phone, the giver\'s photo, and "Not now" writes its key', () => {
        const card = giftCard(input()) as GiftCardFull;
        expect(card.kind).toBe('card');
        expect(card.giver).toEqual(MARTY);
        expect(card.headline).toBe('Marty gave you 100 Beans of credit');
        expect(card.sub).toBe("Share one thing you could offer, and they're yours to use.");
        expect(card.ask).toBe("A community flourishes when each of us shares something. What's one thing you could offer? It can be small.");
        expect(card.askShort).toBe("A community flourishes when each of us shares something. What's one thing you could offer?");
        expect(card.more).toBeNull();
        expect(card.rows.map((r) => [r.emoji, r.title])).toEqual([['🚗', 'A lift into town'], ['🍋', 'Lemons from my tree'], ['🌱', 'An hour in the garden']]);
        expect([card.moreIdeas, card.notNow]).toEqual(['More ideas ›', 'Not now']);
        expect(card.dismiss.key).toBe(GIFT_NOT_NOW_KEY);
    });

    it('wide: Marty\'s whole sentence and all five ideas', () => {
        const card = giftCard(input({ wide: true })) as GiftCardFull;
        expect(card.more).toBe("Something you love doing, something you're good at, or something you have plenty of.");
        expect(card.rows).toHaveLength(5);
    });

    it('the stop rule at 320 × 569, text at 1.3× (§2.5): the short ask is the whole ask less its last sentence, "It can be small."', () => {
        const card = giftCard(input()) as GiftCardFull;
        expect(card.ask).toBe(`${card.askShort} It can be small.`);
    });

    it('after "Not now": the one line, while the Beans wait; a tap opens the card; a new gift shows the full card again, once', () => {
        const notNow = { [GIFT_NOT_NOW_KEY]: '2026-12-02T08:00:00.000Z' };
        expect(giftCard(input({ dismissed: notNow }))).toEqual({ kind: 'band', giver: MARTY, dismiss: { key: GIFT_NOT_NOW_KEY }, text: 'Your 100 Beans from Marty are waiting' });
        expect(giftCard(input({ dismissed: notNow, expand: true }))?.kind).toBe('card');
        const newer = waiting({ amount_c: B(150), latestAt: '2026-12-03T08:00:00.000Z', from: [MARTY, ANA] });
        expect(giftCard(input({ gift: newer, dismissed: notNow }))).toMatchObject({ kind: 'card', headline: 'Marty and Ana gave you 150 Beans of credit' });
    });

    it('waiting again after a person removed their only Offer (D6): the full card with the "taken down" line, though "Not now" was pressed before the thank-you', () => {
        const dismissed = { [GIFT_NOT_NOW_KEY]: '2026-12-02T08:00:00.000Z', [GIFT_THANKED_KEY]: '2026-12-04T10:00:00.000Z' };
        const card = giftCard(input({ gift: waiting({ again: true }), dismissed })) as GiftCardFull;
        expect(card.kind).toBe('card');
        expect(card.sub).toBe("Your offer was taken down, so your 100 Beans are waiting again. Share one thing you could offer, and they're yours to use.");
        // "Not now" pressed on that card: the line.
        expect(giftCard(input({ gift: waiting({ again: true }), dismissed: { ...dismissed, [GIFT_NOT_NOW_KEY]: '2026-12-05T08:00:00.000Z' } }))?.kind).toBe('band');
    });

    it('the thank-you: right after the Post that opened it, and on Home until Done; a second opening is thanked too', () => {
        const thanks = giftCard(input({ gift: undefined, opened: { amount_c: B(100), from: [MARTY], community: false } }));
        expect(thanks).toEqual({
            kind: 'thanks', giver: MARTY, dismiss: { key: GIFT_THANKED_KEY }, title: 'Thank you, Sam',
            lines: ['Your offer is up for your neighbours to see.', 'Your 100 Beans from Marty are yours to use.'], seeOffer: 'See my Offer', done: 'Done',
        });
        expect(giftCard(input({ gift: opened() }))?.kind).toBe('thanks');
        expect(giftCard(input({ gift: opened(), dismissed: { [GIFT_THANKED_KEY]: '2026-12-04T10:00:00.000Z' } }))).toBeNull();
        expect(giftCard(input({ gift: opened({ openedAt: '2026-12-06T09:00:00.000Z' }), dismissed: { [GIFT_THANKED_KEY]: '2026-12-04T10:00:00.000Z' } }))?.kind).toBe('thanks');
    });

    it('no card where Beans are off, with no gift, or with nobody to name; the community alone has no photo', () => {
        expect(giftCard(input({ beans: false }))).toBeNull();
        expect(giftCard(input({ gift: undefined }))).toBeNull();
        expect(giftCard(input({ gift: waiting({ from: [] }), community: '' }))).toBeNull();
        expect(giftCard(input({ gift: waiting({ from: [], community: true, amount_c: B(1000) }) }))).toMatchObject({ giver: null, headline: 'Riverside gave you 1,000 Beans of credit' });
    });

    it('is shown in the member\'s language through the catalog', () => {
        setLanguage('es', [catalog(CORE_WORDS, 'es') as Catalog]);
        const card = giftCard(input()) as GiftCardFull;
        expect(card.headline).not.toBe('Marty gave you 100 Beans of credit');
        expect(card.headline).toContain('Marty');
        expect(card.headline).toContain('100');
        expect(card.ask).not.toMatch(/^A community/);
    });
});

describe('the spending sheet (DESIGN §2.7): drawn from the node\'s refusal, never a guess', () => {
    it('GIFT_WAITING names the gift; OFFER_FIRST is the Need door with no gift; anything else is the node\'s own sentence', () => {
        const refusal = { error: 'GIFT_WAITING: Your 100 Beans from Marty are waiting. …', code: 'GIFT_WAITING', gift: { held_c: B(100), open: false, from: [MARTY], community: false } };
        expect(giftSpendSheet(refusal, HERE)).toEqual({
            code: 'GIFT_WAITING', giver: MARTY, title: 'Your 100 Beans from Marty are waiting',
            line: "Share one thing you could offer, and they're yours to use.", post: 'Post my Offer', notNow: 'Not now',
        });
        expect(giftSpendSheet({ code: 'OFFER_FIRST' }, HERE)).toEqual({
            code: 'OFFER_FIRST', giver: null, title: null, line: 'Share one thing you could offer first. Then ask for anything.', post: 'Post my Offer', notNow: 'Not now',
        });
        for (const other of [null, {}, { code: 'FLOOR_LOCKED' }, { code: 'payer_cant_pay' }, { code: 'GIFT_WAITING' }, { code: 'GIFT_WAITING', gift: { held_c: B(5), open: true } }]) {
            expect(giftSpendSheet(other, HERE), JSON.stringify(other)).toBeNull();
        }
    });

    it('paying a bill: the bill door\'s bill_gift_waiting, with the gift beside it, is the same sheet; without a waiting gift it is the node\'s sentence', () => {
        // apps/server/src/routes/bills.ts respondBillRefusal: { error, code: 'bill_gift_waiting', gift } (engine/bills.ts payBill).
        const bill = { error: 'Your 100 Beans from Marty are waiting. …', code: 'bill_gift_waiting', gift: { held_c: B(100), open: false, from: [MARTY], community: false } };
        expect(giftSpendSheet(bill, HERE)).toEqual({
            code: 'GIFT_WAITING', giver: MARTY, title: 'Your 100 Beans from Marty are waiting',
            line: "Share one thing you could offer, and they're yours to use.", post: 'Post my Offer', notNow: 'Not now',
        });
        for (const other of [{ code: 'bill_gift_waiting' }, { code: 'bill_gift_waiting', gift: { held_c: B(100), open: true, from: [MARTY] } }, { code: 'bill_payer_cant_pay', gift: bill.gift }]) {
            expect(giftSpendSheet(other, HERE), JSON.stringify(other)).toBeNull();
        }
    });
});

describe('the Offer ladder and the Ledger on gift.open (DESIGN §2.2 last row, §2.5)', () => {
    /** Gift 100 (a vouch), earned 300: line 400. */
    const base: CreditStandingAnswer = { balance_c: 0, floor_c: -B(400), roomHeld_c: B(100), earnedCredit_c: B(300), liveOffers: 0, vouchedBy: [{ callsign: 'Marty', amount_c: B(100) }] };

    it('the ladder shows the gift open with no Offer up once the node says it is open; from one Offer up it is the same either way', () => {
        const waitingLadder = offerLadder(B(400), B(100));
        const openLadder = offerLadder(B(400), B(100), true);
        expect([waitingLadder.openAt(0), openLadder.openAt(0)]).toEqual([0, B(100)]);
        for (const n of [1, 2, 3, 5]) expect(openLadder.openAt(n), String(n)).toBe(waitingLadder.openAt(n));
        expect(openLadder.rungs).toContain(B(100));
        // A gift and nothing else, open: the whole line with no Offer up.
        expect(offerLadder(B(100), B(100), true).offersForFull).toBe(0);
        expect(creditStanding({ ...base, usableFloor_c: -B(100), gift: { held_c: B(100), open: true } }).nextOpen_c).toBe(B(300));
    });

    it('a gift that waits: the asleep note becomes the spending line when Home\'s me.gift names who gave it; without it, the plain sentence', () => {
        const a = { ...base, usableFloor_c: 0, gift: { held_c: B(100), open: false } };
        expect(creditStanding(a).giftWaiting).toBe(true);
        expect(creditStandingCard(a, { gift: waiting(), community: HERE }).note).toEqual({
            tone: 'quiet', icon: '🌱', text: "Your 100 Beans from Marty are waiting. Share one thing you could offer, and they're yours to use.",
        });
        expect(creditStandingCard(a).note?.text).toBe('Your 400 credit line is asleep. Post one Offer and 300 of it opens.');
        // Holding Beans, the same note.
        expect(creditStandingCard({ ...a, balance_c: B(30) }, { gift: waiting(), community: HERE }).note?.text).toMatch(/^Your 100 Beans from Marty are waiting\./);
        // An older node sends no gift: as before, word for word.
        const older = { ...base, usableFloor_c: 0 };
        expect(creditStanding(older).giftWaiting).toBe(false);
        expect(creditStandingCard(older, { gift: waiting(), community: HERE }).note?.text).toBe('Your 400 credit line is asleep. Post one Offer and 300 of it opens.');
    });

    it('a gift open with no Offer up: never "asleep", never "0 live Offers"', () => {
        const open = { ...base, usableFloor_c: -B(100), gift: { held_c: B(100), open: true } };
        const at0 = creditStandingCard(open);
        expect(at0.sentence).toBe('You have given as much as you have received. 100 of your 400 credit line is open.');
        // One live Offer opens the first 200 earned (300 open in all), two open the rest (OFFER_BANDS).
        expect(at0.note?.text).toBe('300 is closed for now. One more live Offer opens 300 of your 400, and 2 live Offers open all of it.');
        expect(creditStandingCard({ ...open, balance_c: -B(50) }).sentence).toBe('You can spend 50 more of your 400 credit line.');
        expect(creditStandingCard({ ...open, balance_c: -B(150) }).sentence).toBe('Spending paused: 100 of your 400 credit line is open, and you owe 150.');
        const own = creditSheet(open).parts.find((p) => p.id === 'line')!.rows.at(-1)!;
        expect(own).toEqual({ mark: 'closed', text: 'You have no live Offer: 100 of your 400 is open.' });
        for (const s of [at0.sentence, at0.spoken, own.text]) expect(s).not.toMatch(/asleep|\b0 live Offers?\b/);
    });

    it('nothing changes for a member with a live Offer or with nothing open (today\'s sentences, word for word)', () => {
        const live = { ...base, usableFloor_c: -B(300), liveOffers: 1, gift: { held_c: B(100), open: true } };
        expect(creditStandingCard(live).sentence).toBe('You have given as much as you have received. Your live Offer opens 300 of your 400 credit line.');
        const asleep = { ...base, usableFloor_c: 0, balance_c: -B(20), gift: { held_c: B(100), open: false } };
        expect(creditStandingCard(asleep).sentence).toBe('Spending paused: you have no live Offer, so your 400 credit line is asleep, and you owe 20.');
    });
});

describe('a bill\'s line while the gift waits (DESIGN §2.2: core bills.ts with a gift_waiting case)', () => {
    /** Gift 100 (a vouch), earned 300, nothing open, no Offer up. */
    const read = { balance_c: 0, usableFloor_c: 0, floor_c: -B(400), liveOffers: 0, gift: { held_c: B(100), open: false } };
    const who = { gift: waiting(), community: HERE };

    it('a bill a first Offer would make payable: the gift\'s line and "Post my Offer"; Pay stays off', () => {
        expect(billMoneyLine(B(50), read, true, '5 Jan', who)).toEqual({
            case: 'gift_waiting', line: "Your 100 Beans from Marty are waiting. Share one thing you could offer, and they're yours to use.",
            canPay: false, postOffer: true, postMine: true,
        });
        // Up to the gift and the first 200 earned: what one Offer shared and up would open (the node's usableFloorIfShared).
        expect(billMoneyLine(B(300), read, true, '5 Jan', who).case).toBe('gift_waiting');
        // Without Home's me.gift there is nobody to name: the old line, which stays true.
        expect(billMoneyLine(B(50), read, true, '5 Jan').line).toBe('Post an Offer to open your credit line, then you can pay this.');
    });

    it('more than a first Offer would open, a first bill, a gift already open, or an older node: never the gift\'s line', () => {
        expect(billMoneyLine(B(350), read, true, '5 Jan', who).case).toBe('open_line');
        expect(billMoneyLine(B(50), read, false, '5 Jan', who).case).toBe('nothing');
        expect(billMoneyLine(B(50), { ...read, usableFloor_c: -B(100), gift: { held_c: B(100), open: true } }, true, '5 Jan', who).case).toBe('credit');
        const older = { ...read, gift: undefined };
        expect(billMoneyLine(B(50), older, true, '5 Jan', who).case).toBe('open_line');
    });

    it('the balance answer carries the gift into the read; the sheet\'s button reads "Post my Offer"', () => {
        expect(billBalanceOf({ ...read, gift: { held_c: B(100), open: false } })?.gift).toEqual({ held_c: B(100), open: false });
        expect(billBalanceOf({ ...read, gift: { held_c: 0, open: false } })?.gift).toBeUndefined();
        expect(billBalanceOf({ balance_c: 0 })?.gift).toBeUndefined();
        const bill: BillView = {
            id: 'b1', role: 'to-pay', billerPublicKey: 'pk-ana', billerName: 'Ana', payerPublicKey: 'pk-sam', payerName: 'Sam', amount_c: B(50),
            whatFor: 'Eggs', state: 'sent', sentAt: '2026-12-04T00:00:00.000Z', expiresAt: '2027-01-03T00:00:00.000Z', paidAt: null, known: true, creditOpen: true,
            postId: null, postTitle: null, standingId: null,
        };
        const sheet = billPaySheet(bill, 'pk-sam', read, Date.parse('2026-12-05T00:00:00.000Z'), () => '3 Jan', who)!;
        expect(sheet.money?.case).toBe('gift_waiting');
        expect(sheet.postOffer).toBe('Post my Offer');
        expect(sheet.canPay).toBe(false);
        // Any other case keeps "Post an Offer".
        expect(billPaySheet({ ...bill, creditOpen: false }, 'pk-sam', read, Date.parse('2026-12-05T00:00:00.000Z'), () => '3 Jan', who)!.postOffer).toBe('Post an Offer');
    });
});
