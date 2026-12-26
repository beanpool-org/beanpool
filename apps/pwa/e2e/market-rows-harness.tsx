/**
 * The real Market (or Home, `?page=home`) between the app's own header and a bar as tall as the app's bottom bar, for
 * e2e/market-rows-320.mjs. Every /api call is answered by Playwright. Layout here is inline style: this folder is outside
 * Tailwind's content globs.
 */
import { createRoot } from 'react-dom/client';
import { MarketplacePage } from '../src/pages/MarketplacePage';
import { HomePage } from '../src/pages/HomePage';
import { MobileHeader } from '../src/components/AppHeader';
import { useTheme } from '../src/lib/useTheme';
import { startLanguage } from '../src/lib/language';
import { IDENTITY } from './fixtures.mjs';
import '../src/index.css';

const home = new URLSearchParams(location.search).get('page') === 'home';
const none = () => {};

function Harness() {
    useTheme();
    return (
        <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <MobileHeader activeTab="marketplace" showSettings={false} title={home ? 'Home' : 'Market'} isGuest={false} identityPubkey={IDENTITY.publicKey}
                displayVersion="0" communityStatus={null} onTitleClick={none} settingsSeen={false} setShowSettings={none} onOpenProfile={none} onNavigate={none} />
            <main style={{ flex: 1, minHeight: 0, overflowY: 'auto', position: 'relative', paddingBottom: 'var(--bottom-nav-offset)' }}>
                {home ? <HomePage identity={IDENTITY as never} onNavigate={none} /> : <MarketplacePage identity={IDENTITY as never} isMember={true} onNavigate={none} />}
            </main>
            <div id="bottom-bar" style={{ position: 'fixed', left: 0, right: 0, bottom: 0, height: 'var(--bottom-nav-offset)', background: '#141a1a', zIndex: 100 }} />
        </div>
    );
}

startLanguage().finally(() => createRoot(document.getElementById('root')!).render(<Harness />));
