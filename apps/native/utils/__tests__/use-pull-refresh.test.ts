// @vitest-environment jsdom
/**
 * A pull's spinner tells the truth (utils/use-pull-refresh.ts; states audit S10): it turns until the read has ended,
 * answered, failed or thrown at once; one read at a time, so the first of two never puts it out.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { usePullRefresh, type PullRefresh } from '../use-pull-refresh';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let pull: PullRefresh;
let read: () => unknown = () => undefined;
function Host() { pull = usePullRefresh(() => read()); return null; }
beforeEach(async () => {
    root = createRoot(document.createElement('div'));
    await act(async () => { root.render(createElement(Host) as any); });
});
afterEach(() => { act(() => root.unmount()); vi.restoreAllMocks(); });

const ways: Array<[string, () => { read: () => unknown; end: () => void }]> = [
    ['answers', () => { let end!: () => void; const p = new Promise<void>((r) => { end = r; }); return { read: () => p, end }; }],
    ['fails', () => { let end!: () => void; const p = new Promise<void>((_, no) => { end = () => no(new Error('offline')); }); return { read: () => p, end }; }],
];

describe('usePullRefresh', () => {
    for (const [how, make] of ways) {
        it(`turns until a read that ${how} has ended, and a second pull meanwhile starts nothing`, async () => {
            vi.spyOn(console, 'warn').mockImplementation(() => {});
            const job = make();
            let reads = 0;
            read = () => { reads += 1; return job.read(); };
            expect(pull.refreshing).toBe(false);
            await act(async () => { void pull.onRefresh(); void pull.onRefresh(); });
            expect(pull.refreshing).toBe(true);
            await act(async () => { await pull.onRefresh(); });
            expect(pull.refreshing, 'the second pull ended at once and left it turning').toBe(true);
            expect(reads).toBe(1);
            await act(async () => { job.end(); });
            expect(pull.refreshing).toBe(false);
            read = () => { reads += 1; };
            await act(async () => { await pull.onRefresh(); });
            expect(reads, 'the next pull reads again').toBe(2);
            expect(pull.refreshing).toBe(false);
        });
    }

    it('a read that throws at once ends it too, and the pull never throws', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        read = () => { throw new Error('no node'); };
        await act(async () => { await expect(pull.onRefresh()).resolves.toBeUndefined(); });
        expect(pull.refreshing).toBe(false);
    });
});
