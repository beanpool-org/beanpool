/**
 * The web's base colours are the colour library's roles (looks and colour roles, slice S1; Marty, 27 Dec 2026).
 *
 * index.css used to type its own hex for hover rows, quiet words, field edges, the error red, links, trust levels, the sync
 * chip, a visitor listing's type word and the node's alerts, and none of them was measured in Light. Each now reads a role
 * of @beanpool/core/brand-colours, whose own tests hold the pair to AA in every look. This resolves index.css's variables
 * as a browser does, per look, and holds them to the roles; it holds the screens to those names; and it works the Ledger's
 * words on the levels' tints, which the class check (e2e/dark-class-check.mjs) can't see: it reads class strings, and the
 * tints are inline styles.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BRAND_SETS, brandColours, brandGreys, brandGrounds, contrastRatio, type BrandSet } from '@beanpool/core/brand-colours';

const SRC = __dirname;
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const CSS = strip(fs.readFileSync(path.join(SRC, 'index.css'), 'utf8'));
const read = (file: string) => fs.readFileSync(path.join(SRC, file), 'utf8');

type Config = {
    brandBase: () => Record<string, Record<string, string>>;
    themeBlockSelector: (set: BrandSet) => string;
};
const load = async (): Promise<Config> => import(/* @vite-ignore */ pathToFileURL(path.resolve(SRC, '../tailwind.config.js')).href);

function cssBlock(selector: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const m of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (m[1].trim() !== selector) continue;
        for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[d[1]] = d[2].trim();
    }
    return out;
}

/** Every custom property on <html> in one look, as the cascade gives it: the plugin's blocks and index.css's, by weight. */
async function variables(set: BrandSet): Promise<Record<string, string>> {
    const { brandBase, themeBlockSelector } = await load();
    const base = brandBase();
    const layers = [base[':root'], cssBlock(':root')];
    if (set !== 'light') layers.push(base[':root.dark-theme'], cssBlock(':root.dark-theme'));
    if (set === 'night') layers.push(base[themeBlockSelector(set)]);
    return Object.assign({}, ...layers);
}

function resolve(vars: Record<string, string>, name: string, depth = 0): string {
    const value = vars[name];
    if (value === undefined) throw new Error(`${name} is not declared`);
    const ref = /^var\((--[\w-]+)\)$/.exec(value);
    return ref && depth < 6 ? resolve(vars, ref[1], depth + 1) : value.toLowerCase();
}

describe("the web's base variables are the library's roles, in every look", () => {
    it.each(BRAND_SETS)('%s: hover rows, words, field edge, error words, links and alerts', async (set) => {
        const vars = await variables(set);
        const c = brandColours(set);
        const greys = brandGreys(set);
        const expected: Record<string, string> = {
            '--bg-hover': brandGrounds(set).web.hover,
            '--text-primary': greys.text.web.primary,
            '--text-secondary': greys.text.web.secondary,
            '--text-muted': greys.text.web.muted,
            '--border-input': greys.edge.field,
            '--danger': c.ink.danger,
            '--link': c.ink.info,
            '--alert-info-ink': c.ink.info,
            '--alert-warning-ink': c.ink.warning,
            '--alert-critical-ink': c.ink.danger,
            '--alert-info-fill': c.info.fill,
            '--alert-info-on': c.info.on,
            '--alert-warning-fill': c.gold.fill,
            '--alert-warning-on': c.gold.on,
            '--alert-critical-fill': c.danger.fill,
            '--alert-critical-on': c.danger.on,
        };
        const got = Object.fromEntries(Object.keys(expected).map((name) => [name, resolve(vars, name)]));
        expect(got).toEqual(Object.fromEntries(Object.entries(expected).map(([name, hex]) => [name, hex.toLowerCase()])));
    });

    it('the names that had their own hex, and those nothing used, are gone: declared nowhere, read nowhere', () => {
        const gone = /--(?:tier|sync|post-type|credit)-[a-z]|--(?:text-faint|on-danger|cta-go|success|legal-link|nav-bg|header-overlay)(?![\w-])/;
        const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) return files(p);
            return /\.(tsx?|css)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
        });
        const found = files(SRC).flatMap((file) => strip(fs.readFileSync(file, 'utf8')).split('\n')
            .filter((line) => gone.test(line)).map((line) => `${path.relative(SRC, file)}: ${line.trim()}`));
        expect(found).toEqual([]);
    });

    it('a count badge is a fill under its own words; --danger is for words only', async () => {
        for (const file of ['App.tsx', 'pages/MessagesPage.tsx']) {
            expect(read(file), file).not.toMatch(/(?:background|boxShadow): '[^']*var\(--danger\)/);
        }
        expect(read('App.tsx'), 'App.tsx').toContain("background: 'var(--bp-danger-fill)'");
        // A chat row's unread count is the accent, grey when the chat is muted: red stays for danger (chat-list design).
        const badge = /data-testid="chat-row-unread" style=\{\{([\s\S]*?)\}\}/.exec(read('pages/MessagesPage.tsx'))?.[1] ?? '';
        expect(badge).toContain("background: muted ? 'var(--bg-hover)' : 'var(--bp-accent-fill)', color: muted ? 'var(--text-secondary)' : 'var(--bp-accent-on)'");
        for (const set of BRAND_SETS) {
            const vars = await variables(set);
            for (const [words, fill] of [['--bp-accent-on', '--bp-accent-fill'], ['--text-secondary', '--bg-hover']]) {
                expect(contrastRatio(resolve(vars, words), resolve(vars, fill)), `${set}: ${words} on ${fill}`).toBeGreaterThanOrEqual(4.5);
            }
        }
    });

    it('the Message requests dot has no words, so it takes the danger ink: 3:1 on its circle and its ring in every look', async () => {
        const dot = /data-testid="message-requests-dot" style=\{\{([\s\S]*?)\}\}/.exec(read('pages/MessagesPage.tsx'))?.[1] ?? '';
        expect(dot).toContain("background: 'var(--bp-ink-danger)', border: '1.5px solid var(--bg-card)'");
        for (const set of BRAND_SETS) {
            const vars = await variables(set);
            for (const ground of ['--bg-hover', '--bg-card']) {
                expect(contrastRatio(resolve(vars, '--bp-ink-danger'), resolve(vars, ground)), `${set} on ${ground}`).toBeGreaterThanOrEqual(3);
            }
        }
        // Can fail: the fill made for white words nearly disappears on the circle in Classic and Dark.
        for (const set of ['dark', 'night'] as const) {
            const vars = await variables(set);
            expect(contrastRatio(resolve(vars, '--bp-danger-fill'), resolve(vars, '--bg-hover')), set).toBeLessThan(3);
        }
    });

    it('no small dot without words is drawn in the danger fill, in any screen', () => {
        const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) return files(p);
            return /\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name) ? [p] : [];
        });
        // An empty (self-closing) round span: a dot. A count badge has words inside, so it closes with </span>.
        const dots = files(SRC).flatMap((file) => [...strip(fs.readFileSync(file, 'utf8')).matchAll(/<span\b[^<>]*\bw-[\d.]+ h-[\d.]+ rounded-full[^<>]*\/>/g)]
            .map((m) => `${path.relative(SRC, file)}: ${m[0]}`));
        expect(dots.filter((d) => d.includes('NeedsYouIcons')).length, 'the bell sheet has its two').toBeGreaterThanOrEqual(2);
        expect(dots.filter((d) => d.includes('danger-fill'))).toEqual([]);
    });

    it('the sync chip and its note take the state inks, with no hex of their own', () => {
        const chip = read('components/SyncChip.tsx');
        const config = chip.slice(chip.indexOf('const STATUS_CONFIG'), chip.indexOf('export function SyncChip'));
        expect(config).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
        for (const role of ['--bp-ink-success', '--bp-chip-warn-ink', '--bp-chip-warn-tint', '--bp-ink-danger']) expect(config).toContain(`var(${role})`);
        expect(read('components/SyncStatus.tsx')).toContain("background: 'var(--bp-chip-warn-tint)'");
    });

    it("a visitor listing's type word takes its role's ink", () => {
        const src = read('components/VisitorListing.tsx');
        for (const role of ['--bp-chip-ok-ink', '--bp-chip-need-ink', '--bp-ink-poll', '--bp-ink-event']) expect(src).toContain(`var(${role})`);
        expect(src).not.toMatch(/color: typeColor/);
    });

    it("an example listing's type word takes the same ink as a real one", () => {
        const src = read('components/ExampleListings.tsx');
        expect(src).toContain('style={{ color: typeInk(example.type) }}');
        expect(src).not.toContain('POST_TYPE_COLORS');
    });

    it("the side menu's title takes the page's ink in Light", () => {
        expect(read('App.tsx')).toMatch(/text-rainbow brand-on-page">\{t\('BeanPool'\)\}/);
        expect(read('pages/GuestLobby.tsx')).toMatch(/text-rainbow brand-on-page">\{t\('BeanPool'\)\}/);
        expect(CSS).toMatch(/:root:not\(\.dark-theme\) \.brand-on-page \{\s*color: var\(--text-primary\);/);
    });
});

describe('trust levels are one gold on the Ledger and beside a name', () => {
    it('both tables name the library tier roles, Newcomer the quiet chip', () => {
        const ledger = read('pages/LedgerPage.tsx');
        const badge = read('components/PostAuthorTrust.tsx');
        for (const level of ['resident', 'steward', 'elder']) {
            expect(ledger).toContain(`color: 'var(--bp-tier-${level}-ink)', bg: 'var(--bp-tier-${level}-tint)'`);
            expect(badge).toContain(`color: 'text-bp-tier-${level}-ink'`);
        }
        expect(ledger).toContain("color: 'var(--bp-chip-quiet-ink)', bg: 'var(--bp-chip-quiet-tint)'");
        expect(badge).toContain("color: 'text-bp-chip-quiet-ink'");
    });

    it("on Newcomer's grey card the ring's track, the edges and the locked Send box still show, in every look", () => {
        const ledger = read('pages/LedgerPage.tsx');
        const edge = "'rgb(var(--bp-n-500) / 0.35)'";
        expect(ledger).toContain(`bg: 'var(--bp-chip-quiet-tint)', border: ${edge}`);
        expect(ledger).toContain(`style={{ stroke: ${edge} }}`);
        expect(ledger).toContain('bg-nature-100 dark:bg-nature-900 border-nature-200 dark:border-nature-700 text-text-muted');
        const over = (top: string, under: string, alpha: number) => '#' + [1, 3, 5]
            .map((i) => Math.round(parseInt(top.slice(i, i + 2), 16) * alpha + parseInt(under.slice(i, i + 2), 16) * (1 - alpha)).toString(16).padStart(2, '0'))
            .join('');
        for (const set of BRAND_SETS) {
            const tint = brandColours(set).chip.quiet.tint;
            const ramp = brandGrounds(set).web.ramp;
            expect(contrastRatio(over(ramp['500'], tint, 0.35), tint), `${set} track and edge`).toBeGreaterThan(1.2);
            if (set !== 'light') expect(contrastRatio(ramp['900'], tint), `${set} locked Send box`).toBeGreaterThan(1.1);
        }
        // Can fail: --border-primary in Classic dark and Dark is ramp 800, the tint itself.
        for (const set of ['dark', 'night'] as const) expect(brandGrounds(set).web.ramp['800']).toBe(brandColours(set).chip.quiet.tint);
    });

    it("the quiet words on a level's tint read at 4.5:1 in every look (the chosen tile's line, the card's level line)", () => {
        const ledger = read('pages/LedgerPage.tsx');
        expect(ledger).toContain("isSel ? 'text-nature-700 dark:text-nature-200' : 'text-text-muted'");
        expect(ledger).toContain('text-nature-700 dark:text-nature-300 mt-1" data-testid="ledger-level-line"');
        for (const set of BRAND_SETS) {
            const c = brandColours(set);
            const ramp = brandGrounds(set).web.ramp;
            const light = set === 'light';
            for (const tint of [c.chip.quiet.tint, c.tier.resident.tint, c.tier.steward.tint, c.tier.elder.tint]) {
                expect(contrastRatio(light ? ramp['700'] : ramp['200'], tint), `${set} chosen tile on ${tint}`).toBeGreaterThanOrEqual(4.5);
                expect(contrastRatio(light ? ramp['700'] : ramp['300'], tint), `${set} level line on ${tint}`).toBeGreaterThanOrEqual(4.5);
            }
        }
        // Can fail: the quiet grey on the chosen Elder tile, on Classic's dark gold, is under the bar.
        expect(contrastRatio(brandGreys('dark').text.web.muted, brandColours('dark').tier.elder.tint)).toBeLessThan(4.5);
    });
});
