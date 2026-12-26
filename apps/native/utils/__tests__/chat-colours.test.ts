// @vitest-environment jsdom
/**
 * The chat's ticks and times on the phone (chat slice CH1, DESIGN-chat-whatsapp §6; Marty, 27 Dec 2026).
 *
 * 1. The four marks are icons in the library's `bubble.meta` and `bubble.read`, rendered for real in every look
 *    (react-dom in jsdom, React Native's Text and the icons as plain tags).
 * 2. No colour of its own in a chat: a bubble, its time and its ticks name the theme's tokens, never a hex, an rgba, a named
 *    colour or a `palette` step typed into the file. The web's half is apps/pwa/src/chatColours.test.ts.
 * 3. Times and marks are 11 sp or more, and the icons grow with the member's text size.
 * 4. My bubble has the edge the other person's has, and a reply's quote reads at 4.5:1 in both bubbles.
 *
 * What a screen reader hears for each mark is chat-bubble-label.test.ts.
 * That `bubble.meta` and `bubble.read` reach 4.5:1 on the bubble in every look is core's brand-colours test.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BRAND_SETS, brandColours, contrastRatio, type BrandSet } from '@beanpool/core';
import { COLOUR_SETS } from '../../constants/colors';

const look = vi.hoisted(() => ({ set: 'light' as string }));
vi.mock('react-native', () => ({ Text: ({ children }: any) => createElement('span', null, children) }));
vi.mock('@expo/vector-icons', () => ({
    MaterialCommunityIcons: ({ name, size, color, testID, allowFontScaling }: any) =>
        createElement('i', { 'data-testid': testID, 'data-name': name, 'data-size': size, 'data-color': color, 'data-scales': String(allowFontScaling === true) }),
}));
vi.mock('../../app/ThemeContext', () => ({ useTheme: () => ({ colors: COLOUR_SETS[look.set as BrandSet] }) }));

import { ChatTick } from '../../components/chat/ChatTick';

describe('the tick marks', () => {
    afterEach(cleanup);

    it.each(BRAND_SETS.map((set) => [set]))('in %s: a clock and one tick in `meta`, two ticks in `read`, growing with the text', (set) => {
        look.set = set;
        const { meta, read } = brandColours(set).bubble;
        const drawn = (['sending', 'sent', 'read'] as const).map((state) => {
            const icon = render(createElement(ChatTick, { state })).container.querySelector('i')!;
            const out = [icon.getAttribute('data-name'), icon.getAttribute('data-color'), icon.getAttribute('data-scales'), Number(icon.getAttribute('data-size')) >= 11];
            cleanup();
            return out;
        });
        expect(drawn).toEqual([
            ['clock-outline', meta, 'true', true],
            ['check', meta, 'true', true],
            ['check-all', read, 'true', true],
        ]);
    });
});

const read = (file: string) => readFileSync(join(__dirname, '..', '..', file), 'utf8');
/** The code without its comments, where a PR number (#2540) reads as a colour. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{(,])\/\/[^\n]*/g, '$1');
const RAW = /(?<![\w&])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|\b(?:rgba?|hsla?)\(\s*\d|['"](?:white|black)['"]|\bpalette\.\w+/g;
const rawIn = (text: string) => code(text).match(RAW) ?? [];

/** The files that draw a bubble, its time, its marks or what sits in it, held whole. */
const WHOLE_FILES = [
    'components/chat/ChatTick.tsx', 'components/chat/NotDeliveredMark.tsx', 'components/chat/NotSeenLine.tsx',
    'components/chat/ChatBubble.tsx', 'components/chat/ChatMessageRow.tsx', 'components/chat/ChatFold.tsx',
    'components/chat/ChatAbout.tsx', 'components/chat/VoiceBubble.tsx', 'components/chat/ChatPhoto.tsx',
    'components/chat/DmChatImage.tsx', 'app/guest-chat/[id].tsx', 'app/outside-chat/[id].tsx',
];

/** A stretch of a screen that draws more than bubbles: from one line of it to another. */
function stretch(file: string, from: string, to: string): string {
    const text = read(file);
    const a = text.indexOf(from);
    const b = text.indexOf(to, a);
    expect(a, `${file}: ${from}`).toBeGreaterThan(0);
    expect(b, `${file}: ${to}`).toBeGreaterThan(a);
    return text.slice(a, b);
}

describe('no raw colour in a chat bubble, its time or its ticks', () => {
    it.each(WHOLE_FILES)('%s', (file) => {
        expect(rawIn(read(file))).toEqual([]);
    });

    it("the DM's and the group's message rows", () => {
        expect(rawIn(stretch('app/chat/[id].tsx', 'const renderMessage = (item: any) => {', 'const menuItems: ChatMenuItem[]'))).toEqual([]);
        expect(rawIn(stretch('components/GroupChatView.tsx', 'const mark: ChatMarkState', '<ChatMessageRow'))).toEqual([]);
    });

    it("the chat style table's bubble, time, quote and fold styles", () => {
        const lines = read('components/chat/styles.ts').split('\n').filter((l) => /^\s*(message\w*|link\w+|fold\w+|quote\w*|systemTimestamp)\s*:/.test(l));
        expect(lines.length).toBeGreaterThan(20);
        expect(rawIn(lines.join('\n'))).toEqual([]);
    });

    it('can fail: the cyan read tick and the see-through inks this slice took out, and a comment is not one', () => {
        expect(rawIn('color={item.readByPeer ? palette.cyan200 : colors.chat.tickUnread}')).toEqual(['palette.cyan200']);
        expect(rawIn("color: 'rgba(255, 255, 255, 0.55)' }, { color: '#ef4444' }")).toEqual(['rgba(2', '#ef4444']);
        expect(rawIn('// review of #2540\n/* #2990 */ const a = 1;')).toEqual([]);
    });
});

describe('times and marks are 11 sp or more', () => {
    it('the time, a system line\'s time and "! not delivered"', () => {
        const styles = read('components/chat/styles.ts');
        for (const name of ['messageTime', 'systemTimestamp']) {
            expect(Number(styles.match(new RegExp(`^\\s*${name}: \\{ fontSize: (\\d+)`, 'm'))?.[1]), name).toBeGreaterThanOrEqual(11);
        }
        expect(Number(read('components/chat/NotDeliveredMark.tsx').match(/fontSize: (\d+)/)?.[1])).toBeGreaterThanOrEqual(11);
    });

    it('no screen sets one smaller over the style', () => {
        for (const file of ['components/chat/ChatBubble.tsx', 'components/GroupChatView.tsx', 'app/chat/[id].tsx']) {
            const small = read(file).split('\n').filter((l) => /chat\.messageTime|styles\.messageTime|chat\.systemTimestamp/.test(l) && /fontSize:\s*(?:[0-9]|10)\b/.test(l));
            expect(small, file).toEqual([]);
        }
    });
});

describe('my bubble is edged as the other person\'s is', () => {
    // The tint is the picked one; alone it is 1.00 to 1.19:1 on the wallpaper or the plain card (deciding review of #3500).
    it.each(['components/chat/styles.ts', 'app/guest-chat/[id].tsx', 'app/outside-chat/[id].tsx'])('%s', (file) => {
        const mine = read(file).split('\n').filter((l) => /backgroundColor: colors\.chat\.messageMeBg/.test(l));
        expect(mine).toHaveLength(1);
        expect(mine[0]).toContain('borderWidth: 1, borderColor: colors.border.default');
    });
});

/** A `#rrggbb` or `rgba()` ink or ground, at `alpha`, laid over an opaque ground. */
function over(top: string, under: string, alpha = 1): string {
    const parts = (c: string) => (c.startsWith('#') ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(1) : c.match(/[\d.]+/g)!.map(Number));
    const [t, u] = [parts(top), parts(under)];
    const a = (t[3] ?? 1) * alpha;
    return `#${[0, 1, 2].map((i) => Math.round(t[i] * a + u[i] * (1 - a)).toString(16).padStart(2, '0')).join('')}`;
}

describe("a reply's quote reads at 4.5:1 or more, the name and the words, in both bubbles", () => {
    const styles = read('components/chat/styles.ts');
    /** The opacity a style of the table sets, or 1. */
    const opacityOf = (name: string) => Number(styles.match(new RegExp(`^\\s*${name}: \\{[^\n]*opacity: ([\\d.]+)`, 'm'))?.[1] ?? 1);

    it.each(BRAND_SETS.map((set) => [set]))('in %s', (set) => {
        const c = COLOUR_SETS[set as BrandSet];
        const mine = over(c.chat.quoteMeBg, c.chat.messageMeBg);
        const theirs = over(c.chat.quoteOtherBg, c.chat.messageOtherBg);
        const pairs: [string, string, string, string][] = [
            ['my quote, the name', c.chat.messageTextMe, mine, 'quoteAuthorMe'],
            ['my quote, the words', c.chat.quoteTextMe, mine, 'quoteTextMe'],
            ['their quote, the name', c.accent.primary, theirs, 'quoteAuthorOther'],
            ['their quote, the words', c.text.secondary, theirs, 'quoteTextOther'],
        ];
        for (const [what, ink, ground, style] of pairs) expect(contrastRatio(over(ink, ground, opacityOf(style)), ground), what).toBeGreaterThanOrEqual(4.5);
    });
});
