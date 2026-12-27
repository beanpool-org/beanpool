/**
 * The Market feed's filter rows — the same shape as the map's (utils/map-filters.ts), plus the feed's own
 * extra filters. No React Native imports, so vitest can hold it to the design.
 *
 * Type row: All / ★ For You / Offers / Needs / Events / Polls. One line; when the phone is narrow or the
 * text is large it scrolls sideways with a › hint (wrapping cost a second line at 320dp + 1.3x).
 *
 * Second row, always in the same place, changes with the type:
 * - All, For You, Offers, Needs: Category (one chip naming the current category, opening a panel of every
 *   category as tiles), 📍 Distance, and More (components/MarketMoreSheet.tsx: Beans only, New members, my
 *   groups, the Pricing Guide; only my groups where the community has no Beans). DESIGN-market-small-screens-2612 §3.1,
 *   slice SM2.
 * - Polls: Distance and More. Polls carry no goods category and no price, and are not a first trade, so Category,
 *   Beans only and New members are not offered there.
 * - Events: the map's date chips (All / Today / This weekend / Next 7 days); More only for a member in a group.
 *
 * As on the map, every choice is REMEMBERED across type switches but filters only while its chip is on
 * screen: a filter the member cannot see never hides a post.
 */

import { foldApostrophes, HOME_SEARCH_MAX_CHARS, INTERESTS, interestsOf, listingFreeTags, readSearchSettings, searchFromMarket, searchTermsFor, postTagsOf, searchTagsFor, t, word, type HomeSearchSettings, type WordKey, own } from '@beanpool/core';
import { CATEGORY_META, normalizeCategory } from '../constants/categories';
import { EVENT_WINDOWS, eventInWindow, isEventInFeed, type EventWindow } from './events';
import type { FilterChip } from './filter-chips';
import { categoryChipLabel } from './map-filters';

export type MarketTypeFilter = 'all' | 'for-you' | 'offers' | 'needs' | 'events' | 'polls';

/** The type row's pills: word() keys, shown through t() by the chip row (components/FilterChipRow). */
export const MARKET_TYPE_PILLS: ReadonlyArray<{ id: MarketTypeFilter; label: WordKey }> = [
    { id: 'all', label: word('All') },
    { id: 'for-you', label: word('★ For You') },
    { id: 'offers', label: word('Offers') },
    { id: 'needs', label: word('Needs') },
    { id: 'events', label: word('Events') },
    { id: 'polls', label: word('Polls') },
];

/**
 * The pill a link opens the Market on (`/(tabs)/market?filter=…`): Home's "All events", its Decide card's polls line
 * (utils/home-cards.ts `POLLS_HREF`) and "Asked near you"'s "See all Needs". Null for anything else, and the Market stays as it was.
 */
export function marketFilterFromLink(value: string | string[] | undefined): Extract<MarketTypeFilter, 'events' | 'polls' | 'needs'> | null {
    const v = Array.isArray(value) ? value[0] : value;
    return v === 'events' || v === 'polls' || v === 'needs' ? v : null;
}

/**
 * The words a link fills the Market's search with (`/(tabs)/market?q=…`): a saved search's "See more" on Home. Trimmed,
 * at most a saved search's 40 characters; null for none, and the search stays as it was.
 */
export function marketSearchFromLink(value: string | string[] | undefined): string | null {
    const v = (Array.isArray(value) ? value[0] : value)?.trim().slice(0, HOME_SEARCH_MAX_CHARS).trim();
    return v ? v : null;
}

/**
 * "Save this search to Home" (core home-save-search.ts): the Market's search as a saved search's settings, or null where
 * there is none to save: no words, or the Events or Polls pill (a saved search is Offers and Needs). Offers or Needs from
 * the pill (All and For You are both); the category only while its chip is on screen, as it filters; the Distance chip's
 * radius as the card's smallest distance that holds it.
 */
export function marketSearchToSave(state: Pick<MarketFilterState, 'type' | 'category' | 'radiusKm'>, search: string, tag?: string | null): HomeSearchSettings | null {
    if (state.type === 'events' || state.type === 'polls') return null;
    const row = marketSecondRow(state.type);
    const category = row.kind === 'filters' && row.category && state.category !== 'all' ? state.category : null;
    const tags = tag ? [tag] : undefined;
    return searchFromMarket({ q: search, kind: state.type === 'offers' ? 'offer' : state.type === 'needs' ? 'need' : 'any', category, radiusKm: state.radiusKm, tags });
}

/** The search Save to Home hands to Home, as Home's route param (`/(tabs)?saveSearch=…`) carries it. */
export const saveSearchParam = (s: HomeSearchSettings): string => JSON.stringify(s);

/** Home's `saveSearch` param read back, tolerantly: the saved search's settings, or null for none or anything else. */
export function readSaveSearchParam(value: string | string[] | undefined): HomeSearchSettings | null {
    const v = Array.isArray(value) ? value[0] : value;
    if (!v) return null;
    try {
        const s = readSearchSettings(JSON.parse(v));
        return s.q ? s : null;
    } catch {
        return null;
    }
}

/**
 * The words the Market's search asks the node for (`q=`): core's `searchTermsFor`, the terms Home's saved-search card
 * asks with, so a search in any script sends its words (яйца, jardín, 蛋) and the synonyms of the ones the map knows.
 */
export function marketSearchQuery(search: string): string {
    return searchTermsFor(search).join(' ');
}

/**
 * Whether the node's answer stands for the search on screen, as on the web: then the Market's own filter leaves it be. The
 * node finds what marketSearchMatches cannot compare: a folded accent (limón by limon), a joined compound (wifi finds
 * wi-fi), the start of a word in a listing's keywords (lem finds what is tagged lemon). `answered` is the words the answer
 * was asked for; null for no answer, and for one read under a tag filter: that read asks for the words OR the tag, so there
 * the words still narrow it.
 */
export function marketAnswerStands(search: string, answered: string | null): boolean {
    return answered !== null && answered === search.trim();
}

/**
 * Whether a listing's title, description or a tag its author typed holds one of the search's terms: the Market's own filter,
 * for what no answer of the node's stands for (marketAnswerStands): the phone's copy, or an answer until its words' read lands.
 * It compares what is written, so it never runs over an answer that stands.
 * The apostrophes are folded on both sides, so "don't" finds "Don’t miss", typed on iOS (#1828 check, finding 1).
 */
export function marketSearchMatches(p: { title?: string | null; description?: string | null; tags?: unknown; freeTags?: unknown; free_tags?: unknown }, search: string): boolean {
    const text = foldApostrophes(`${p.title ?? ''} ${p.description ?? ''} ${listingFreeTags(p).join(' ')}`.toLowerCase());
    if (searchTermsFor(search).some(term => text.includes(foldApostrophes(term)))) return true;
    const resolved = searchTagsFor(search);
    if (resolved.length > 0) {
        const postTags = postTagsOf(p.tags);
        if (resolved.some(r => postTags.some(t => t === r || t.startsWith(`${r}.`)))) return true;
    }
    return false;
}

export type MarketExtraFilter = 'distance' | 'beans' | 'newMembers';

export type MarketSecondRow =
    | { kind: 'filters'; category: boolean; extras: MarketExtraFilter[] }
    | { kind: 'eventWindows'; chips: FilterChip<EventWindow>[] };

const EVENT_WINDOW_CHIPS: FilterChip<EventWindow>[] = EVENT_WINDOWS.map(w => ({ id: w.id, label: w.label }));

export function marketSecondRow(type: MarketTypeFilter): MarketSecondRow {
    if (type === 'events') return { kind: 'eventWindows', chips: EVENT_WINDOW_CHIPS };
    if (type === 'polls') return { kind: 'filters', category: false, extras: ['distance'] };
    return { kind: 'filters', category: true, extras: ['distance', 'beans', 'newMembers'] };
}

export interface MarketFilterState {
    type: MarketTypeFilter;
    /** 'all' or a category id from CATEGORY_META. */
    category: string;
    eventWindow: EventWindow;
    /** Posts from members still to make their first trade only (More's "New members"). */
    newMembers: boolean;
    beansOnly: boolean;
    radiusKm: number | null;
    /** Where the radius is measured from; null falls back to the default centre. */
    center: { lat: number; lng: number } | null;
    /** 'all' or a group id, picked in More, under every type. */
    groupId: string;
}

export const DEFAULT_MARKET_FILTERS: MarketFilterState = {
    type: 'all', category: 'all', eventWindow: 'all', newMembers: false, beansOnly: false, radiusKm: null, center: null, groupId: 'all',
};

/** The radius centre when the member has not picked one (kept from the feed's original filter). */
const DEFAULT_CENTER = { lat: -28.5523, lng: 153.4991 };

function deg2rad(deg: number) {
    return deg * (Math.PI / 180);
}

export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371;
    const dLat = deg2rad(lat2 - lat1);
    const dLon = deg2rad(lon2 - lon1);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(deg2rad(lat1)) * Math.cos(deg2rad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Which of the state's filters are on screen, and so allowed to hide posts. */
function onScreen(state: MarketFilterState) {
    const row = marketSecondRow(state.type);
    const extras = row.kind === 'filters' ? row.extras : [];
    return {
        category: row.kind === 'filters' && row.category,
        eventWindow: row.kind === 'eventWindows',
        distance: extras.includes('distance'),
        newMembers: extras.includes('newMembers'),
        beans: extras.includes('beans'),
    };
}

export interface MarketFilterContext {
    blockedUsers: ReadonlyArray<string>;
    /** The interest ids the member starred (For You, Home's What are you into?): Market categories and themes (#3408). */
    favCategories: ReadonlyArray<string>;
    nowMs?: number;
}

/**
 * For You's line: a listing shows when it belongs to one of the member's stars by core's one rule (@beanpool/core
 * interests.ts, #3408 slice I4): its category, an older category word counting as its id, or a theme by a tag at or under
 * one of the theme's roots, wherever the listing is filed. Stars that are category ids only keep exactly what they kept.
 */
export function forYouKeeps(p: { category?: string | null; tags?: unknown }, favCategories: ReadonlyArray<string>): boolean {
    if (favCategories.length === 0) return false;
    return interestsOf(p.category, postTagsOf(p.tags)).some(id => favCategories.includes(id));
}

const INTEREST_EMOJI = new Map(INTERESTS.map(i => [i.id, i.emoji]));

/** The collapsed For You panel's "Prioritizing:" emoji, one for each star this build can name, in the order starred. */
export function forYouEmojis(favCategories: ReadonlyArray<string>): string {
    return favCategories.map(id => INTEREST_EMOJI.get(id)).filter((e): e is string => !!e).join(' ');
}

/**
 * Whether a post shows in the feed under the current filters — everything except the search box, which
 * stays with the screen (it depends on whether the server answered the search).
 */
export function feedPostVisible(p: any, state: MarketFilterState, ctx: MarketFilterContext): boolean {
    const nowMs = ctx.nowMs ?? Date.now();
    const show = onScreen(state);
    const type = p.type;

    if (type === 'poll') {
        if (p.status !== 'active' && p.status !== 'completed') return false;
    } else if (type === 'event') {
        // Ended and cancelled events leave the feed (the sync pull still carries them).
        if (!isEventInFeed(p, nowMs)) return false;
        if (state.type !== 'all' && state.type !== 'events') return false;
        if (show.eventWindow && !eventInWindow(p, state.eventWindow, nowMs)) return false;
    } else if (p.status !== 'active') {
        return false;
    }
    if (ctx.blockedUsers.includes(p.author_pubkey)) return false;

    if (state.groupId !== 'all' && (p.target_group_id || p.targetGroupId) !== state.groupId) return false;

    // Type pills
    if (state.type === 'offers' && type !== 'offer') return false;
    if (state.type === 'needs' && type !== 'need') return false;
    if (state.type === 'polls' && type !== 'poll') return false;
    if (state.type === 'events' && type !== 'event') return false;
    if (state.type === 'for-you' && (type === 'poll' || !forYouKeeps(p, ctx.favCategories))) return false;

    // Compared normalised, so a post filed under a legacy alias sits under the tile its card's emoji matches.
    if (show.category && state.category !== 'all' && normalizeCategory(p.category) !== state.category) return false;

    // #108: beans-only browse hides anything that also asks for cash, and polls and events (no price).
    if (show.beans && state.beansOnly && (type === 'poll' || type === 'event' || p.cash_also_needed === 1)) return false;

    // A post by someone still to make their first trade; polls and events are not a first trade.
    if (show.newMembers && state.newMembers && (type === 'poll' || type === 'event' || !p.authorFoundingNeeded)) return false;

    // A post with no location is kept, as before: the radius cannot place it.
    if (show.distance && state.radiusKm && p.lat && p.lng) {
        const c = state.center ?? DEFAULT_CENTER;
        if (distanceKm(c.lat, c.lng, p.lat, p.lng) > state.radiusKm) return false;
    }
    return true;
}

/** What the feed asks the phone's cache for (utils/db.ts getPosts); feedPostVisible narrows it from there. */
export interface MarketFeedQuery {
    includeEvents: true;
    type?: 'need' | 'offer' | 'event' | 'poll';
    targetGroupId?: string;
    includeGroupsOf?: string;
}

/**
 * A group chip reads that group's listings. With none chosen the chip says "All Groups & Public": public listings
 * plus those of the groups the member is in, which the node's feed for a signed member carries too. The map reads
 * public listings only and does not come through here.
 */
export function marketFeedQuery(type: MarketTypeFilter, groupId: string, memberPubkey?: string | null): MarketFeedQuery {
    const query: MarketFeedQuery = { includeEvents: true };
    if (type !== 'all' && type !== 'for-you') {
        query.type = type === 'needs' ? 'need' : type === 'offers' ? 'offer' : type === 'events' ? 'event' : 'poll';
    }
    if (groupId !== 'all') query.targetGroupId = groupId;
    else if (memberPubkey) query.includeGroupsOf = memberPubkey;
    return query;
}

/**
 * Whether anything the member can see is narrowing the feed — picks the empty state ("No items found" with
 * Clear All Filters rather than the first-run loader). The search box is added by the screen.
 */
export function marketFiltersActive(state: MarketFilterState): boolean {
    return state.type !== 'all' || marketNarrowedPastType(state);
}

/**
 * Whether the member set a filter that an empty list's "Try adjusting your filters" and Clear All Filters answer to: the
 * web's rule (MarketplacePage `marketFiltersOn`). The type pill counts (Offers, Needs, Polls), but not Events or For You,
 * which have their own line and next step ("No events coming up yet." and Start one), nor All. Any chip past the type pills
 * does (marketNarrowedPastType). Walk of 25 Dec 2026: Events said "Try adjusting your filters" with its filter on All. The
 * search box and a tag are added by the screen.
 */
export function marketFilterSet(state: MarketFilterState): boolean {
    return (state.type !== 'all' && state.type !== 'events' && state.type !== 'for-you') || marketNarrowedPastType(state);
}

/**
 * Whether a filter past the type pills narrows the list: a group, a category, the event window, a distance, New members or
 * Beans only, each where it shows.
 */
export function marketNarrowedPastType(state: MarketFilterState): boolean {
    const show = onScreen(state);
    return state.groupId !== 'all'
        || (show.category && state.category !== 'all')
        || (show.eventWindow && state.eventWindow !== 'all')
        || (show.distance && state.radiusKm !== null)
        || (show.newMembers && state.newMembers)
        || (show.beans && state.beansOnly);
}

/** A search radius as the Distance chip and its picker write it: "500m", "5km" (components/RadiusPickerModal's steps). */
export function radiusWords(radiusKm: number): string {
    return radiusKm < 1 ? t('{n}m', { n: Math.round(radiusKm * 1000) }) : t('{n}km', { n: radiusKm });
}

/** Row C's first chip: "Category" until one is picked, a shorter word than the map's "All Categories" (§3.2). */
export function marketCategoryChipLabel(category: string, open: boolean): string {
    if (category !== 'all') return categoryChipLabel(category, open);
    const values = { emoji: CATEGORY_META.all.emoji, label: t('Category') };
    return open ? t('{emoji} {label} ▴', values) : t('{emoji} {label} ▾', values);
}

export function distanceChipLabel(radiusKm: number | null): string {
    if (radiusKm === null) return t('📍 Distance ▾');
    return t('📍 {distance} ▾', { distance: radiusWords(radiusKm) });
}

/** The rows the More sheet holds, in order. Empty: the More chip is not drawn. */
export type MarketMoreRow = 'beans' | 'newMembers' | 'who' | 'pricing';

/**
 * What More offers under this type (§3.1): the switches the type answers to, my groups for a member in one, and the Pricing
 * Guide. Beans only, New members and the Pricing Guide are there only where the community trades in Beans: without them
 * nobody has made a first trade, so "New members" would be everyone (the web hides it there too). Under Events only the
 * group choice, which narrows events too.
 */
export function marketMoreRows(type: MarketTypeFilter, { showsBeans, inGroup }: { showsBeans: boolean; inGroup: boolean }): MarketMoreRow[] {
    const row = marketSecondRow(type);
    if (row.kind !== 'filters') return inGroup ? ['who'] : [];
    const out: MarketMoreRow[] = [];
    if (showsBeans && row.extras.includes('beans')) out.push('beans');
    if (showsBeans && row.extras.includes('newMembers')) out.push('newMembers');
    if (inGroup) out.push('who');
    if (showsBeans) out.push('pricing');
    return out;
}

/** How many of More's filters are on and narrowing the list under this type. */
export function marketMoreCount(state: Pick<MarketFilterState, 'type' | 'beansOnly' | 'newMembers' | 'groupId'>): number {
    const row = marketSecondRow(state.type);
    const extras = row.kind === 'filters' ? row.extras : [];
    return Number(extras.includes('beans') && state.beansOnly)
        + Number(extras.includes('newMembers') && state.newMembers)
        + Number(state.groupId !== 'all');
}

export function moreChipLabel(on: number): string {
    return on > 0 ? t('More · {n} ▾', { n: on }) : t('More ▾');
}

/** Longest the search term may run in the active-filter chip before it is cut with an ellipsis. */
const SUMMARY_SEARCH_MAX = 16;

export interface MarketFilterSummaryLabels {
    /** Group name by id. */
    groupName?: (id: string) => string | undefined;
}

/**
 * The one line for the chip that stays on screen while the Market's controls are scrolled away, e.g.
 * "🔍 honey · Offers · Food · 5km". Null when nothing narrows the feed, so the chip never shows then.
 * Only filters whose chip is on screen count, as in marketFiltersActive: a remembered filter that is not
 * hiding anything is not named. Each name in the member's language; the search and a group's name as written.
 */
export function marketFilterSummary(state: MarketFilterState, search: string, labels: MarketFilterSummaryLabels = {}): string | null {
    const show = onScreen(state);
    const parts: string[] = [];
    const q = search.trim().replace(/\s+/g, ' ');
    if (q) parts.push(`🔍 ${q.length > SUMMARY_SEARCH_MAX ? `${q.slice(0, SUMMARY_SEARCH_MAX - 1).trimEnd()}…` : q}`);
    if (state.type !== 'all') {
        const pill = MARKET_TYPE_PILLS.find(p => p.id === state.type);
        if (pill) parts.push(t(pill.label));
    }
    if (show.category && state.category !== 'all') {
        const meta = own(CATEGORY_META, state.category);
        parts.push(meta ? t(meta.label) : state.category);
    }
    if (show.eventWindow && state.eventWindow !== 'all') {
        const w = EVENT_WINDOWS.find(e => e.id === state.eventWindow);
        if (w) parts.push(t(w.label));
    }
    if (show.distance && state.radiusKm !== null) parts.push(radiusWords(state.radiusKm));
    if (show.newMembers && state.newMembers) parts.push(t('New members'));
    if (show.beans && state.beansOnly) parts.push(t('Beans only'));
    if (state.groupId !== 'all') parts.push(labels.groupName?.(state.groupId) ?? t('Group'));
    return parts.length ? parts.join(' · ') : null;
}
