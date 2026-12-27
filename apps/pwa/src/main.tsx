import { StrictMode, Component, type ReactNode, type ErrorInfo } from 'react';
import { createRoot } from 'react-dom/client';
import { t } from '@beanpool/core';
import { App } from './App';
import { applyPatternPreference } from './lib/usePatternBackground';
import { captureAuthReturn } from './lib/web-join';
import { startLanguage } from './lib/language';
import './index.css';

// A sign-in returning to /app/auth/<provider> carries its token in the fragment: read it and take it out of the
// address bar and the history before anything else runs, whoever is signed in here (lib/web-join.ts). The join
// screens pick it up from there.
captureAuthReturn();

// Before the first paint, so "plain background" never flashes the pattern in.
applyPatternPreference();

// Error boundary to catch and display React rendering errors
class ErrorBoundary extends Component<
    { children: ReactNode },
    { error: Error | null }
> {
    state: { error: Error | null } = { error: null };

    static getDerivedStateFromError(error: Error) {
        return { error };
    }

    componentDidCatch(error: Error, info: ErrorInfo) {
        console.error('React error boundary caught:', error, info);
    }

    render() {
        if (this.state.error) {
            return (
                <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    alignItems: 'center',
                    minHeight: '100vh',
                    padding: '2rem',
                    color: 'var(--bp-ink-danger)',
                    textAlign: 'center',
                    fontFamily: 'monospace',
                }}>
                    <h1>{t('⚠️ BeanPool Error')}</h1>
                    <p style={{ color: 'var(--text-muted)', margin: '1rem 0' }}>
                        {t('The app failed to load. Error details:')}
                    </p>
                    <pre style={{
                        background: '#1a1a1a',
                        padding: '1rem',
                        borderRadius: '8px',
                        maxWidth: '90vw',
                        overflow: 'auto',
                        fontSize: '0.8rem',
                        color: '#ff6b6b',
                    }}>
                        {this.state.error.message}
                    </pre>
                </div>
            );
        }
        return this.props.children;
    }
}

function render() {
    try {
        createRoot(document.getElementById('root')!).render(
            <StrictMode>
                <ErrorBoundary>
                    <App />
                </ErrorBoundary>
            </StrictMode>
        );
    } catch (err) {
        console.error('[BeanPool] FATAL:', err);
        const root = document.getElementById('root');
        if (root) {
            // SECURITY (PWA-1): build the DOM with textContent rather than
            // interpolating the error message into innerHTML. The private key lives
            // in IndexedDB on this origin, so an unescaped message reaching innerHTML
            // would be a script-execution → key-exfiltration sink.
            root.replaceChildren();
            const wrap = document.createElement('div');
            wrap.setAttribute('style', 'color: var(--bp-ink-danger); padding: 2rem; font-family: monospace; text-align: center;');
            const h1 = document.createElement('h1');
            h1.textContent = '⚠️ BeanPool failed to start';
            const pre = document.createElement('pre');
            pre.setAttribute('style', 'color: var(--bp-ink-danger); margin-top: 1rem;');
            pre.textContent = (err as Error)?.message ?? String(err);
            wrap.append(h1, pre);
            root.append(wrap);
        }
    }
}

// The first paint in the browser's language where it can be: its words are a chunk of their own, so wait for them a
// moment (the page shows "Loading BeanPool..." meanwhile), and never longer than LANGUAGE_WAIT_MS. A slow or failed
// fetch paints in English, and the language follows when it arrives (lib/language.ts): never a blank page.
const LANGUAGE_WAIT_MS = 1500;
let rendered = false;
const renderOnce = () => { if (!rendered) { rendered = true; render(); } };
startLanguage().finally(renderOnce);
setTimeout(renderOnce, LANGUAGE_WAIT_MS);
