// kind-words.test.mjs — a type chip and the cards it filters say the same word, in every language, on both apps.
// The deciding review of #3504 (27 Dec 2026): the web Market's chips moved from '🟢 Offers' to the plain 'Offers', and in Tamil,
// Japanese, Vietnamese, Korean and Bengali that key said another word than the cards below it. English hides it: "Offers" over
// "OFFER". The rule (the director, 27 Dec): the chip says the card's word; the phone's two keys say what the web's say.
// The chip may be the card's word in the plural. A plural is one row of PLURAL below; with no row the two must be the same word,
// so a new draft that says something else fails here.
// Run by words.test.mjs (the "words" check of test-all.sh).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIRS = { core: 'packages/beanpool-core/words', phone: 'apps/native/words', web: 'apps/pwa/words' };
const read = (dir, lang) => JSON.parse(fs.readFileSync(path.join(ROOT, dir, `${lang}.json`), 'utf8'));
/** What an app shows for an English key: core's value when core has one (core loads last), else the app's own. */
const shown = (cats, app, key) => cats.core[key] ?? cats[app][key];

/** The chip of each kind, and every key a listing's own type chip is drawn from, with the file that draws it. */
const KINDS = [
    { chip: 'Offers', card: 'OFFER', cards: { web: ['offer\u0004post type', 'OFFER'], phone: ['OFFER'] },
        spoken: ['Offer: {title} {facts}. {category}. Opens the listing.', 'Offer: {title} {category}. Opens the listing.'] },
    { chip: 'Needs', card: 'NEED', cards: { web: ['need\u0004post type', 'NEED'], phone: ['NEED'] },
        spoken: ['Need: {title} {facts}. {category}. Opens the listing.', 'Need: {title} {category}. Opens the listing.'] },
];
/** Where those keys are drawn: if one moves to another key, this table reads the wrong word and must move with it. */
const DRAWN = [
    ['apps/pwa/src/pages/MarketplacePage.tsx', "offer: word('Offers'),"],
    ['apps/pwa/src/pages/MarketplacePage.tsx', "need: word('Needs'),"],
    ['apps/pwa/src/lib/map-filters.ts', "{ id: 'offers', label: word('Offers') },"],
    ['apps/pwa/src/lib/map-filters.ts', "{ id: 'needs', label: word('Needs') },"],
    ['apps/pwa/src/lib/marketplace.ts', "type === 'offer' ? t('offer', undefined, 'post type') : type === 'need' ? t('need', undefined, 'post type')"],
    ['apps/pwa/src/components/MarketplaceCard.tsx', 'upperCase(typeWords(post.type))'],
    ['apps/pwa/src/components/Shopfront.tsx', "l.type === 'offer' ? t('OFFER') : t('NEED')"],
    ['apps/native/utils/market-filters.ts', "{ id: 'offers', label: word('Offers') },"],
    ['apps/native/utils/market-filters.ts', "{ id: 'needs', label: word('Needs') },"],
    ['apps/native/app/(tabs)/market.tsx', "(type === 'offer' ? t('OFFER') : t('NEED'))"],
    ['apps/native/components/home/MarketTiles.tsx', "const word = p.type === 'need' ? t('NEED') : t('OFFER');"],
    ...KINDS.flatMap(({ spoken }) => spoken.map((key) => ['apps/native/components/home/MarketTiles.tsx', `t('${key}', values)`])),
];

/** The card's word: its plurals, as the chip says them. A language that writes the two alike has no row. */
const PLURAL = {
    ar: { عرض: 'عروض', طلب: 'طلبات' },
    de: { angebot: 'angebote', gesuch: 'gesuche' },
    el: { προσφορά: 'προσφορές', ανάγκη: 'ανάγκες' },
    es: { oferta: 'ofertas', necesidad: 'necesidades' },
    fa: { پیشنهاد: 'پیشنهادها', نیاز: 'نیازها' },
    fil: { alok: 'mga alok', kahilingan: 'mga kahilingan' },
    fr: { offre: 'offres', demande: 'demandes' },
    hi: { ज़रूरत: 'ज़रूरतें' },
    it: { offerta: 'offerte', richiesta: 'richieste' },
    ml: { ഓഫർ: 'ഓഫറുകൾ', ആവശ്യം: 'ആവശ്യങ്ങൾ' },
    pt: { oferta: 'ofertas', pedido: 'pedidos' },
    ru: { предложение: 'предложения' },
    sw: { hitaji: 'mahitaji', uhitaji: 'mahitaji' },
    ta: { சலுகை: 'சலுகைகள்', தேவை: 'தேவைகள்' },
    tr: { teklif: 'teklifler', ihtiyaç: 'ihtiyaçlar' },
    uk: { пропозиція: 'пропозиції', потреба: 'потреби' },
    ur: { پیشکش: 'پیشکشیں', ضرورت: 'ضروریات' },
};

const LANGS = fs.readdirSync(path.join(ROOT, DIRS.core))
    .filter((f) => /^[A-Za-z-]+\.json$/.test(f) && f !== 'en.json')
    .map((f) => f.slice(0, -5));
/** One word whatever its capitals: a card draws it in capitals, and Greek capitals carry no accent. */
const plain = (text, lang) => {
    const low = String(text).normalize('NFC').toLocaleLowerCase(lang);
    return lang === 'el' ? low.normalize('NFD').replace(/\p{M}/gu, '').replace(/ς/g, 'σ') : low;
};
/** Whether the chip says the card's word, or that word's plural. */
function sameWord(lang, chip, card) {
    const p = (text) => plain(text, lang);
    if (p(chip) === p(card)) return true;
    return Object.entries(PLURAL[lang] ?? {}).some(([one, many]) => p(one) === p(card) && p(many) === p(chip));
}

test('a type chip says the word on the cards it filters, in all 24 languages, on both apps (the deciding review of #3504)', () => {
    assert.equal(LANGS.length, 24, 'the languages moved: this table reads every one of them');
    const misses = [];
    for (const lang of LANGS) {
        const cats = { core: read(DIRS.core, lang), phone: read(DIRS.phone, lang), web: read(DIRS.web, lang) };
        for (const app of ['web', 'phone']) {
            for (const { chip, cards } of KINDS) {
                const chipWord = shown(cats, app, chip);
                for (const key of cards[app]) {
                    const cardWord = shown(cats, app, key);
                    if (!chipWord || !cardWord || !sameWord(lang, chipWord, cardWord)) {
                        misses.push(`${lang} ${app}: the chip "${chip}" says ${chipWord}, the card's "${key.replace('\u0004', ' / ')}" says ${cardWord}`);
                    }
                }
            }
        }
    }
    assert.deepEqual(misses, [], 'make the chip say the card\'s word (or its plural, with a row in PLURAL)');
});

test('the phone\'s and the web\'s catalogs agree on the chips and on a listing\'s type chip', () => {
    const misses = [];
    for (const lang of LANGS) {
        const phone = read(DIRS.phone, lang);
        const web = read(DIRS.web, lang);
        for (const key of ['Offers', 'Needs', 'OFFER', 'NEED']) {
            if (phone[key] !== web[key]) misses.push(`${lang} "${key}": the phone says ${phone[key]}, the web ${web[key]}`);
        }
    }
    assert.deepEqual(misses, []);
});

test('a listing on the phone\'s Home is read out with the word drawn on it, in all 24 languages', () => {
    const misses = [];
    for (const lang of LANGS) {
        const cats = { core: read(DIRS.core, lang), phone: read(DIRS.phone, lang) };
        for (const { card, spoken } of KINDS) {
            for (const key of spoken) {
                // "Offre : …" in French, "提供：…" in Chinese.
                const said = String(shown(cats, 'phone', key)).split(/\s*[:：]/u)[0];
                const drawn = shown(cats, 'phone', card);
                if (plain(said, lang) !== plain(drawn, lang)) misses.push(`${lang} "${key}": it is read out as ${said}, the card says ${drawn}`);
            }
        }
    }
    assert.deepEqual(misses, []);
});

test('the chips and the cards are still drawn from the keys this table reads', () => {
    for (const [file, line] of DRAWN) {
        assert.ok(fs.readFileSync(path.join(ROOT, file), 'utf8').includes(line), `${file} no longer has \`${line}\`: point this table at the key it draws now`);
    }
});
