/**
 * The real People page (pages/PeoplePage.tsx) and the real Your garden screen (tools/garden/screens.tsx, its `place` the web
 * app's own lookup), for e2e/people-row-shots.mjs. ?view=friends|community picks the People pane; ?view=garden the garden.
 * ?lang=<code> shows that language before anything is drawn. Nothing here talks to a node: the driver answers every /api call.
 */
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { emptyGardenDoc, type GardenScreenProps } from '@beanpool/core';
import { PeoplePage } from '../src/pages/PeoplePage';
import { Main as GardenMain } from '../src/tools/garden/screens';
import { webPlace } from '../src/tools/builder';
import { useTheme } from '../src/lib/useTheme';
import { showLanguage } from '../src/lib/language';
import '../src/index.css';

const PUBLIC_KEY = 'a'.repeat(64);
const identity = { publicKey: PUBLIC_KEY, privateKey: 'b'.repeat(64), callsign: 'Me', createdAt: '2026-01-01T00:00:00.000Z' };
const view = new URLSearchParams(location.search).get('view') ?? 'community';

function Garden() {
    const [host] = useState(() => ({
        doc: { get: emptyGardenDoc, set: async () => {}, maxBytes: () => 1024 },
        place: () => webPlace(PUBLIC_KEY),
        navigate: (screen: string) => { (window as unknown as { __went?: string }).__went = screen; },
        back: () => {},
        now: () => Date.now(),
    }) as unknown as GardenScreenProps['host']);
    return <div className="p-4"><GardenMain host={host} params={{}} /></div>;
}

function Harness() {
    useTheme();
    if (view === 'garden') return <Garden />;
    return <PeoplePage identity={identity} initialView={view as 'friends' | 'community'} onNavigate={() => {}} onOpenProfile={() => {}} />;
}

const lang = new URLSearchParams(location.search).get('lang');
if (lang && lang !== 'en') await showLanguage(lang as Parameters<typeof showLanguage>[0]);
createRoot(document.getElementById('root')!).render(<Harness />);
