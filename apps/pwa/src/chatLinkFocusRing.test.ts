// @vitest-environment jsdom
/**
 * A link in the member's own chat bubble keeps a focus ring that can be seen, in every look (Opus review of #2990, finding 2).
 *
 * The bubble was the sage fill, so the page's accent ring on a link there was accent on accent, and index.css drew a white one.
 * The bubble is now the library's pale tint (chat slice CH1), where white would not show and the page's accent ring does: so
 * the bubble has no ring of its own, and this measures the one the link gets against the bubble it is drawn on.
 *
 * This settles the cascade for that one element the way a browser does, from the source of index.css: every rule with a
 * `:focus-visible` selector that matches the link (matched by the DOM, with `:focus-visible` itself stood in for by `*`, since a
 * test has no keyboard), the highest specificity first, a later rule over an earlier one.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BRAND_SETS, brandCssVariableMap, contrastRatio } from '@beanpool/core/brand-colours';

const css = readFileSync(resolve(__dirname, 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

interface Rule { selector: string; colour: string; order: number }

/** The innermost `selector { declarations }` blocks that colour an outline and are about :focus-visible, in file order. */
function focusRingRules(): Rule[] {
    const rules: Rule[] = [];
    let order = 0;
    for (const block of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        order++;
        const body = block[2];
        const colour = body.match(/outline-color\s*:\s*([^;!]+?)\s*(?:!important)?\s*(?:;|$)/)?.[1]
            ?? body.match(/outline\s*:\s*[^;]*?([#\w(),.-]+)\s*(?:!important)?\s*(?:;|$)/)?.[1];
        if (!colour) continue;
        // A comma inside :is(a, b) does not end a selector.
        for (const selector of block[1].split(/,(?![^(]*\))/).map((s) => s.trim())) {
            if (selector.includes(':focus-visible')) rules.push({ selector, colour, order });
        }
    }
    return rules;
}

/** (ids, classes + attributes + pseudo-classes, elements) of a selector with no :is/:where/:not in it. */
function specificity(selector: string): [number, number, number] {
    if (/:(is|where|not|has)\(/.test(selector)) throw new Error(`this test does not weigh ${selector}`);
    let [ids, classes, elements] = [0, 0, 0];
    // Each kind is counted, then cut out so the next kind does not count its letters again.
    selector
        .replace(/\[[^\]]*\]/g, () => { classes++; return ' '; })
        .replace(/#[\w-]+/g, () => { ids++; return ' '; })
        .replace(/::[\w-]+/g, () => { elements++; return ' '; })
        .replace(/:[\w-]+/g, () => { classes++; return ' '; })
        .replace(/\.[\w-]+/g, () => { classes++; return ' '; })
        .replace(/[a-zA-Z][\w-]*/g, () => { elements++; return ' '; });
    return [ids, classes, elements];
}

const stronger = (a: [number, number, number], b: [number, number, number]) => {
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return 0;
};

/** The ring colour the link in the member's own bubble ends up with. */
function ringOf(link: Element): { selector: string; colour: string } {
    const matching = focusRingRules().filter((r) => {
        // `:focus-visible` is only there when a key moved focus: stand in for it with the element that has it.
        const probe = r.selector.replace(/(^|[\s>+~])(:focus-visible)/g, '$1*').replace(/:focus-visible/g, '');
        try { return link.matches(probe); } catch { return false; }
    });
    expect(matching.length, 'a :focus-visible rule that reaches the link').toBeGreaterThan(0);
    let winner = matching[0];
    for (const r of matching) {
        const bySpecificity = stronger(specificity(r.selector), specificity(winner.selector));
        if (bySpecificity > 0 || (bySpecificity === 0 && r.order > winner.order)) winner = r;
    }
    return winner;
}

describe("a link in the member's own chat bubble: its focus ring shows on the bubble, in every look", () => {
    let link: HTMLAnchorElement;
    beforeEach(() => {
        document.body.innerHTML = '<div class="bp-bubble-mine"><span><a class="bp-chat-link" href="https://riverside.example">link</a></span></div>';
        link = document.querySelector('a')!;
    });
    afterEach(() => {
        document.documentElement.classList.remove('dark-theme');
        document.body.innerHTML = '';
    });

    it('takes the page\'s accent ring, 3:1 or more on the bubble\'s tint in Light, Classic and Dark', () => {
        for (const set of BRAND_SETS) {
            document.documentElement.classList.toggle('dark-theme', set !== 'light');
            expect(ringOf(link).colour, set).toBe('var(--bp-accent-fill)');
            const v = brandCssVariableMap(set);
            expect(contrastRatio(v['--bp-accent-fill'], v['--bp-bubble-tint']), set).toBeGreaterThanOrEqual(3);
        }
        // Can fail: the white ring the sage bubble had, on Light's tint.
        expect(contrastRatio('#ffffff', brandCssVariableMap('light')['--bp-bubble-tint'])).toBeLessThan(3);
    });

    it('a link anywhere else keeps the page\'s ring: the accent, which is the pale one in dark and the sage one in light', () => {
        document.body.innerHTML = '<div><a class="bp-chat-link" href="https://riverside.example">link</a></div>';
        link = document.querySelector('a')!;
        document.documentElement.classList.add('dark-theme');
        expect(ringOf(link).colour).toBe('var(--bp-accent-fill)');
        expect(brandCssVariableMap('dark')['--bp-accent-fill']).toBe('#c0ccc0');
        document.documentElement.classList.remove('dark-theme');
        expect(ringOf(link).colour).toBe('var(--bp-accent-fill)');
        expect(brandCssVariableMap('light')['--bp-accent-fill']).toBe('#647664');
    });
});
