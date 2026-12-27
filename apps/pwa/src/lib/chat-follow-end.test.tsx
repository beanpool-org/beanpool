import { fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useChatFollowsEnd } from './chat-follow-end';

function Thread({ chat }: { chat: string }) {
    const end = useRef<HTMLDivElement>(null);
    const follow = useChatFollowsEnd(end, chat);
    return (
        <div data-testid="scroller" onScroll={follow.onScroll} onLoadCapture={follow.onLoadCapture}>
            <img alt="Photo message" src="data:," />
            <div ref={end} />
        </div>
    );
}

/** jsdom lays nothing out: the scroller's sizes are given, and a scroll is its event. */
function scrollTo(top: number) {
    const s = screen.getByTestId('scroller');
    Object.defineProperties(s, { scrollHeight: { configurable: true, value: 1000 }, clientHeight: { configurable: true, value: 400 }, scrollTop: { configurable: true, value: top } });
    fireEvent.scroll(s);
}
const photoLoads = () => fireEvent.load(screen.getByAltText('Photo message'));

describe('a chat thread and a photo still loading', () => {
    it('opens at its newest line once the photo has its height; reading higher up is never pulled down', () => {
        const scrolled = vi.fn();
        Element.prototype.scrollIntoView = scrolled;
        const { rerender } = render(<Thread chat="a" />);
        photoLoads();
        expect(scrolled).toHaveBeenLastCalledWith({ block: 'end' });

        // The smooth scroll to the end, part way: still following.
        scrolled.mockClear();
        scrollTo(100);
        scrollTo(300);
        photoLoads();
        expect(scrolled).toHaveBeenCalledTimes(1);

        // Scrolled up to read, even only 150 px above the end.
        scrolled.mockClear();
        scrollTo(600);
        scrollTo(450);
        photoLoads();
        expect(scrolled).not.toHaveBeenCalled();

        // Back at the end: following again.
        scrollTo(600);
        photoLoads();
        expect(scrolled).toHaveBeenCalledTimes(1);

        // Another chat opens at its end, whatever was read in the last.
        scrolled.mockClear();
        scrollTo(200);
        rerender(<Thread chat="b" />);
        photoLoads();
        expect(scrolled).toHaveBeenCalledTimes(1);
    });

    it('is what the Chat page\'s thread uses', () => {
        const page = readFileSync(join(__dirname, '../pages/MessagesPage.tsx'), 'utf8');
        expect(page).toContain('onScroll={followsEnd.onScroll} onLoadCapture={followsEnd.onLoadCapture}');
    });
});
