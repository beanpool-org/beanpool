/** The history a chat and what is drawn over it keep (lib/chat-back.ts): one entry each, none put on by a Back, none left behind. */
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { useChatBack, useOverChat } from './chat-back';

type Shown = { chat: boolean; page: boolean; sheet: boolean; photo: boolean };
const NONE: Shown = { chat: false, page: false, sheet: false, photo: false };
let now = NONE;
let put: (next: Partial<Shown>) => void = () => {};
function Screen() {
    const [shown, setShown] = React.useState(NONE);
    now = shown;
    put = (next) => setShown((s) => ({ ...s, ...next }));
    useChatBack(shown.chat, () => put({ chat: false }));
    useOverChat(shown.page, () => put({ page: false }));
    useOverChat(shown.sheet, () => put({ sheet: false }));
    useOverChat(shown.photo, () => put({ photo: false }));
    return null;
}
const settled = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const show = async (next: Partial<Shown>) => { await act(async () => { put(next); }); await settled(); };
const go = async (steps: number) => { window.history.go(steps); await settled(); };
const depth = () => (window.history.state as { bpChat?: number } | null)?.bpChat ?? 0;
const open = () => Object.entries(now).filter(([, on]) => on).map(([name]) => name).join(' + ') || 'the list';

afterEach(async () => { cleanup(); await settled(); });

describe('one entry for the chat and one for each thing over it', () => {
    it('each Back closes the newest, puts nothing on, and the last one leaves the list', async () => {
        render(<Screen />);
        for (const what of ['chat', 'page', 'sheet', 'photo'] as const) await show({ [what]: true });
        expect(depth()).toBe(4);
        const push = vi.spyOn(window.history, 'pushState');
        const seen: string[] = [];
        for (let i = 0; i < 4; i += 1) { await go(-1); seen.push(`${open()} (${depth()})`); }
        expect(seen).toEqual(['chat + page + sheet (3)', 'chat + page (2)', 'chat (1)', 'the list (0)']);
        expect(push).not.toHaveBeenCalled();
        push.mockRestore();
    });

    /** What closes or opens, not by Back: the history follows, and one more Back does one thing. */
    const ROWS: Array<[string, Partial<Shown>, Partial<Shown>, number, string]> = [
        ['a sheet closed by its own button', { chat: true, sheet: true }, { sheet: false }, 1, 'the list'],
        ['the page under a photo closed first', { chat: true, page: true, photo: true }, { page: false }, 2, 'chat'],
        ['a sheet that closes as a photo opens', { chat: true, sheet: true }, { sheet: false, photo: true }, 2, 'chat'],
        ['the chat closed with things over it', { chat: true, page: true, sheet: true }, NONE, 0, 'the list'],
        ['two things opened at the same moment', { chat: true }, { page: true, sheet: true }, 3, 'chat + page'],
    ];
    it.each(ROWS)('%s', async (_, first, then, deep, afterBack) => {
        render(<Screen />);
        await show(first);
        await show(then);
        expect(depth()).toBe(deep);
        if (deep > 0) await go(-1);
        expect(open()).toBe(afterBack);
        expect(depth()).toBe(Math.max(0, deep - 1));
    });

    it('several steps back at once close as many, the chat only when they go past it', async () => {
        render(<Screen />);
        await show({ chat: true, page: true, sheet: true });
        await go(-2);
        expect([open(), depth()]).toEqual(['chat', 1]);
        await show({ page: true });
        await go(-2);
        expect([open(), depth()]).toEqual(['the list', 0]);
    });

    it('Forward onto something closed goes straight back, so the next Back is not a dead one', async () => {
        render(<Screen />);
        await show({ chat: true, sheet: true });
        await go(-1);
        await go(1);
        expect([open(), depth()]).toEqual(['chat', 1]);
        await go(-1);
        expect([open(), depth()]).toEqual(['the list', 0]);
    });

    it('nothing over a page with no chat under it is in the history', async () => {
        render(<Screen />);
        const length = window.history.length;
        await show({ page: true, sheet: true });
        expect([depth(), window.history.length]).toEqual([0, length]);
    });
});
