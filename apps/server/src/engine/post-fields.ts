// What a listing's own fields may hold, on the way in. One set of rules for making a post and for editing one.
//
// WHY THIS EXISTS (review F1/F2, 2026-10-01, measured). The create route turned what it was sent into a number
// (`Number(credits) || 0`) and the edit route passed it straight through, so a seller could edit their own offer to
// `{"credits": "abc"}`. SQLite stored the text in the REAL column, and the first buyer approved or one-step accepted
// had their balance set to NaN in memory and NULL on disk: every `<` guard on the money path reads NaN as "fine". The
// same edit stored any JSON type in title, description, category, priceType, lat and lng.
//
// Every post is made through state-engine `createPost` and edited through state-engine `updatePost` (the marketplace
// routes, the enterprise's own routes, events), and both ask this before anything else. A refusal is
// a plain Error, which each route answers as 400, and nothing is written.

// LENGTH LIMITS ON THE TEXT (#1493, global launch). Until then the request body (2 MB) was the only bound, and every list
// of listings sends a listing's title, description and category whole for each row, so one member's 2 MB descriptions
// could make a page of 200 listings 400 MB. Each is held to its limit (@beanpool/core text-limits.ts) here, on a create
// and on an edit. An edit that sends back the text a listing already holds is not a new one: a listing stored before its
// limit, longer, can still be edited (the phone's edit screen sends every field back), and keeps that text until its
// author changes it. The node never cuts what is stored: lists send it as it is (the apps keep their copy of every
// listing from them and edit from that copy, so a list's preview would be shown and saved as the text).
// test-posts-fts-same-ms makes its oversized titles through the engine's own writer, past this check, on purpose.

import {
    LISTING_CATEGORY_LIMIT, LISTING_DESCRIPTION_LIMIT, LISTING_TITLE_LIMIT, fitsTextLimit, replaceLoneSurrogates, textTooLongMessage, type TextLimit,
    LEND_MAX_DAYS_MAX, LEND_TERMS_LIMIT, REPLACEMENT_VALUE_LIMIT,
    POST_TAGS_CHARS, POST_TAGS_MAX, isTagId, postTagsOf, storedPostTags, word, wordsFor,
    FREE_TAGS_CHARS, FREE_TAGS_MAX, FREE_TAGS_TOO_LONG_TOGETHER, FREE_TAGS_TOO_MANY, freeTagRefusal, freeTagStored, freeTagsOf, storedFreeTags,
    beans, isHundredths, PRICE_UNITS, type PriceUnit,
} from '@beanpool/core';

// The deal arithmetic is core's, so the apps show the figure the node holds (packages/beanpool-core/src/hundredths.ts).
export { dealAmountFor, quantityHundredths } from '@beanpool/core';

// A refusal with values in it, in English, its sentence marked for the way out to find again in the member's language
// (member-words.ts), as engine/posts.ts writes them.
const { t: tr } = wordsFor('en');

/** The most one listing may ask, per unit, in whole hundredths: a million Beans, far above any real price. */
export const POST_PRICE_MAX_C = beans(1_000_000);
/** The most units (hours, days, …, kilos) one deal may be for. */
export const POST_HOURS_MAX = 10_000;
/**
 * The fewest units one deal may be for: 0.01 of an hour, day, week, month, year or kilo (36 seconds of an hour, 10 g of a
 * kilo). The apps' own
 * fields go no lower (PWA: min 0.5 to confirm, 1 to book, any positive number typed; native: any number typed; the
 * enterprise's prompt: any positive number), and no real booking does. Without it `5e-324` hours passed, and a deal's
 * rate (its credits over its hours, escrow.ts) rounded: a 0.4 Beans/h Offer booked at 5e-324 h paid 0 for 10 hours
 * (#1445 review, BLOCKING 2).
 */
export const POST_HOURS_MIN = 0.01;
/**
 * How a price is counted: once, or per unit. Canonical list from @beanpool/core (PRICE_UNITS): Total, Each (Offers only,
 * engine/per-item.ts), per hour, per day, per week, per month, per year, per kilo.
 */
export const POST_PRICE_TYPES = PRICE_UNITS;

/**
 * Held false until both app stores carry the phone build with `yearly` and `per_kg` labels and `priceUnitTakesQuantity`
 * (mirroring config/node-profile.ts PER_ITEM_BUILT): a 1.4.7 phone renders both units with no unit suffix and asks for
 * "units" on both (it asks for a quantity on every unit but Total and Each), so its member is never told the quantity is
 * years or kilos, though the node holds that many × the price. Flip true alongside raising DEFAULT_MIN_APP_VERSION once
 * both stores carry that build. Re-exported from config/node-profile.ts so post-fields stays free of db.ts.
 */
export const PRICE_UNITS_KG_YEAR_BUILT = false;

let priceUnitsKgYearEnabledForTests: boolean | null = null;

/** Test-only opt-in so test-price-units.ts and test-post-fields.ts can exercise the 8-unit lifecycle while gated off. */
export function setPriceUnitsKgYearForTests(enabled: boolean | null): void {
    priceUnitsKgYearEnabledForTests = enabled;
}

/** Price types accepted for new writes right now: omits `yearly` and `per_kg` until PRICE_UNITS_KG_YEAR_BUILT is flipped true. */
export function allowedPostPriceTypes(): readonly PriceUnit[] {
    return (priceUnitsKgYearEnabledForTests ?? PRICE_UNITS_KG_YEAR_BUILT)
        ? POST_PRICE_TYPES
        : POST_PRICE_TYPES.filter((p) => p !== 'yearly' && p !== 'per_kg');
}

/** The fields this checks, as a create or an edit carries them. An edit names only what it changes. */
export interface PostFieldsIn {
    title?: unknown;
    description?: unknown;
    category?: unknown;
    /** The price, whole hundredths of a Bean (the wire's `price_c`). */
    price_c?: unknown;
    priceType?: unknown;
    repeatable?: unknown;
    cashAlsoNeeded?: unknown;
    lat?: unknown;
    lng?: unknown;
    hours?: unknown;
    /** Its tags: a list of ids from the library in core. Written back as the list it will be stored as (assertPostTags). */
    tags?: unknown;
    /** The tags its author typed. Written back as the list it will be stored as (assertFreeTags). */
    freeTags?: unknown;
}

/**
 * A boolean listing flag (`repeatable`, `cashAlsoNeeded`) as a create or an edit carries it: true, false, or their
 * stringified forms `'true'` / `'false'` (kept for legacy clients; `"false"` is truthy in JS, so never coerced with `Boolean`).
 * Anything else (numbers, arbitrary text, null, objects) is refused rather than silently turning the flag off.
 */
export function parsePostFlag(raw: unknown, label: string): boolean {
    if (raw === true || raw === 'true') return true;
    if (raw === false || raw === 'false') return false;
    throw new Error(`${label} must be true or false`);
}

/** A number of units for a deal: finite, from POST_HOURS_MIN to POST_HOURS_MAX. */
export function isDealQuantity(v: unknown): v is number {
    return typeof v === 'number' && Number.isFinite(v) && v >= POST_HOURS_MIN && v <= POST_HOURS_MAX;
}

/** The refusal for a quantity that is given but isn't one (isDealQuantity), at a door where a fixed price ignores it. */
export const DEAL_QUANTITY_ERROR = `The quantity must be a number from ${POST_HOURS_MIN} to ${POST_HOURS_MAX}`;

/**
 * A deal quantity as a request body carries it, for the escrow doors to judge (sync check F3, 2026-10-02): undefined when
 * none is given (absent or null); a number as it is; a numeric string as its number (`Number("2.5")`). Anything else —
 * text that isn't a number, "", true, [2], an object — is NaN, which every door refuses. The routes used to drop a
 * quantity they couldn't read and pay the booked hours, and `Number(true)` read as 1.
 */
export function dealQuantityFromBody(raw: unknown): number | undefined {
    if (raw === undefined || raw === null) return undefined;
    if (typeof raw === 'number') return raw;
    if (typeof raw === 'string' && raw.trim() !== '') return Number(raw);
    return NaN;
}

/** A listing's price: whole hundredths of a Bean, 0 or more, at most POST_PRICE_MAX_C. */
export function isListingPrice(v: unknown): v is number {
    return isHundredths(v) && v >= 0 && v <= POST_PRICE_MAX_C;
}

/** A listing's text the rule refuses for its length, in the words both apps show. */
export const LISTING_TITLE_TOO_LONG = textTooLongMessage("A listing's title", LISTING_TITLE_LIMIT);
export const LISTING_DESCRIPTION_TOO_LONG = textTooLongMessage("A listing's description", LISTING_DESCRIPTION_LIMIT);
export const LISTING_CATEGORY_TOO_LONG = textTooLongMessage("A listing's category", LISTING_CATEGORY_LIMIT);

function text(fields: PostFieldsIn, key: 'title' | 'description' | 'category', label: string, required: boolean, limit: TextLimit, tooLong: string, stored: unknown): void {
    const raw = fields[key];
    if (typeof raw !== 'string') throw new Error(`${label} must be text`);
    if (required && raw.trim().length === 0) throw new Error(`${label} is required`);
    const v = replaceLoneSurrogates(raw);
    fields[key] = v;
    // The text the listing already holds, sent back by an edit, is not new: kept, however long it was stored.
    if (v !== stored && !fitsTextLimit(v, limit)) throw new Error(tooLong);
}

function coordinate(v: unknown, label: string, bound: number, mode: 'create' | 'edit'): void {
    // An edit may clear a pin (null); a create names none by leaving it out.
    if (v === null && mode === 'edit') return;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < -bound || v > bound) {
        throw new Error(`${label} must be a number from -${bound} to ${bound}`);
    }
}

/** What a listing holds now, for an edit: its text sent back unchanged is not held to a limit it was stored before. */
export interface PostTextStored {
    title?: unknown;
    description?: unknown;
    category?: unknown;
    /** Its tags as stored (posts.tags): one sent back by an edit passes though a newer library retired it. */
    tags?: unknown;
    /** The tags its author typed, as stored (posts.free_tags): one sent back by an edit is not new. */
    free_tags?: unknown;
    /** Its price_type as stored (posts.price_type): sent back unchanged by an edit, kept even while gated off. */
    price_type?: unknown;
}

/**
 * Refuses a post's fields that no listing may hold. `create`: every field the post will be stored with (the title
 * required). `edit`: only the fields the edit names (not undefined), each held to the same rule; `stored` is the listing
 * as it is, whose own text sent back is not held to the length limits.
 */
export function assertPostFields(fields: PostFieldsIn, mode: 'create' | 'edit', stored: PostTextStored = {}): void {
    const has = (k: keyof PostFieldsIn) => fields[k] !== undefined;
    if (mode === 'create' || has('title')) text(fields, 'title', 'Title', true, LISTING_TITLE_LIMIT, LISTING_TITLE_TOO_LONG, stored.title);
    if (has('description')) text(fields, 'description', 'Description', false, LISTING_DESCRIPTION_LIMIT, LISTING_DESCRIPTION_TOO_LONG, stored.description);
    if (has('category')) text(fields, 'category', 'Category', true, LISTING_CATEGORY_LIMIT, LISTING_CATEGORY_TOO_LONG, stored.category);
    if (has('price_c') && !isListingPrice(fields.price_c)) {
        throw new Error('The price must be a number of Beans from 0 to 1000000');
    }
    if (has('priceType')) {
        const allowed = allowedPostPriceTypes();
        const keptStored = mode === 'edit'
            && stored.price_type !== undefined
            && fields.priceType === stored.price_type
            && (POST_PRICE_TYPES as readonly unknown[]).includes(fields.priceType);
        if (!keptStored && !(allowed as readonly unknown[]).includes(fields.priceType)) {
            throw new Error(`The price type must be one of ${allowed.join(', ')}`);
        }
    }
    if (has('repeatable')) fields.repeatable = parsePostFlag(fields.repeatable, 'repeatable');
    if (has('cashAlsoNeeded')) fields.cashAlsoNeeded = parsePostFlag(fields.cashAlsoNeeded, 'cashAlsoNeeded');
    if (has('lat')) coordinate(fields.lat, 'Latitude', 90, mode);
    if (has('lng')) coordinate(fields.lng, 'Longitude', 180, mode);
    if (has('hours') && !isDealQuantity(fields.hours)) throw new Error(DEAL_QUANTITY_ERROR);
    if (has('tags')) fields.tags = assertPostTags(fields.tags, postTagsOf(stored.tags));
    if (has('freeTags')) fields.freeTags = assertFreeTags(fields.freeTags, freeTagsOf(stored.free_tags));
}

// TAGS (DESIGN-owner-seeding-tags-fable.md §4.5, slice T2). A listing carries at most POST_TAGS_MAX ids from the library in
// core, each one it knows: an id it does not know is refused in words, never dropped, so the author never believes a tag
// is on a listing that is not. The same id twice is one. null or [] is none (an edit clears them so). On a create and on
// an edit, before anything is written; the copies a standby or a peer receive keep what the sending node holds
// (@beanpool/core copiedPostTags).

export const POST_TAGS_NOT_A_LIST = word('Tags must be a list of tag ids');
const tooManyTags = () => tr('A listing can have at most {n} tags. Take one off to add another.', { n: POST_TAGS_MAX });

/**
 * The tags as they will be stored, in the order sent, each once; refuses what no listing may carry. `kept`: the listing's
 * tags as stored, for an edit, each of which passes as the text it already holds does (the phone's edit screen sends every
 * field back), though a newer library has since retired it.
 */
export function assertPostTags(raw: unknown, kept: readonly string[] = []): string[] {
    if (raw === null) return [];
    if (!Array.isArray(raw)) throw new Error(POST_TAGS_NOT_A_LIST);
    const ids: string[] = [];
    for (const id of raw) {
        if (typeof id !== 'string') throw new Error(POST_TAGS_NOT_A_LIST);
        if (!isTagId(id) && !kept.includes(id)) throw new Error(tr('There is no tag "{id}". Choose one from the list.', { id: id.slice(0, 80) }));
        if (!ids.includes(id)) ids.push(id);
    }
    if (ids.length > POST_TAGS_MAX) throw new Error(tooManyTags());
    // Five ids of the library's three levels never come near it; a bound on the column whatever the library grows to.
    if (storedPostTags(ids).length > POST_TAGS_CHARS) throw new Error(tooManyTags());
    return ids;
}

// THE TAGS A MEMBER TYPES (DESIGN-tags-free-entry-fable.md §2, slice F1). The rule is core's (tags/free-tags.ts), one for
// the node and the pickers. Refused in words, never dropped, as a library tag is: the author never believes a tag is on a
// listing that is not. The same tag twice is one. null or [] is none; absent on an edit leaves them. The copies a standby
// or a peer receive are held to the same rule and refuse nothing (@beanpool/core copiedFreeTags).

export const FREE_TAGS_NOT_A_LIST = word('Your own tags must be a list of words');

/**
 * The tags as they will be stored, in the order sent, each once in its stored form; refuses what no listing may carry.
 * `kept`: the listing's tags as stored, for an edit, each of which passes as the text it already holds does (the phone's
 * edit screen sends every field back). Stops at the first tag past the five, so a body of thousands costs five.
 */
export function assertFreeTags(raw: unknown, kept: readonly string[] = []): string[] {
    if (raw === null) return [];
    if (!Array.isArray(raw)) throw new Error(FREE_TAGS_NOT_A_LIST);
    const tags: string[] = [];
    for (const text of raw) {
        if (typeof text !== 'string') throw new Error(FREE_TAGS_NOT_A_LIST);
        const tag = freeTagStored(text);
        const refusal = kept.includes(tag) ? null : freeTagRefusal(text);
        if (refusal) throw new Error(refusal);
        if (tags.includes(tag)) continue;
        if (tags.length >= FREE_TAGS_MAX) throw new Error(FREE_TAGS_TOO_MANY);
        tags.push(tag);
    }
    if (storedFreeTags(tags).length > FREE_TAGS_CHARS) throw new Error(FREE_TAGS_TOO_LONG_TOGETHER);
    return tags;
}

// LENDABLE OFFERS (scratch/tools/DESIGN-tool-library-fable.md §2.3-2.4; DESIGN-shops-and-tools-fable.md §0 row 9, §12 S3).
// A lendable Offer carries three terms of its own. The replacement value is the lender's words in their own currency ("$120",
// "like for like"): text and only text, held to 40 characters and never read as a number, so a JSON number (412345678) is
// refused here rather than stored as '412345678.0' in a TEXT column (the memo's trap, #1426). The longest loan is a whole
// number of days. Each is asked on a create and on an edit, before anything is written, by engine/posts.ts.

/** The lend fields as a create or an edit carries them. An edit names only what it changes; null clears a term. */
export interface LendFieldsIn {
    lendable?: unknown;
    lendMaxDays?: unknown;
    lendTerms?: unknown;
    replacementValue?: unknown;
}

export const LENDABLE_NOT_A_FLAG = 'lendable must be true or false';
export const LEND_MAX_DAYS_REFUSED = `The longest loan must be a whole number of days from 1 to ${LEND_MAX_DAYS_MAX}`;
export const LEND_TERMS_NOT_TEXT = 'Lend terms must be text';
export const LEND_TERMS_TOO_LONG = textTooLongMessage('Lend terms', LEND_TERMS_LIMIT);
export const REPLACEMENT_VALUE_NOT_WORDS = 'A replacement value is words in your own currency, such as "$120" or "like for like"';
export const REPLACEMENT_VALUE_TOO_LONG = textTooLongMessage('A replacement value', REPLACEMENT_VALUE_LIMIT);

function lendText(fields: LendFieldsIn, key: 'lendTerms' | 'replacementValue', limit: TextLimit, notText: string, tooLong: string): void {
    const raw = fields[key];
    if (raw === undefined || raw === null) return;
    if (typeof raw !== 'string') throw new Error(notText);
    const v = replaceLoneSurrogates(raw).trim();
    if (!fitsTextLimit(v, limit)) throw new Error(tooLong);
    fields[key] = v === '' ? null : v;
}

/**
 * Refuses lend fields no listing may hold, and writes back each text term as it will be stored (trimmed; empty is none).
 * Whether this listing may be lent at all (an Offer, priced as a loan is) is engine/posts.ts's to say.
 */
export function assertLendFields(fields: LendFieldsIn): void {
    if (fields.lendable !== undefined && typeof fields.lendable !== 'boolean') throw new Error(LENDABLE_NOT_A_FLAG);
    const days = fields.lendMaxDays;
    if (days !== undefined && days !== null
        && (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > LEND_MAX_DAYS_MAX)) {
        throw new Error(LEND_MAX_DAYS_REFUSED);
    }
    lendText(fields, 'lendTerms', LEND_TERMS_LIMIT, LEND_TERMS_NOT_TEXT, LEND_TERMS_TOO_LONG);
    lendText(fields, 'replacementValue', REPLACEMENT_VALUE_LIMIT, REPLACEMENT_VALUE_NOT_WORDS, REPLACEMENT_VALUE_TOO_LONG);
}
