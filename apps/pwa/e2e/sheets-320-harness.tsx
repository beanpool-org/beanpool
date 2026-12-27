/**
 * The sheets, cards and rows of e2e/sheets-320.mjs, one at a time (`?page=`), under the app's own header where the app has
 * one, with a bar as tall as the app's bottom bar. Every /api call is answered by Playwright. Layout here is inline style:
 * this folder is outside Tailwind's content globs.
 */
import { createRoot } from 'react-dom/client';
import { MarketplacePage } from '../src/pages/MarketplacePage';
import { ChannelsPage } from '../src/pages/ChannelsPage';
import { PricingGuideModal } from '../src/components/PricingGuideModal';
import { MyDealsModal } from '../src/components/MyDealsModal';
import { RadiusPickerPage } from '../src/components/RadiusPickerPage';
import { MobileHeader } from '../src/components/AppHeader';
import { useTheme } from '../src/lib/useTheme';
import { startLanguage } from '../src/lib/language';
import { IDENTITY } from './fixtures.mjs';
import '../src/index.css';

const which = new URLSearchParams(location.search).get('page') ?? 'market';
const none = () => {};

function Screen() {
    if (which === 'channels') return <ChannelsPage identity={IDENTITY as never} onBack={none} onViewFeed={none} />;
    if (which === 'pricing') return <PricingGuideModal isOpen onClose={none} />;
    if (which === 'deals') return <MyDealsModal visible identity={IDENTITY} onClose={none} bills />;
    if (which === 'radius') return <RadiusPickerPage nodeCenter={[-28.55, 153.5]} onApply={none} onCancel={none} onReset={none} />;
    return <MarketplacePage identity={IDENTITY as never} isMember={true} onNavigate={none} />;
}

function Harness() {
    useTheme();
    return (
        <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <MobileHeader activeTab="marketplace" showSettings={false} title="Market" isGuest={false} identityPubkey={IDENTITY.publicKey}
                displayVersion="0" communityStatus={null} onTitleClick={none} settingsSeen={false} setShowSettings={none} onOpenProfile={none} onNavigate={none} />
            <main style={{ flex: 1, minHeight: 0, overflowY: 'auto', position: 'relative', paddingBottom: 'var(--bottom-nav-offset)' }}>
                <Screen />
            </main>
            <div id="bottom-bar" style={{ position: 'fixed', left: 0, right: 0, bottom: 0, height: 'var(--bottom-nav-offset)', background: '#141a1a', zIndex: 100 }} />
        </div>
    );
}

startLanguage().finally(() => createRoot(document.getElementById('root')!).render(<Harness />));
