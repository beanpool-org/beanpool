/**
 * No pale grey words and no typed status colours in the web app's screens (looks and colour roles, slice S4; Marty,
 * 27 Dec 2026).
 *
 * `text-nature-300`, `-400` and `-500` are one value in every look, so on Light's white and oat they read at 1.7 to 3.3:1.
 * A screen names a role instead: `text-text-muted` (quiet words), `text-text-secondary`, or `var(--bp-ink-danger)`,
 * `-warning`, `-success` for a state. A `dark:` twin in one of those steps is left alone: the dark looks draw it on their
 * own dark grounds (`dark:text-nature-500` excepted, which is under AA there too).
 *
 * NOT_DONE is the slice's second part: files that open pull requests were changing, and Chat and Settings. A name only
 * ever leaves it: a listed file with nothing left to fix fails until its name is deleted. Never add one.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = __dirname;

const NOT_DONE = [
    'components/CategoryPickerModal.tsx',
    'components/CommonsInfoModal.tsx',
    'components/DecideSection.tsx',
    'components/MarketplaceCard.tsx',
    'components/MyDealsModal.tsx',
    'components/NewPostComposer.tsx',
    'components/PostAuthorTrust.tsx',
    'components/RadiusPickerPage.tsx',
    'pages/ChannelsPage.tsx',
    'pages/HomePage.tsx',
    'pages/LedgerPage.tsx',
    'pages/MapPage.tsx',
    'pages/MarketplacePage.tsx',
    'pages/MessagesPage.tsx',
    'pages/PeoplePage.tsx',
    'pages/ProjectsPage.tsx',
    'pages/SettingsPage.tsx',
];

/** Named above and not written yet: an open pull request adds it. Once it is there it is held like the others. */
const NOT_WRITTEN_YET = ['components/NewPostComposer.tsx'];

/** A typed hex that stays, each on a ground that is the same in every look: [file, a piece of its line, why]. */
const FIXED_GROUND: [string, string, string][] = [
    ['pages/WelcomePage.tsx', "color: '#b91c1c' }}>{pairingDigitsNote}", 'on the pairing card, white in every look for its QR code (6.5:1)'],
    ['pages/WelcomePage.tsx', "color: pairingSecondsLeft < 20 ? '#dc2626' : '#047857'", 'the same white card (4.8:1 and 5.5:1)'],
    ['pages/WelcomePage.tsx', "color: '#047857' }}>{t('Device Linked Successfully!')}", 'the same white card (5.5:1)'],
    ['main.tsx', "color: '#ff6b6b',", "the crash screen's error text, on its own #1a1a1a box"],
    ['components/ListingLocationField.tsx', 'background:#047857;border-radius:50%', "a pin on the map's tiles: a mark, not words"],
];

/** Marks in `dark:text-nature-500`, which need 3:1 and not 4.5: [file, a piece of its line]. */
const DARK_500_MARKS: [string, string][] = [
    ['pages/PublicProfilePage.tsx', '"text-nature-200 dark:text-nature-500"}>★'],
];

/** Raw Tailwind shade classes in screens, counted 28 Dec 2026. It may only fall: lower it when a change removes some. */
const RAW_SHADE_CEILING = 2609;

/** A class in one of the pale steps: its variants, and its step. */
const GREY = /(?<![\w-])((?:[\w\-[\]=&]+:)*)text-nature-(300|400|500)(?![\d])/g;
/** Red, amber, orange and green typed as a hex: what a status is painted in. */
const STATUS_HEX = /#(?:ef4444|dc2626|b91c1c|991b1b|f87171|fca5a5|ff6b6b|f59e0b|d97706|b45309|fbbf24|eab308|f97316|10b981|059669|047857|22c55e|16a34a|15803d|34d399)(?![0-9a-f])/i;
/** `/NN` on a class whose colour is a variable compiles to nothing. */
const STRENGTH_ON_A_ROLE = /(?<![\w-])(?:text|bg|border|ring|fill|stroke|from|via|to|decoration|outline|accent|caret|divide|placeholder|shadow)-(?:bp-[a-z-]+|text-(?:primary|secondary|muted)|bg-(?:primary|secondary|card|input|hover)|border-(?:primary|secondary|input))\/(?:\d|\[)/;
const RAW_SHADE = /(?<![\w-])(?:text|bg|border(?:-[trblxyse])?|ring(?:-offset)?|from|via|to|fill|stroke|decoration|outline|accent|caret|divide|placeholder|shadow)-(?:emerald|red|amber|zinc|violet|blue|slate|gray|stone|neutral|green|yellow|orange|purple|indigo|sky|cyan|teal|rose|pink|fuchsia|lime)-(?:50|[1-9]00|950)(?!\d)/g;

const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$|test-support/.test(e.name) ? [p] : [];
});
const SOURCES = files(SRC).map((file) => ({ rel: path.relative(SRC, file).split(path.sep).join('/'), text: fs.readFileSync(file, 'utf8') }));

/** The pale grey words one line draws, as `rel:line class`. */
function greys(rel: string, line: string, n: number): string[] {
    return [...line.matchAll(GREY)]
        .filter(([, variants, step]) => !variants.split(':').includes('dark')
            || (step === '500' && !DARK_500_MARKS.some(([f, piece]) => f === rel && line.includes(piece))))
        .map(([cls]) => `${rel}:${n} ${cls}`);
}

/** A status hex one line of a screen types, but for the fixed grounds. `.ts` files hold no screen. */
function statusHex(rel: string, line: string, n: number): string[] {
    if (!rel.endsWith('.tsx') || !STATUS_HEX.test(line)) return [];
    return FIXED_GROUND.some(([f, piece]) => f === rel && line.includes(piece)) ? [] : [`${rel}:${n} ${STATUS_HEX.exec(line)![0]}`];
}

const found = (rel: string, text: string) => text.split('\n').flatMap((line, i) => [...greys(rel, line, i + 1), ...statusHex(rel, line, i + 1)]);

describe("the web's screens name a colour role for quiet words and states", () => {
    it('no word in text-nature-300/400/500 and no status hex, outside the files named as not done', () => {
        expect(SOURCES.filter((s) => !NOT_DONE.includes(s.rel)).flatMap((s) => found(s.rel, s.text))).toEqual([]);
    });

    it('every file named as not done is there and still has something to fix: delete its name when it has none', () => {
        const clean = NOT_DONE.filter((rel) => {
            const source = SOURCES.find((s) => s.rel === rel);
            return source ? found(source.rel, source.text).length === 0 : !NOT_WRITTEN_YET.includes(rel);
        });
        expect(clean).toEqual([]);
    });

    it('every exception still matches a line: delete it when it does not', () => {
        const stale = [...FIXED_GROUND, ...DARK_500_MARKS]
            .filter(([rel, piece]) => !SOURCES.find((s) => s.rel === rel)?.text.includes(piece));
        expect(stale).toEqual([]);
    });

    it('can fail: the shapes this slice removed are all seen', () => {
        const at = (line: string) => [...greys('x.tsx', line, 1), ...statusHex('x.tsx', line, 1)].length;
        expect(at('className="text-nature-400"')).toBe(1);
        expect(at('className="text-nature-500 dark:text-nature-400"')).toBe(1);
        expect(at('className="placeholder:text-nature-400 hover:text-nature-300"')).toBe(2);
        expect(at('className="text-text-muted dark:text-nature-500"')).toBe(1);
        expect(at("style={{ color: '#ef4444' }}")).toBe(1);
        expect(at('className="text-text-muted dark:text-nature-300 dark:hover:text-nature-400 text-nature-600"')).toBe(0);
        expect(at("style={{ color: 'var(--bp-ink-danger)' }}")).toBe(0);
    });

    it('no /NN strength on a bp- or text role class: it compiles to nothing', () => {
        expect('text-text-muted/70').toMatch(STRENGTH_ON_A_ROLE);
        expect('bg-bp-danger-fill/[0.5]').toMatch(STRENGTH_ON_A_ROLE);
        expect(SOURCES.flatMap((s) => s.text.split('\n')
            .flatMap((line, i) => (STRENGTH_ON_A_ROLE.test(line) ? [`${s.rel}:${i + 1} ${line.trim()}`] : [])))).toEqual([]);
    });

    it('raw Tailwind shade classes in screens: no more than counted', () => {
        const count = SOURCES.filter((s) => s.rel.endsWith('.tsx')).reduce((n, s) => n + (s.text.match(RAW_SHADE)?.length ?? 0), 0);
        expect(count).toBeLessThanOrEqual(RAW_SHADE_CEILING);
    });
});
