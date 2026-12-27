/**
 * The app's own ⋯ menu, Report / Block / Unblock sheet and the Block beside an event's Report, for e2e/member-sheet-shots.mjs.
 * `?view=menu|report|block|unblock|event`. Nothing here talks to a node: the driver answers or aborts every /api request.
 */
import { createRoot } from 'react-dom/client';
import { EventDetail } from '../src/components/EventCard';
import { MemberMoreMenu } from '../src/components/MemberMoreMenu';
import { MemberSheet, type MemberSheetKind } from '../src/components/MemberSheet';
import { useTheme } from '../src/lib/useTheme';
import '../src/index.css';

const view = new URLSearchParams(location.search).get('view') ?? 'block';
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

function Harness() {
    useTheme();
    const none = () => {};
    if (view === 'menu') return <MemberMoreMenu name={NAME} blocked={false} onAddToContacts={none} onPick={none} onClose={none} />;
    if (view === 'event') return <div className="p-4"><EventDetail post={event as never} identity={{ publicKey: ME, privateKey: 'k', callsign: 'Mia', createdAt: '' }} onBlocked={none} /></div>;
    return <MemberSheet kind={view as MemberSheetKind} me={ME} targetPubkey={THEM} name={NAME} onClose={none} />;
}

createRoot(document.getElementById('root')!).render(<Harness />);
