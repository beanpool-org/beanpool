// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { PASSING_MESSAGE_MS, usePassingMessage } from '../use-passing-message';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, seen: string, show: (message: string) => void;
const Form = () => { [seen, show] = usePassingMessage(); return null; };
beforeEach(() => { vi.useFakeTimers(); root = createRoot(document.createElement('div')); act(() => root.render(createElement(Form) as any)); });
afterEach(() => { act(() => root.unmount()); vi.useRealTimers(); });
const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

it('shows for three seconds, then goes', () => {
    act(() => show('Add a photo'));
    pass(PASSING_MESSAGE_MS - 1); expect(seen).toBe('Add a photo');
    pass(1); expect(seen).toBe('');
});

it('a second message gets its own three seconds', () => {
    act(() => show('Add a photo'));
    pass(2000); act(() => show('Add a title'));
    pass(2000); expect(seen).toBe('Add a title');
    pass(1000); expect(seen).toBe('');
});

it("show('') takes it down at once and leaves no timer", () => {
    act(() => show('Add a photo')); act(() => show(''));
    expect(seen).toBe(''); expect(vi.getTimerCount()).toBe(0);
});

it('no timer outlives the screen', () => {
    act(() => show('Add a photo')); expect(vi.getTimerCount()).toBe(1);
    act(() => root.unmount()); expect(vi.getTimerCount()).toBe(0);
    root = createRoot(document.createElement('div'));
});
