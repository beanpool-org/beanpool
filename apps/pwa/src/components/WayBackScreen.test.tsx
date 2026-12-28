/**
 * Settings' "Your way back in" by itself (components/WayBackScreen.tsx, slice AS5): the read at the tap, slow, failed or late;
 * the tick, which only ever says yes; and what the screen says of each answer. The whole App's own test, where the words must
 * not be before the tap, is App.wordsAtTheTap.test.tsx.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMnemonic, IdentityStoreUnavailableError, STORE_WOULD_NOT_OPEN_SENTENCE, type BeanPoolIdentity } from '../lib/identity';
import type { WayBackAnswer } from '../lib/way-back-answer';
import { WayBackScreen } from './WayBackScreen';

vi.mock('../lib/identity', async (original) => ({ ...(await original<typeof import('../lib/identity')>()), getMnemonic: vi.fn() }));

const WORDS = Array.from({ length: 12 }, (_, i) => `zqtest${String.fromCharCode(97 + i)}q`);
const ME: BeanPoolIdentity = { publicKey: 'aa'.repeat(32), privateKey: 'not-a-key', callsign: 'Bea', createdAt: '', hasWords: true };
const answer = (over: Partial<WayBackAnswer> = {}): WayBackAnswer => ({ saidKept: false, signIns: [], kind: 'nothing', listed: [], canAddSignIn: false, ...over });
type Props = Parameters<typeof WayBackScreen>[0];
const screenOf = (over: Partial<Props> = {}) => (
    <WayBackScreen identity={ME} answer={answer()} onKept={() => {}} alert={<p>Someone is asking</p>} signIn={<p>sign-in here</p>} {...over}><p>the rest</p></WayBackScreen>
);
const page = () => document.body.textContent ?? '';
const show = () => fireEvent.click(screen.getByTestId('way-back-show'));
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

/** The store's answer, given when the test says. */
let give: (words: string[] | null) => void;
beforeEach(() => { vi.mocked(getMnemonic).mockReset().mockImplementation(() => new Promise((resolve) => { give = resolve; })); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('the read, at the tap', () => {
    it.each([
        ['the screen is left', (r: ReturnType<typeof render>) => r.unmount()],
        ['another page is drawn over it', (r: ReturnType<typeof render>) => r.rerender(screenOf({ covered: true }))],
        ['the page is hidden', () => { vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden'); act(() => { document.dispatchEvent(new Event('visibilitychange')); }); }],
        ['the page is put away for Back', () => act(() => { window.dispatchEvent(new Event('pagehide')); })],
        ['another account is signed in', (r: ReturnType<typeof render>) => r.rerender(screenOf({ identity: { ...ME, publicKey: 'bb'.repeat(32) } }))],
    ])('one that comes back after %s shows nothing', async (_what, away) => {
        const r = render(screenOf());
        show();
        away(r);
        await act(async () => { give(WORDS); });
        await settle();
        expect(page()).not.toContain(WORDS[0]);
        if (_what === 'another page is drawn over it') {
            r.rerender(screenOf({ covered: false }));
            await settle();
            expect(page()).not.toContain(WORDS[0]);
            expect(getMnemonic).toHaveBeenCalledTimes(1);
        }
    });

    it('two taps: one read is shown, and the button waits for it', async () => {
        render(screenOf());
        show();
        expect(screen.getByTestId('way-back-show')).toBeDisabled();
        await act(async () => { give(WORDS); });
        expect(page()).toContain(WORDS[11]);
        expect(screen.queryByTestId('way-back-show')).toBeNull();
    });

    it("a store that won't open says so, in its own words, and the tap can be made again", async () => {
        vi.mocked(getMnemonic).mockRejectedValueOnce(new IdentityStoreUnavailableError('failed'));
        render(screenOf());
        show();
        expect(await screen.findByRole('alert')).toHaveTextContent(STORE_WOULD_NOT_OPEN_SENTENCE);
        show();
        await act(async () => { give(WORDS); });
        expect(screen.queryByRole('alert')).toBeNull();
        expect(page()).toContain(WORDS[0]);
    });

    it('no words there after all (another tab signed out, or in): it says this browser has none', async () => {
        render(screenOf());
        show();
        await act(async () => { give(null); });
        expect(screen.getByRole('alert')).toHaveTextContent('This browser has no copy of your 12 words.');
        expect(screen.queryByTestId('seed-words')).toBeNull();
    });

    it('opened by a Show my 12 words elsewhere in Settings: read at once, once, and again only at another such tap', async () => {
        const r = render(screenOf({ showNow: 1 }));
        expect(getMnemonic).toHaveBeenCalledTimes(1);
        await act(async () => { give(WORDS); });
        expect(page()).toContain(WORDS[0]);
        r.rerender(screenOf({ showNow: 1, answer: answer({ kind: 'unknown' }) }));
        fireEvent.click(screen.getByTestId('way-back-hide'));
        await settle();
        expect(getMnemonic).toHaveBeenCalledTimes(1);
        expect(page()).not.toContain(WORDS[0]);
        r.rerender(screenOf({ showNow: 2 }));
        expect(getMnemonic).toHaveBeenCalledTimes(2);
        await act(async () => { give(WORDS); });
        expect(page()).toContain(WORDS[0]);
    });

    it('opened by the row: nothing is read; nor where this browser has no words', () => {
        render(screenOf());
        const { hasWords: _none, ...bare } = ME;
        render(screenOf({ identity: bare, showNow: 1 }));
        expect(getMnemonic).not.toHaveBeenCalled();
    });
});

describe('the tick', () => {
    it('says yes once; ticked, it stays, and nothing takes it back', async () => {
        const onKept = vi.fn();
        const r = render(screenOf({ onKept }));
        show();
        await act(async () => { give(WORDS); });
        const tick = () => screen.getByLabelText("I've written them down");
        expect(tick()).not.toBeChecked();
        fireEvent.click(tick());
        expect(onKept).toHaveBeenCalledTimes(1);
        r.rerender(screenOf({ onKept, answer: answer({ saidKept: true, kind: 'kept' }) }));
        expect(tick()).toBeChecked();
        expect(tick()).toHaveAttribute('aria-disabled', 'true');
        fireEvent.click(tick());
        expect(tick()).toBeChecked();
        expect(onKept).toHaveBeenCalledTimes(1);
        // Still on the screen: ticking is not Hide.
        expect(page()).toContain(WORDS[0]);
    });
});

describe('what it says of the answer', () => {
    it.each([
        ['asking', undefined, 'Your 12 words', 'A sign-inChecking…'],
        ['nothing kept', answer(), 'Your 12 words', 'A sign-inNot connected'],
        ['the words said kept', answer({ saidKept: true, kind: 'kept' }), 'Your 12 words✓ Kept safe', 'A sign-inNot connected'],
        ['a sign-in', answer({ signIns: ['Google'], listed: ['google'], kind: 'kept' }), 'Your 12 words', 'A sign-in✓ Connected'],
        ['not known', answer({ saidKept: null, signIns: null, listed: null, kind: 'unknown' }), 'Your 12 words', "A sign-inCouldn't check right now"],
    ] as const)('%s', (_what, known, words, signIn) => {
        render(screenOf({ answer: known }));
        const heading = (id: string) => screen.getByTestId(id).firstElementChild!.textContent;
        expect(heading('way-back-words')).toBe(words);
        expect(heading('way-back-sign-in')).toBe(signIn);
    });

    it('opens at its own heading, with the alert above everything it offers', () => {
        render(screenOf());
        const title = screen.getByRole('heading', { name: 'Your way back in' });
        expect(title).toHaveFocus();
        const after = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        const order = [title, screen.getByText('Someone is asking'), screen.getByTestId('way-back-words'), screen.getByTestId('way-back-sign-in'), screen.getByText('the rest')];
        for (let i = 1; i < order.length; i++) expect(after(order[i - 1], order[i]), String(i)).toBe(true);
    });

    it('at 320 px: every button is 44 px or taller, every colour has its dark partner, and the words stand two to a row', async () => {
        render(screenOf());
        show();
        await act(async () => { give(WORDS); });
        const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
        for (const b of Array.from(document.querySelectorAll('button'))) expect(classes(b).some((k) => /^min-h-\[(44|48|52)px\]$/.test(k)) || Number.parseInt(b.style.minHeight || '0', 10) >= 44, b.textContent ?? '').toBe(true);
        for (const el of Array.from(document.body.querySelectorAll('*'))) {
            for (const k of classes(el).filter((c) => /^(bg|text|border)-(nature|emerald|amber|oat|red)-/.test(c))) {
                expect(classes(el).some((c) => c.startsWith(`dark:${k.split('-')[0]}-`)), `${k} on ${el.tagName}`).toBe(true);
            }
        }
        expect(screen.getByTestId('seed-words')).toHaveClass('grid-cols-2');
    });
});
