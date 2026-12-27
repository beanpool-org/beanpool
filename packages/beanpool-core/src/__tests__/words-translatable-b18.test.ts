/**
 * Sweep 23 Dec, bundle B18: words that couldn't be translated now are. The invariant, one table per finding:
 * every sentence a member reads is drawn through t() in their language, and a stored line or record carries its type
 * and data, so each reader's app words it. A member's or an admin's own words (a name, a reason, a community's own
 * guide item) are shown exactly as written.
 *
 * Each table runs in English (the exact sentence) and in the pseudo-locale, where any letter outside a pseudo bracket
 * that isn't someone's own words is a sentence that bypassed t().
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
    ARCHETYPES,
    DEAL_LINE_FIELDS,
    DEAL_LINE_TYPES,
    DEFAULT_PRICING_CATALOG,
    LANGS,
    PSEUDO_LANG,
    dealChatLine,
    formatHundredths,
    pluralCategory,
    pluralKey,
    type Catalog,
    decisionShownTitle,
    decisionShownWords,
    forgiveDebtDecisionWords,
    forgiveDebtFigures,
    pricingItemWords,
    setLanguage,
} from '../index.js';

afterEach(() => setLanguage('en'));

/** Letters outside the pseudo-locale's brackets, once the given people's own words are taken out. */
function bypassed(text: string, own: readonly string[] = []): string {
    let rest = text;
    for (const o of own) rest = rest.split(o).join('');
    return rest.replace(/\[[^\]]*\]/g, '').replace(/[^A-Za-z]/g, '');
}

const ME = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);
/** A settled dispute's data whole, as engine/escrow.ts writes it, with an admin's reason long enough to pass 512 characters. */
const LONG_REASON = 'The parcel never arrived and the seller stopped answering. '.repeat(5).trim();
const LONG_RULING = JSON.stringify({ postId: 'p'.repeat(36), transactionId: 't'.repeat(36), resolution: 'refund_to_buyer', amount_c: 4925,
    resolvedByName: 'Ada', buyerPubkey: ME, sellerPubkey: OTHER, reason: LONG_REASON });

describe('a deal line in its chat is drawn from its type and data (T5)', () => {
    // [what, systemType, metadata, me, seller fallback, English, the people's own words in it]
    const rows: Array<[string, string, unknown, string | null, string | null, string, string[]]> = [
        ['held in trust, with its figure', 'ESCROW_FUNDED', { amount_c: 4925 }, ME, null, '49.25 Beans held in trust.', []],
        ['held in trust, a thousand', 'ESCROW_FUNDED', JSON.stringify({ amount_c: 100000 }), ME, null, '1,000 Beans held in trust.', []],
        ['held in trust, no figure', 'ESCROW_FUNDED', null, ME, null, 'Beans held in trust.', []],
        ['released, read by the provider', 'ESCROW_RELEASED', { amount_c: 500, sellerPubkey: ME }, ME, null, 'Payment of 5 Beans released to you.', []],
        ['released, read by the buyer', 'ESCROW_RELEASED', { amount_c: 500, sellerPubkey: OTHER }, ME, null, 'Payment of 5 Beans released to the provider.', []],
        ['released, the provider known from the deal', 'ESCROW_RELEASED', { amount_c: 500 }, ME, ME, 'Payment of 5 Beans released to you.', []],
        ['released, no figure, by nobody signed in', 'ESCROW_RELEASED', { sellerPubkey: ME }, null, null, 'Payment of Beans released to the provider.', []],
        ['a free deal done, read by the provider', 'ESCROW_RELEASED', { amount_c: 0, sellerPubkey: ME }, ME, null, 'That deal is done.', []],
        ['a free deal done, read by the buyer', 'ESCROW_RELEASED', { amount_c: 0, sellerPubkey: OTHER }, ME, null, 'That deal is done.', []],
        ['cancelled', 'ESCROW_CANCELLED', { amount_c: 500 }, ME, null, 'Deal cancelled. The Beans went back to the buyer.', []],
        ['ruled to the provider by a named admin', 'ESCROW_DISPUTE_RESOLVED', { resolution: 'release_to_seller', resolvedByName: 'Ada' }, ME, null,
            'Ada settled the dispute: the Beans went to the provider.', ['Ada']],
        ['refunded, no name, with a reason', 'ESCROW_DISPUTE_RESOLVED', JSON.stringify({ resolution: 'refund_to_buyer', reason: 'Nothing was delivered' }), ME, null,
            'An admin settled the dispute: the Beans went back to the buyer. Their reason: Nothing was delivered', ['Nothing was delivered']],
        ['split by a named admin, with a reason', 'ESCROW_DISPUTE_RESOLVED', { resolution: 'split', resolvedByName: 'Ada', reason: 'Half the job done' }, ME, null,
            'Ada settled the dispute: the Beans were split half and half. Their reason: Half the job done', ['Ada', 'Half the job done']],
        ...(['release_to_seller', 'split', 'refund_to_buyer'] as const).flatMap((resolution): Array<[string, string, unknown, string | null, string | null, string, string[]]> => [
            [`a free deal ruled ${resolution}, named: no Beans went anywhere`, 'ESCROW_DISPUTE_RESOLVED', { resolution, resolvedByName: 'Ada', amount_c: 0 }, ME, null, 'Ada settled the dispute.', ['Ada']],
            [`a free deal ruled ${resolution}, no name, with a reason`, 'ESCROW_DISPUTE_RESOLVED', { resolution, amount_c: 0, reason: 'Both agreed' }, ME, null, 'An admin settled the dispute. Their reason: Both agreed', ['Both agreed']],
        ]),
        ['a ruling this build does not know, named', 'ESCROW_DISPUTE_RESOLVED', { resolution: 'something_new', resolvedByName: 'Ada' }, ME, null,
            'Ada settled the dispute.', ['Ada']],
        ['a ruling with no data at all', 'ESCROW_DISPUTE_RESOLVED', 'not json', ME, null, 'An admin settled the dispute.', []],
        ['a blank name and reason are no name and no reason', 'ESCROW_DISPUTE_RESOLVED', { resolution: 'split', resolvedByName: '  ', reason: '' }, ME, null,
            'An admin settled the dispute: the Beans were split half and half.', []],
        ['a ruling as the node writes it, its data over 512 characters by the reason', 'ESCROW_DISPUTE_RESOLVED', LONG_RULING, ME, null,
            `Ada settled the dispute: the Beans went back to the buyer. Their reason: ${LONG_REASON}`, ['Ada', LONG_REASON]],
    ];

    it.each(rows)('%s: in English', (_what, type, meta, me, seller, english) => {
        expect(dealChatLine(type, meta, me, seller)).toBe(english);
    });

    it.each(rows)('%s: through t(), only the people\'s own words as written', (_what, type, meta, me, seller, _english, own) => {
        setLanguage(PSEUDO_LANG);
        const shown = dealChatLine(type, meta, me, seller)!;
        expect(shown).not.toBeNull();
        expect(bypassed(shown, own)).toBe('');
        for (const o of own) expect(shown).toContain(o);
    });

    // The Home chat card carries only these fields when a line's data is too long whole (apps/server routes/home-answer.ts):
    // every row's words must come out the same from them, so the list covers every field the words read.
    it.each(rows)('%s: the same words from only the fields DEAL_LINE_FIELDS keeps', (_what, type, meta, me, seller) => {
        let data: unknown = meta;
        if (typeof meta === 'string') { try { data = JSON.parse(meta); } catch { data = meta; } }
        const kept = data && typeof data === 'object'
            ? Object.fromEntries(DEAL_LINE_FIELDS.filter(f => Object.prototype.hasOwnProperty.call(data, f)).map(f => [f, (data as Record<string, unknown>)[f]]))
            : data;
        expect(dealChatLine(type, kept, me, seller)).toBe(dealChatLine(type, meta, me, seller));
    });

    it('a cancelled deal says who the Beans went back to, and a free one that none moved', () => {
        expect(dealChatLine('ESCROW_CANCELLED', { amount_c: 500, buyerPubkey: ME }, ME)).toBe('Deal cancelled. The Beans went back to you.');
        expect(dealChatLine('ESCROW_CANCELLED', { amount_c: 500, buyerPubkey: 'someone-else' }, ME, null, 'Wren')).toBe('Deal cancelled. The Beans went back to Wren.');
        expect(dealChatLine('ESCROW_CANCELLED', { amount_c: 0, buyerPubkey: ME }, ME)).toBe('Deal cancelled. It was free, so no Beans moved.');
    });

    it('a type it does not draw is left to the caller', () => {
        for (const type of ['STANDING_DEAL', 'BILL', 'member_joined', '', null, undefined]) expect(dealChatLine(type, { amount_c: 500 }, ME)).toBeNull();
    });
});

describe('one Bean, 2.5 Beans and no figure: every deal line type says its count as #3457 made the web say it', () => {
    // #3457 gave the web's inline copies true singulars ('1 Bean held in trust.'); the lines moved here, so here they are, for
    // the web's chat and Home card and the phone's Home card alike (the phone's chat matches its English back to the same
    // pairs: apps/native utils/chat-line-words.ts, held to these lines by its own test).
    // [what, systemType, the line's data without its figure, its plural pair (null: no count in it), at 1, at 2.5, no figure]
    const SETTLED = 'Ada settled the dispute: the Beans were split half and half.';
    const rows: Array<[string, string, Record<string, unknown>, [string, string] | null, string, string, string]> = [
        ['held in trust', 'ESCROW_FUNDED', {}, ['{n} Bean held in trust.', '{n} Beans held in trust.'],
            '1 Bean held in trust.', '2.50 Beans held in trust.', 'Beans held in trust.'],
        ['released, read by the provider', 'ESCROW_RELEASED', { sellerPubkey: ME }, ['Payment of {n} Bean released to you.', 'Payment of {n} Beans released to you.'],
            'Payment of 1 Bean released to you.', 'Payment of 2.50 Beans released to you.', 'Payment of Beans released to you.'],
        ['released, read by the buyer', 'ESCROW_RELEASED', { sellerPubkey: OTHER }, ['Payment of {n} Bean released to the provider.', 'Payment of {n} Beans released to the provider.'],
            'Payment of 1 Bean released to the provider.', 'Payment of 2.50 Beans released to the provider.', 'Payment of Beans released to the provider.'],
        ['cancelled', 'ESCROW_CANCELLED', {}, null,
            'Deal cancelled. The Beans went back to the buyer.', 'Deal cancelled. The Beans went back to the buyer.', 'Deal cancelled. The Beans went back to the buyer.'],
        ['a settled dispute', 'ESCROW_DISPUTE_RESOLVED', { resolution: 'split', resolvedByName: 'Ada' }, null, SETTLED, SETTLED, SETTLED],
    ];
    const coreCatalog = (lang: string) => JSON.parse(readFileSync(new URL(`../../words/${lang}.json`, import.meta.url), 'utf8')) as Catalog;

    it('the table walks every deal line type', () => {
        expect([...new Set(rows.map(r => r[1]))].sort()).toEqual([...DEAL_LINE_TYPES].sort());
    });

    it.each(rows)('%s: in English, 1 Bean, 2.50 Beans and no figure', (_what, type, data, _pair, one, twoAndHalf, none) => {
        expect(dealChatLine(type, { ...data, amount_c: 100 }, ME)).toBe(one);
        expect(dealChatLine(type, JSON.stringify({ ...data, amount_c: 250 }), ME)).toBe(twoAndHalf);
        expect(dealChatLine(type, data, ME)).toBe(none);
    });

    // Core's own catalogs carry each pair (the web's and the phone's carry it too, for the lines they still write themselves):
    // at 1 and at 2.5 the form each language's plural rule picks, from core's catalog alone, the figure in its own digits.
    it.each(rows.filter(r => r[3] !== null))('%s: in every language, from core\'s own catalog, the form its count needs', (_what, type, data, pair) => {
        const key = pluralKey(pair![0], pair![1]);
        for (const lang of LANGS.filter(l => l !== 'en')) {
            const catalog = coreCatalog(lang);
            const forms = catalog[key] as Record<string, string> | undefined;
            expect(forms, `${lang}: ${key}`).toBeTypeOf('object');
            // The pair #3457 moved away from (the plural written twice) is gone, so no translation waits under a key nothing reads.
            expect(Object.prototype.hasOwnProperty.call(catalog, pluralKey(pair![1], pair![1])), lang).toBe(false);
            setLanguage(lang, [catalog]);
            for (const c of [100, 250]) {
                const form = forms![pluralCategory(lang, c / 100)] ?? forms!.other;
                expect(dealChatLine(type, { ...data, amount_c: c }, ME), `${lang} ${c}`).toBe(form.replace('{n}', formatHundredths(c, lang)));
            }
        }
    });
});

describe('a Decision to forgive a debt is worded from its figures in each reader\'s language (T6)', () => {
    const figureRows: Array<[string, unknown, { owed_c: number; repaid_c: number } | null]> = [
        ['owed, nothing repaid', { owed_c: 30000, repaid_c: 0 }, { owed_c: 30000, repaid_c: 0 }],
        ['owed, some repaid', { owed_c: 30000, repaid_c: 5000, stray: 1 }, { owed_c: 30000, repaid_c: 5000 }],
        ['repaid more than owed', { owed_c: 100, repaid_c: 200 }, null],
        ['nothing owed', { owed_c: 0, repaid_c: 0 }, null],
        ['not whole hundredths', { owed_c: 12.5, repaid_c: 0 }, null],
        ['a figure as text', { owed_c: '300', repaid_c: 0 }, null],
        ['no params', null, null],
    ];
    it.each(figureRows)('figures: %s', (_what, params, figures) => {
        expect(forgiveDebtFigures(params)).toEqual(figures);
    });

    const wordRows: Array<[string, { owed_c: number; repaid_c: number }, string, string]> = [
        ['nothing repaid', { owed_c: 30000, repaid_c: 0 }, 'Forgive a debt of 300 Beans',
            'A member who left owed the Commons 300 Beans. Forgiving it moves no Beans: the Commons took the debt when they left. The record stays, marked forgiven.'],
        ['some repaid', { owed_c: 30000, repaid_c: 5050 }, 'Forgive a debt of 249.50 Beans',
            'A member who left owed the Commons 300 Beans, and 50.50 Beans of it was repaid. Forgiving it moves no Beans: the Commons took the debt when they left. The record stays, marked forgiven.'],
        // One Bean (deciding review r3: the figure passed '{n} Beans' twice, so "Forgive a debt of 1 Beans").
        ['one Bean owed, nothing repaid', { owed_c: 100, repaid_c: 0 }, 'Forgive a debt of 1 Bean',
            'A member who left owed the Commons 1 Bean. Forgiving it moves no Beans: the Commons took the debt when they left. The record stays, marked forgiven.'],
        ['two owed, one Bean repaid, one left', { owed_c: 200, repaid_c: 100 }, 'Forgive a debt of 1 Bean',
            'A member who left owed the Commons 2 Beans, and 1 Bean of it was repaid. Forgiving it moves no Beans: the Commons took the debt when they left. The record stays, marked forgiven.'],
    ];
    // The two branches (the reader's words, and an explicit language for the phone's English copy) are one wording.
    it.each(wordRows)('%s: the reader\'s words and the English copy say the same, in English and the pseudo-locale', (_what, figures, title, description) => {
        setLanguage('en');
        expect(forgiveDebtDecisionWords(figures)).toEqual({ title, description });
        setLanguage(PSEUDO_LANG);
        expect(forgiveDebtDecisionWords(figures)).toEqual(forgiveDebtDecisionWords(figures, PSEUDO_LANG));
    });
    it.each(wordRows)('%s: the English copy the phone sends, whatever the phone\'s language', (_what, figures, title, description) => {
        setLanguage(PSEUDO_LANG);
        expect(forgiveDebtDecisionWords(figures, 'en')).toEqual({ title, description });
    });
    it.each(wordRows)('%s: a voter reads it through t()', (_what, figures, title, description) => {
        setLanguage(PSEUDO_LANG);
        const shown = decisionShownWords({ effect: 'forgive_debt', title, description, params: figures });
        expect(bypassed(shown.title)).toBe('');
        expect(bypassed(shown.description)).toBe('');
        setLanguage('en');
        expect(decisionShownWords({ effect: 'forgive_debt', title: 'x', description: 'y', params: figures })).toEqual({ title, description });
    });

    // From a real catalog, not only the pseudo-locale (which brackets any t() whether or not a catalog can ever hold it).
    const coreCatalog = (lang: string) => JSON.parse(readFileSync(new URL(`../../words/${lang}.json`, import.meta.url), 'utf8')) as Catalog;
    const TITLE = 'Forgive a debt of {amount}';
    const OWED = 'A member who left owed the Commons {owed}. Forgiving it moves no Beans: the Commons took the debt when they left. The record stays, marked forgiven.';
    const OWED_REPAID = 'A member who left owed the Commons {owed}, and {repaid} of it was repaid. Forgiving it moves no Beans: the Commons took the debt when they left. The record stays, marked forgiven.';
    it('in French, from core\'s own catalog: the title and description a French voter reads', () => {
        setLanguage('fr', [coreCatalog('fr')]);
        expect(decisionShownWords({ effect: 'forgive_debt', title: 'x', description: 'y', params: { owed_c: 100, repaid_c: 0 } })).toEqual({
            title: 'Annuler une dette de 1 haricot',
            description: 'Un membre parti devait 1 haricot aux Communs. L’annuler ne déplace aucun haricot : les Communs ont pris la dette à son départ. L’enregistrement reste, marqué comme annulé.',
        });
        expect(decisionShownTitle({ effect: 'forgive_debt', title: 'Forgive a debt of 249.50 Beans', params: { owed_c: 30000, repaid_c: 5050 } }))
            .toBe('Annuler une dette de 249,50 haricots');
    });
    it('in every language, core\'s catalog holds the three sentences and the figure\'s pair, and a voter reads them from it', () => {
        for (const lang of LANGS.filter(l => l !== 'en')) {
            const catalog = coreCatalog(lang);
            const pair = catalog[pluralKey('{n} Bean', '{n} Beans')] as Record<string, string> | undefined;
            expect(pair, `${lang}: the Bean pair`).toBeTypeOf('object');
            for (const k of [TITLE, OWED, OWED_REPAID]) expect(catalog[k], `${lang}: ${k}`).toBeTypeOf('string');
            setLanguage(lang, [catalog]);
            const beans = (c: number) => (pair![pluralCategory(lang, c / 100)] ?? pair!.other).replace('{n}', formatHundredths(c, lang));
            const shown = decisionShownWords({ effect: 'forgive_debt', title: 'x', description: 'y', params: { owed_c: 30000, repaid_c: 5050 } });
            expect(shown.title, lang).toBe((catalog[TITLE] as string).replace('{amount}', beans(24950)));
            expect(shown.description, lang).toBe((catalog[OWED_REPAID] as string).replace('{owed}', beans(30000)).replace('{repaid}', beans(5050)));
            expect(shown.title, lang).not.toContain('Forgive');
        }
    });

    it('any other Decision, or one without readable figures, is shown as stored (a member\'s own words)', () => {
        setLanguage(PSEUDO_LANG);
        const stored = { title: 'Fix the hall roof', description: 'The roof leaks over the stage.' };
        expect(decisionShownWords({ effect: 'grant_enterprise', ...stored, params: { owed_c: 100, repaid_c: 0 } })).toEqual(stored);
        expect(decisionShownWords({ effect: 'forgive_debt', ...stored, params: { owed_c: 'lots' } })).toEqual(stored);
        expect(decisionShownWords({ effect: 'forgive_debt', ...stored })).toEqual(stored);
    });

    // Home's Decide card, on both apps (web HomePage DecideCardBody, phone HomeCardBodies DecideBody): a row as the node sends
    // it (routes/home-answer.ts decideCard), drawn through decisionShownTitle. [what, the row, the title in English, own words]
    type HomeDecideRow = { id: string; title: string; closesAt: string; voted: boolean; effect?: string; params?: unknown };
    const row = (extra: { title: string; effect?: string; params?: unknown }): HomeDecideRow => ({ id: 'd1', closesAt: '2026-12-30T00:00:00.000Z', voted: false, ...extra });
    const homeRows: Array<[string, HomeDecideRow, string, string[]]> = [
        ['a debt, nothing repaid: worded from its figures', row({ title: 'Forgive a debt of 300 Beans', effect: 'forgive_debt', params: { owed_c: 30000, repaid_c: 0 } }),
            'Forgive a debt of 300 Beans', []],
        ['a debt, some repaid: what is left', row({ title: 'Forgive a debt of 249.50 Beans', effect: 'forgive_debt', params: { owed_c: 30000, repaid_c: 5050 } }),
            'Forgive a debt of 249.50 Beans', []],
        ['a debt whose stored title is stale English: the figures win', row({ title: 'Forgive a debt of 1 Bean', effect: 'forgive_debt', params: { owed_c: 15000, repaid_c: 0 } }),
            'Forgive a debt of 150 Beans', []],
        ['a debt row without readable figures: as stored', row({ title: 'Forgive Ky', effect: 'forgive_debt', params: { owed_c: 'lots' } }), 'Forgive Ky', ['Forgive Ky']],
        ['a member\'s own Decision (no effect on the row): as written', row({ title: 'Fix the hall roof' }), 'Fix the hall roof', ['Fix the hall roof']],
        ['another effect with figures-like params: as written', row({ title: 'Fix the hall roof', effect: 'grant_enterprise', params: { owed_c: 100, repaid_c: 0 } }),
            'Fix the hall roof', ['Fix the hall roof']],
    ];
    it.each(homeRows)('Home Decide row, %s: in English', (_what, item, english) => {
        expect(decisionShownTitle(item)).toBe(english);
    });
    it.each(homeRows)('Home Decide row, %s: through t(), only a member\'s own words as written', (_what, item, _english, own) => {
        setLanguage(PSEUDO_LANG);
        const shown = decisionShownTitle(item);
        expect(bypassed(shown, own)).toBe('');
        for (const o of own) expect(shown).toBe(o);
        expect(shown).toBe(decisionShownWords({ ...item, description: '' }).title);
    });
});

describe('the Pricing Guide\'s own items are drawn through t(), a community\'s changes as written (T4)', () => {
    it('every catalog item: its name, description, season hint and unit', () => {
        setLanguage(PSEUDO_LANG);
        const missed: string[] = [];
        for (const item of DEFAULT_PRICING_CATALOG) {
            const shown = pricingItemWords(item);
            for (const [field, text] of Object.entries(shown)) if (bypassed(String(text)) !== '') missed.push(`${item.id} ${field}: ${text}`);
            if (item.seasonalityHint !== undefined && shown.seasonalityHint === undefined) missed.push(`${item.id} lost its season hint`);
            if (item.unit !== undefined && shown.unit === undefined) missed.push(`${item.id} lost its unit`);
        }
        expect(missed).toEqual([]);
        expect(DEFAULT_PRICING_CATALOG.length).toBeGreaterThan(100);
    });

    it('in English, exactly the catalog\'s words', () => {
        for (const item of DEFAULT_PRICING_CATALOG) {
            expect(pricingItemWords(item)).toEqual({
                emoji: item.emoji, name: item.name, description: item.description,
                ...(item.seasonalityHint !== undefined ? { seasonalityHint: item.seasonalityHint } : {}),
                ...(item.unit !== undefined ? { unit: item.unit } : {}),
            });
        }
    });

    // [what, the item as the node sends it, the words a member reads in the pseudo-locale, as written]
    const base = DEFAULT_PRICING_CATALOG.find(i => i.id === 'ea-005')!;
    const changed: Array<[string, Parameters<typeof pricingItemWords>[0], string[]]> = [
        ['a renamed item keeps its new name', { ...base, name: 'Mending circle' }, ['Mending circle']],
        ['a rewritten description', { ...base, description: 'Bring your own thread' }, ['Bring your own thread']],
        ['a unit the community chose', { ...base, unit: 'fortnight' }, ['fortnight']],
        ['an item the community added', { id: 'own-1', emoji: '🧵', name: 'Sewing & Garment Mending Class (2hr)', description: 'Ours', unit: 'class' }, ['Sewing & Garment Mending Class (2hr)', 'Ours']],
    ];
    it.each(changed)('%s', (_what, item, own) => {
        setLanguage(PSEUDO_LANG);
        const shown = pricingItemWords(item);
        const all = Object.values(shown).join(' ');
        for (const o of own) expect(all).toContain(o);
        expect(bypassed(all, own)).toBe('');
    });
});

describe('no member-facing table says "resilience" or "survival" (T16)', () => {
    /** Every string in a value, however deep. */
    const strings = (v: unknown): string[] => typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];
    it.each([
        ['the profile archetypes', ARCHETYPES],
        ['the Pricing Guide', DEFAULT_PRICING_CATALOG],
    ] as Array<[string, unknown]>)('%s', (_what, table) => {
        expect(strings(table).filter(s => /resilien|surviv/i.test(s))).toEqual([]);
    });
    it('the Guardian\'s tagline', () => {
        expect(ARCHETYPES.guardian.tagline).toBe('Loyalty, Trust & Follow-through');
    });
});
