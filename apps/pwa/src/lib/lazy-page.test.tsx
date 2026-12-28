import { Component, Suspense, type ComponentType, type ReactNode } from 'react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lazyPage } from './lazy-page';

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
const reload = vi.fn();
const realLocation = window.location;

beforeEach(() => {
    reload.mockReset();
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
        ["a gateway's page", async () => ({ ok: false }), 0],
        ['the server answers', async () => ({ ok: true }), 1],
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

    it('a page drawn over the others can still be closed', async () => {
        const close = vi.fn();
        const Page = lazyPage(CSS_GONE as unknown as () => Promise<{ default: ComponentType<{ onCancel: () => void }> }>, 'onCancel');
        draw(<Page onCancel={close} />);
        fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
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

it("no page or panel uses React's own lazy, which takes the whole app down with it", () => {
    const src = join(process.cwd(), 'src');
    const files = (readdirSync(src, { recursive: true }) as string[]).filter(f => /\.tsx?$/.test(f) && !/\.test\./.test(f) && f !== join('lib', 'lazy-page.tsx'));
    expect(files.length).toBeGreaterThan(200);
    expect(files.filter(f => /\blazy\s*\(|\bReact\.lazy\b/.test(readFileSync(join(src, f), 'utf8')))).toEqual([]);
});
