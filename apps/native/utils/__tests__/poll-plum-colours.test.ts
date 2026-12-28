// @vitest-environment jsdom
/**
 * The phone's polls wear the plum role in every look (DESIGN-looks-colour-roles slice S7; Marty, 27 Dec 2026), so a poll and an
 * event are two colours all through. The card, its typed-answers panel and the New poll form are drawn here with each look's
 * real colour tree (react-dom, React Native stood in for, styles kept on the element), and every word that sits on a plum
 * ground is worked out against it from those colours: 4.5:1 for words, 3:1 for marks. The web's half is
 * apps/pwa/src/pollColours.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BRAND_SETS, blendOver, brandColours, brandScheme, contrastRatio, POLL_CHOSEN_ALPHA, rgbaOf, type BrandSet } from '@beanpool/core';
import { COLOUR_SETS } from '../../constants/colors';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const look = vi.hoisted(() => ({ set: 'light' as string }));
vi.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: ({ children }: any) => children }));
vi.mock('../../components/useKeepCaretVisible', () => ({ useKeepCaretVisible: () => ({ scrollRef: { current: null }, scrollProps: {} }) }));
vi.mock('react-native', () => {
    const flat = (style: unknown): Record<string, unknown> =>
        Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : (style && typeof style === 'object' ? style as Record<string, unknown> : {});
    const el = (tag: string, kind: string) => ({ children, testID, accessibilityLabel, onPress, style }: any) =>
        createElement(tag, {
            'data-kind': kind, 'data-testid': testID, 'aria-label': accessibilityLabel, onClick: onPress,
            'data-style': JSON.stringify(flat(typeof style === 'function' ? style({ pressed: false }) : style)),
        }, children as ReactNode);
    return {
        View: el('div', 'view'), Text: el('span', 'text'), Pressable: el('button', 'view'), ScrollView: el('div', 'view'),
        ActivityIndicator: ({ color }: any) => createElement('i', { 'data-kind': 'spinner', 'data-color': color }),
        Modal: ({ visible, children }: any) => (visible ? createElement('div', null, children) : null),
        KeyboardAvoidingView: el('div', 'view'), Platform: { OS: 'android' }, useWindowDimensions: () => ({ width: 320, height: 640, scale: 2, fontScale: 1.3 }),
        TextInput: ({ testID, value, onChangeText, placeholder }: any) =>
            createElement('input', { 'data-testid': testID, value: value ?? '', placeholder, onChange: (e: any) => onChangeText?.(e.target.value) }),
        Alert: { alert: vi.fn() }, StyleSheet: { create: <T,>(s: T) => s },
    };
});
vi.mock('../../app/ThemeContext', () => {
    const theme = () => ({ colors: COLOUR_SETS[look.set as BrandSet], theme: look.set === 'light' ? 'light' : 'dark' });
    return { useTheme: theme, useStyles: (make: (t: unknown) => unknown) => make(theme()) };
});
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => null }));
vi.mock('../../components/showcase/LocalCommunityMark', () => ({ LocalCommunityMark: () => null }));
vi.mock('../db', () => ({
    // The poll form asks for the member's groups (Who sees it): none here, so no row.
    fetchGroups: async () => [],
    getPollNextStart: async () => null,
    isOwnerOrAdminHere: async () => false,
    votePoll: vi.fn(() => new Promise(() => {})), closePoll: vi.fn(), isOwnerHere: vi.fn(async () => false), createPost: vi.fn(),
    getPollOtherAnswers: vi.fn(async () => ({ state: 'open', canRemove: false, answers: [{ id: 'a', words: 'A Sunday bus', reported: false }] })),
    reportPollOtherAnswer: vi.fn(), removePollOtherAnswer: vi.fn(),
}));
vi.mock('../node-profile', () => ({ INFORMAL_POLL_NOTE: 'An informal poll; it decides nothing' }));
vi.mock('../use-node-profile', () => ({ useNodeProfile: () => ({ features: { pollOther: true } }) }));
vi.mock('../member-area', () => ({ nearbyListingsOn: () => false, useMyArea: () => null }));
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: { publicKey: 'me' } }) }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0 }) }));
vi.mock('../modal-safe-area', () => ({ pageSheetTopInset: () => 0 }));

import { PollCard } from '../../components/PollCard';
import { NewPollModal } from '../../components/NewPollModal';

let host: HTMLDivElement;
let root: Root;
const mount = async (el: unknown) => { await act(async () => { root.render(el as never); }); };
const click = async (el: Element | null | undefined) => { await act(async () => { (el as HTMLElement).click(); }); };
const q = (id: string) => host.querySelector(`[data-testid="${id}"]`);
const button = (label: RegExp) => Array.from(host.querySelectorAll('button')).find(b => label.test(b.getAttribute('aria-label') ?? b.textContent ?? ''));
const style = (el: Element | null): any => JSON.parse(el?.getAttribute('data-style') ?? '{}');

const poll = (extra: Record<string, unknown> = {}) => ({
    id: 'poll_1', type: 'poll', title: 'What is missing?', author_pubkey: 'me', author_callsign: 'Mo', status: 'active',
    poll_closes_at: new Date(Date.now() + 86_400_000).toISOString(), poll_open_vote: 1, totalVotes: 5, userVotedOptionId: 'opt_1',
    pollVotes: [{ voterPubkey: 'me', voterCallsign: 'Mo', optionId: 'opt_1', createdAt: '' }],
    pollOptions: [{ id: 'opt_1', text: 'Buses', votes: 3, percentage: 60 }, { id: 'opt_other_ab', text: 'Other', other: true, votes: 2, percentage: 40 }], ...extra,
});

/** `#rrggbb` or `rgba(r, g, b, a)` over an opaque ground. */
function over(colour: string, ground: string): string {
    const m = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(colour);
    if (!m) return colour;
    const hex = `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
    return blendOver(hex, Number(m[4]), ground);
}

/** The plum grounds of one look: the tint, the fill, and your answer's bar over the card or the sunken row. */
function plumGrounds(set: BrandSet): string[] {
    const c = COLOUR_SETS[set];
    return [c.pollCard.tint, c.pollCard.fill, over(c.pollCard.chosenTint, c.surface.card), over(c.pollCard.chosenTint, c.surface.subtle)];
}

interface Seen { words: string; ink: string; ground: string }
/**
 * Every word drawn, with each ground behind it: its own and its ancestors' backgrounds, and a result bar lying under it (an
 * absolute sibling of what holds it). A see-through row (`opacity`) fades words and ground alike towards the card.
 */
function wordsOnGrounds(set: BrandSet): Seen[] {
    const card = COLOUR_SETS[set].surface.card;
    const out: Seen[] = [];
    const walk = (el: Element, grounds: string[], ink: string | undefined, opacity: number) => {
        const s = style(el);
        if (s.backgroundColor) grounds = grounds.map((g) => over(s.backgroundColor, g));
        const bar = Array.from(el.children).find((child) => style(child).position === 'absolute' && style(child).backgroundColor);
        if (bar) grounds = [...grounds, ...grounds.map((g) => over(style(bar).backgroundColor, g))];
        ink = s.color ?? ink;
        opacity *= s.opacity ?? 1;
        const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
        if (el.getAttribute('data-kind') === 'text' && own && ink) {
            for (const ground of grounds) out.push({ words: own, ink: blendOver(ink, opacity, card), ground: blendOver(ground, opacity, card) });
        }
        for (const child of Array.from(el.children)) walk(child, grounds, ink, opacity);
    };
    walk(host, [card], undefined, 1);
    return out;
}

/** The words that sit on plum and do not reach 4.5, and how many sit on plum at all. */
function onPlum(set: BrandSet, seen: Seen[]) {
    const grounds = plumGrounds(set);
    const plum = seen.filter((w) => grounds.includes(w.ground));
    return { count: plum.length, faint: plum.filter((w) => contrastRatio(w.ink, w.ground) < 4.5).map((w) => `${w.words} ${w.ink} on ${w.ground} ${contrastRatio(w.ink, w.ground).toFixed(2)}`) };
}

beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); look.set = 'light'; });

describe.each(BRAND_SETS.map((set) => [set]))('polls in %s', (set) => {
    const library = () => brandColours(set);

    it('the poll tokens are the plum role, never the event violet', () => {
        const scheme = brandScheme(set);
        expect(COLOUR_SETS[set].pollCard).toEqual({
            ink: library().ink.poll,
            tint: library().chip.poll.tint,
            chosenTint: rgbaOf(library().poll.fill, POLL_CHOSEN_ALPHA[scheme]),
            border: scheme === 'light' ? library().chip.poll.tint : library().poll.fill,
            fill: library().poll.fill,
            on: library().poll.on,
        });
        expect(COLOUR_SETS[set].pollCard.ink).not.toBe(library().ink.event);
    });

    it('your answer: plum bar, outline and ✓, with every word on them at 4.5 and the marks at 3', async () => {
        look.set = set;
        await mount(createElement(PollCard, { post: poll(), currentPubkey: 'me' }));
        const row = button(/^Buses/)!;
        const bar = row.firstElementChild!;
        const tick = Array.from(row.querySelectorAll('span')).find((s) => s.textContent === '✓')!;
        const disc = tick.parentElement!;
        const { poll: plum, ink } = library();
        expect(style(bar).backgroundColor).toBe(rgbaOf(plum.fill, POLL_CHOSEN_ALPHA[brandScheme(set)]));
        expect(style(button(/^Other/)!.firstElementChild).backgroundColor).toBe(library().chip.poll.tint);
        expect([style(row).borderColor, style(disc).borderColor, style(disc).backgroundColor, style(tick).color])
            .toEqual([ink.poll, ink.poll, plum.fill, plum.on]);
        const rowGround = style(row).backgroundColor;
        for (const ground of [rowGround, over(style(bar).backgroundColor, rowGround), COLOUR_SETS[set].surface.card]) {
            expect(contrastRatio(style(row).borderColor, ground), `outline on ${ground}`).toBeGreaterThanOrEqual(3);
            expect(contrastRatio(style(disc).borderColor, ground), `the ✓'s disc on ${ground}`).toBeGreaterThanOrEqual(3);
        }
        await click(button(/^View voters/));
        const { count, faint } = onPlum(set, wordsOnGrounds(set));
        expect(faint).toEqual([]);
        expect(count).toBeGreaterThanOrEqual(5); // the chosen answer, its share and votes, the ✓, the other bar's words
    });

    it('a closed poll fades nothing: its words on your answer still read', async () => {
        look.set = set;
        await mount(createElement(PollCard, { post: poll({ status: 'completed' }), currentPubkey: 'me' }));
        const { count, faint } = onPlum(set, wordsOnGrounds(set));
        expect(faint).toEqual([]);
        expect(count).toBeGreaterThanOrEqual(5);
    });

    it('Other: Send is white on plum, and the panel of words is plum too', async () => {
        look.set = set;
        await mount(createElement(PollCard, { post: poll({ userVotedOptionId: undefined }), currentPubkey: 'me' }));
        await click(button(/^Other/));
        const box = q('poll-other-words') as HTMLInputElement;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'A Sunday bus');
            box.dispatchEvent(new Event('input', { bubbles: true }));
        });
        const send = q('poll-other-send')!;
        expect([style(send).backgroundColor, style(send.firstElementChild).color]).toEqual([library().poll.fill, library().poll.on]);
        expect(style(q('poll-other-box')).borderColor).toBe(COLOUR_SETS[set].pollCard.border);
        const toggle = q('poll-other-answers')!.querySelector('button span')!;
        expect(style(toggle).color).toBe(library().ink.poll);
        expect(contrastRatio(style(toggle).color, COLOUR_SETS[set].surface.card)).toBeGreaterThanOrEqual(4.5);
        expect(onPlum(set, wordsOnGrounds(set)).faint).toEqual([]);
        await click(send); // the vote never answers: the spinner stays on the answer it was sent to
        expect(host.querySelector('[data-kind="spinner"]')!.getAttribute('data-color')).toBe(library().ink.poll);
    });

    it('New poll: the note, Create, the chosen length and a ticked box are plum, every word on them at 4.5', async () => {
        look.set = set;
        await mount(createElement(NewPollModal, { visible: true, onClose: () => {} }));
        await click(q('poll-open-vote'));
        const create = button(/^Create poll/)!;
        const chosen = button(/^7 Days duration, selected/)!;
        const ticked = q('poll-open-vote')!;
        const { poll: plum, ink, chip } = library();
        expect([style(create).backgroundColor, style(create.firstElementChild).color]).toEqual([plum.fill, plum.on]);
        for (const el of [chosen, ticked]) {
            expect([style(el).borderColor, style(el).backgroundColor]).toEqual([ink.poll, chip.poll.tint]);
            for (const ground of [chip.poll.tint, COLOUR_SETS[set].surface.app]) expect(contrastRatio(style(el).borderColor, ground)).toBeGreaterThanOrEqual(3);
        }
        const { count, faint } = onPlum(set, wordsOnGrounds(set));
        expect(faint).toEqual([]);
        expect(count).toBeGreaterThanOrEqual(6); // Create, the note's two, the length, the tick box, its title and hint
    });
});

describe('no violet of its own in a phone poll', () => {
    it.each(['PollCard', 'NewPollModal', 'PollOtherAnswers', 'PollGridTile'])('%s.tsx', (name) => {
        const code = readFileSync(join(__dirname, '..', '..', 'components', `${name}.tsx`), 'utf8');
        expect(code).not.toMatch(/violet|purple|#7c3aed|#6d28d9|#8b5cf6|ink\.event|tile\.event|colors\.event/);
    });
});
