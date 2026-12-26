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

    it("an event chat's time is the muted ink, not a ramp step that fails on white", () => {
        const line = read('components/EventChat.tsx').split('\n').find((l) => l.includes('formatTime(m.timestamp)'))!;
        expect(line).toContain('text-[color:var(--text-muted)]');
        expect(line).not.toMatch(/text-nature-\d/);
    });

    it('can fail: each of the colours this slice took out, and a comment is not one', () => {
        expect(rawIn("color: readByPeer ? '#38bdf8' : 'rgba(255, 255, 255, 0.6)'")).toEqual(['#38bdf8', 'rgba(2']);
        expect(rawIn("color: isMe ? '#fff' : 'white'")).toEqual(['#fff', "'white'"]);
        expect(rawIn('className="text-cyan-200"')).toEqual(['text-cyan-200']);
        expect(rawIn('// review of #3285\n/* #2990 */ const a = 1; &#9719;')).toEqual([]);
    });
});
