/**
 * No colour of its own in a chat (chat slice CH1, DESIGN-chat-whatsapp §6.7): a bubble, its time and its ticks name the
 * central library's roles (CSS variables), never a hex, an rgba, a named colour or a Tailwind hue typed into the file.
 *
 * The files that are only bubble and ticks are held whole. MessagesPage.tsx is held over its thread alone: its list and its
 * header belong to other slices. The phone's half is apps/native/utils/__tests__/chat-colours.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BRAND_SETS, brandColours, brandGrounds, contrastRatio, type RampStep } from '@beanpool/core/brand-colours';

const read = (file: string) => readFileSync(resolve(__dirname, file), 'utf8');

/** The code without its comments, where a PR number (#3285) reads as a colour. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{(,])\/\/[^\n]*/g, '$1');

const RAW = /(?<![\w&])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|\b(?:rgba?|hsla?)\(\s*\d|['"](?:white|black)['"]|\b(?:text|bg|border)-(?:white|black|(?:cyan|sky|blue|emerald|red|rose|amber|violet)-\d+)\b/g;

const rawIn = (text: string) => code(text).match(RAW) ?? [];

const WHOLE_FILES = [
    'components/ChatTick.tsx', 'components/ChatAbout.tsx', 'components/ChatImageBubble.tsx', 'components/ChatLinkedText.tsx',
    'components/FoldedChatText.tsx', 'components/VoiceBubble.tsx', 'components/GuestChats.tsx', 'components/OutsideChats.tsx',
    'lib/systemLineColours.ts',
];

/** The stretches of MessagesPage.tsx that draw a line of a thread: the reply quote, and everything inside the message log. */
function threadOfMessagesPage(): string[] {
    const page = read('pages/MessagesPage.tsx');
    const slice = (from: string, to: string) => {
        const a = page.indexOf(from);
        const b = page.indexOf(to, a);
        expect(a, from).toBeGreaterThan(0);
        expect(b, to).toBeGreaterThan(a);
        return page.slice(a, b);
    };
    return [
        slice('function replyQuote(', 'function getConversationTitle('),
        slice('const isMe = groupLine ? groupLine.mine', '{/* Edit Preview */}'),
    ];
}

describe('no raw colour in a chat bubble, its time or its ticks', () => {
    it.each(WHOLE_FILES)('%s', (file) => {
        expect(rawIn(read(file))).toEqual([]);
    });

    it("MessagesPage.tsx's thread: the reply quote, the bubble, its marks and its words", () => {
        for (const part of threadOfMessagesPage()) expect(rawIn(part)).toEqual([]);
    });

    // An event chat has no bubble: its time sits on the page itself, where Light's muted ink (nature-600) is 4.43.
    it("an event chat's time reads at 4.5 or more on the page and the doodle, in every look", () => {
        const line = read('components/EventChat.tsx').split('\n').find((l) => l.includes('formatTime(m.timestamp)'))!;
        const steps = line.match(/text-nature-(\d+) dark:text-nature-(\d+)/)!;
        expect(steps, line).toBeTruthy();
        for (const set of BRAND_SETS) {
            const g = brandGrounds(set);
            const ink = g.web.ramp[(set === 'light' ? steps[1] : steps[2]) as RampStep];
            for (const ground of [g.web.page, g.doodle.ground]) expect(contrastRatio(ink, ground), `${set} ${ground}`).toBeGreaterThanOrEqual(4.5);
        }
        // Can fail: the step it was, on Light's page.
        expect(contrastRatio(brandGrounds('light').web.ramp['400'], brandGrounds('light').web.page)).toBeLessThan(4.5);
    });

    it('can fail: each of the colours this slice took out, and a comment is not one', () => {
        expect(rawIn("color: readByPeer ? '#38bdf8' : 'rgba(255, 255, 255, 0.6)'")).toEqual(['#38bdf8', 'rgba(2']);
        expect(rawIn("color: isMe ? '#fff' : 'white'")).toEqual(['#fff', "'white'"]);
        expect(rawIn('className="text-cyan-200"')).toEqual(['text-cyan-200']);
        expect(rawIn('// review of #3285\n/* #2990 */ const a = 1; &#9719;')).toEqual([]);
    });
});

/** From one line of MessagesPage.tsx to another. */
function ofPage(from: string, to: string): string {
    const page = read('pages/MessagesPage.tsx');
    const a = page.indexOf(from);
    expect(a, from).toBeGreaterThan(0);
    return page.slice(a, page.indexOf(to, a));
}

describe("a reply's quote reads at 4.5:1 or more, the name and the words, in both bubbles", () => {
    const quote = ofPage('function replyQuote(', 'function getConversationTitle(');

    // An opacity on the quote took the name to 3.49 in Light and 4.36 in Dark (deciding review of #3500).
    it('is drawn at full ink, on the card in my bubble and the sunken ground in theirs', () => {
        expect(code(quote)).not.toMatch(/opacity/);
        for (const role of ["'var(--bp-bubble-ink)' : 'var(--bp-accent-fill)'", "'var(--bg-card)' : 'var(--bg-secondary)'"]) expect(quote).toContain(role);
    });

    it.each(BRAND_SETS.map((set) => [set]))('in %s', (set) => {
        const { bubble, accent } = brandColours(set);
        const { web } = brandGrounds(set);
        // --text-primary (index.css): the deepest grey in Light, the oat heading ink in the dark looks.
        const body = set === 'light' ? web.ramp['950'] : '#f6f4f0';
        const pairs: [string, string, string][] = [
            ['my quote', bubble.ink, web.card],
            ['their quote, the name', accent.fill, web.sunken],
            ['their quote, the words', body, web.sunken],
        ];
        for (const [what, ink, ground] of pairs) expect(contrastRatio(ink, ground), what).toBeGreaterThanOrEqual(4.5);
    });
});

describe("my bubble is edged as the other person's is", () => {
    // The tint is the picked one; alone it is 1.06 to 1.19:1 on the page (deciding review of #3500). Every file that
    // draws my bubble: a sent line and one still going, a guest chat, a chat with another community.
    it('every ground of the bubble\'s tint has a border in the page\'s border colour', () => {
        const drawn = ['pages/MessagesPage.tsx', 'components/GuestChats.tsx', 'components/OutsideChats.tsx'].flatMap((file) => {
            const lines = read(file).split('\n');
            return lines.flatMap((l, i) => (/background: .*'var\(--bp-bubble-tint\)'/.test(l) ? [`${file}: ${lines.slice(i, i + 9).find((b) => /^\s*border: /.test(b))?.trim()}`] : []));
        });
        expect(drawn).toHaveLength(4);
        for (const one of drawn) expect(one).toMatch(/border: (failed \? '1px solid var\(--bp-ink-danger\)' : )?'1px solid var\(--border-primary\)',$/);
    });
});
