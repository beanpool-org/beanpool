/**
 * The app's own ⋯ menu, Report / Block / Unblock sheet, the Block beside an event's Report and the bar of a report that did not
 * go, for e2e/member-sheet-shots.mjs. `?view=menu|report|block|unblock|event|news|modal`. Nothing here talks to a node: the driver answers or aborts every /api request.
 */
import { createRoot } from 'react-dom/client';
import { EventDetail } from '../src/components/EventCard';
import { MemberMoreMenu } from '../src/components/MemberMoreMenu';
import { MemberSheet, type MemberSheetKind } from '../src/components/MemberSheet';
import { ReportNewsBar } from '../src/components/ReportNewsBar';
import { queueReportForRetry, startBlocklist } from '../src/lib/blocklist';
import { useTheme } from '../src/lib/useTheme';
import { ReportModal } from '../src/components/ReportModal';
import { showLanguage } from '../src/lib/language';
import type { UiLang } from '@beanpool/core';
import '../src/index.css';

const view = new URLSearchParams(location.search).get('view') ?? 'block';
const lang = new URLSearchParams(location.search).get('lang');
if (lang) await showLanguage(lang as UiLang);
const ME = 'a'.repeat(64);
const THEM = 'b'.repeat(64);
const NAME = 'Bartholomew Featherstonehaugh';

const start = new Date(2030, 10, 21, 8, 0).getTime();
const event = {
    id: 'ev-1', type: 'event', category: 'community', title: 'Riverside community market', description: 'Local food, plants and music.', credits: 0,
    priceType: 'fixed', authorPublicKey: THEM, authorCallsign: NAME, createdAt: new Date().toISOString(), active: true, status: 'active', repeatable: false,
    lat: -28.5, lng: 153.5, photos: [], eventStartAt: new Date(start).toISOString(), eventEndAt: new Date(start + 6 * 3600_000).toISOString(),
    eventPlaceName: 'Riverside Park', eventState: 'scheduled', goingCount: 0, interestedCount: 0, myRsvp: null,
};

// One report past its 7 days, and a Child safety one that waits: the bar at its fullest for two reports.
if (view === 'news') {
    startBlocklist(ME);
    queueReportForRetry({ reporterPubkey: ME, targetPubkey: 'c'.repeat(64), name: 'Kit', reason: 'Other', timestamp: Date.now() - 8 * 24 * 3600_000 });
    queueReportForRetry({ reporterPubkey: ME, targetPubkey: THEM, name: NAME, reason: 'Child safety', timestamp: Date.now() });
}

function Harness() {
    useTheme();
    const none = () => {};
    if (view === 'menu') return <MemberMoreMenu name={NAME} blocked={false} onAddToContacts={none} onPick={none} onClose={none} />;
    if (view === 'modal') return <ReportModal isOpen onClose={none} reporterPubkey={ME} targetPubkey={THEM} targetName={NAME} />;
    if (view === 'news') return <div className="flex flex-col h-screen"><ReportNewsBar /></div>;
    if (view === 'event') return <div className="p-4"><EventDetail post={event as never} identity={{ publicKey: ME, privateKey: 'k', callsign: 'Mia', createdAt: '' }} onBlocked={none} /></div>;
    return <MemberSheet kind={view as MemberSheetKind} me={ME} targetPubkey={THEM} name={NAME} onClose={none} />;
}

createRoot(document.getElementById('root')!).render(<Harness />);
