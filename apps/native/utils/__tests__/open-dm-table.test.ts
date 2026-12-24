// @vitest-environment jsdom
/**
 * Sweep S9 (23 Dec 2026): a tap that opens a chat with one person shows it is busy, opens one chat, and says why when it
 * can't (utils/open-dm). Before, Message on a friend and the four on a listing (its quiet row, a held deal, an offer's row,
 * a deal row) asked with nothing shown: a second tap stacked the same chat twice, and offline the alert read the raw
 * request error. The table walks each answer the community can give; the pin below keeps every Message tap on those two
 * screens on the hook.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const alerts = vi.hoisted(() => ({ said: [] as Array<[string, string]> }));
vi.mock('../keyboard-alert', () => ({ Alert: { alert: (title: string, message: string) => { alerts.said.push([title, message]); } } }));

import { openDmFailedWords, useOpenDm, type ChatAnswer } from '../open-dm';
import { signedRequestWords } from '../../components/signed-request-lines';

type Hook = ReturnType<typeof useOpenDm>;
let root: Root | null = null;
let hook: Hook;
function Probe() {
    const h = useOpenDm();
    useEffect(() => { hook = h; });
    hook = h;
    return null;
}
beforeEach(async () => {
    alerts.said = [];
    root = createRoot(document.createElement('div'));
    await act(async () => { root!.render(createElement(Probe) as any); });
});
afterEach(async () => { await act(async () => { root?.unmount(); }); root = null; });

const CONNECT = 'Connect to your community to start a chat.';
const NOT_OPENED = 'The chat could not be opened.';
const refuse = (message: string) => Object.assign(new Error(message), { status: 403 });

type Case = { name: string; answer: () => Promise<ChatAnswer>; opens: string | null; says: string | null };
const CASES: Case[] = [
    { name: 'the community gives the chat: it opens, nothing said', answer: async () => ({ id: 42 }), opens: '42', says: null },
    { name: 'a chat id as text', answer: async () => ({ id: 'conv-7' }), opens: 'conv-7', says: null },
    { name: 'no chat in the answer: said, nothing opens', answer: async () => null, opens: null, says: NOT_OPENED },
    { name: 'an answer without an id', answer: async () => ({}), opens: null, says: NOT_OPENED },
    { name: 'offline (the phone\'s fetch)', answer: async () => { throw new TypeError('Network request failed'); }, opens: null, says: CONNECT },
    { name: 'offline (failed to fetch)', answer: async () => { throw new Error('Failed to fetch'); }, opens: null, says: CONNECT },
    { name: 'a timeout', answer: async () => { throw new Error('Request timeout after 12s'); }, opens: null, says: CONNECT },
    { name: 'off-grid', answer: async () => { throw new Error('Off-grid: no community reachable'); }, opens: null, says: CONNECT },
    { name: 'an error with no words', answer: async () => { throw new Error(''); }, opens: null, says: CONNECT },
    { name: 'something thrown that is not an error', answer: async () => { throw 'boom'; }, opens: null, says: CONNECT },
    { name: 'the community says no: its words, as every signed request says them', answer: async () => { throw refuse('You have blocked this member'); }, opens: null, says: signedRequestWords('You have blocked this member') },
];

describe('useOpenDm: each answer is opened or said, never nothing (S9)', () => {
    it.each(CASES)('$name', async (c) => {
        const opened: string[] = [];
        await act(async () => { await hook.openDm('k', c.answer, (id) => opened.push(id)); });
        expect(opened).toEqual(c.opens ? [c.opens] : []);
        expect(alerts.said).toEqual(c.says ? [['Error', c.says]] : []);
        expect(hook.openingKey).toBeNull();
    });

    it('a second tap while the first waits asks nothing; the waiting button is named until it opens', async () => {
        let give: (v: ChatAnswer) => void = () => {};
        const ask = vi.fn(() => new Promise<ChatAnswer>((resolve) => { give = resolve; }));
        const opened: string[] = [];
        let first!: Promise<boolean>;
        let second!: Promise<boolean>;
        await act(async () => {
            first = hook.openDm('friend-a', ask, (id) => opened.push(id));
            second = hook.openDm('friend-b', ask, (id) => opened.push(id));
        });
        expect(ask).toHaveBeenCalledTimes(1);
        expect(hook.openingKey).toBe('friend-a');
        expect(await second).toBe(false);
        await act(async () => { give({ id: 9 }); await first; });
        expect(opened).toEqual(['9']);
        expect(hook.openingKey).toBeNull();
    });

    it('openDmFailedWords: the offline sentence for anything without the community\'s own words', () => {
        expect(openDmFailedWords(null)).toBe(CONNECT);
        expect(openDmFailedWords({ message: 42 })).toBe(CONNECT);
        expect(openDmFailedWords(new Error('fetch failed'))).toBe(CONNECT);
        expect(openDmFailedWords(new Error('AbortError: aborted'))).toBe(CONNECT);
    });
});

// The class, closed on the screens S9 named: no Message tap there asks for a chat outside the hook.
const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, '../../app', rel), 'utf-8');
/** createConversationApi calls not made as an openDm ask (`openDm(key, () => createConversationApi(…)`). */
function outsideTheHook(src: string): number {
    let n = 0;
    for (const m of src.matchAll(/createConversationApi\(/g)) {
        const at = m.index!;
        const asked = src.lastIndexOf('openDm(', at);
        if (asked < 0 || src.slice(asked, at).includes(';')) n++;
    }
    return n;
}

describe('every Message tap on Friends and a listing goes through useOpenDm (S9)', () => {
    it('people.tsx: none outside the hook (the Friends and the Community rows\' 💬)', () => {
        const src = read('(tabs)/people.tsx');
        expect(src).toMatch(/useOpenDm\(\)/);
        expect(outsideTheHook(src)).toBe(0);
    });

    it('post/[id].tsx: only the five that open the chat after a deal step, inside that step\'s own busy state', () => {
        const src = read('post/[id].tsx');
        expect(src).toMatch(/useOpenDm\(\)/);
        // Standing deal begun, per-item take-up, approve, decline's message, one-step accept: each runs under `accepting`.
        expect(outsideTheHook(src)).toBe(5);
        for (const id of ['quiet', 'held']) expect(src).toContain(`messageRow(targetPeerPubkey, '${id}')`);
        expect(src).toContain('messageRow(reqPubkey, `ask:${req.id}`)');
        expect(src).toContain('onPress={() => messageRow(otherKey)}');
    });
});
