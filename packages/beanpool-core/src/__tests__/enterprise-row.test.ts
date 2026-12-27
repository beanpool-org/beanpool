/**
 * What an enterprise's page calls each row of its account (enterpriseRowName), for a keeper and for a member who may know less.
 * One table, every kind of row both ways: what is wrong in it is wrong on the phone and the web alike. Which facts each reader
 * is sent is the server's (apps/server test-enterprise-row-words.ts).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { enterpriseRowName, type EnterpriseRowFacts } from '../enterprise-row.js';
import { setLanguage, type Catalog } from '../words.js';
import { readFileSync } from 'node:fs';

afterEach(() => setLanguage('en'));
const catalogOf = (lang: string): Catalog[] => [JSON.parse(readFileSync(new URL(`../../words/${lang}.json`, import.meta.url), 'utf8'))];

const HOURS = 'Two hours of help';
const deal = (status: string, buyer: boolean, title: string | null = HOURS) => ({ status, buyer, title });

/** [what it is, the facts, the line, its second line, the With column] */
const TABLE: ReadonlyArray<readonly [string, EnterpriseRowFacts, string, string, string]> = [
    // A deal, as its keepers read it.
    ['it pays into trust', { incoming: false, kind: 'deal', name: 'Mia', deal: deal('pending', true) }, `Held in trust: ${HOURS} (for Mia)`, '', 'Mia'],
    ['the deal is done', { incoming: false, kind: 'deal', name: 'Mia', deal: deal('completed', true) }, `Paid Mia: ${HOURS}`, '', 'Mia'],
    ['the deal was cancelled', { incoming: false, kind: 'deal', name: 'Mia', deal: deal('cancelled', true) }, `Held, then sent back: ${HOURS}`, '', 'Mia'],
    ['its Beans came back', { incoming: true, kind: 'deal', name: 'Mia', deal: deal('cancelled', true) }, `Sent back: ${HOURS}`, '', 'Mia'],
    ['a buyer paid it', { incoming: true, kind: 'deal', name: 'Mia', deal: deal('completed', false) }, `Mia paid: ${HOURS}`, '', 'Mia'],
    // The same rows for a member who is on neither side: the state, and no name or title.
    ['held, to others', { incoming: false, kind: 'deal', deal: deal('pending', true, null) }, 'Held in trust: Market deal (for the seller)', '', 'the seller'],
    ['paid, to others', { incoming: false, kind: 'deal', deal: deal('completed', true, null) }, 'Paid the seller: Market deal', '', 'the seller'],
    ['sent back, to others', { incoming: true, kind: 'deal', deal: deal('cancelled', true, null) }, 'Sent back: Market deal', '', 'the seller'],
    ['paid by a buyer, to others', { incoming: true, kind: 'deal', deal: deal('completed', false, null) }, 'The buyer paid: Market deal', '', 'the buyer'],
    // The node holds no deal for the row: nothing is said of its state.
    ['a deal long gone', { incoming: true, kind: 'deal' }, 'Market deal', '', 'Market deal'],
    // Between two accounts.
    ['from a member', { incoming: true, kind: 'member', name: 'Mia', memo: 'Eggs' }, 'Received from Mia', 'Eggs', 'Mia'],
    ['to a member', { incoming: false, kind: 'member', name: 'Mia', memo: '' }, 'Sent to Mia', '', 'Mia'],
    ['from a member, to others', { incoming: true, kind: 'member' }, 'Received from a member', '', 'A member'],
    ['to a member, to others', { incoming: false, kind: 'member' }, 'Sent to a member', '', 'A member'],
    ['a waiting wage', { incoming: false, kind: 'member', name: 'Mia', reason: 'wage' }, 'Sent to Mia', 'Pay that was waiting', 'Mia'],
    ['a bill paid to it', { incoming: true, kind: 'member', name: 'Mia', memo: 'Bill · Firewood' }, 'Received from Mia', 'Bill · Firewood', 'Mia'],
    ['another enterprise', { incoming: true, kind: 'enterprise', name: 'Tool Library' }, 'Received from Tool Library', '', 'Tool Library'],
    // The community's own accounts.
    ['the Commons', { incoming: true, kind: 'commons' }, 'The Commons', '', 'The Commons'],
    ['a surplus', { incoming: false, kind: 'commons', reason: 'surplus' }, 'The Commons', 'Surplus sent to the Commons', 'The Commons'],
    ['a wind-up', { incoming: false, kind: 'commons', reason: 'wind-up' }, 'The Commons', 'What was left when it wound up', 'The Commons'],
    ['a grant', { incoming: true, kind: 'commons', reason: 'grant', memo: 'New oven' }, 'The Commons', 'Grant: New oven', 'The Commons'],
    ['a write-off', { incoming: true, kind: 'commons', reason: 'write-off', memo: 'Old debt' }, 'The Commons', 'Debt written off: Old debt', 'The Commons'],
    ['pledges', { incoming: true, kind: 'pledges' }, 'Pledges to the project', '', 'Pledges to the project'],
    ['a purchase elsewhere', { incoming: false, kind: 'purchase' }, 'Purchase in another community', '', 'Another community'],
    ['that purchase back', { incoming: true, kind: 'purchase' }, 'Sent back: Purchase in another community', '', 'Another community'],
    ['another community', { incoming: true, kind: 'community' }, 'Another community', '', 'Another community'],
];

describe("an enterprise's row", () => {
    it.each(TABLE)('%s', (_what, facts, text, note, who) => {
        expect(enterpriseRowName(facts)).toMatchObject({ text, note, who });
    });

    it('only a cancelled deal\'s pair is quiet', () => {
        for (const [what, facts] of TABLE) expect(enterpriseRowName(facts).quiet, what).toBe(facts.kind === 'deal' && facts.deal?.status === 'cancelled');
    });

    it('a cancelled deal never says a buyer paid', () => {
        expect(enterpriseRowName({ incoming: true, kind: 'deal', name: 'Mia', deal: deal('cancelled', false) }).text).toBe(`Market deal: ${HOURS}`);
    });

    it('a node that says less gets a plain line, never a blank one', () => {
        expect(enterpriseRowName({ incoming: true })).toMatchObject({ text: 'Received', note: '', quiet: false });
        expect(enterpriseRowName({ incoming: false })).toMatchObject({ text: 'Sent', note: '', quiet: false });
        expect(enterpriseRowName({ incoming: true, kind: 'other' }).text).toBe('Received');
        // A kind or a reason a later node adds.
        expect(enterpriseRowName({ incoming: true, kind: 'raffle' as any, reason: 'prize' as any })).toMatchObject({ text: 'Received', note: '' });
        for (const [what, facts] of TABLE) expect(enterpriseRowName(facts).who.trim(), what).not.toBe('');
    });

    it('nobody reading the page is the enterprise: no row says "you", held, paid or sent back', () => {
        for (const [what, facts] of TABLE) {
            const said = enterpriseRowName(facts);
            expect(`${said.text} ${said.note} ${said.who}`, what).not.toMatch(/\byou\b|escrow|undefined|null|Transfer/i);
        }
    });

    it('every row is in the reader\'s language', () => {
        for (const lang of ['de', 'fr', 'ru', 'ar', 'zh-Hans'] as const) {
            setLanguage(lang, catalogOf(lang));
            for (const [what, facts, english, note] of TABLE) {
                const said = enterpriseRowName(facts);
                expect(said.text, `${lang}: ${what}`).not.toBe(english);
                expect(`${said.text} ${said.note}`, `${lang}: ${what}`).not.toMatch(/\{[a-z]+\}/i);
                // A note is a person's own words, or one of ours in the reader's language.
                if (note && facts.memo !== note) expect(said.note, `${lang}: ${what}`).not.toBe(note);
            }
        }
    });
});
