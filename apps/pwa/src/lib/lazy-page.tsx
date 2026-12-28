import { Component, lazy, useCallback, useEffect, useRef, useState, type ComponentProps, type ComponentType, type ReactNode } from 'react';
import { t } from '@beanpool/core';
import { ReadFailed } from '../components/ReadFailed';

/** A page's own code that didn't arrive. Its message is for the console, never for the screen. */
class PageNotLoaded extends Error {}

/** A page could not be loaded since the app was (see `lazyPage`). */
let missed = false;
export function forgetMissedPageForTests(): void { missed = false; }

const ASK_MS = 10_000;

/** Does the community's server answer now? The page's code comes from the same place. A sign-in page put in its way (hotel
 *  Wi-Fi, a gateway) answers too, with a 200: only the server's own version counts. */
async function answers(stop: AbortController): Promise<boolean> {
    const timer = setTimeout(() => stop.abort(), ASK_MS);
    try {
        const said = await fetch('/api/version', { cache: 'no-store', signal: stop.signal });
        return said.ok && typeof (await said.json())?.version === 'string';
    } catch {
        return false;
    } finally {
        clearTimeout(timer);
    }
}

function NotLoaded({ onClose }: { onClose?: () => void }) {
    const [asking, setAsking] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    const asked = useRef<AbortController | null>(null);
    const coming = useRef(false);

    const again = async () => {
        if (asked.current) return;
        const mine = asked.current = new AbortController();
        setAsking(true);
        const yes = await answers(mine);
        // Let go of meanwhile (below): nobody is waiting for this answer.
        if (asked.current !== mine) return;
        // After a yes it stays "asking", and can still be let go of, until the app loaded anew takes this page's place.
        if (yes) { coming.current = true; window.location.reload(); return; }
        asked.current = null;
        setAsking(false);
    };

    // The answer can take ten seconds and the app after it longer still, with this page usable all the while; a reload loses
    // whatever is being typed (an unsent chat message is kept in memory only). So both are let go of as soon as the member
    // leaves this box, or does anything outside it: another tab, or a panel opened over the Map with this box still under it.
    const letGo = useCallback(() => {
        asked.current?.abort();
        asked.current = null;
        // A reload already on its way: only this stops it. Never otherwise: it cuts off the page's other requests too.
        if (coming.current) window.stop();
        coming.current = false;
    }, []);
    useEffect(() => {
        if (!asking) return;
        const elsewhere = (e: Event) => {
            if (box.current?.contains(e.target as Node)) return;
            letGo();
            setAsking(false);
        };
        const does = ['pointerdown', 'click', 'keydown', 'input'] as const;
        does.forEach(d => window.addEventListener(d, elsewhere, true));
        return () => does.forEach(d => window.removeEventListener(d, elsewhere, true));
    }, [asking, letGo]);
    useEffect(() => letGo, [letGo]);

    // Drawn over the others, it takes the keyboard's focus too: the controls it covers were next otherwise.
    const over = !!onClose;
    useEffect(() => { if (over) box.current?.focus(); }, [over]);

    const said = <ReadFailed testId="page-not-loaded" onRetry={() => { void again(); }} asking={asking} />;
    // Where a page would be is the Map's place, and there the header lies over the page: clear of it, as the Map's own
    // controls are.
    if (!onClose) return <div ref={box} className="flex-1 w-full max-w-md mx-auto p-4 pt-[4.25rem]" aria-busy={asking}>{said}</div>;
    return (
        <div ref={box} tabIndex={-1} className="page-overlay !my-0 z-[110] flex flex-col items-center justify-center gap-3 p-4 outline-none" aria-busy={asking}>
            {said}
            <button type="button" onClick={onClose} className="min-h-[44px] px-4 font-bold text-nature-700 dark:text-nature-200">{t('Close')}</button>
        </div>
    );
}

class PageBoundary extends Component<{ onClose?: () => void; children: ReactNode }, { error: unknown }> {
    state: { error: unknown } = { error: null };

    static getDerivedStateFromError(error: unknown) {
        return { error };
    }

    render() {
        const { error } = this.state;
        if (error instanceof PageNotLoaded) return <NotLoaded onClose={this.props.onClose} />;
        // Any other error is the page's own: the app's boundary (main.tsx) has it, as before.
        if (error) throw error;
        return this.props.children;
    }
}

/**
 * `lazy` for a page or panel whose code is fetched when it is first opened, with a way on when it can't be: no connection,
 * or a page open since before the community's server was updated (the old code is no longer there). Plain `lazy` throws that
 * to the app's own boundary, which replaced the whole app with an error screen (walk of 28 Dec 2026, row 3).
 *
 * Try again asks the server first, and only when it answers loads the app anew: offline, a reload would lose the app for
 * the browser's own "no internet" page. Never a second `import()`: Vite marks a page's stylesheet as asked for even when it
 * failed, so a second import can draw the page without its styles. The Map and the two pickers share a stylesheet, so that
 * holds for the next page too: once one could not be loaded, every page not opened yet says so as well, until the app is
 * loaded anew. A page already opened stays as it is.
 *
 * `closeWith` names the prop that closes a page drawn over the others, so a member is never held under one that didn't come.
 */
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>, closeWith?: keyof ComponentProps<T>): ComponentType<ComponentProps<T>> {
    const Page = lazy(() => (missed ? Promise.reject(new Error('another page could not be loaded before it')) : load()).catch((e: unknown) => {
        missed = true;
        console.error('A page of the app could not be loaded:', e);
        throw new PageNotLoaded(e instanceof Error ? e.message : String(e));
    })) as unknown as ComponentType<ComponentProps<T>>;
    return function LazyPage(props: ComponentProps<T>) {
        const close = closeWith ? props[closeWith] : undefined;
        return <PageBoundary onClose={typeof close === 'function' ? () => { (close as () => void)(); } : undefined}><Page {...props} /></PageBoundary>;
    };
}
