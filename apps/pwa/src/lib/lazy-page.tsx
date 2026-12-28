import { Component, lazy, useState, type ComponentProps, type ComponentType, type ReactNode } from 'react';
import { t } from '@beanpool/core';
import { ReadFailed } from '../components/ReadFailed';

/** A page's own code that didn't arrive. Its message is for the console, never for the screen. */
class PageNotLoaded extends Error {}

const ASK_MS = 10_000;

/** Does the community's server answer now? The page's code comes from the same place. */
async function answers(): Promise<boolean> {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), ASK_MS);
    try {
        return (await fetch('/api/version', { cache: 'no-store', signal: stop.signal })).ok;
    } catch {
        return false;
    } finally {
        clearTimeout(timer);
    }
}

function NotLoaded({ onClose }: { onClose?: () => void }) {
    const [asking, setAsking] = useState(false);
    const again = async () => {
        if (asking) return;
        setAsking(true);
        if (await answers()) window.location.reload();
        else setAsking(false);
    };
    const said = <ReadFailed testId="page-not-loaded" onRetry={() => { void again(); }} />;
    if (!onClose) return <div className="flex-1 w-full max-w-md mx-auto p-4" aria-busy={asking}>{said}</div>;
    return (
        <div className="page-overlay z-[110] flex flex-col items-center justify-center gap-3 p-4" aria-busy={asking}>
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
 * failed, so a second import can draw the page without its styles.
 *
 * `closeWith` names the prop that closes a page drawn over the others, so a member is never held under one that didn't come.
 */
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>, closeWith?: keyof ComponentProps<T>): ComponentType<ComponentProps<T>> {
    const Page = lazy(() => load().catch((e: unknown) => {
        console.error('A page of the app could not be loaded:', e);
        throw new PageNotLoaded(e instanceof Error ? e.message : String(e));
    })) as unknown as ComponentType<ComponentProps<T>>;
    return function LazyPage(props: ComponentProps<T>) {
        const close = closeWith ? props[closeWith] : undefined;
        return <PageBoundary onClose={typeof close === 'function' ? () => { (close as () => void)(); } : undefined}><Page {...props} /></PageBoundary>;
    };
}
