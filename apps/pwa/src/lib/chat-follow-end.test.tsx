import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useChatFollowsEnd } from './chat-follow-end';

function Thread({ chat }: { chat: string }) {
    const follow = useChatFollowsEnd(chat);
    return (
        <div data-testid="scroller" onScroll={follow.onScroll} onLoadCapture={follow.onLoadCapture}>
            <img alt="Photo message" src="data:," />
        </div>
    );
}

const scroller = () => screen.getByTestId('scroller');
/** jsdom lays nothing out: the scroller's sizes are given, and a scroll is its event. */
function scrollTo(top: number) {
    Object.defineProperties(scroller(), { scrollHeight: { configurable: true, value: 1000 }, clientHeight: { configurable: true, value: 400 }, scrollTop: { configurable: true, writable: true, value: top } });
    fireEvent.scroll(scroller());
}
/** Where the thread is left when a photo gets its height, `from` where it stood. */
function photoLoadsAt(from: number): number {
    scroller().scrollTop = from;
    fireEvent.load(screen.getByAltText('Photo message'));
    return scroller().scrollTop;
}

describe('a chat thread and a photo still loading', () => {
    it('opens at its newest line once the photo has its height; reading higher up is never pulled down', () => {
        const { rerender } = render(<Thread chat="a" />);

        // The smooth scroll to the end, part way: still following, and taken to the very end.
        scrollTo(100);
        scrollTo(300);
        expect(photoLoadsAt(300)).toBe(1000);

        // Scrolled up to read, even only 150 px above the end.
        scrollTo(600);
        scrollTo(450);
        expect(photoLoadsAt(450)).toBe(450);

        // Back at the end: following again.
        scrollTo(600);
        expect(photoLoadsAt(600)).toBe(1000);

        // Another chat opens at its end, whatever was read in the last.
        scrollTo(600);
        scrollTo(200);
        rerender(<Thread chat="b" />);
        expect(photoLoadsAt(200)).toBe(1000);
    });

    it('is what the Chat page\'s thread uses', () => {
        const page = readFileSync(join(__dirname, '../pages/MessagesPage.tsx'), 'utf8');
        expect(page).toContain('onScroll={followsEnd.onScroll} onLoadCapture={followsEnd.onLoadCapture}');
    });
});
