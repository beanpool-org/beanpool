/**
 * The real Settings where the app draws it: its overlay over the app's header, and a bar as tall as the app's bottom bar over
 * that, for e2e/settings-320.mjs. Every /api call is answered by Playwright. Layout here is inline style: this folder is
 * outside Tailwind's content globs.
 */
import { createRoot } from 'react-dom/client';
import { SettingsPage } from '../src/pages/SettingsPage';
import { useTheme } from '../src/lib/useTheme';
import { startLanguage } from '../src/lib/language';
import { IDENTITY } from './fixtures.mjs';
import '../src/index.css';

const none = () => {};
/** A made-up key of a real one's shape, so My key code draws its page. */
const publicKey = 'a1'.repeat(32);
const callsign = new URLSearchParams(location.search).get('name') ?? 'Kim';

function Harness() {
    const { themePreference, setThemePreference } = useTheme();
    return (
        <>
            <div data-testid="settings-overlay" className="page-overlay" style={{ zIndex: 100, overflowY: 'auto', paddingBottom: 'var(--bottom-nav-offset)' }}>
                <SettingsPage identity={{ ...IDENTITY, publicKey, callsign } as never} onIdentityUpdated={none} onBack={none} themePreference={themePreference} onThemePreferenceChange={setThemePreference}
                    onReRunSetup={none} nodeVersion="1.0.0" />
            </div>
            <div id="bottom-bar" style={{ position: 'fixed', left: 0, right: 0, bottom: 0, height: 'var(--bottom-nav-offset)', background: '#141a1a', zIndex: 100 }} />
        </>
    );
}

startLanguage().finally(() => createRoot(document.getElementById('root')!).render(<Harness />));
