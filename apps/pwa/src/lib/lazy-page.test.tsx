import { Component, Suspense, type ComponentType, type ReactNode } from 'react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetMissedPageForTests, lazyPage } from './lazy-page';
import { preloadedScripts } from './page-preloads';

// Walk of 28 Dec 2026, row 3: New Post pressed with no connection, its page never opened before, replaced the whole app with
// "⚠️ BeanPool Error … Unable to preload CSS for /assets/MapPage-….css". The same happens to a page left open while the
// community's server is updated: the old build's files are gone.
class AppBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
    state: { error: Error | null } = { error: null };
    static getDerivedStateFromError(error: Error) { return { error }; }
    render() { return this.state.error ? <p>THE WHOLE APP FELL: {this.state.error.message}</p> : this.props.children; }
}
const draw = (page: ReactNode) => render(<AppBoundary><nav>Tabs</nav><Suspense fallback={<p>Loading map...</p>}>{page}</Suspense></AppBoundary>);
const LINE = "Couldn't reach your community. Check your connection and try again.";
const CSS_GONE = () => Promise.reject(new Error('Unable to preload CSS for /assets/MapPage-3yaWYNWa.css'));
const VERSION = { ok: true, json: async () => ({ version: '1.4.12' }) };
const reload = vi.fn();
const stop = vi.fn();
const realLocation = window.location;

beforeEach(() => {
    forgetMissedPageForTests();
    reload.mockReset();
    stop.mockReset();
    vi.stubGlobal('stop', stop);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, reload } });
});
afterEach(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('lazyPage: a page whose code could not be fetched', () => {
    it("says the connection line where the page would be; the rest of the app stays, and the file's name is never shown", async () => {
        const Page = lazyPage(CSS_GONE as () => Promise<{ default: ComponentType }>);
        draw(<Page />);
        expect(await screen.findByRole('alert')).toHaveTextContent(LINE);
        expect(screen.getByText('Tabs')).toBeInTheDocument();
        expect(document.body.textContent).not.toMatch(/FELL|preload|assets|Loading map/);
        expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    });

    it.each([
        ['no connection', () => Promise.reject(new TypeError('Failed to fetch')), 0],
        ['a gateway says no', async () => ({ ok: false }), 0],
        ["a sign-in page in the server's place, with a 200", async () => ({ ok: true, json: () => Promise.reject(new SyntaxError('<!doctype')) }), 0],
        ["an answer that isn't the server's", async () => ({ ok: true, json: async () => ({ hello: 1 }) }), 0],
        ['the server answers', async () => VERSION, 1],
    ] as const)('Try again, %s: the app is loaded anew only when the server answers', async (_, answer, reloads) => {
        const asked = vi.fn(answer);
        vi.stubGlobal('fetch', asked);
        const Page = lazyPage(CSS_GONE as () => Promise<{ default: ComponentType }>);
        draw(<Page />);
        const again = await screen.findByRole('button', { name: 'Try again' });
        await act(async () => { fireEvent.click(again); });
        expect(asked).toHaveBeenCalledTimes(1);
        expect(reload).toHaveBeenCalledTimes(reloads);
        await act(async () => { fireEvent.click(again); });
        // It can be pressed again after a no; after a yes the app is already on its way.
        expect(asked).toHaveBeenCalledTimes(reloads ? 1 : 2);
        expect(screen.getByRole('alert')).toHaveTextContent(LINE);
    });

    // Third review of #3555: Distance pressed with no connection, then the Map with one: its shared stylesheet is never asked
    // for again, and the map was drawn in scattered pieces with nothing said.
    it('once one could not be loaded, the next page says so too and is not half drawn; one opened before stays', async () => {
        const Before = lazyPage(async () => ({ default: () => <p>Opened before</p> }));
        const Missed = lazyPage(CSS_GONE as () => Promise<{ default: ComponentType }>);
        const load = vi.fn(async () => ({ default: () => <p>A map without its styles</p> }));
        const Next = lazyPage(load);
        const app = (page: ReactNode) => <AppBoundary><nav>Tabs</nav><Suspense fallback={<p>Loading map...</p>}>{page}</Suspense></AppBoundary>;
        const view = render(app(<Before />));
        await screen.findByText('Opened before');
        view.rerender(app(<Missed />));
        await screen.findByRole('alert');
        view.rerender(app(<Before />));
        expect(await screen.findByText('Opened before')).toBeInTheDocument();
        view.rerender(app(<Next />));
        expect(await screen.findByRole('alert')).toHaveTextContent(LINE);
        expect(load).not.toHaveBeenCalled();
        expect(screen.queryByText('A map without its styles')).toBeNull();
    });

    // Review of #3555: the answer came after the member had gone on to Market and typed there, and the reload took the words.
    describe('Try again, and the member goes on before the answer', () => {
        const ask = async (page: ReactNode) => {
            let answer!: (v: unknown) => void;
            const asked = vi.fn((_url: string, _o: { signal: AbortSignal }) => new Promise(r => { answer = r; }));
            vi.stubGlobal('fetch', asked);
            const view = draw(page);
            const again = await screen.findByRole('button', { name: 'Try again' });
            await act(async () => { fireEvent.click(again); });
            return { asked, view, yes: () => act(async () => { answer(VERSION); }) };
        };
        const Page = lazyPage(CSS_GONE as unknown as () => Promise<{ default: ComponentType<{ onClose?: () => void }> }>, 'onClose');

        it('the button says it is asking, a second press asks nothing more, and the app comes back', async () => {
            const { asked, yes } = await ask(<Page />);
            const busy = screen.getByRole('button', { name: 'Checking…' });
            await act(async () => { fireEvent.pointerDown(busy); fireEvent.click(busy); });
            expect(asked).toHaveBeenCalledTimes(1);
            await yes();
            expect(reload).toHaveBeenCalledTimes(1);
        });

        it('to another tab, or Close: no reload', async () => {
            const { asked, view, yes } = await ask(<Page onClose={() => {}} />);
            view.rerender(<AppBoundary><nav>Tabs</nav><input aria-label="A message" /></AppBoundary>);
            expect(asked.mock.calls[0][1].signal.aborted).toBe(true);
            await yes();
            expect(reload).not.toHaveBeenCalled();
            // No reload was on its way: the page's other requests are left alone.
            expect(stop).not.toHaveBeenCalled();
        });

        // Second review of #3555: `reload()` leaves the page usable until the new one comes (2 s of 4 on a slow phone line).
        it('to another tab after the yes, the reload on its way: it is stopped', async () => {
            const { view, yes } = await ask(<Page onClose={() => {}} />);
            await yes();
            expect(reload).toHaveBeenCalledTimes(1);
            expect(stop).not.toHaveBeenCalled();
            view.rerender(<AppBoundary><nav>Tabs</nav><input aria-label="A message" /></AppBoundary>);
            expect(stop).toHaveBeenCalledTimes(1);
        });

        it('something typed in a panel over the box after the yes: the reload is stopped, once, and can be asked for anew', async () => {
            const { yes } = await ask(<><Page /><input aria-label="A message" /></>);
            await yes();
            const words = screen.getByLabelText('A message');
            fireEvent.pointerDown(words);
            fireEvent.click(words);
            fireEvent.input(words, { target: { value: 'half a message' } });
            expect(stop).toHaveBeenCalledTimes(1);
            await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
            await yes();
            expect(reload).toHaveBeenCalledTimes(2);
        });

        it.each([
            ['presses', (el: Element) => fireEvent.pointerDown(el)],
            ['clicks', (el: Element) => fireEvent.click(el)],
            ['types', (el: Element) => fireEvent.input(el, { target: { value: 'half a message' } })],
            ['uses a key', (el: Element) => fireEvent.keyDown(el, { key: 'a' })],
        ] as const)('%s in a panel over the Map, the box still under it: no reload, and Try again can be pressed anew', async (_, does) => {
            const { asked, yes } = await ask(<><Page /><input aria-label="A message" /></>);
            does(screen.getByLabelText('A message'));
            await yes();
            expect(reload).not.toHaveBeenCalled();
            await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
            expect(asked).toHaveBeenCalledTimes(2);
            await yes();
            expect(reload).toHaveBeenCalledTimes(1);
        });
    });

    it("where the Map would be, the box is clear of the header that lies over it, at every width", async () => {
        const Page = lazyPage(CSS_GONE as () => Promise<{ default: ComponentType }>);
        draw(<Page />);
        expect((await screen.findByRole('alert')).parentElement!.className).not.toMatch(/:p[ty]?-/);
        expect((await screen.findByRole('alert')).parentElement!.className).toMatch(/(^| )pt-\[4\.25rem\]( |$)/);
    });

    it('a page drawn over the others can still be closed, and has the focus', async () => {
        const close = vi.fn();
        const Page = lazyPage(CSS_GONE as unknown as () => Promise<{ default: ComponentType<{ onCancel: () => void }> }>, 'onCancel');
        draw(<Page onCancel={close} />);
        const button = await screen.findByRole('button', { name: 'Close' });
        await waitFor(() => expect(button.parentElement).toHaveFocus());
        fireEvent.click(button);
        expect(close).toHaveBeenCalledTimes(1);
        expect(close).toHaveBeenCalledWith();
    });
});

describe('lazyPage: otherwise as `lazy`', () => {
    it('draws the page with its props, and keeps its state when they change', async () => {
        const load = vi.fn(async () => ({ default: ({ name }: { name: string }) => <label>{name}<input /></label> }));
        const Page = lazyPage(load);
        const view = draw(<Page name="Map" />);
        fireEvent.change(await screen.findByLabelText('Map'), { target: { value: 'half a post' } });
        view.rerender(<AppBoundary><nav>Tabs</nav><Suspense fallback={null}><Page name="Your map" /></Suspense></AppBoundary>);
        expect(screen.getByLabelText('Your map')).toHaveValue('half a post');
        expect(load).toHaveBeenCalledTimes(1);
    });

    it("an error of the page's own goes to the app's boundary, never said as the connection", async () => {
        const Page = lazyPage(async () => ({ default: (): ReactNode => { throw new Error('a bug in the page'); } }));
        draw(<Page />);
        expect(await screen.findByText('THE WHOLE APP FELL: a bug in the page')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).toBeNull();
    });
});

it('no page opened later has its scripts preloaded: WebKit keeps a failed one across a reload, and Try again could not help', () => {
    expect(preloadedScripts('assets/MapPage-a.js', ['assets/leaflet-b.js'], { hostType: 'js' })).toEqual([]);
    expect(preloadedScripts('assets/index-a.js', ['assets/core-b.js'], { hostType: 'html' })).toEqual(['assets/core-b.js']);
    expect(readFileSync(join(process.cwd(), 'vite.config.ts'), 'utf8')).toContain('modulePreload: { resolveDependencies: preloadedScripts },');
});

it("no page or panel uses React's own lazy, which takes the whole app down with it", () => {
    const src = join(process.cwd(), 'src');
    const files = (readdirSync(src, { recursive: true }) as string[]).filter(f => /\.tsx?$/.test(f) && !/\.test\./.test(f) && f !== join('lib', 'lazy-page.tsx'));
    expect(files.length).toBeGreaterThan(200);
    expect(files.filter(f => /\blazy\s*\(|\bReact\.lazy\b/.test(readFileSync(join(src, f), 'utf8')))).toEqual([]);
});
