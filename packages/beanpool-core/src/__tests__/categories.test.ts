/**
 * The one category list (DESIGN-market-small-screens-2612 §4, slice SM0): one row per id, every id any of the old
 * hand-kept lists held still resolves, and no file in the apps or packages declares a second list.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MARKET_CATEGORIES, MARKET_CATEGORY_IDS, marketCategoryById } from '../categories.js';
import { LEGACY_CATEGORY_ALIASES, PRICING_CATEGORIES, normalizeCategory } from '../pricing-catalog.js';
import { INTERESTS, interestsOf, interestsShown } from '../interests.js';
import { thingCategory } from '../tools/things/shed.js';

// The ids the eight old lists held, written out here so a list that loses one is caught.
const SEVENTEEN = 'food services labour tools goods garden housing transport education arts health care animals tech energy mindset general'.split(' ');
const SIXTEEN = SEVENTEEN.filter((id) => id !== 'mindset');
const THEMES = ['sport', 'music', 'fun', 'clothing', 'culture'];
const OLD_LISTS: Record<string, string[]> = {
    pricing: SEVENTEEN,
    interests: [...SEVENTEEN, ...THEMES],
    phone: ['all', ...SEVENTEEN],
    webPosts: SEVENTEEN,
    webMap: ['all', ...SEVENTEEN],
    webFilter: ['all', ...SIXTEEN],
    pricingGuideScreens: ['all', ...SEVENTEEN],
    manager: ['all', ...SIXTEEN],
};

/** What a saved choice, a star or a stored post's id resolves to today: 'all' and a theme are their own. */
function resolves(id: string): boolean {
    return id === 'all'
        || marketCategoryById(id)?.id === id && normalizeCategory(id) === id
        || THEMES.includes(id) && INTERESTS.some((i) => i.id === id);
}

describe('the one category list', () => {
    it('has one row for each of the 17 stored ids, each with a picture, a short and a full name, and a line', () => {
        expect([...MARKET_CATEGORY_IDS].sort()).toEqual([...SEVENTEEN].sort());
        expect(new Set(MARKET_CATEGORY_IDS).size).toBe(17);
        expect(MARKET_CATEGORY_IDS[16]).toBe('general');
        for (const c of MARKET_CATEGORIES) {
            for (const field of [c.emoji, c.short, c.full, c.description]) expect(field.length).toBeGreaterThan(0);
        }
    });

    it.each(Object.entries(OLD_LISTS))('every id of the old %s list still resolves', (_list, ids) => {
        expect(ids.filter((id) => !resolves(id))).toEqual([]);
    });

    it('every old alias still resolves to the same category', () => {
        expect(LEGACY_CATEGORY_ALIASES).toEqual({
            food_produce: 'food', prepared_meals: 'food', tools_hardware: 'tools', labour_services: 'labour',
            skilled_trade: 'services', tech_digital: 'tech', transport_vehicles: 'transport', housing_space: 'housing',
            education_arts: 'education', household_goods: 'goods', kids_baby: 'care', animals_pet: 'animals',
            plants_garden: 'garden', events_community: 'general', raw_materials: 'goods',
        });
        for (const [alias, id] of Object.entries(LEGACY_CATEGORY_ALIASES)) {
            expect(normalizeCategory(alias)).toBe(id);
            expect(interestsOf(alias)[0]).toBe(id);
        }
    });

    it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty', 'all', 'sport', ''])('"%s" is not a category', (word) => {
        expect(marketCategoryById(word)).toBeUndefined();
        expect(normalizeCategory(word)).toBe('general');
        expect(thingCategory(word || 'nothing-known').id).toBe('general');
    });

    it('is what the other core lists read: the guide headings long, the chips short, the bike for Transport', () => {
        expect(PRICING_CATEGORIES.map((c) => [c.id, c.label, c.emoji])).toEqual(MARKET_CATEGORIES.map((c) => [c.id, c.full, c.emoji]));
        for (const c of MARKET_CATEGORIES) {
            expect(interestsShown(null).find((i) => i.id === c.id)).toMatchObject({ short: c.short, emoji: c.emoji });
            expect(thingCategory(c.id)).toEqual({ id: c.id, emoji: c.emoji, name: c.short });
        }
        expect(marketCategoryById('transport')?.emoji).toBe('🚲');
        expect(marketCategoryById('food')?.short).toBe('Food');
    });
});

// ── No second list ──────────────────────────────────────────────────────────────────────────────────────────────────

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const THE_LIST = 'packages/beanpool-core/src/categories.ts';
const SKIP_DIRS = new Set([
    'node_modules', 'dist', 'build', 'coverage', 'android', 'ios', 'public', 'generated', '__tests__', 'e2e', '.expo', '.turbo',
    'tags', // the tag library names its own tops: a taxonomy for tags, not a list a screen picks a category from
]);
/** Not code anyone runs: the old static Settings page, which the image no longer carries (Dockerfile). */
const SKIP_PATHS = ['apps/server/static/settings.html', 'apps/server/static/settings.js'];
const SKIP_FILES = /(\.test\.|\.spec\.|\/test-[^/]*$|\/check-[^/]*$|\/bench-[^/]*$)/;

/**
 * The source files git tracks under apps/ and packages/, as paths from the root. Never read off the disk: other tests make
 * and remove files there while this one runs.
 */
function sourceFiles(): string[] {
    return execFileSync('git', ['ls-files', '-z', '--', 'apps', 'packages'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
        .split('\0')
        .filter((path) => /\.(tsx?|jsx?|mjs|html)$/.test(path)
            && !path.split('/').slice(1, -1).some((dir) => SKIP_DIRS.has(dir))
            && existsSync(join(ROOT, path)));
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/&/g, '(?:&|&amp;)');

/** The ids this text gives a name or a picture to, a line at a time. Three or more make a list. */
function idsNamedIn(text: string): string[] {
    const lines = text.split('\n');
    return MARKET_CATEGORIES.filter((c) => {
        const keyed = new RegExp(`(?:\\b(?:id|value):\\s*|value=)['"]${c.id}['"]|(?:^|[{,])\\s*['"]?${c.id}['"]?\\s*:`);
        const named = new RegExp(`${esc(c.emoji)}|['"\`>](?:${esc(c.short)}|${esc(c.full)})['"\`<]`);
        const option = new RegExp(`<option value=["']${c.id}["']`);
        return lines.some((line) => option.test(line) || keyed.test(line) && named.test(line));
    }).map((c) => c.id);
}

describe('no second list of category names or pictures', () => {
    it('the scan sees every shape the old lists had', () => {
        const shapes = [
            "    food: { emoji: '🥕', label: word('Food') },",
            "    food: word('Food & Produce'),",
            "    { id: 'food', emoji: '🥕', label: 'Food' },",
            "    { value: 'food', label: '🥕 Food' },",
            '    <option value="food">Food &amp; Produce</option>',
            "const A = { food: 'Food' };",
        ];
        for (const shape of shapes) expect(idsNamedIn(shape), shape).toEqual(['food']);
        expect(idsNamedIn("food: 'orange', services: 'blue'")).toEqual([]);
    });

    it('finds none in the apps or the packages', () => {
        const files = sourceFiles()
            .filter((path) => path !== THE_LIST && !SKIP_PATHS.includes(path) && !SKIP_FILES.test(path));
        expect(files.length).toBeGreaterThan(500);
        const second = files
            .map((path) => ({ path, ids: idsNamedIn(readFileSync(join(ROOT, path), 'utf8')) }))
            .filter((f) => f.ids.length >= 3);
        expect(second).toEqual([]);
    }, 60_000);
});
