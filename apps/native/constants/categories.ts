/**
 * Single source of truth for category emoji + labels, so a category renders the
 * SAME icon everywhere (feed card, post detail, pickers). Previously the detail
 * screen and the market feed kept divergent lists (e.g. transport was 🚲 in one
 * place and 🚗 in the other, and 'garden'/'tech' were missing from the detail).
 */
import { MARKET_CATEGORIES, normalizeCategory, own, t, word, type WordKey } from '@beanpool/core';
export { normalizeCategory };

/** The filter's "all" entry, then each category of core's one list: its emoji and short name (shown through t()). */
export const CATEGORY_META: Record<string, { emoji: string; label: WordKey }> = {
    all: { emoji: '🏷️', label: word('All Categories') },
    ...Object.fromEntries(MARKET_CATEGORIES.map((c) => [c.id, { emoji: c.emoji, label: c.short }])),
};

/** Categories selectable when creating/editing a post (everything except the 'all' filter). */
export const POST_CATEGORIES = Object.entries(CATEGORY_META)
    .filter(([id]) => id !== 'all')
    .map(([id, m]) => ({ id, emoji: m.emoji, label: m.label }));

export function categoryEmoji(id: string | undefined | null): string {
    if (!id) return '📦';
    // A post's category is whatever its member or node sent: own keys only, never Object.prototype's ("constructor").
    return own(CATEGORY_META, id)?.emoji || own(CATEGORY_META, normalizeCategory(id))?.emoji || '📦';
}

/** A category's name in the member's language; an id this build doesn't know, as it is written. */
export function categoryLabel(id: string | undefined | null): string {
    if (!id) return t(CATEGORY_META.general.label);
    const meta = own(CATEGORY_META, id) ?? own(CATEGORY_META, normalizeCategory(id));
    if (meta?.label) return t(meta.label);
    const str = String(id).trim();
    return str.charAt(0).toUpperCase() + str.slice(1);
}
