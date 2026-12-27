// @vitest-environment jsdom
/**
 * The web's polls wear the plum role in every look (DESIGN-looks-colour-roles slice S7; Marty, 27 Dec 2026), so a poll and an
 * event are two colours all through: the card, its typed-answers panel and the poll form in the composer. The class names are
 * compiled by the app's own Tailwind (a `/NN` on a `bp-` role compiles to nothing), and the words on each plum ground are
 * worked out per look from the library's values: 4.5:1 for words, 3:1 for marks. The phone's half is
 * apps/native/utils/__tests__/poll-plum-colours.test.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    BRAND_SETS, blendOver, brandColours, brandGreys, brandGrounds, contrastRatio, POLL_CHOSEN_ALPHA, type BrandSet, type RampStep,
} from '@beanpool/core/brand-colours';
import { PollCard } from './components/PollCard';

vi.mock('./lib/api', async () => ({
    ...(await vi.importActual('./lib/api')),
    votePoll: vi.fn(), closePoll: vi.fn(), myNodeRoleOnce: vi.fn(async () => null),
}));

const SRC = __dirname;
const read = (file: string) => fs.readFileSync(path.join(SRC, file), 'utf8');

/** The composer's poll form, and the two other places the composer paints a poll (its type button and Create). */
function composer(): string {
    const page = read('pages/MapPage.tsx');
    const from = page.indexOf(") : newPostType === 'poll' ? (");
    const to = page.indexOf('{pollPlacelessNote && (', from);
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    const painted = page.split('\n').filter((line) => /tName === 'event' \? '|\(newPostType === 'poll' \? 'bg-/.test(line));
    expect(painted).toHaveLength(2);
    // Those two lines paint the event beside the poll: only the poll's own branch is held here.
    const polls = [painted[0].slice(painted[0].lastIndexOf(" : '")), painted[1].slice(0, painted[1].indexOf("newPostType === 'event'"))];
    return [page.slice(from, to), ...polls].join('\n');
}

const SOURCES = (): Record<string, string> => ({
    'PollCard.tsx': read('components/PollCard.tsx'),
    'PollOtherAnswers.tsx': read('components/PollOtherAnswers.tsx'),
    'PollGridTile.tsx': read('components/PollGridTile.tsx'),
    'the composer': composer(),
});

const me: any = { publicKey: 'me', privateKey: 'p', callsign: 'Me' };
const poll = (extra: Record<string, unknown> = {}): any => ({
    id: 'poll_1', type: 'poll', category: 'community', title: 'What is missing?', description: '', authorPublicKey: 'maker', authorCallsign: 'Mo',
    createdAt: new Date().toISOString(), status: 'active', active: true, credits: 0, priceType: 'fixed', repeatable: false,
    pollOptions: [{ id: 'opt_1', text: 'Buses', votes: 3, percentage: 60 }, { id: 'opt_2', text: 'Bikes', votes: 2, percentage: 40 }], totalVotes: 5,
    pollClosesAt: new Date(Date.now() + 86_400_000).toISOString(), pollOpenVote: false, userVotedOptionId: 'opt_1', ...extra,
});

/** The colour one class name paints in one look, by what follows `text-`, `bg-` or `border-`; null where it is not a colour. */
function hexOf(set: BrandSet, name: string): string | null {
    const c = brandColours(set);
    const roles: Record<string, string> = {
        'bp-ink-poll': c.ink.poll, 'bp-poll-fill': c.poll.fill, 'bp-poll-hover': c.poll.hover, 'bp-poll-on': c.poll.on,
        'bp-chip-poll-tint': c.chip.poll.tint, 'text-primary': brandGreys(set).text.web.primary,
        'text-secondary': brandGreys(set).text.web.secondary, white: '#ffffff',
    };
    const step = /^nature-(\d+)$/.exec(name);
    return roles[name] ?? (step ? brandGrounds(set).web.ramp[step[1] as RampStep] : null);
}

/** The colour of one property (`text`, `bg`, `border`) an element's classes give in a look: `dark:` wins in the dark ones. */
function paint(set: BrandSet, classes: string, property: 'text' | 'bg' | 'border'): string | null {
    let plain: string | null = null;
    let dark: string | null = null;
    for (const cls of classes.split(/\s+/)) {
        const m = new RegExp(`^(dark:)?${property}-(.+)$`).exec(cls);
        const hex = m && hexOf(set, m[2]);
        if (!m || !hex) continue;
        if (m[1]) dark = hex;
        else plain = hex;
    }
    return set === 'light' ? plain : dark ?? plain;
}

function textInk(set: BrandSet, el: Element): string {
    for (let at: Element | null = el; at; at = at.parentElement) {
        const ink = paint(set, at.getAttribute('class') ?? '', 'text');
        if (ink) return ink;
    }
    throw new Error(`no ink for ${el.outerHTML}`);
}

/** The result bar's colour as it lands on the row: its fill, at the opacity its classes give in this look. */
function barOn(set: BrandSet, bar: Element, ground: string): string {
    const classes = bar.getAttribute('class')!;
    const fill = paint(set, classes, 'bg')!;
    const plain = /(?:^|\s)opacity-\[([\d.]+)\]/.exec(classes);
    const dark = /dark:opacity-\[([\d.]+)\]/.exec(classes);
    return blendOver(fill, Number((set === 'light' ? plain : dark ?? plain)?.[1] ?? 1), ground);
}

afterEach(cleanup);

describe('no purple or violet of its own in a web poll', () => {
    it.each(Object.keys(SOURCES()))('%s', (file) => {
        expect(SOURCES()[file].match(/[\w:-]*(?:purple|violet|fuchsia)-\d+(?:\/\d+)?/g) ?? []).toEqual([]);
    });
});

describe('the plum classes compile', () => {
    it('every bp poll class these files name is a rule in the CSS', async () => {
        const all = Object.values(SOURCES()).join('\n');
        const named = [...new Set(all.match(/[\w:[\]-]*-bp-(?:ink-poll|poll-[a-z]+|chip-poll-[a-z]+)(?:\/\d+)?/g))];
        expect(named.length).toBeGreaterThan(8);
        const config = (await import(/* @vite-ignore */ pathToFileURL(path.resolve(SRC, '../tailwind.config.js')).href)).default;
        const { css } = await postcss([tailwindcss({ ...config, content: [{ raw: all, extension: 'tsx' }] })] as never)
            .process('@tailwind utilities;', { from: undefined });
        const selectors = css.replace(/\\/g, '');
        expect(named.filter((cls) => !selectors.includes(`.${cls}`))).toEqual([]);
        for (const cls of ['opacity-[0.15]', 'dark:opacity-[0.45]']) expect(selectors).toContain(`.${cls}`);
    });
});

describe.each(BRAND_SETS)('the web poll card in %s', (set) => {
    const card = () => (set === 'light' ? '#ffffff' : brandGrounds(set).web.ramp['900']);

    it.each([['open', {}], ['closed', { status: 'completed' }]])('%s: your answer is plum, its words at 4.5 and its marks at 3', (_name, extra) => {
        render(<PollCard post={poll(extra)} identity={me} />);
        const c = brandColours(set);
        const [mine, other] = screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-pressed'));
        const bar = mine.querySelector('[role="progressbar"]')!;
        expect(paint(set, bar.getAttribute('class')!, 'bg')).toBe(c.poll.fill);
        const rowGround = paint(set, mine.getAttribute('class')!, 'bg')!;
        const chosen = barOn(set, bar, rowGround);
        expect(chosen).toBe(blendOver(c.poll.fill, POLL_CHOSEN_ALPHA[set === 'light' ? 'light' : 'dark'], rowGround));
        expect(barOn(set, other.querySelector('[role="progressbar"]')!, rowGround)).toBe(c.chip.poll.tint);

        let words = 0;
        for (const row of [mine, other]) {
            const under = barOn(set, row.querySelector('[role="progressbar"]')!, rowGround);
            const leaves = Array.from(row.querySelectorAll('span')).filter((s) => s.children.length === 0 && s.textContent?.trim());
            for (const leaf of leaves) {
                for (const ground of [under, rowGround]) {
                    words++;
                    expect(contrastRatio(textInk(set, leaf), ground), `${leaf.textContent} on ${ground}`).toBeGreaterThanOrEqual(4.5);
                }
            }
        }
        expect(words).toBe(12); // the answer, its share and its votes, on each row's bar and past it

        const disc = mine.querySelector('[aria-hidden="true"]')!;
        const classes = disc.getAttribute('class')!;
        expect([paint(set, classes, 'bg'), paint(set, classes, 'border'), textInk(set, disc)]).toEqual([c.poll.fill, c.ink.poll, c.poll.on]);
        expect(contrastRatio(c.poll.on, c.poll.fill)).toBeGreaterThanOrEqual(3);
        const outline = paint(set, mine.getAttribute('class')!, 'border')!;
        expect(outline).toBe(c.ink.poll);
        for (const ground of [rowGround, chosen]) {
            expect(contrastRatio(outline, ground)).toBeGreaterThanOrEqual(3);
            expect(contrastRatio(paint(set, classes, 'border')!, ground)).toBeGreaterThanOrEqual(3);
        }
    });

    it('the informal note, the voters and the answered line are the plum ink', () => {
        render(<PollCard post={poll({ pollOpenVote: true, pollVotes: [{ voterPubkey: 'me-and-more', voterCallsign: 'Mo', optionId: 'opt_1', createdAt: '' }] })} identity={me} informal />);
        const toggle = screen.getByRole('button', { name: /Show Voters/ });
        fireEvent.click(toggle);
        const choice = document.querySelector('#poll-voters-list span:last-child')!;
        for (const el of [screen.getByTestId('poll-informal-note'), toggle, choice]) {
            expect(textInk(set, el)).toBe(brandColours(set).ink.poll);
            expect(contrastRatio(textInk(set, el), card())).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('every plum ground a class names has its words at 4.5: buttons, the notice and the tick boxes', () => {
        const strings = Object.values(SOURCES()).join('\n').match(/"[^"\n]*bg-bp-(?:poll-fill|chip-poll-tint)[^"\n]*"|'[^'\n]*bg-bp-(?:poll-fill|chip-poll-tint)[^'\n]*'/g)!;
        let held = 0;
        for (const found of strings) {
            const classes = found.slice(1, -1);
            const ink = paint(set, classes, 'text');
            const ground = paint(set, classes, 'bg');
            if (!ink || !ground || /(?:^|\s)opacity-/.test(classes)) continue;
            held++;
            expect(contrastRatio(ink, ground), classes).toBeGreaterThanOrEqual(4.5);
        }
        expect(held).toBeGreaterThanOrEqual(6); // Send, the type button, the notice, the chosen length, two tick boxes, Create
    });
});
