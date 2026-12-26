// @vitest-environment jsdom
/**
 * What a screen reader hears on a bubble of mine (chat slice CH1, deciding review of #3500).
 *
 * The clock and the ticks are icons inside the bubble's words, and React Native drops an accessibility label on nested
 * text (its TextAttributes carry the role, not the label). So the state is said by the bubble's own label. The stand-ins
 * below model that: whatever sits inside a Text loses its label, and a bubble with no label of its own is read as the
 * words inside it. Rendered for real: the screens' row (ChatMessageRow), its bubble, fold and marks.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createContext, createElement, useContext, useEffect } from 'react';
import { cleanup, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('react-native', async () => {
    const R = await import('react');
    const InText = R.createContext(false);
    function Text({ children, accessibilityLabel, onTextLayout, numberOfLines }: any) {
        const nested = R.useContext(InText);
        // A message asked how it lays out answers: one line of the layout for every line of its words.
        R.useEffect(() => {
            if (onTextLayout) onTextLayout({ nativeEvent: { lines: String([children].flat(3).filter((c) => typeof c === 'string').join('')).split('\n').map(() => ({})) } });
        });
        return R.createElement('span', { 'aria-label': nested ? undefined : accessibilityLabel, 'data-lines': numberOfLines },
            R.createElement(InText.Provider, { value: true }, children));
    }
    const host = (tag: string) => function Host({ children, accessibilityLabel, testID }: any) {
        return R.createElement(tag, { 'aria-label': accessibilityLabel, 'data-testid': testID }, children);
    };
    return {
        View: host('div'), Text, Pressable: host('button'), StyleSheet: { create: (s: any) => s },
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
// An icon is a glyph from a font: it has no words to read.
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: () => null }));
vi.mock('../../app/ThemeContext', () => ({ useTheme: () => ({ colors: { chat: {}, text: {}, feedback: { danger: {} } } }) }));

import { ChatMessageRow } from '../../components/chat/ChatMessageRow';
import { ChatFoldProvider } from '../../components/chat/ChatFold';
import type { ChatMarkState } from '../../components/chat/ChatTick';
import type { ChatMessage, MessageActions } from '../chat-actions';

const line = (extra: Partial<ChatMessage> = {}): ChatMessage => ({ id: 'm1', senderId: 'me', text: 'See you Saturday', type: 'text', timestamp: '12:14', ...extra });

interface Drawn { item?: ChatMessage; mark?: ChatMarkState | null; isMe?: boolean; extra?: Record<string, unknown> }
/** The bubble as a screen reader has it: its own label, or else the words inside it. */
function heard({ item = line(), mark = null, isMe = true, extra = {} }: Drawn) {
    const { container } = render(createElement(ChatFoldProvider, null, createElement(ChatMessageRow, {
        item, isMe, mark, kind: 'dm', styles: {} as any, actions: {} as MessageActions, showActions: false, showEmojiPicker: false,
        pickerPosition: 'top', onPressBubble: () => { }, onReply: () => { }, onToggleEmojiPicker: () => { }, onEdit: () => { },
        onDelete: () => { }, onRemove: () => { }, onPickEmoji: () => { }, onPressUrl: () => { }, ...extra,
    })));
    // The bubble is the row's first button: the quote and the fold's button are inside it.
    const bubble = container.querySelector('button') ?? container.firstElementChild!;
    return { label: bubble.getAttribute('aria-label'), text: bubble.textContent ?? '' };
}

const photo = createElement('span', null);
const long = Array.from({ length: 20 }, (_, i) => `Line ${i + 1}`).join('\n');

describe('my bubble says its state', () => {
    afterEach(cleanup);

    it.each<[string, Drawn, string]>([
        ['a sent line', { mark: 'sent' }, 'See you Saturday. 12:14. Sent'],
        ['a read line', { mark: 'read' }, 'See you Saturday. 12:14. Read by recipient'],
        ['a line still going', { mark: 'sending' }, 'See you Saturday. 12:14. Sending…'],
        ['a line not delivered', { mark: 'failed' }, 'See you Saturday. 12:14. ! not delivered'],
        ['an edited line', { mark: 'read', item: line({ edited: true }) }, 'See you Saturday. edited · 12:14. Read by recipient'],
        ['a folded long line, whole', { mark: 'sent', item: line({ text: long }) }, `${long}. 12:14. Sent`],
        ['a photo on its own', { mark: 'read', item: line({ type: 'image', text: '' }), extra: { attachment: photo } }, 'Photo message. 12:14. Read by recipient'],
        ['a photo with a caption', { mark: 'sent', item: line({ type: 'image', text: 'The gate' }), extra: { attachment: photo } }, 'Photo message. The gate. 12:14. Sent'],
        ['a voice line', { mark: 'sent', item: line({ type: 'voice', text: '' }), extra: { attachment: photo } }, '🎤 Voice message. 12:14. Sent'],
        ["a group's line, its author's name and hint", { mark: 'sent', item: line({ authorHint: 'on a new key' }), extra: { kind: 'group', authorLabel: 'Sam' } },
            'Sam. on a new key. See you Saturday. 12:14. Sent'],
        ['a reply with a listing, a note and a reaction', {
            mark: 'read',
            item: line({ metadata: { reactions: [{ emoji: '👍', author: 'them' }] } }),
            extra: { quote: { author: 'Ben', text: 'Saturday?' }, aboutSaid: 'Offer. Fresh eggs. 6 Beans', noteSaid: 'Out of order' },
        }, 'Offer. Fresh eggs. 6 Beans. Replying to Ben. Show the message.. See you Saturday. 12:14. Read by recipient. Out of order. 1 reaction: 👍'],
    ])('%s', (_what, drawn, said) => {
        expect(heard(drawn).label).toBe(said);
    });

    it("a line with no mark keeps the platform's own reading: someone else's, an event chat's, a removed one", () => {
        for (const drawn of [{ isMe: false }, { item: line({ senderId: 'peer' }), isMe: false }, {}] as Drawn[]) {
            const { label, text } = heard(drawn);
            expect(label).toBeNull();
            expect(text).toContain('See you Saturday');
            cleanup();
        }
        const removed = heard({ mark: 'sent', item: line({ type: 'removed', text: '' }) });
        expect(removed.label).toBeNull();
    });

    it('can fail: the words inside the bubble never say the state, so only the label can', () => {
        for (const mark of ['sent', 'read', 'sending'] as const) {
            const { text } = heard({ mark });
            expect(text).not.toMatch(/Sent|Read by|Sending/);
            cleanup();
        }
    });
});

describe('the screens hand the bubble its mark and the words it cannot read', () => {
    const read = (file: string) => readFileSync(join(__dirname, '..', '..', file), 'utf8');

    it('the one-to-one screen', () => {
        const screen = read('app/chat/[id].tsx');
        for (const given of ['mark={mark}', 'aboutSaid={item.about ? chatAboutSaid(', 'noteSaid={item.integrityNote ? chatLineWords(']) expect(screen).toContain(given);
    });

    it("the group's", () => {
        expect(read('components/GroupChatView.tsx')).toContain('mark={mark}');
    });
});
