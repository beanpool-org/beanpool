/**
 * The money words (DESIGN-money-words-2612-fable.md, slice MW0): the exact sentences, and the figures in them read from
 * the node's own constants.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import {
    approveWords,
    askedToEarnLine,
    beansAmount,
    cancelDealQuestion,
    dealCancelledLine,
    DEAL_WORDS,
    getsWords,
    heldChipLine,
    heldFigure,
    heldForLine,
    heldWhenYesLine,
    heldWhenConfirmLine,
    helperGetsLine,
    helperWaitingLine,
    helpTimeWords,
    keepSign,
    loanAskLine,
    HOW_BEANS_GUIDE,
    HOW_BEANS_WORDS,
    howBeansCard,
    ledgerDealRowName,
    LEVEL_NAME_WORDS,
    LEVEL_WORDS,
    levelAboutLine,
    levelPlaceLine,
    marketFeeLine,
    marketFeeRate,
    MONEY_TIP_WORDS,
    monthLine,
    moreToTradeLine,
    needStepNote,
    offerStepWords,
    payNowLine,
    payOnYesLine,
    priceTip,
    releasingLine,
    sendButtonWords,
    signedBeans,
    titledDealLine,
    toReachLine,
    trustGrowsLine,
    trustPointsLine,
    trustPointsToGoLine,
    youGetLine,
    monthlyFeeLine,
    highBalanceLine,
    badgeWasGiven,
} from '../money-words.js';
import { monthlyCirculation } from '../circulation.js';
import { CREDIT_SIGHT_WORDS } from '../credit-sight.js';
import { parseAmount } from '../amount-input.js';
import { dealChatLine } from '../deal-chat-lines.js';
import { beans, formatHundredths } from '../hundredths.js';
import { TIER_LEVELS } from '../protocol.js';
import { setLanguage, t, word, type Catalog, type UiLang } from '../words.js';

afterEach(() => setLanguage('en'));

/** Read, never imported: a .json import from outside src moves tsc's output to dist/src. */
const catalog = (lang: string) => JSON.parse(readFileSync(new URL(`../../words/${lang}.json`, import.meta.url), 'utf8')) as Catalog;

describe('how an amount is written (§2.2)', () => {
    it('is a number and the word', () => {
        expect(beansAmount(1500)).toBe('15 Beans');
        expect(beansAmount(100)).toBe('1 Bean');
        expect(beansAmount(-100)).toBe('−1 Bean');
        expect(beansAmount(1478)).toBe('14.78 Beans');
        expect(beansAmount(150000)).toBe('1,500 Beans');
        expect(beansAmount(-5000)).toBe('−50 Beans');
        expect(beansAmount(50)).toBe('0.50 Beans');
        expect(beansAmount(Number.NaN)).toBe('— Beans');
    });

    it('signs a balance, and never a zero', () => {
        expect(signedBeans(12000)).toBe('+120 Beans');
        expect(signedBeans(100)).toBe('+1 Bean');
        expect(signedBeans(-5000)).toBe('−50 Beans');
        expect(signedBeans(0)).toBe('0 Beans');
        expect(signedBeans(-0)).toBe('0 Beans');
        expect(beansAmount(0)).toBe('0 Beans');
    });

    // Arabic writes one Bean and two Beans without a digit, and the sign that went in with the digit was lost: a person who had
    // paid a Bean read "one Bean" (#3519 r2). Every language's one and two forms, so the next one that leaves the digit out is held too.
    const EVERY = ['en', ...readdirSync(new URL('../../words/', import.meta.url)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -'.json'.length))] as UiLang[];
    it.each(EVERY)('one and two Beans keep their sign in every language: %s', (lang) => {
        setLanguage(lang, lang === 'en' ? [] : [catalog(lang)]);
        for (const c of [100, 200]) {
            const plain = beansAmount(c);
            const digits = plain.includes(formatHundredths(c));
            // Where the words hold the digit the sign is beside it; where they don't, in front of them.
            const signed = (sign: string) => (digits ? plain.replace(formatHundredths(c), `${sign}${formatHundredths(c)}`) : `${sign}${plain}`);
            expect(plain).not.toMatch(/[+−]/);
            expect(beansAmount(-c)).toBe(signed('−'));
            expect(signedBeans(-c)).toBe(signed('−'));
            expect(signedBeans(c)).toBe(signed('+'));
        }
    });

    it('a sign is written in front only of words that lost it', () => {
        expect(EVERY).toHaveLength(25);
        expect(keepSign('−1', 'one Bean')).toBe('−one Bean');
        expect(keepSign('+2', 'two Beans')).toBe('+two Beans');
        expect(keepSign('−1', '−1 Bean')).toBe('−1 Bean');
        expect(keepSign('1', 'one Bean')).toBe('one Bean');
        expect(keepSign('—', '— Beans')).toBe('— Beans');
    });

    it('reads the market fee from the rate the node charges', () => {
        expect(marketFeeRate()).toBe('1.5%');
    });
});

describe('a feel for size (§2.10)', () => {
    it.each([
        [0, null],
        [beans(3), null], // 4.5 minutes
        [334, 'about 5 minutes of help'],
        [beans(20), 'about 30 minutes of help'],
        [beans(25), 'about 40 minutes of help'],
        [beans(-25), 'about 40 minutes of help'],
        [beans(38), 'about 55 minutes of help'],
        [beans(39), 'about 1 hour of help'], // 58.5 minutes rounds to an hour, never "60 minutes"
        [beans(40), 'about 1 hour of help'],
        [beans(60), 'about 1.5 hours of help'],
        [beans(80), 'about 2 hours of help'],
        [beans(394), 'about 10 hours of help'],
        [beans(420), 'about 11 hours of help'], // 10.5 hours: whole hours from ten
        [beans(2000), 'about 50 hours of help'],
        [Number.NaN, null],
    ])('%s hundredths → %s', (c, words) => {
        expect(helpTimeWords(c as number)).toBe(words);
    });
});

describe('the How Beans work card (§2.5)', () => {
    it('is the six lines as approved, with the protocol\'s own figures', () => {
        const card = howBeansCard({ beans: true, deals: true })!;
        expect(card.title).toBe('How Beans work');
        expect(card.lines.map((l) => `${l.heading} ${l.text}`)).toEqual([
            'Beans are a record of help. You earn Beans when you help someone. You spend them when someone helps you. They are not money from a bank, and everyone starts at zero.',
            "About 40 Beans for an hour's help. That is a rough guide. The two of you agree the price.",
            "Held in trust. In a deal, the buyer's Beans are held in trust until the job is done. Then they go to the seller.",
            'Below zero is fine. A credit line lets you spend before you earn. Owing costs nothing: there is no interest.',
            'Share one Offer. Someone here can give you credit. It is yours to use once you have shared one Offer. You earn more credit by trading.',
            'The Commons. A small fee on each sale, and a monthly fee on Beans held above 200, go to the Commons: the pool your community shares.',
        ]);
        expect(HOW_BEANS_WORDS.gotIt).toBe('Got it');
        expect(HOW_BEANS_WORDS.more).toBe('More in the guide ›');
        expect(HOW_BEANS_WORDS.door).toBe('How Beans work ›');
        expect(HOW_BEANS_GUIDE).toBe('how-it-works');
    });

    it('leaves out "Held in trust" where deals are off, and is not offered without Beans', () => {
        expect(howBeansCard({ beans: true, deals: false })!.lines.map((l) => l.id)).toEqual(['record', 'hour', 'below', 'offer', 'commons']);
        expect(howBeansCard({ beans: false, deals: true })).toBeNull();
    });

    it('uses none of the words the credit-unlock spec rules out', () => {
        const all = howBeansCard({ beans: true, deals: true })!.lines.map((l) => `${l.heading} ${l.text}`).join(' ');
        expect(all).not.toMatch(/\b(free|unlock|locked|required|must)\b/i);
    });
});

describe('the tips (§2.6)', () => {
    it('are the three approved sentences and the price tip from the rate', () => {
        expect(MONEY_TIP_WORDS.credit).toBe('You can go below zero: that is your credit line. Credit someone gave you is yours to use once you have shared one Offer, and you earn more by trading. Being below zero costs nothing.');
        expect(MONEY_TIP_WORDS.private).toBe(`Your trades are private. ${CREDIT_SIGHT_WORDS.told}`);
        expect(MONEY_TIP_WORDS.deal).toBe("When a deal is agreed, the buyer's Beans are held in trust until the job is done and confirmed. If a deal gets stuck, an admin can step in.");
        expect(priceTip()).toBe("A rough guide: 40 Beans is about an hour of someone's time. You and the other person agree the real price.");
    });
});

describe('levels (§2.7)', () => {
    it('names a level as a badge and counts whole trust points', () => {
        expect(levelPlaceLine(0)).toBe('Level 1 of 4');
        expect(trustPointsLine(383)).toBe('3 trust points');
        expect(trustPointsLine(100)).toBe('1 trust point');
        expect(trustPointsLine(-5)).toBe('0 trust points');
        expect(trustPointsToGoLine(0, 383)).toBe('197 more to 🏠 Resident'); // 196.17 left, rounded up
        expect(trustPointsToGoLine(1, beans(200))).toBe('400 more to 🏛️ Steward');
        expect(trustPointsToGoLine(3, beans(1500))).toBe('This is the highest level.');
        expect(toReachLine(1)).toBe('To reach 🏠 Resident');
    });

    it('says where each level starts from TIER_LEVELS, and names no perk', () => {
        expect(TIER_LEVELS.map((l) => levelAboutLine(l.name))).toEqual([
            'Where everyone starts.',
            'From 200 trust points. You have traded with your neighbours.',
            'From 600. You trade often, with many people.',
            "From 1,400. Your community's highest recognition.",
        ]);
        expect(TIER_LEVELS.map((l) => t(LEVEL_NAME_WORDS[l.name]))).toEqual(TIER_LEVELS.map((l) => l.name));
        expect(LEVEL_WORDS.recognition).toBe('A level is recognition, not permission. It gives no credit.');
    });

    it('says how trust points grow with the cap the node uses', () => {
        expect(trustGrowsLine()).toBe('Trust points grow with what you trade in the Market. Trading with someone new counts most: trade with any one person counts up to 500 Beans.');
        expect(moreToTradeLine(beans(580), 2)).toBe('About 580 Beans more to trade, with about 2 new people.');
        expect(moreToTradeLine(beans(1), 1)).toBe('About 1 Bean more to trade, with about 1 new person.');
    });
});

describe('deals (§2.4)', () => {
    it('says what happens at the Accept step, the fee out of what the seller gets', () => {
        expect(payNowLine(1500, 'Ollie')).toBe('You pay 15 Beans. They are held in trust until you say the job is done. Then Ollie gets 14.78 Beans. The 1.5% market fee goes to the Commons.');
        expect(payNowLine(100, 'Ollie')).toBe('You pay 1 Bean. It is held in trust until you say the job is done. Then Ollie gets 0.99 Beans. The 1.5% market fee goes to the Commons.');
        expect(payOnYesLine(1500, 'Ollie')).toBe('When Ollie says yes, 15 Beans of yours are held in trust until you say the job is done. Then Ollie gets 14.78 Beans. The 1.5% market fee goes to the Commons.');
        expect(payNowLine(1500, '  ')).toContain('Then the seller gets 14.78 Beans.');
        expect(payNowLine(0, 'Ollie')).toBe('This one is free. No Beans move.');
        expect(payOnYesLine(0, 'Ollie')).toBe('This one is free. No Beans move.');
        expect(heldWhenYesLine('Ollie')).toBe('The Beans are held in trust when Ollie says yes.');
    });

    it.each([
        ['goods by the kilo', 'kilo', 2, false, '30 Beans are held in trust, for 2 kilos.'],
        ['a loan by the day', 'day', 2, true, '30 Beans are held in trust, for 2 days.'],
        ['a loan by the week', 'week', 1, true, '30 Beans are held in trust, for 1 week.'],
        ['work by the day', 'day', 2, false, '30 Beans are held in trust, for 2 days of work.'],
    ] as const)('says what is held for %s, and calls only work "work"', (_what, unit, count, lent, line) => {
        expect(heldForLine(3000, unit, count, lent)).toBe(line);
    });

    it('says held, cancelled, released and the fee lines', () => {
        expect(heldChipLine(1500)).toBe('🤝 15 Beans held in trust');
        expect(heldChipLine(100)).toBe('🤝 1 Bean held in trust');
        expect(heldForLine(3000, 'day', 2)).toBe('30 Beans are held in trust, for 2 days of work.');
        expect(heldForLine(100, 'hour', 1)).toBe('1 Bean is held in trust, for 1 hour of work.');
        expect(heldForLine(1500, 'hour', 1.5)).toBe('15 Beans are held in trust, for 1.5 hours of work.');
        expect(heldForLine(1500, 'kilo', 1)).toBe('15 Beans are held in trust, for 1 kilo.');
        expect(heldForLine(1500)).toBe('15 Beans are held in trust.');
        expect(cancelDealQuestion(1500, { name: 'Wren' })).toBe('Cancel this deal? The Beans held in trust go back to Wren.');
        expect(cancelDealQuestion(1500, { you: true })).toBe('Cancel this deal? The Beans held in trust go back to you.');
        expect(dealCancelledLine(1500, { name: 'Wren' })).toBe('Deal cancelled. The Beans went back to Wren.');
        expect(dealCancelledLine(1500, { you: true })).toBe('Deal cancelled. The Beans went back to you.');
        expect(dealCancelledLine(1500, { name: null })).toBe('Deal cancelled. The Beans went back to the buyer.');
        expect(releasingLine(1500, 1500, 'Ollie')).toBe('Releasing 15 Beans to Ollie');
        expect(askedToEarnLine(1500)).toBe('You asked for 15 Beans. After the 1.5% market fee you get 14.78 Beans.');
        expect(youGetLine(1500)).toBe('After the 1.5% market fee you get 14.78 Beans.');
        expect(helperGetsLine(1500)).toBe('After the 1.5% market fee, the person who helps you gets 14.78 Beans.');
        expect(marketFeeLine()).toBe('The 1.5% market fee goes to the Commons.');
        expect(sendButtonWords(2000)).toBe('Send 20 Beans');
        expect(getsWords('Wren')).toBe('Wren gets:');
    });

    it('gives a free deal its own words: nothing is held, so nothing is released or sent back', () => {
        expect(releasingLine(0, 0, 'Ollie')).toBe('This one is free. No Beans move.');
        expect(cancelDealQuestion(0, { name: 'Wren' })).toBe('Cancel this deal? It is free, so no Beans move.');
        expect(cancelDealQuestion(0, { you: true })).toBe('Cancel this deal? It is free, so no Beans move.');
        expect(dealCancelledLine(0, { name: 'Wren' })).toBe('Deal cancelled. It was free, so no Beans moved.');
        // A paid deal with an empty time box releases nothing yet, and still holds its Beans: never the free words.
        expect(releasingLine(0, 1500, 'Ollie')).toBe('Releasing 0 Beans to Ollie');
        // A figure the app has not read is not a free deal.
        expect(dealCancelledLine(undefined, { you: true })).toBe('Deal cancelled. The Beans went back to you.');
    });

    it('writes the fee rate with the percent sign where the language puts it', () => {
        setLanguage('tr', [catalog('tr')]);
        expect(marketFeeRate()).toBe('%1,5');
        setLanguage('fr', [catalog('fr')]);
        expect(marketFeeRate()).toBe('1,5 %');
        setLanguage('de', [catalog('de')]);
        expect(marketFeeRate()).toBe('1,5 %');
        setLanguage('en');
        expect(marketFeeRate()).toBe('1.5%');
    });

    it('says the rest of the deal screen: what is held, the helper\'s step, the loan', () => {
        expect(heldWhenConfirmLine()).toBe('The Beans are held in trust when you confirm.');
        expect(loanAskLine(1500, 'Ollie')).toBe('Nothing is held until Ollie says yes. Then 15 Beans are held in trust. Once it is back, you release them and Ollie gets 14.78 Beans. The 1.5% market fee goes to the Commons.');
        expect(loanAskLine(100, 'Ollie')).toBe('Nothing is held until Ollie says yes. Then 1 Bean is held in trust. Once it is back, you release it and Ollie gets 0.99 Beans. The 1.5% market fee goes to the Commons.');
        expect(loanAskLine(null, 'Ollie')).toBe('Nothing is held until Ollie says yes. Then the fee is held in trust until you release it, after it is back. The 1.5% market fee goes to the Commons.');
        expect(helperWaitingLine(1500, 'Wren')).toBe('Do what you agreed, then ask Wren to release the Beans. After the 1.5% market fee you get 14.78 Beans.');
        expect(helperWaitingLine(0, 'Wren')).toBe('This one is free. No Beans move.');
    });

    it('never writes a price of nothing as "0 Beans" (§2.2 rule 8)', () => {
        for (const line of [youGetLine(0), helperGetsLine(0), heldForLine(0), heldForLine(0, 'hour', 2), heldChipLine(0)]) {
            expect(line).toBe('This one is free. No Beans move.');
        }
        // A Send with no amount typed yet.
        expect(sendButtonWords(0)).toBe('Send Beans');
        expect(sendButtonWords(Number.NaN)).toBe('Send Beans');
    });

    // The class behind the deciding review's findings 2 and 3 (#3512): a sentence said Beans were held where none were, or named
    // the price of one unit as what a deal holds. Every price × quantity box × what the app has read of the deal.
    describe('one rule for what is held: never held where nothing is, never a figure the deal does not hold', () => {
        const FREE = 'This one is free. No Beans move.';
        const DIGITS = /\d+(\.\d+)? Beans?/;
        const price = { free: 0, paid: 4000, unread: null } as const;
        const quantity = { none: null, emptied: parseAmount(''), unreadable: parseAmount('abc'), zero: parseAmount('0'), three: parseAmount('3') };
        const units = ['fixed', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'per_kg'] as const;

        it('taking an Offer up, or asking to borrow it', () => {
            for (const lendable of [false, true]) for (const priceType of units) for (const [q, read] of Object.entries(quantity)) {
                const at = `${lendable ? 'loan' : 'offer'} ${priceType} ${q}`;
                const words = (price_c: unknown) => offerStepWords({ price_c, priceType, lendable }, read, 'Ollie');
                expect(words(price.free), `${at} free`).toEqual({ heading: null, line: lendable ? 'Free to borrow. Nothing is held: the lender says yes first.' : FREE });
                expect(words(price.unread), `${at} no price`).toEqual({ heading: null, line: null });
                const { heading, line } = words(price.paid);
                expect(heading, at).toBe('🤝 Held in trust');
                const held = priceType === 'fixed' ? 4000 : q === 'three' ? 12000 : null;
                expect(line, at).toBe(lendable ? loanAskLine(held, 'Ollie') : held === null ? 'The Beans are held in trust when you confirm.' : payNowLine(held, 'Ollie'));
                if (held === null) expect(line, at).not.toMatch(DIGITS);
            }
            // Past what a deal can hold: no sentence, and never a throw mid-render.
            expect(offerStepWords({ price_c: Number.MAX_SAFE_INTEGER, priceType: 'hourly' }, parseAmount('1000'), 'Ollie')).toEqual({ heading: null, line: null });
            // A price and a quantity that come to under 0.01 (0.01 an hour, half an hour): only a price of 0 is free, so no line.
            for (const lendable of [false, true]) {
                expect(offerStepWords({ price_c: 1, priceType: 'hourly', lendable }, parseAmount('0.5'), 'Ollie')).toEqual({ heading: null, line: null });
            }
        });

        it("a deal under way: its own amount; until it is read, only a price that is the whole deal", () => {
            for (const priceType of [...units, 'each', undefined]) for (const unread of [undefined, null, Number.NaN]) {
                const whole = (priceType ?? 'fixed') === 'fixed';
                expect(heldFigure(12000, { price_c: 4000, priceType })).toBe(12000);
                expect(heldFigure(0, { price_c: 4000, priceType })).toBe(0);
                expect(heldFigure(unread, { price_c: 0, priceType })).toBe(0);
                expect(heldFigure(unread, { price_c: 4000, priceType }), String(priceType)).toBe(whole ? 4000 : null);
                expect(heldFigure(unread, { price_c: null, priceType })).toBeNull();
            }
            expect(helperWaitingLine(null, 'Wren')).toBe('Do what you agreed, then ask Wren to release the Beans.');
            expect(helperWaitingLine(12000, 'Wren')).toContain('you get 118.20 Beans.');
            expect(heldForLine(null, 'hour', 3)).toBe('Beans held in trust.');
        });

        it("a Need's note, the yes to a request, and the chat's held line", () => {
            expect(needStepNote({ price_c: 4000, priceType: 'hourly' }, 'Ollie')).toBe('The Beans are held in trust when Ollie says yes.');
            for (const price_c of [0, null, undefined]) expect(needStepNote({ price_c, priceType: 'hourly' }, 'Ollie')).toBeNull();
            expect([approveWords(0), approveWords(4000), approveWords(undefined)]).toEqual(['Approve', 'Approve and hold in trust', 'Approve and hold in trust']);
            expect(dealChatLine('ESCROW_FUNDED', { amount_c: 0 })).toBe(FREE);
        });
    });

    it("puts the listing's title in front of a deal's line, where the chat holds one", () => {
        expect(titledDealLine(dealCancelledLine(1500, { name: 'Dana' }), 'Solar Panels')).toBe('Solar Panels: Deal cancelled. The Beans went back to Dana.');
        for (const none of [null, undefined, '', '  ']) expect(titledDealLine('Deal cancelled.', none)).toBe('Deal cancelled.');
    });

    it('says what the Beans are held for, never for how long, in the languages where "for 2 days" is a length of time', () => {
        // Each of these said "for a period of {units}" in its first draft.
        const DURATION: Record<string, RegExp> = {
            ar: /لمدة/, bn: /জন্য/, de: /verwahrt für|wird für|werden für/, el: /καταπίστευμα για/, es: /custodia por/, fa: /برای/, fil: /para sa/, fr: /fiducie pour/, hi: /के लिए/,
            id: /jaminan untuk/, it: /garanzia per/, ko: /동안/, ml: /ന് /, pt: /custódia por/, ru: / на \{units\}/, sw: /amana kwa \{units\}/, ta: /க்கு/, tr: /için/, uk: /ться за/, ur: /کے لیے/, vi: /thác cho/,
        };
        const key = '{n} Bean is held in trust, for {units} of work.|{n} Beans are held in trust, for {units} of work.';
        for (const [lang, duration] of Object.entries(DURATION)) {
            for (const form of Object.values(catalog(lang)[key] as Record<string, string>)) {
                expect(form, lang).not.toMatch(duration);
                expect(form, lang).toContain('{units}');
            }
        }
    });

    it('has one name for each button and notice', () => {
        expect(DEAL_WORDS).toEqual({
            heldTitle: '🤝 Held in trust',
            heldMeans: 'Held in trust: nobody can spend these Beans until the deal ends.',
            free: 'This one is free. No Beans move.',
            approve: 'Approve and hold in trust',
            approveFree: 'Approve',
            cancel: 'Cancel deal',
            notPaidYet: 'If this post still shows here, you have not had your Beans yet.',
            channelAlerts: 'When Beans are held in trust, released or sent back',
            settingsAlerts: 'Beans held in trust, released or in dispute',
            // A free deal holds nothing, so its step is "done", never "release".
            markDone: 'Mark as done',
            markDoneTick: '✅ Mark as done',
            markDoneAsk: 'Mark this deal as done? It is free, so no Beans move.',
            markDoneFor: 'Mark {title} as done',
            markDoneCount: { one: 'Mark as done ({n})', other: 'Mark as done ({n})' },
        });
    });
});

describe('the Ledger rows say what happened (§2.8)', () => {
    const of = (flow: 'into-trust' | 'paid-to-you' | 'back-to-you', status: string | null, name: string | null = 'Wren', title: string | null = 'Lemons') =>
        ledgerDealRowName({ flow, status, name, title }).text;

    it.each([
        ['into-trust', 'pending', 'Held in trust: Lemons (for Wren)'],
        ['into-trust', 'completed', 'Paid Wren: Lemons'],
        ['into-trust', 'cancelled', 'Held, then sent back: Lemons'],
        ['paid-to-you', 'completed', 'Wren paid you: Lemons'],
        ['paid-to-you', 'pending', 'Wren paid you: Lemons'],
        ['paid-to-you', 'cancelled', 'Market deal: Lemons'],
        ['back-to-you', 'cancelled', 'Sent back to you: Lemons'],
        // An hourly deal's unused hours, or an admin's split: Beans came back and the deal is done.
        ['back-to-you', 'completed', 'Sent back to you: Lemons'],
    ] as const)('%s, %s', (flow, status, words) => {
        expect(of(flow, status)).toBe(words);
    });

    it('never says "Held in trust" unless the deal is known to be under way', () => {
        for (const flow of ['into-trust', 'paid-to-you', 'back-to-you'] as const) {
            for (const status of [null, 'requested', 'rejected', 'nonsense', 'completed', 'cancelled']) {
                expect(of(flow, status)).not.toContain('Held in trust');
            }
        }
        expect(of('into-trust', null)).toBe('Market deal: Lemons');
        expect(of('into-trust', null, 'Wren', null)).toBe('Market deal');
    });

    it('reads without a name or a title', () => {
        expect(of('into-trust', 'pending', null)).toBe('Held in trust: Lemons (for the seller)');
        expect(of('into-trust', 'completed', '')).toBe('Paid the seller: Lemons');
        expect(of('paid-to-you', 'completed', null)).toBe('The buyer paid you: Lemons');
        expect(of('into-trust', 'completed', 'Wren', '')).toBe('Paid Wren: Market deal');
    });

    it('draws a cancelled pair quietly', () => {
        expect(ledgerDealRowName({ flow: 'into-trust', status: 'cancelled' }).quiet).toBe(true);
        expect(ledgerDealRowName({ flow: 'back-to-you', status: 'cancelled' }).quiet).toBe(true);
        expect(ledgerDealRowName({ flow: 'into-trust', status: 'completed' }).quiet).toBe(false);
    });
});

describe('Home\'s month line (§2.9)', () => {
    it('has no signs', () => {
        expect(monthLine({ trades: 3, in_c: 12000, out_c: 6000 })).toBe('This month: 3 trades · 120 in · 60 out');
        expect(monthLine({ trades: 1, in_c: 0, out_c: 6050 })).toBe('This month: 1 trade · 0 in · 60.50 out');
        expect(monthLine({ trades: 3, in_c: 12000, out_c: 6000, more: true })).toBe('This month so far: 3 trades · 120 in · 60 out');
    });

    it('says so when nothing moved, and not when something did without a trade', () => {
        expect(monthLine({ trades: 0, in_c: 0, out_c: 0 })).toBe('This month: no trades yet.');
        expect(monthLine({ trades: 0, in_c: 1000, out_c: 0 })).toBe('This month: 0 trades · 10 in · 0 out');
        expect(monthLine({ trades: 0, in_c: 0, out_c: 0, more: true })).toBe('This month so far: 0 trades · 0 in · 0 out');
    });
});

describe("the Ledger's Levels and Wallet (§2.7)", () => {
    it("asks for a level's name under the context both apps' catalogs translate it in", () => {
        // Without the context the Ledger read "Resident" in every language: no catalog has that key alone.
        expect(TIER_LEVELS.map((l) => LEVEL_NAME_WORDS[l.name])).toEqual([
            word('Newcomer', 'trust tier'), word('Resident', 'trust tier'), word('Steward', 'trust tier'), word('Elder', 'trust tier'),
        ]);
    });

    it('says what goes to the Commons this month, or why nothing does', () => {
        expect(monthlyFeeLine(19999)).toBe('None. You hold 200 Beans or less.');
        expect(monthlyFeeLine(20000)).toBe('None. You hold 200 Beans or less.');
        expect(monthlyFeeLine(-4000)).toBe('None. You hold 200 Beans or less.');
        expect(monthlyFeeLine(120000)).toBe(`${formatHundredths(monthlyCirculation(120000))} Beans a month, to the Commons`);
    });

    it('adds the plain sentence only over 1,000 Beans', () => {
        expect(highBalanceLine(100000)).toBeNull();
        expect(highBalanceLine(100001)).toBe('You hold more than 1,000 Beans. The monthly fee takes a bigger share here. Beans are for using.');
        expect(highBalanceLine(Number.NaN)).toBeNull();
    });

    it('says a badge was given only when the level shown is above what the trust points read', () => {
        expect(badgeWasGiven(1, 0)).toBe(true);
        expect(badgeWasGiven(1, TIER_LEVELS[1]!.minCredit)).toBe(false);
        expect(badgeWasGiven(0, 0)).toBe(false);
        expect(badgeWasGiven(3, Number.NaN)).toBe(false);
    });
});
